'use client';

import { type AdminBranch, type Me, authMe, directoryListBranch } from '@elastica/api-client';
import type { Locale } from '@elastica/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { unwrap } from '@/lib/api';
import { LocaleContext } from '@/lib/i18n/admin';

export interface StaffSession {
  me: Me;
  isAdmin: boolean;
  isOwner: boolean;
  isTrainerOnly: boolean;
  branches: AdminBranch[];
  branch: AdminBranch | null;
  setBranchId: (id: string) => void;
  /** Time zone of the selected branch (studio time). */
  tz: string;
  locale: Locale;
  setLocale: (l: Locale) => void;
}

const Ctx = createContext<StaffSession | null>(null);
const BRANCH_KEY = 'elastica.admin.branch';
const LOCALE_KEY = 'elastica.admin.locale';

export const meKey = ['me'] as const;
export const branchesKey = ['admin', 'branches'] as const;

export function StaffSessionProvider({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const me = useQuery({ queryKey: meKey, queryFn: () => unwrap(authMe()), staleTime: 5 * 60_000 });
  const branches = useQuery({
    queryKey: branchesKey,
    queryFn: () => unwrap(directoryListBranch()),
    enabled: !!me.data,
    staleTime: 10 * 60_000,
  });
  const [branchId, setBranchIdState] = useState<string | null>(null);
  const [locale, setLocaleState] = useState<Locale>('ru');
  useEffect(() => {
    setBranchIdState(window.localStorage.getItem(BRANCH_KEY));
    const l = window.localStorage.getItem(LOCALE_KEY);
    if (l === 'ru' || l === 'kk') setLocaleState(l);
  }, []);

  const value = useMemo<StaffSession | null>(() => {
    if (!me.data || !branches.data) return null;
    const roles = me.data.roles;
    const isOwner = roles.includes('owner');
    const isAdmin = isOwner || roles.includes('admin');
    const active = branches.data.filter((b) => b.isActive);
    const branch = active.find((b) => b.id === branchId) ?? active[0] ?? null;
    return {
      me: me.data,
      isAdmin,
      isOwner,
      isTrainerOnly: !isAdmin && roles.includes('trainer'),
      branches: active,
      branch,
      setBranchId: (id) => {
        window.localStorage.setItem(BRANCH_KEY, id);
        setBranchIdState(id);
      },
      tz: branch?.timezone ?? 'Asia/Almaty',
      locale,
      setLocale: (l) => {
        window.localStorage.setItem(LOCALE_KEY, l);
        setLocaleState(l);
      },
    };
  }, [me.data, branches.data, branchId, locale]);

  if (!value) return <>{fallback}</>;
  return (
    <Ctx.Provider value={value}>
      <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
    </Ctx.Provider>
  );
}

export function useStaff(): StaffSession {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStaff outside StaffSessionProvider');
  return v;
}
