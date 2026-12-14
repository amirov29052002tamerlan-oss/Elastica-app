'use client';

import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { kioskFeed, kioskMe, kioskStaffScan, type KioskInfo } from '@elastica/api-client';
import {
  type KioskCheckinDto,
  type Locale,
  type QrTokenDto,
  WS_NAMESPACES,
  WS_PATH,
} from '@elastica/shared';
import { Button } from '@/components/ui/button';
import { TOAST_MS, clock, mustRepair, pushFeed, qrVisible } from '@/lib/kiosk/state';
import { API_URL, errorCode, kioskHeaders } from './api';
import type { T } from './kiosk-app';

interface Toast {
  id: number;
  text: string;
  ok: boolean;
}

/**
 * The tablet screen: a rotating QR (or the camera in client_qr mode), studio name and clock,
 * a 3-second «Анна К. — отмечена ✓» and the feed of today's check-ins.
 */
export function KioskScreen({
  t,
  locale,
  token,
  initialInfo,
  onRepair,
}: {
  t: T;
  locale: Locale;
  token: string;
  initialInfo: KioskInfo | null;
  onRepair: (reasonKey: string) => void;
}) {
  const [info, setInfo] = useState<KioskInfo | null>(initialInfo);
  const [qr, setQr] = useState<QrTokenDto | null>(null);
  const [svg, setSvg] = useState('');
  const [connected, setConnected] = useState(false);
  const [feed, setFeed] = useState<KioskCheckinDto[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const [now, setNow] = useState(() => new Date());

  const showToast = (text: string, ok: boolean) => setToast({ id: Date.now(), text, ok });

  // device info and the feed so far
  useEffect(() => {
    let cancelled = false;
    Promise.all([kioskMe(kioskHeaders(token)), kioskFeed(kioskHeaders(token))])
      .then(([me, rows]) => {
        if (cancelled) return;
        setInfo(me.data);
        setFeed(rows.data);
      })
      .catch((err: unknown) => {
        const code = errorCode(err);
        if (mustRepair(code))
          onRepair(code === 'KIOSK_REVOKED' ? 'kiosk.revoked' : `errors.${code}`);
      });
    return () => {
      cancelled = true;
    };
  }, [token, onRepair]);

  // live QR and check-ins
  useEffect(() => {
    const socket = io(`${API_URL}${WS_NAMESPACES.kiosk}`, {
      path: WS_PATH,
      transports: ['websocket'],
      auth: { kioskToken: token },
    });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      setConnected(false);
      if (mustRepair(err.message)) {
        socket.disconnect();
        onRepair(err.message === 'KIOSK_REVOKED' ? 'kiosk.revoked' : `errors.${err.message}`);
      }
    });
    socket.on('qr', (next: QrTokenDto) => setQr(next));
    socket.on('checkin', (row: KioskCheckinDto) => {
      setFeed((f) => pushFeed(f, row));
      showToast(t('kiosk.checkedIn', { name: row.displayName }), true);
    });
    socket.on('revoked', () => {
      socket.disconnect();
      onRepair('kiosk.revoked');
    });
    return () => {
      socket.disconnect();
    };
  }, [token, onRepair, t]);

  useEffect(() => {
    if (!qr) return;
    QRCode.toString(qr.token, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      .then(setSvg)
      .catch(() => setSvg(''));
  }, [qr]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(id);
  }, [toast]);

  useWakeLock();

  const tz = info?.timezone ?? 'Asia/Almaty';
  const clientMode = info?.checkinMode === 'client_qr';
  const showQr = qrVisible(qr, connected, now) && !!svg;

  return (
    <main className="relative flex min-h-dvh flex-col bg-background p-6 lg:flex-row lg:gap-8 lg:p-10">
      <section className="flex flex-1 flex-col items-center justify-center gap-6">
        <p className="text-center text-2xl font-medium">
          {t(clientMode ? 'kiosk.scanHintClient' : 'kiosk.scanHint')}
        </p>
        {clientMode ? (
          <CameraScanner
            t={t}
            onToken={async (scanned) => {
              try {
                await kioskStaffScan({ token: scanned }, kioskHeaders(token));
                // the success toast comes with the `checkin` event
              } catch (err) {
                showToast(t(`errors.${errorCode(err)}`), false);
              }
            }}
          />
        ) : (
          <div
            className="flex aspect-square w-full max-w-[min(70vh,32rem)] items-center justify-center rounded-xl bg-white p-4"
            aria-live="polite"
          >
            {showQr ? (
              <div
                className="size-full [&>svg]:size-full"
                role="img"
                aria-label="QR"
                // SVG generated locally by the qrcode library from the server token
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ) : (
              <p className="p-6 text-center text-lg text-neutral-600">
                {connected ? '' : t('kiosk.offline')}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col items-center gap-1">
          <p className="text-xl font-semibold">{info?.branchName ?? 'Elastica'}</p>
          <p className="font-mono text-5xl tabular-nums" aria-label="time">
            {clock(now, tz)}
          </p>
        </div>
      </section>

      <aside className="mt-6 flex w-full flex-col gap-3 lg:mt-0 lg:w-80">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{t('kiosk.recent')}</h2>
          <Button
            variant="ghost"
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
          >
            {t('kiosk.fullscreen')}
          </Button>
        </div>
        {feed.length === 0 ? (
          <p className="text-muted">{t('kiosk.noneYet')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {feed.map((row) => (
              <li
                key={row.checkinId}
                className="flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3"
              >
                <span className="font-medium">{row.displayName}</span>
                <span className="text-sm text-muted">
                  {locale === 'kk' ? row.classTypeNameKk : row.classTypeNameRu} ·{' '}
                  {clock(new Date(row.at), tz)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </aside>

      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-none fixed inset-x-0 top-8 mx-auto w-fit rounded-xl px-8 py-5 text-3xl font-semibold shadow-lg ${
            toast.ok ? 'bg-accent text-accent-foreground' : 'bg-danger text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </main>
  );
}

/** Keeps the tablet screen on while the kiosk is open (where the browser supports it). */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          lock = l;
        })
        .catch(() => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => {});
    };
  }, []);
}

interface Detector {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => Detector;
  }
}

/**
 * Mode client_qr: the tablet camera reads the client's personal QR. Uses the browser's
 * BarcodeDetector (Chrome on Android tablets); elsewhere it explains what to do instead.
 */
function CameraScanner({ t, onToken }: { t: T; onToken: (token: string) => Promise<void> }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
      setProblem('kiosk.cameraUnsupported');
      return;
    }
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    let stream: MediaStream | null = null;
    let stopped = false;
    let last = '';
    let busy = false;

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then(async (s) => {
        stream = s;
        if (!video.current || stopped) return;
        video.current.srcObject = s;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          if (!busy) {
            try {
              const [code] = await detector.detect(video.current);
              // the same code is not sent twice in a row
              if (code && code.rawValue !== last) {
                last = code.rawValue;
                busy = true;
                await onTokenRef.current(code.rawValue);
                busy = false;
              }
            } catch {
              busy = false;
            }
          }
          setTimeout(() => void tick(), 300);
        };
        void tick();
      })
      .catch(() => setProblem('kiosk.cameraDenied'));

    return () => {
      stopped = true;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  if (problem) {
    return (
      <p role="alert" className="max-w-md text-center text-lg text-danger">
        {t(problem)}
      </p>
    );
  }
  return (
    <video
      ref={video}
      muted
      playsInline
      className="aspect-square w-full max-w-[min(70vh,32rem)] rounded-xl bg-black object-cover"
    />
  );
}
