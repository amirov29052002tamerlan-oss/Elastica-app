/** Digits a client typed after +7, at most 10. Accepts pasted 8 777…, +7 777…, 7777…. */
export function phoneDigits(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.length > 10 && (d.startsWith('7') || d.startsWith('8'))) d = d.slice(1);
  return d.slice(0, 10);
}

/** +7 (777) 123-45-67 while typing. */
export function formatPhone(digits: string): string {
  const d = digits.slice(0, 10);
  let out = '+7';
  if (d.length) out += ` (${d.slice(0, 3)}`;
  if (d.length >= 3) out += ')';
  if (d.length > 3) out += ` ${d.slice(3, 6)}`;
  if (d.length > 6) out += `-${d.slice(6, 8)}`;
  if (d.length > 8) out += `-${d.slice(8, 10)}`;
  return out;
}

/** E.164 for the API, or null until the number is complete. */
export function toE164(digits: string): string | null {
  return /^\d{10}$/.test(digits) ? `+7${digits}` : null;
}

/** DD.MM.YYYY typed by the client → YYYY-MM-DD, or null if it is not a real past date. */
export function parseBirthDate(input: string, now = new Date()): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(input.trim());
  if (!m) return null;
  const [, dd, mm, yyyy] = m as unknown as [string, string, string, string];
  const d = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  if (d.getUTCDate() !== Number(dd) || d.getUTCMonth() !== Number(mm) - 1) return null;
  if (d > now || Number(yyyy) < 1920) return null;
  return `${yyyy}-${mm}-${dd}`;
}
