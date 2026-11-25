import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { BottomNav } from '../components/BottomNav';
import './globals.css';

export const metadata: Metadata = {
  title: 'PixCard — Vale-presente e Premiações via Pix',
  description: 'Presentes digitais e premiações via Pix com segurança, sobriedade e praticidade.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#f4f4f5',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <div className="app-shell">{children}</div>
        <BottomNav />
      </body>
    </html>
  );
}
