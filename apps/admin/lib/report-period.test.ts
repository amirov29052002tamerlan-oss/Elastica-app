import { describe, expect, it } from 'vitest';
import { fmtShare, presetRange, validRange } from './report-period';

describe('report periods', () => {
  it('presets', () => {
    expect(presetRange('month', '2027-01-10')).toEqual({ from: '2027-01-01', to: '2027-01-10' });
    expect(presetRange('lastMonth', '2027-01-10')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(presetRange('lastMonth', '2028-03-31')).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    });
    expect(presetRange('d7', '2027-01-03')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });
  it('limits', () => {
    expect(validRange('2027-01-02', '2027-01-01')).toBe(false);
    expect(validRange('2027-01-01', '2027-01-01')).toBe(true);
    expect(validRange('2026-01-01', '2027-01-01')).toBe(true);
    expect(validRange('2026-01-01', '2027-01-02')).toBe(false);
    expect(validRange('', '2027-01-02')).toBe(false);
  });
  it('shares', () => {
    expect(fmtShare(1, 8)).toBe('12,5%');
    expect(fmtShare(0, 0)).toBe('—');
  });
});
