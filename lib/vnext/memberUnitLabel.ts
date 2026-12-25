export type MemberUnit = { unitKind: 'team' | 'block' | ''; unitLabel: string };

export function resolveUnit({ teamName = '', teamCode = '', blockName = '', blockCode = '' }: {
  teamName?: string; teamCode?: string; blockName?: string; blockCode?: string;
}): MemberUnit {
  if (teamName.trim() || teamCode.trim())
    return { unitKind: 'team', unitLabel: teamName.trim() || `Phòng ${teamCode.trim()}` };
  if (blockName.trim() || blockCode.trim())
    return { unitKind: 'block', unitLabel: blockName.trim() || `Khối ${blockCode.trim()}` };
  return { unitKind: '', unitLabel: '' };
}

export function formatMemberLabel({ name, code, unitLabel }: { name?: string; code: string; unitLabel?: string }) {
  return [name?.trim() || `Mã ${code}`, unitLabel?.trim()].filter(Boolean).join(' · ');
}
