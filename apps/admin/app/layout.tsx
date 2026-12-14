import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { themeCss } from '@/lib/theme-css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Elastica — админка',
  robots: { index: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <head>
        <style>{themeCss()}</style>
      </head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
