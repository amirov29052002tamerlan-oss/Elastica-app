'use client';

import { authLogout } from '@elastica/api-client';
import {
  ArrowLeftRight,
  Building2,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  Dumbbell,
  Home,
  LogOut,
  Menu,
  Megaphone,
  Newspaper,
  ScrollText,
  Settings,
  Tablet,
  Ticket,
  Users,
  UserCog,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { Select } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/misc';
import { configureStaffClient } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useReviewCount } from '@/lib/staff/queries';
import { StaffSessionProvider, useStaff } from '@/lib/staff/session';
import { cn } from '@/lib/utils';

configureStaffClient();

export default function StaffLayout({ children }: { children: ReactNode }) {
  useEffect(() => configureStaffClient(), []);
  return (
    <StaffSessionProvider
      fallback={
        <div className="flex min-h-dvh gap-6 p-6" aria-busy="true">
          <Skeleton className="hidden w-60 md:block" />
          <div className="flex flex-1 flex-col gap-4">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-96" />
          </div>
        </div>
      }
    >
      <Shell>{children}</Shell>
    </StaffSessionProvider>
  );
}

interface NavItem {
  href: string;
  key: string;
  icon: typeof Home;
  show: (s: ReturnType<typeof useStaff>) => boolean;
}

const NAV: NavItem[] = [
  { href: '/', key: 'nav.today', icon: Home, show: (s) => s.isAdmin },
  {
    href: '/trainer',
    key: 'nav.trainer',
    icon: Dumbbell,
    show: (s) => s.me.roles.includes('trainer'),
  },
  { href: '/schedule', key: 'nav.schedule', icon: CalendarDays, show: (s) => s.isAdmin },
  { href: '/clients', key: 'nav.clients', icon: Users, show: (s) => s.isAdmin },
  { href: '/payments', key: 'nav.payments', icon: Wallet, show: (s) => s.isAdmin },
  { href: '/reports', key: 'nav.reports', icon: ChartColumn, show: (s) => s.isOwner },
  { href: '/catalog', key: 'nav.catalog', icon: Ticket, show: (s) => s.isAdmin },
  { href: '/directory', key: 'nav.directory', icon: Building2, show: (s) => s.isAdmin },
  { href: '/campaigns', key: 'nav.campaigns', icon: Megaphone, show: (s) => s.isAdmin },
  { href: '/content', key: 'nav.content', icon: Newspaper, show: (s) => s.isAdmin },
  { href: '/kiosk-devices', key: 'nav.kiosk', icon: Tablet, show: (s) => s.isAdmin },
  { href: '/audit', key: 'nav.audit', icon: ScrollText, show: (s) => s.isAdmin },
  { href: '/altegio', key: 'nav.altegio', icon: ArrowLeftRight, show: (s) => s.isAdmin },
  { href: '/staff', key: 'nav.staff', icon: UserCog, show: (s) => s.isOwner },
  { href: '/settings', key: 'nav.settings', icon: Settings, show: (s) => s.isOwner },
];

function Shell({ children }: { children: ReactNode }) {
  const s = useStaff();
  const t = useT();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  // a trainer's home is her cabinet
  useEffect(() => {
    if (s.isTrainerOnly && !path.startsWith('/trainer') && !path.startsWith('/sessions/')) {
      window.location.replace('/trainer');
    }
  }, [s.isTrainerOnly, path]);

  const items = NAV.filter((n) => n.show(s));
  const review = useReviewCount(s.isAdmin).data?.count ?? 0;
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  const logout = async () => {
    await authLogout({ refreshToken: 'cookie' }).catch(() => undefined); // the BFF uses the cookie
    window.location.assign('/login');
  };

  const nav = (
    <nav aria-label={t('nav.label')} className="flex flex-col gap-1">
      {items.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={active(n.href) ? 'page' : undefined}
          className={cn(
            'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium',
            active(n.href)
              ? 'bg-accent text-accent-foreground'
              : 'text-foreground hover:bg-surface-muted',
          )}
        >
          <n.icon className="size-4 shrink-0" aria-hidden />
          {t(n.key)}
          {n.href === '/payments' && review > 0 ? (
            <span
              className="ml-auto rounded-full bg-warning px-2 text-xs leading-5 text-white"
              aria-label={`${t('payments.review')}: ${review}`}
            >
              {review}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-dvh">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col gap-6 border-r border-border bg-surface p-4 transition-transform md:sticky md:top-0 md:h-dvh md:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center gap-2 px-2 pt-2">
          <ClipboardList className="size-5 text-accent" aria-hidden />
          <span className="text-lg font-bold">Elastica</span>
        </div>
        {s.branches.length > 1 ? (
          <label className="flex flex-col gap-1 px-1 text-xs text-muted">
            {t('nav.branch')}
            <Select value={s.branch?.id ?? ''} onChange={(e) => s.setBranchId(e.target.value)}>
              {s.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <p className="px-2 text-sm font-medium">
            {[s.me.firstName, s.me.lastName].filter(Boolean).join(' ') || s.me.phone}
          </p>
          <div className="flex items-center gap-2 px-2">
            <Select
              aria-label={t('nav.language')}
              value={s.locale}
              onChange={(e) => s.setLocale(e.target.value as 'ru' | 'kk')}
              className="min-h-9 w-24"
            >
              <option value="ru">Рус</option>
              <option value="kk">Қаз</option>
            </Select>
            <button
              type="button"
              onClick={logout}
              className="ml-auto inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm text-muted hover:bg-surface-muted"
            >
              <LogOut className="size-4" aria-hidden />
              {t('nav.logout')}
            </button>
          </div>
        </div>
      </aside>
      {open ? (
        <button
          type="button"
          aria-label={t('nav.close')}
          className="fixed inset-0 z-30 bg-black/30 md:hidden"
          onClick={() => setOpen(false)}
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-3 md:hidden">
          <button
            type="button"
            aria-label={t('nav.open')}
            onClick={() => setOpen(true)}
            className="rounded-lg p-2 hover:bg-surface-muted"
          >
            <Menu className="size-5" />
          </button>
          <span className="font-bold">Elastica</span>
          {s.branch ? <span className="ml-auto text-sm text-muted">{s.branch.name}</span> : null}
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
