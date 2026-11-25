import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppShellFrame } from '../components/AppShellFrame';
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
        <AppShellFrame>{children}</AppShellFrame>
        <BottomNav />
      </body>
    </html>
  );
}
