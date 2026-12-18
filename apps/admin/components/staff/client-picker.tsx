'use client';

import type { ClientRow } from '@elastica/api-client';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/field';
import { fmtPhone, fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useClients } from '@/lib/staff/queries';
import { cn } from '@/lib/utils';

/** Search a client by phone or name and pick one. */
export function ClientPicker({
  onPick,
  exclude = [],
  autoFocus,
}: {
  onPick: (c: ClientRow) => void;
  exclude?: string[];
  autoFocus?: boolean;
}) {
  const t = useT();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);
  const list = useClients({ q: debounced || undefined, page: 1, pageSize: 8 });
  const rows =
    debounced.length >= 2 ? (list.data?.items ?? []).filter((c) => !exclude.includes(c.id)) : [];
  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        placeholder={t('clients.searchPlaceholder')}
        aria-label={t('clients.search')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus={autoFocus}
      />
      {debounced.length >= 2 ? (
        <ul
          className="flex max-h-72 flex-col overflow-y-auto rounded-xl border border-border"
          role="listbox"
        >
          {rows.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => onPick(c)}
                className={cn(
                  'flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-surface-muted',
                )}
              >
                <span className="font-medium">{fullName(c)}</span>
                <span className="text-muted">{fmtPhone(c.phone)}</span>
              </button>
            </li>
          ))}
          {!rows.length && !list.isFetching ? (
            <li className="px-3 py-3 text-sm text-muted">{t('clients.notFound')}</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
