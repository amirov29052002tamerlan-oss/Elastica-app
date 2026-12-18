'use client';

import { authRequest, authVerify } from '@elastica/api-client';
import { normalizePhone } from '@elastica/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Card } from '@/components/ui/misc';
import { configureStaffClient, errorCode } from '@/lib/api';
import { adminTranslate } from '@/lib/i18n';

const t = (key: string, p?: Record<string, string | number>) => adminTranslate('ru', key, p);

/** Staff sign-in: the same phone + one-time code as in the app; only staff get in. */
export default function LoginPage() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => configureStaffClient(), []);

  const fail = (err: unknown) => {
    const c = errorCode(err);
    setError(c === 'FORBIDDEN' ? t('login.notStaff') : t(`errors.${c}`));
  };

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    const p = normalizePhone(phone);
    if (!p) return setError(t('login.badPhone'));
    setBusy(true);
    setError(null);
    try {
      await authRequest({ phone: p });
      setPhone(p);
      setStep('code');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authVerify({ phone, code: code.trim() });
      const next = new URLSearchParams(window.location.search).get('next');
      window.location.assign(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <h1 className="mb-1 text-2xl font-bold">Elastica</h1>
        <p className="mb-6 text-sm text-muted">{t('login.subtitle')}</p>
        {step === 'phone' ? (
          <form onSubmit={sendCode} className="flex flex-col gap-4">
            <Field label={t('login.phone')} error={error ?? undefined}>
              {(id) => (
                <Input
                  id={id}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+7 707 123 45 67"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  autoFocus
                  required
                />
              )}
            </Field>
            <Button type="submit" disabled={busy}>
              {t('login.getCode')}
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="flex flex-col gap-4">
            <Field
              label={t('login.code')}
              hint={t('login.codeSent', { phone })}
              error={error ?? undefined}
            >
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  autoFocus
                  required
                />
              )}
            </Field>
            <Button type="submit" disabled={busy || code.length !== 6}>
              {t('login.signIn')}
            </Button>
            <Button variant="ghost" onClick={() => setStep('phone')}>
              {t('login.otherPhone')}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
