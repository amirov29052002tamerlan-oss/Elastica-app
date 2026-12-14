import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

async function apiHealth(): Promise<'ok' | 'down'> {
  const base =
    process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';
  try {
    const res = await fetch(`${base}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    return res.ok ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

// Stage 0 placeholder. Real screens (schedule grid, clients, catalog...) arrive in stage 4.
export default async function HomePage() {
  const health = await apiHealth();
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <h1 className="text-3xl font-bold">Elastica</h1>
      <p className="text-muted">Веб-админка студии. Каркас этапа 0.</p>
      <div className="rounded-xl border border-border bg-surface p-6">
        <p>
          API: <strong>{health === 'ok' ? 'работает' : 'недоступен'}</strong>
        </p>
      </div>
      <div className="flex gap-3">
        <a href="/kiosk">
          <Button>Киоск QR</Button>
        </a>
      </div>
    </main>
  );
}
