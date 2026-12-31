import { REPORT_MAX_DAYS, addDays } from '@elastica/shared';

export const PRESETS = ['month', 'lastMonth', 'd7', 'd30', 'd90'] as const;
export type Preset = (typeof PRESETS)[number];

/** Dates of a preset, both included; `today` is the studio date. */
export function presetRange(preset: Preset, today: string): { from: string; to: string } {
  const first = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case 'month':
      return { from: first, to: today };
    case 'lastMonth': {
      const to = addDays(first, -1);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
    case 'd7':
      return { from: addDays(today, -6), to: today };
    case 'd30':
      return { from: addDays(today, -29), to: today };
    case 'd90':
      return { from: addDays(today, -89), to: today };
  }
}

export function validRange(from: string, to: string) {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  return days >= 1 && days <= REPORT_MAX_DAYS;
}

/** «7,5%»; a dash when there is nothing to divide by. */
export const fmtShare = (part: number, whole: number) =>
  whole
    ? `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format((part / whole) * 100)}%`
    : '—';
