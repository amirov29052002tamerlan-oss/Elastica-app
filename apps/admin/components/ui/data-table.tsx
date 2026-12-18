'use client';

import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import { type ReactNode, useMemo } from 'react';
import { cn } from '@/lib/utils';

/** A column of a staff table: a header and how to render a row. */
export interface Column<T> {
  id?: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
}

const features = tableFeatures({});

/** Table on TanStack Table v9; rows are clickable when `onRowClick` is given. */
export function DataTable<T extends object>({
  columns,
  data,
  onRowClick,
  empty,
  rowKey,
}: {
  columns: Array<Column<T>>;
  data: T[];
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  rowKey?: (row: T) => string;
}) {
  const defs = useMemo(() => {
    const helper = createColumnHelper<typeof features, T>();
    return helper.columns(
      columns.map((c, i) =>
        helper.display({
          id: c.id ?? `c${i}`,
          header: () => c.header,
          cell: (info) => c.cell(info.row.original),
        }),
      ),
    );
  }, [columns]);
  const table = useTable({
    features,
    columns: defs,
    data,
    ...(rowKey ? { getRowId: (r: T) => rowKey(r) } : {}),
  });
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border text-xs text-muted">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h, i) => (
                <th
                  key={h.id}
                  scope="col"
                  className={cn('px-4 py-3 font-medium whitespace-nowrap', columns[i]?.className)}
                >
                  {h.isPlaceholder ? null : <table.FlexRender header={h} />}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === 'Enter') onRowClick(row.original);
                    }
                  : undefined
              }
              tabIndex={onRowClick ? 0 : undefined}
              className={cn(
                'border-b border-border last:border-0',
                onRowClick &&
                  'cursor-pointer hover:bg-surface-muted focus-visible:bg-surface-muted',
              )}
            >
              {row.getAllCells().map((cell, i) => (
                <td key={cell.id} className={cn('px-4 py-3 align-middle', columns[i]?.className)}>
                  <table.FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}
          {!data.length && empty ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-muted">
                {empty}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
