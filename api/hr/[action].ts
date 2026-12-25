import { resolveUnit } from '../../lib/vnext/memberUnitLabel.js';
import { ambiguousReason, separateReason } from '../../lib/vnext/hrReview.js';
import { normalizeVnPhone, isValidVnPhone } from '../../lib/vnext/phone.js';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentData, type Firestore, type WriteBatch } from 'firebase-admin/firestore';
import { linkAdminApp } from '../_lib/linkOnLoginExec.js';
import { databaseIdOrNull } from '../_lib/dbId.js';
import { hmacCccd, missingSecret } from '../_lib/hrCrypto.js';
import { allowHrRequest } from '../_lib/hrRateLimit.js';
import { EMPLOYEE_CODE_RE, employeeCodeStatus, normalizeEmployeeCode } from '../../lib/vnext/employeeCode.js';
import {
  HR_STAFF, HR_BY_CCCD, HR_DIRECTORY, HR_CONFLICTS, HR_IMPORTS, canManageHrDirectory, canViewHrDirectory,
  evaluateSelfMatch, maskCccd, planHrImportDiff, validateHrRows, type HrStaffDoc, type HrImportRow,
} from '../../lib/vnext/hrStaff.js';

type Request = { method: string; query: { action: string }; headers: { authorization?: string }; body?: DocumentData };
type Response = { status(n: number): Response; json(data: unknown): void; setHeader(key: string, value: string): void };
class Failure extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const valid = (code: string) => EMPLOYEE_CODE_RE.test(code);
function sameDifference(prev: DocumentData | undefined, diff: { kind: string; userValue: string; hrValue: string }) {
  return prev?.kind === diff.kind && prev.hrValue === diff.hrValue && prev.userValue === diff.userValue;
}
const conflictId = (code: string, uid: string) => code + '_' + uid;
const CONTACTS = 'userContacts';
const contact = (uid: string, phone: string, updatedBy: string, updatedAt: string, source: string) =>
  ({ uid, phone, updatedBy, updatedAt, source });
const directory = (row: HrStaffDoc, linkedUid: string) => ({
  code: row.code, name: row.name, blockCode: row.blockCode || '', teamCode: row.teamCode || '', linkedUid,
});
const codePatch = (employeeCode: string, at: string, verified: boolean) => ({
  employeeCode, employeeCodeAt: at, employeeCodeSource: verified ? 'cccd-sync' : 'self', updatedAt: at,
});

async function snapshot(db: Firestore, collection: string, ...fields: string[]) {
  const result = await db.collection(collection).select(...fields).get();
  return new Map(result.docs.map(d => [d.id, d]));
}

