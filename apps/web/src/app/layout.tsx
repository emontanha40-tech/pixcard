import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'PixCard — Vale-presente digital em dinheiro via Pix',
  description: 'Presenteie com dinheiro de forma personalizada, segura e instantânea via Pix.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body
        style={{
          margin: 0,
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          background: 'linear-gradient(135deg, #07131f 0%, #0d2638 55%, #091d2b 100%)',
          color: '#f8fafc',
          minHeight: '100vh',
        }}
      >
        {children}
      </body>
    </html>
  );
}
