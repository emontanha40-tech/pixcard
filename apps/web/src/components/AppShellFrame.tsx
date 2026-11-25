'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export function AppShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/';
  if (pathname.startsWith('/loja')) {
    return <div className="store-shell">{children}</div>;
  }
  return <div className="app-shell">{children}</div>;
}
