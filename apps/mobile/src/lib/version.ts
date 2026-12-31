/** Is `current` older than `min` (x.y.z)? Unknown versions pass: never lock clients out by mistake. */
export function isOutdated(current: string, min: string | null | undefined): boolean {
  const parse = (v: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
  const a = parse(current);
  const b = min ? parse(min) : undefined;
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}
