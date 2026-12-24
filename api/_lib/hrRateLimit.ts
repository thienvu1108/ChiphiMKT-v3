const buckets = new Map<string, { until: number; count: number }>();
export function allowHrRequest(uid: string, action: string) {
  const now = Date.now();
  for (const [key, value] of buckets) if (value.until <= now) buckets.delete(key);
  const limit = action === 'resolve-conflicts-bulk' ? 8 : ['lookup-code', 'match-self'].includes(action) ? 30 : 15;
  const key = uid + ':' + limit;
  const bucket = buckets.get(key) || { until: now + 60000, count: 0 };
  buckets.set(key, bucket);
  return ++bucket.count <= limit;
}
