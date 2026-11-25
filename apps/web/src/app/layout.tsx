import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { BottomNav } from '../components/BottomNav';
import './globals.css';

export const metadata: Metadata = {
  title: 'PixCard — Vale-presente digital via Pix',
  description: 'Presenteie com dinheiro de forma prática, moderna e segura via Pix.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#f5f7f6',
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
