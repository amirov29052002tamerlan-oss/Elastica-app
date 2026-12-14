import type { Metadata } from 'next';
import { KioskApp } from './kiosk-app';

export const metadata: Metadata = { title: 'Elastica — киоск' };

// Full-screen page for the tablet at the front desk (CLAUDE.md, «QR-отметка посещения»).
// Not behind staff sign-in: the tablet pairs with a one-time code and then uses its own token.
export default function KioskPage() {
  return <KioskApp />;
}