async function importRows(db: Firestore, rows: HrImportRow[], dryRun: boolean, actorUid: string, single: boolean, fileName: string) {
  const [staff, users, kyc, codes, hashes, retired, decisions, contacts] = await Promise.all([
    snapshot(db, HR_STAFF, 'phone', 'code', 'name', 'cccd', 'teamCode', 'blockCode', 'linkedUid'),
    snapshot(db, 'users', 'employeeCode', 'fullName', 'linkedToUid', 'mergedInto'),
    snapshot(db, 'userKyc', 'cccd'), snapshot(db, 'employeeCodes', 'uid'), snapshot(db, HR_BY_CCCD, 'code'),
    db.doc('coreTeamMeta/retired').get(), snapshot(db, HR_CONFLICTS, 'status', 'kind', 'userValue', 'hrValue'), snapshot(db, CONTACTS, 'phone'),
  ]);
  const byCode = new Map<string, string[]>(), byId = new Map<string, string[]>();
  for (const [uid, doc] of users) {
    if (doc.get('linkedToUid') || doc.get('mergedInto')) continue;
    const code = normalizeEmployeeCode(doc.get('employeeCode')), id = kyc.get(uid)?.get('cccd');
    if (code) byCode.set(code, [...(byCode.get(code) || []), uid]);
    if (id) byId.set(id, [...(byId.get(id) || []), uid]);
  }
  const existing = new Map([...staff].map(([code, d]) => [code, d.data() as HrStaffDoc]));
  const preview = { ...planHrImportDiff(rows, existing), autoLinks: 0, conflicts: 0 };
  const at = new Date().toISOString(), log = db.collection(HR_IMPORTS).doc();
  const batches: WriteBatch[] = [];
  let batch = db.batch();
  const claimed = new Set<string>();
  const incomingCodes = new Set(rows.map(r => r.code));
  for (const [i, row] of rows.entries()) {
    if (i % 50 === 0) { batch = db.batch(); batches.push(batch); }
    const { code, cccd } = row;
    const old = existing.get(code), hash = hmacCccd(cccd), index = hashes.get(hash);
    if (index && index.get('code') !== code) throw new Failure(409, 'CCCD đã thuộc Mã NV khác');
    const owner = codes.get(code)?.get('uid') || old?.linkedUid;
    const sameCode = byCode.get(code) || [], sameId = byId.get(cccd) || [];
    const candidates = new Set<string>([owner, old?.linkedUid, ...sameCode, ...sameId].filter(Boolean));
    let linkedUid = old?.linkedUid || '';
    if (!retired.get('codes')?.includes(code)) for (const uid of candidates) {
      const u = users.get(uid), k = kyc.get(uid);
      if (!u || u.get('linkedToUid') || u.get('mergedInto')) continue;
      const current = normalizeEmployeeCode(u.get('employeeCode'));
      const saved = contacts.get(uid);
      const match = evaluateSelfMatch({ phone: saved?.get('phone'), user: { ...u.data(), uid }, userKyc: k?.data(), hrByCode: row, codeOwnerUid: owner });
      const ambiguous = candidates.size > 1 || claimed.has(uid) || (current !== code && incomingCodes.has(current));
      if (match.conflict || ambiguous || !match.verified) {
        const diff = match.conflict || { kind: 'code', reason: ambiguousReason, userValue: current, hrValue: code };
        const id = conflictId(code, uid), prev = decisions.get(id);
        if (prev?.get('status') === 'keep_user' && sameDifference(prev.data(), diff)) continue;
        preview.conflicts++;
        batch.set(db.collection(HR_CONFLICTS).doc(id), { ...diff, uid, code, status: 'pending', at });
        continue;
      }
      const pending = decisions.get(conflictId(code, uid));
      if (pending?.get('status') === 'pending') batch.update(pending.ref, { status: 'matched', at }, { lastUpdateTime: pending.updateTime });
      linkedUid = uid; claimed.add(uid);
      if (old?.linkedUid !== uid) preview.autoLinks++;
      const fill = match.fillFields;
      if (fill.employeeCode || fill.fullName) batch.update(u.ref, {
        ...(fill.employeeCode ? codePatch(code, at, true) : {}), ...(fill.fullName ? { fullName: row.name } : {}),
      }, { lastUpdateTime: u.updateTime });
      if (fill.phone) {
        const data = contact(uid, fill.phone, actorUid, at, 'hr-import');
        if (saved) batch.update(saved.ref, data, { lastUpdateTime: saved.updateTime });
        else batch.create(db.collection(CONTACTS).doc(uid), data);
      }
      if (fill.cccd) {
        const patch = { uid, cccd, updatedAt: at, updatedBy: actorUid };
        if (k) batch.update(k.ref, patch, { lastUpdateTime: k.updateTime });
        else batch.create(db.collection('userKyc').doc(uid), patch);
      }
      if (!codes.has(code)) batch.create(db.collection('employeeCodes').doc(code), { uid, at, source: 'cccd-sync', by: actorUid });
    }
    if (old && old.cccd !== cccd) {
      const prev = hashes.get(hmacCccd(old.cccd));
      if (prev?.get('code') === code) batch.delete(prev.ref, { lastUpdateTime: prev.updateTime });
    }
    if (!index) batch.create(db.collection(HR_BY_CCCD).doc(hash), { code });
    const doc = staff.get(code);
    const data = { ...row, linkedUid, cccdWarning: row.cccdWarning || '', updatedAt: at };
    if (doc) batch.update(doc.ref, data, { lastUpdateTime: doc.updateTime });
    else batch.create(db.collection(HR_STAFF).doc(code), data);
    batch.set(db.collection(HR_DIRECTORY).doc(code), directory(row, linkedUid));
  }
  if (!dryRun) {
    // Chỉ ghi nhận hoàn tất sau khi các lô dữ liệu trước đã thành công.
    const last = batches.pop()!;
    for (let i = 0; i < batches.length; i += 8) await Promise.all(batches.slice(i, i + 8).map(b => b.commit()));
    if (!single) last.create(log, { actorUid, at, ...preview, fileName: fileName.replace(/\d{12}/g, '***').slice(0, 150) });
    last.create(db.collection('auditLogs').doc(), { actorUid, at, action: single ? 'HR_UPSERT' : 'HR_IMPORT', ...preview,
      ...(single ? { code: rows[0].code } : { importId: log.id }) });
    await last.commit();
  }
  return preview;
}

