import { describe, expect, it } from 'vitest';
import { fmtPhone, fmtTime, fromLocalInput, mondayOf, toLocalInput, weekRange } from './format';
import { fillRatio, layoutWeek } from './week';

const tz = 'Asia/Almaty'; // UTC+5
const room = (id: string) => ({ id, name: id.toUpperCase() });
const s = (id: string, startsAt: string, min: number, roomId = 'a') => ({
  id,
  startsAt,
  endsAt: new Date(Date.parse(startsAt) + min * 60000).toISOString(),
  room: room(roomId),
});

describe('layoutWeek', () => {
  it('puts sessions on the studio day and room, in studio time', () => {
    const g = layoutWeek(
      '2026-12-14',
      [
        s('mon19', '2026-12-14T14:00:00Z', 55), // Mon 19:00 Almaty
        s('sun-late', '2026-12-20T18:30:00Z', 60, 'b'), // Sun 23:30 Almaty, outside the default hours
        s('next-week', '2026-12-21T05:00:00Z', 55),
        s('tue-early', '2026-12-15T01:00:00Z', 30, 'gone'), // Tue 06:00, room not in the directory
      ],
      tz,
      [room('a'), room('b')],
    );
    expect(g.days[0]).toBe('2026-12-14');
    expect(g.rooms.map((r) => r.id)).toEqual(['a', 'b', 'gone']);
    expect(g.startHour).toBe(6);
    expect(g.endHour).toBe(24);
    expect(g.cells[0]![0]![0]).toMatchObject({ top: (19 - 6) * 60, height: 55 });
    expect(g.cells[6]![1]![0]!.session.id).toBe('sun-late');
    expect(g.cells[1]![2]![0]).toMatchObject({ top: 0, height: 30 });
    expect(g.cells.flat(2).map((p) => p.session.id)).not.toContain('next-week');
  });

  it('keeps 08:00–21:00 for an empty week', () => {
    const g = layoutWeek('2026-12-14', [], tz, [room('a')]);
    expect([g.startHour, g.endHour]).toEqual([8, 21]);
    expect(g.cells).toHaveLength(7);
  });

  it('fill ratio', () => {
    expect(fillRatio(6, 12)).toBe(0.5);
    expect(fillRatio(14, 12)).toBe(1);
    expect(fillRatio(0, 0)).toBe(0);
  });
});

describe('studio-time helpers', () => {
  it('week of a date and its UTC range', () => {
    expect(mondayOf(new Date('2026-12-20T20:00:00Z'), tz)).toBe('2026-12-21'); // Mon 01:00 Almaty
    expect(weekRange('2026-12-14', tz)).toEqual({
      from: '2026-12-13T19:00:00.000Z',
      to: '2026-12-20T19:00:00.000Z',
    });
  });

  it('datetime-local round trip in studio time', () => {
    const iso = '2026-12-15T14:30:00.000Z';
    expect(toLocalInput(iso, tz)).toBe('2026-12-15T19:30');
    expect(fromLocalInput('2026-12-15T19:30', tz)).toBe(iso);
    expect(fmtTime(iso, tz)).toBe('19:30');
  });

  it('formats phones', () => {
    expect(fmtPhone('+77071234567')).toBe('+7 707 123 45 67');
    expect(fmtPhone(null)).toBe('—');
  });
});
