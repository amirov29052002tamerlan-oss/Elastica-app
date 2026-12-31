'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

export interface ColumnPoint {
  key: string;
  /** Short text under the axis. */
  label: string;
  /** Full text of the tooltip and for screen readers. */
  title: string;
  value: number;
}

/** 1, 2, 5 × 10ⁿ steps, so the axis has round numbers and at most 4 lines. */
export function axisTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].find((m) => m * pow >= raw)! * pow);
  const top = Math.ceil(max / step);
  return Array.from({ length: top + 1 }, (_, i) => i * step);
}

/** One series over time. Columns grow from zero; the whole slot is the hover target. */
export function ColumnChart({
  points,
  format,
  label,
}: {
  points: ColumnPoint[];
  format: (v: number) => string;
  label: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = axisTicks(Math.max(...points.map((p) => p.value), 0));
  const top = ticks.at(-1)!;
  const every = Math.ceil(points.length / 8);
  const shown = active === null ? null : points[active];
  return (
    <figure aria-label={label}>
      <div className="flex gap-2">
        <div className="relative h-52 w-16 shrink-0 text-right text-xs text-muted" aria-hidden>
          {ticks.map((v) => (
            <span
              key={v}
              className="absolute right-0 translate-y-1/2 whitespace-nowrap tabular-nums"
              style={{ bottom: `${(v / top) * 100}%` }}
            >
              {format(v)}
            </span>
          ))}
        </div>
        <div className="relative h-52 min-w-0 flex-1" onMouseLeave={() => setActive(null)}>
          {ticks.map((v) => (
            <div
              key={v}
              className="absolute inset-x-0 border-t border-border"
              style={{ bottom: `${(v / top) * 100}%` }}
            />
          ))}
          <div className="absolute inset-0 flex items-end">
            {points.map((p, i) => (
              <button
                key={p.key}
                type="button"
                aria-label={`${p.title}: ${format(p.value)}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="flex h-full min-w-0 flex-1 cursor-default items-end justify-center px-px focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span
                  className={cn(
                    'w-full max-w-6 rounded-t bg-accent transition-opacity',
                    active !== null && active !== i && 'opacity-50',
                  )}
                  style={{ height: `${(p.value / top) * 100}%`, minHeight: p.value ? 2 : 0 }}
                />
              </button>
            ))}
          </div>
          {shown ? (
            <div
              role="presentation"
              className="pointer-events-none absolute top-0 z-10 rounded-lg border border-border bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-md"
              style={
                active! < points.length / 2
                  ? { left: `${((active! + 1) / points.length) * 100}%` }
                  : { right: `${(1 - active! / points.length) * 100}%` }
              }
            >
              <p className="font-semibold tabular-nums">{format(shown.value)}</p>
              <p className="text-muted">{shown.title}</p>
            </div>
          ) : null}
        </div>
      </div>
      <div className="mt-2 ml-18 flex text-xs text-muted" aria-hidden>
        {points.map((p, i) => (
          <span key={p.key} className="min-w-0 flex-1 text-center">
            {i % every === 0 ? (
              <span className="inline-block -translate-x-1/2 whitespace-nowrap ml-[50%]">
                {p.label}
              </span>
            ) : null}
          </span>
        ))}
      </div>
    </figure>
  );
}
