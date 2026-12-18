'use client';

import { useCallback, useEffect, useState } from 'react';
import { kioskPair, type KioskInfo } from '@elastica/api-client';
import type { Locale } from '@elastica/shared';
import { Button } from '@/components/ui/button';
import { translate } from '@/lib/i18n/translate';
import { KIOSK_TOKEN_KEY, normalizeCode } from '@/lib/kiosk/state';
import { ensureApiClient, errorCode } from './api';
import { KioskScreen } from './kiosk-screen';

export type T = (key: string, params?: Record<string, string | number>) => string;

/** Pairing on first start, then the QR screen. Language: ?lang=kk, Russian by default. */
export function KioskApp() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [paired, setPaired] = useState<KioskInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [locale, setLocale] = useState<Locale>('ru');

  useEffect(() => {
    ensureApiClient();
    setLocale(new URLSearchParams(window.location.search).get('lang') === 'kk' ? 'kk' : 'ru');
    setToken(window.localStorage.getItem(KIOSK_TOKEN_KEY));
  }, []);

  const t: T = useCallback((key, params) => translate(locale, key, params), [locale]);

  const forget = useCallback((reason: string) => {
    window.localStorage.removeItem(KIOSK_TOKEN_KEY);
    setPaired(null);
    setToken(null);
    setNotice(reason);
  }, []);

  if (token === undefined) {
    return <main className="min-h-dvh bg-background" aria-busy="true" />;
  }
  if (!token) {
    return (
      <PairScreen
        t={t}
        notice={notice}
        onPaired={(deviceToken, info) => {
          window.localStorage.setItem(KIOSK_TOKEN_KEY, deviceToken);
          setNotice(null);
          setPaired(info);
          setToken(deviceToken);
        }}
      />
    );
  }
  return <KioskScreen t={t} locale={locale} token={token} initialInfo={paired} onRepair={forget} />;
}

function PairScreen({
  t,
  notice,
  onPaired,
}: {
  t: T;
  notice: string | null;
  onPaired: (token: string, info: KioskInfo) => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const res = await kioskPair({ code });
      onPaired(res.data.deviceToken, res.data.kiosk);
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-8">
      <form
        onSubmit={submit}
        className="flex w-full max-w-md flex-col gap-5 rounded-xl border border-border bg-surface p-8"
      >
        <h1 className="text-2xl font-semibold">{t('kiosk.pairTitle')}</h1>
        {notice && (
          <p role="status" className="rounded-lg bg-surface-muted p-3 text-sm">
            {t(notice)}
          </p>
        )}
        <label className="flex flex-col gap-2">
          <span className="text-muted">{t('kiosk.pairHint')}</span>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={code}
            onChange={(e) => setCode(normalizeCode(e.target.value))}
            className="min-h-14 rounded-xl border border-border bg-background px-4 text-center font-mono text-3xl tracking-[0.5em]"
            aria-invalid={!!error}
          />
        </label>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || code.length !== 6}>
          {t('kiosk.pairButton')}
        </Button>
      </form>
    </main>
  );
}
