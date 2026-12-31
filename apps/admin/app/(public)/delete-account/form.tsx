'use client';

import { accountRemoveByCode, authRequest, configureApiClient } from '@elastica/api-client';
import { type Locale, normalizePhone } from '@elastica/shared';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Card } from '@/components/ui/misc';
import { errorCode } from '@/lib/api';
import { adminTranslate } from '@/lib/i18n/admin-translate';

/** Phone, code from SMS, deletion. Calls the public API directly: there is no session here. */
export function DeleteAccountForm({ locale }: { locale: Locale }) {
  const t = (key: string, p?: Record<string, string>) => adminTranslate(locale, key, p);
  const [step, setStep] = useState<'phone' | 'code' | 'done'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, next: 'code' | 'done') => {
    setBusy(true);
    setError(null);
    configureApiClient({ baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000' });
    try {
      await action();
      setStep(next);
    } catch (err) {
      const c = errorCode(err);
      setError(c === 'FORBIDDEN' ? t('site.del.staff') : t(`errors.${c}`));
    } finally {
      setBusy(false);
    }
  };
  const sendCode = (e: FormEvent) => {
    e.preventDefault();
    const p = normalizePhone(phone);
    if (!p) return setError(t('login.badPhone'));
    setPhone(p);
    void run(() => authRequest({ phone: p }), 'code');
  };
  const remove = (e: FormEvent) => {
    e.preventDefault();
    void run(() => accountRemoveByCode({ phone, code: code.trim() }), 'done');
  };

  if (step === 'done')
    return (
      <Card>
        <p role="status" className="font-medium">
          {t('site.del.done')}
        </p>
      </Card>
    );
  return (
    <Card>
      {step === 'phone' ? (
        <form onSubmit={sendCode} className="flex max-w-sm flex-col gap-4">
          <Field label={t('site.del.phone')} error={error ?? undefined}>
            {(id) => (
              <Input
                id={id}
                type="tel"
                autoComplete="tel"
                placeholder="+7 7XX XXX XX XX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" disabled={busy || !phone.trim()}>
            {t('site.del.getCode')}
          </Button>
        </form>
      ) : (
        <form onSubmit={remove} className="flex max-w-sm flex-col gap-4">
          <p role="status">{t('site.del.sent', { phone })}</p>
          <Field label={t('site.del.code')} error={error ?? undefined}>
            {(id) => (
              <Input
                id={id}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-5 accent-(--color-accent)"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            {t('site.del.confirm')}
          </label>
          <Button
            type="submit"
            variant="danger"
            disabled={busy || !agreed || code.trim().length !== 6}
          >
            {t('site.del.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}
