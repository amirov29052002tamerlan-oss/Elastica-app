// Stage 2: full-screen kiosk with rotating HMAC QR and a feed of recent check-ins.
export default function KioskPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-surface p-8">
      <div className="flex size-72 items-center justify-center rounded-xl border-2 border-dashed border-border text-muted">
        QR
      </div>
      <p className="text-xl font-medium">Elastica</p>
    </main>
  );
}
