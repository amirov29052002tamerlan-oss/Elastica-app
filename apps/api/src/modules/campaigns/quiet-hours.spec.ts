import { quietUntil } from './quiet-hours.js';

const night = { quiet_hours_start: '22:00', quiet_hours_end: '09:00', timezone: 'Asia/Almaty' };
const at = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00+05:00`);

describe('quiet hours of mailings', () => {
  it.each([
    ['21:59', null],
    ['22:00', '2026-12-15T09:00:00+05:00'],
    ['23:30', '2026-12-15T09:00:00+05:00'],
    ['00:10', '2026-12-14T09:00:00+05:00'],
    ['08:59', '2026-12-14T09:00:00+05:00'],
    ['09:00', null],
  ])('over midnight at %s', (time, until) => {
    expect(quietUntil(at(time), night)?.getTime() ?? null).toBe(
      until ? new Date(until).getTime() : null,
    );
  });

  it('works within one day and can be switched off with equal times', () => {
    const lunch = { ...night, quiet_hours_start: '13:00', quiet_hours_end: '14:00' };
    expect(quietUntil(at('13:30'), lunch)).toEqual(at('14:00'));
    expect(quietUntil(at('14:00'), lunch)).toBeNull();
    expect(quietUntil(at('03:00'), { ...night, quiet_hours_end: '22:00' })).toBeNull();
  });
});