export default async function handler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status: number, error: string) => res.status(status).json({ ok: false, error });
  try {
    if (req.method !== 'POST') return fail(405, 'Chỉ hỗ trợ POST');
    const { action } = req.query, body = req.body || {};
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return fail(401, 'Vui lòng đăng nhập');
    const app = linkAdminApp(), id = databaseIdOrNull();
    if (!app || !id) return fail(503, 'Máy chủ chưa cấu hình Firebase');
    const actor = await getAuth(app).verifyIdToken(token).catch(() => null);
    if (!actor) return fail(401, 'Phiên đăng nhập không hợp lệ');
    const { uid } = actor;
    if (!allowHrRequest(uid, action)) return fail(429, 'Quá nhiều yêu cầu, vui lòng thử lại sau');
    const db = getFirestore(app, id), at = new Date().toISOString();
    const ref = (col: string, key: string) => db.collection(col).doc(key);
    const me = (await ref('users', uid).get()).data();
    if (action === 'my-contact') {
      return res.json({ ok: true, phone: (await ref(CONTACTS, uid).get()).get('phone') || '' });
    }
    if (action === 'save-my-phone' || action === 'admin-set-phone') {
      const admin = action === 'admin-set-phone';
      if (admin && !canManageHrDirectory(me?.role)) return fail(403, 'Chỉ Admin được cập nhật');
      const targetUid = admin ? body.targetUid : uid;
      if (typeof targetUid !== 'string' || !targetUid.trim() || targetUid.includes('/')) return fail(400, 'UID không hợp lệ');
      if (typeof body.phone !== 'string' || (!(admin && !body.phone.trim()) && !isValidVnPhone(body.phone)))
        return fail(400, 'Số điện thoại không hợp lệ');
      const phone = normalizeVnPhone(body.phone);
      await db.runTransaction(async tx => {
        const user = await tx.get(ref('users', targetUid));
        if (admin && !user.exists) throw new Failure(404, 'Không tìm thấy tài khoản');
        const code = normalizeEmployeeCode(user.get('employeeCode'));
        if (!admin && valid(code)) {
          const [hr, prev] = await tx.getAll(ref(HR_STAFF, code), ref(HR_CONFLICTS, conflictId(code, uid)));
          const hrValue = hr.get('phone');
          const diff = { kind: 'phone', reason: 'Lệch số điện thoại', userValue: phone, hrValue };
          if (hrValue && hrValue !== phone) {
            if (!(prev.get('status') === 'keep_user' && sameDifference(prev.data(), diff))) {
              const key = conflictId(code, uid) + (prev.get('status') === 'pending' && prev.get('kind') !== 'phone' ? '_phone' : '');
              tx.set(ref(HR_CONFLICTS, key), { ...diff, uid, code, status: 'pending', at });
            }
          } else if (prev.get('kind') === 'phone' && prev.get('status') === 'pending') {
            tx.update(prev.ref, { status: 'matched', at });
          }
        }
        const source = admin ? 'admin' : body.context === 'onboarding' ? 'onboarding' : 'self';
        tx.set(ref(CONTACTS, targetUid), contact(targetUid, phone, uid, at, source));
        tx.create(db.collection('auditLogs').doc(), { actorUid: uid, targetUid, at,
          action: admin ? 'ADMIN_UPDATE_USER_PHONE' : 'USER_UPDATE_OWN_PHONE' });
      });
      return res.json({ ok: true, ...(admin ? { targetUid } : {}), phone });
    }
    if (!me) return fail(403, 'Chưa có hồ sơ');
    const code = normalizeEmployeeCode(body.code);
    if (['lookup-code', 'reveal-cccd'].includes(action) && !valid(code)) return fail(400, 'Mã NV không hợp lệ');
    if (action === 'lookup-code') {
      if ((await db.doc('coreTeamMeta/retired').get()).get('codes')?.includes(code)) return res.json({ ok: false, error: 'retired' });
      const owner = (await ref('employeeCodes', code).get()).get('uid');
      const user = owner ? (await ref('users', owner).get()).data() : undefined;
      const clean = (value: unknown) => typeof value === 'string' ? value.trim() : '';
      const teamId = clean(user?.teamId);
      let teamName = teamId && !teamId.includes('/') ? clean((await ref('teams', teamId).get()).get('name')) : '';
      const useHrUnit = !teamName && !clean(user?.teamCode) && !clean(user?.teamName) && !clean(user?.assignedBlock);
      const hr = useHrUnit || body.includeOwnPhone === true ? (await ref(HR_STAFF, code).get()).data() : undefined;
      const teamCode = clean(useHrUnit ? hr?.teamCode : user?.teamCode);
      const blockCode = clean(useHrUnit ? hr?.blockCode : user?.assignedBlock);
      const byCode = async (collection: 'teams' | 'blocks', field: string, value: string) => {
        const matches = await db.collection(collection).where(field, '==', value).limit(1).get();
        return clean(matches.docs[0]?.get('name'));
      };
      if (!teamName && teamCode) teamName = await byCode('teams', 'teamCode', teamCode);
      teamName ||= clean(user?.teamName);
      const blockName = !teamName && !teamCode && blockCode ? await byCode('blocks', 'blockCode', blockCode) : '';
      const unit = resolveUnit({ teamName, teamCode, blockName, blockCode });
      const ownPhone = body.includeOwnPhone === true && (canViewHrDirectory(me.role) || owner === uid ||
        (!me.employeeCode && me.vnOnboarding?.status !== 'approved' && !owner && !hr?.linkedUid)) ? { phone: hr?.phone || '' } : {};
      if (owner) return res.json({ ok: true, ...ownPhone, ...unit, source: 'account', code,
        name: clean(user?.fullName) || clean(user?.displayName) || clean(hr?.name), hasAccount: true });
      return res.json(hr ? { ok: true, ...ownPhone, ...unit, source: 'hr', code, name: hr.name, hasAccount: false,
        ...(body.includeOwnMaskedCccd === true ? { maskedCccd: maskCccd(hr.cccd) } : {}) } : { ok: false, error: 'notFound' });
    }
    if (action === 'match-self') {
      if (body.phone !== undefined && (typeof body.phone !== 'string' || (body.phone && !isValidVnPhone(body.phone)))) return fail(400, 'Số điện thoại không hợp lệ');
      const inputCccd = String(body.cccd || '').trim();
      if (!['preview', 'apply'].includes(body.mode) || (code && !valid(code)) || (inputCccd && !/^\d{12}$/.test(inputCccd))) return fail(400, 'Thông tin không hợp lệ');
      return res.json(await db.runTransaction(async tx => {
        const [saved, u, k, retired] = await tx.getAll(ref(CONTACTS, uid), ref('users', uid), ref('userKyc', uid), db.doc('coreTeamMeta/retired'));
        if (!u.exists || u.get('linkedToUid') || u.get('mergedInto')) throw new Failure(403, 'Tài khoản không hợp lệ');
        const current = normalizeEmployeeCode(code || u.get('employeeCode'));
        if (current && !valid(current)) throw new Failure(400, 'Mã NV không hợp lệ');
        const cccd = inputCccd || k.get('cccd');
        const fromId = cccd && (await tx.get(ref(HR_BY_CCCD, hmacCccd(cccd)))).get('code');
        const target = current || fromId;
        const readHr = async (key: string) => valid(key) ? (await tx.get(ref(HR_STAFF, key))).data() as HrStaffDoc | undefined : undefined;
        const hrByCode = await readHr(current), hrByCccd = fromId === current ? hrByCode : await readHr(fromId);
        const hr = hrByCode || hrByCccd;
        const owner = valid(target) ? (await tx.get(ref('employeeCodes', target))).get('uid') : '';
        const stored = normalizeEmployeeCode(u.get('employeeCode'));
        const codeOwnerUid = [owner, hr?.linkedUid].find(value => value && value !== uid);
        const phone = saved.get('phone') || normalizeVnPhone(body.phone);
        const match = evaluateSelfMatch({ phone, hrByCode, hrByCccd, user: { ...u.data(), uid }, userKyc: k.data(), inputCode: code, inputCccd, codeOwnerUid });
        const fill = match.fillFields, codeTaken = match.status === 'code_taken';
        if (body.mode === 'apply') {
          if (codeTaken) throw new Failure(409, 'Mã NV đã được sử dụng');
          if (code && stored && code !== stored && !match.conflict) throw new Failure(409, 'Tài khoản đã có Mã NV khác');
          if (target && retired.get('codes')?.includes(target)) throw new Failure(409, 'Mã NV đã nghỉ việc');
          const previous = hr && await tx.get(ref(HR_CONFLICTS, conflictId(hr.code, uid)));
          if (!saved.get('phone') && (phone || fill.phone)) {
            tx.set(saved.ref, contact(uid, phone || fill.phone, uid, at, phone ? 'self' : 'hr-match'));
          }
          if (fill.employeeCode || fill.fullName) tx.update(u.ref, { ...(fill.employeeCode ? codePatch(fill.employeeCode, at, match.verified) : {}), ...(fill.fullName ? { fullName: fill.fullName } : {}) });
          if (fill.cccd) tx.set(k.ref, { uid, cccd: fill.cccd, updatedAt: at, updatedBy: uid }, { merge: true });
          if (valid(target) && !owner && (fill.employeeCode || stored === target)) tx.create(ref('employeeCodes', target), { uid, by: uid, at, source: match.verified ? 'cccd-sync' : 'self' });
          if (hr && match.conflict && !(previous?.get('status') === 'keep_user' && sameDifference(previous.data(), match.conflict))) tx.set(ref(HR_CONFLICTS, conflictId(hr.code, uid)), { ...match.conflict, uid, code: hr.code, status: 'pending', at });
          if (hr && match.verified && !match.conflict) {
            if (previous?.get('status') === 'pending') tx.update(previous.ref, { status: 'matched', at });
            tx.update(ref(HR_STAFF, hr.code), { linkedUid: uid });
            tx.set(ref(HR_DIRECTORY, hr.code), directory(hr, uid));
          }
        }
        return { ok: true, status: match.status, code: hr?.code || current, name: hr?.name, maskedCccd: hr && maskCccd(hr.cccd),
          phone: phone || fill.phone || '', verified: match.verified, willFill: Object.keys(fill),
          conflict: match.conflict?.kind === 'phone' ? { kind: 'phone', reason: match.conflict.reason } : match.conflict, codeTaken };
      }));
    }
    const manage = canManageHrDirectory(me.role);
    if (!canViewHrDirectory(me.role)) return fail(403, 'Không có quyền xem');
    if (action === 'contacts-list') {
      const contacts = await snapshot(db, CONTACTS, 'phone');
      return res.json({ ok: true, phones: Object.fromEntries([...contacts].map(([key, doc]) => [key, doc.get('phone') || ''])) });
    }
    if (action === 'reveal-cccd') {
      const hr = await ref(HR_STAFF, code).get();
      if (!hr.exists) return fail(404, 'Không tìm thấy nhân sự');
      await db.collection('auditLogs').add({ action: 'HR_REVEAL_CCCD', actorUid: uid, actorName: me.fullName || '', code, at });
      return res.json({ cccd: hr.get('cccd') });
    }
    if (action === 'conflicts') {
      const docs = await db.collection(HR_CONFLICTS).where('status', '==', 'pending').get();
      return res.json({ conflicts: docs.docs.map(d => ({ ...d.data(), id: d.id })) });
    }
    if (action === 'list') {
      const [staff, users, retired, pending] = await Promise.all([db.collection(HR_STAFF).get(),
        snapshot(db, 'users', 'fullName', 'email', 'employeeCode', 'employeeCodeSource', 'employeeCodeConflict'),
        db.doc('coreTeamMeta/retired').get(), db.collection(HR_CONFLICTS).where('status', '==', 'pending').select('code').get()]);
      const counts = new Map<string, number>();
      pending.forEach(d => counts.set(d.get('code'), (counts.get(d.get('code')) || 0) + 1));
      return res.json({ rows: staff.docs.map(d => {
        const hr = d.data() as HrStaffDoc, user = users.get(hr.linkedUid || '')?.data();
        return { ...directory(hr, hr.linkedUid || ''), phone: hr.phone || '', maskedCccd: maskCccd(hr.cccd), cccdWarning: hr.cccdWarning,
          retired: !!retired.get('codes')?.includes(d.id), pendingConflictCount: counts.get(d.id) || 0,
          account: user && { uid: hr.linkedUid, name: user.fullName, email: String(user.email || '').replace(/^(.).*@/, '$1***@'), employeeCodeStatus: employeeCodeStatus(user) } };
      }) });
    }
    if (!manage) return fail(403, 'Chỉ Admin được cập nhật');
    if (action === 'upsert' || action === 'import') {
      const single = action === 'upsert';
      if (!single && (!Array.isArray(body.rows) || typeof body.dryRun !== 'boolean')) return fail(400, 'Dữ liệu nhập không hợp lệ');
      const { rows, errors } = validateHrRows(single ? [body.row || body] : body.rows);
      if (errors.length || !rows.length) return fail(400, errors[0]?.reason || 'Không có dữ liệu');
      return res.json(await importRows(db, rows, !single && body.dryRun, uid, single, String(body.fileName || '')));
    }
    const resolveOne = (key: string, decision: string, bulk: boolean) =>
      db.runTransaction(async tx => {
        const conflict = await tx.get(ref(HR_CONFLICTS, key));
        if (conflict.get('status') !== 'pending') throw new Failure(409, 'Yêu cầu đã xử lý');
        const { uid: target, code } = conflict.data()!;
        if (decision === 'apply_hr') {
          if (bulk) {
            if (conflict.get('reason') === ambiguousReason) throw new Failure(409, separateReason);
            const pending = db.collection(HR_CONFLICTS).where('status', '==', 'pending');
            const peers = await Promise.all([
              tx.get(pending.where('code', '==', code).limit(2)),
              tx.get(pending.where('uid', '==', target).limit(2)),
            ]);
            if (peers.some(q => q.size > 1)) throw new Failure(409, separateReason);
          }
          const [saved, hr, user, owner, kyc] = await tx.getAll(ref(CONTACTS, target), ref(HR_STAFF, code), ref('users', target), ref('employeeCodes', code), ref('userKyc', target));
          if (hr.get('phone') && saved.get('updatedAt') > conflict.get('at') && saved.get('phone') !== hr.get('phone'))
            throw new Failure(409, 'Số điện thoại đã thay đổi. Vui lòng đối chiếu lại.');
          if (hr.get('updatedAt') > conflict.get('at') || user.get('updatedAt') > conflict.get('at') || kyc.get('updatedAt') > conflict.get('at')) {
            const current = evaluateSelfMatch({ phone: saved.get('phone'), user: { ...user.data(), uid: target }, userKyc: kyc.data(), hrByCode: hr.data() as HrStaffDoc });
            if (!current.conflict || !sameDifference(conflict.data(), current.conflict))
              throw new Failure(409, 'Dữ liệu đã thay đổi. Vui lòng đối chiếu lại.');
          }
          if (!hr.exists || !user.exists || (owner.exists && owner.get('uid') !== target) || (hr.get('linkedUid') && hr.get('linkedUid') !== target)) throw new Failure(409, 'Kiểm tra lại chủ sở hữu Mã NV');
          const old = normalizeEmployeeCode(user.get('employeeCode'));
          if (old !== code && valid(old)) {
            const [prev, prevHr] = await tx.getAll(ref('employeeCodes', old), ref(HR_STAFF, old));
            if (prev.get('uid') === target) tx.delete(prev.ref);
            if (prevHr.get('linkedUid') === target) {
              tx.update(prevHr.ref, { linkedUid: '' });
              tx.set(ref(HR_DIRECTORY, old), { linkedUid: '' }, { merge: true });
            }
          }
          const row = hr.data() as HrStaffDoc;
          if (row.phone) tx.set(saved.ref, contact(target, row.phone, uid, at, 'reconcile-admin'));
          tx.update(user.ref, { ...codePatch(code, at, true), fullName: row.name, displayName: row.name, employeeCodeConflict: false });
          tx.set(owner.ref, { uid: target, source: 'reconcile-admin', by: uid, at });
          tx.set(ref('userKyc', target), { uid: target, cccd: row.cccd, updatedBy: uid, updatedAt: at }, { merge: true });
          tx.update(hr.ref, { linkedUid: target });
          tx.set(ref(HR_DIRECTORY, code), directory(row, target));
        }
        tx.update(conflict.ref, { status: decision, decidedAt: at, decidedBy: uid, note: String(body.note || '').slice(0, 500) });
        tx.create(db.collection('auditLogs').doc(), { action: 'HR_RESOLVE_CONFLICT', code, actorUid: uid, decision, at, ...(bulk ? { bulk } : {}) });
      });
    if (action === 'resolve-conflict') {
      const { conflictId: key, decision } = body;
      if (!['keep_user', 'apply_hr'].includes(decision) || typeof key !== 'string' || !key || key.includes('/')) return fail(400, 'Lựa chọn không hợp lệ');
      await resolveOne(key, decision, false);
      return res.json({ ok: true });
    }
    if (action === 'resolve-conflicts-bulk') {
      const { conflictIds, decision } = body;
      if (!['keep_user', 'apply_hr'].includes(decision) || !Array.isArray(conflictIds) ||
          !conflictIds.length || conflictIds.length > 50 ||
          conflictIds.some(id => typeof id !== 'string' || !id.trim() || id.includes('/')))
        return fail(400, 'Lựa chọn không hợp lệ');
      const succeeded: string[] = [], skipped: { id: string; reason: string }[] = [], failed: typeof skipped = [];
      const ids = [...new Set<string>(conflictIds)];
      async function processOne(id: string) {
        try {
          await resolveOne(id, decision, true);
          succeeded.push(id);
        } catch (err) {
          if (err instanceof Failure && err.status === 409) skipped.push({ id, reason: err.message });
          else failed.push({ id, reason: 'Không thể xử lý dòng này' });
        }
      }
      for (let i = 0; i < ids.length; i += 5) await Promise.all(ids.slice(i, i + 5).map(processOne));
      return res.json({ ok: true, succeeded, skipped, failed });
    }
    return fail(404, 'Không tìm thấy chức năng');
  } catch (err) {
    if (err instanceof Failure) return fail(err.status, err.message);
    if (err instanceof Error && err.message === missingSecret) return fail(503, missingSecret);
    return fail(500, 'Không thể xử lý dữ liệu nhân sự. Vui lòng tải lại và thử lại.');
  }
}
