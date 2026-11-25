import type { Metadata } from 'next';
import Link from 'next/link';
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
        <header
          style={{
            borderBottom: '1px solid rgba(148, 163, 184, 0.16)',
            background: 'rgba(7, 19, 31, 0.72)',
            backdropFilter: 'blur(10px)',
          }}
        >
          <nav
            style={{
              maxWidth: 1040,
              margin: '0 auto',
              padding: '14px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 14,
            }}
          >
            <Link href="/" style={{ color: '#6ee7b7', fontWeight: 800, fontSize: 19, textDecoration: 'none' }}>
              PixCard
            </Link>
            <div style={{ display: 'flex', gap: 18, fontSize: 14, fontWeight: 600 }}>
              <Link href="/" style={{ color: '#e2e8f0', textDecoration: 'none' }}>
                Comprar Presente
              </Link>
              <Link href="/lotes" style={{ color: '#e2e8f0', textDecoration: 'none' }}>
                Empresas &amp; Igrejas (CSV)
              </Link>
              <Link href="/painel" style={{ color: '#e2e8f0', textDecoration: 'none' }}>
                Painel &amp; Ledger
              </Link>
            </div>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
