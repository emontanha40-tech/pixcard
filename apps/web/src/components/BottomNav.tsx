'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function BottomNav() {
  const pathname = usePathname() ?? '/';

  // Hide navigation bar on recipient unboxing experience for full focus
  if (pathname.startsWith('/v/')) {
    return null;
  }

  const items = [
    {
      href: '/',
      label: 'Tela inicial',
      active: pathname === '/',
      icon: (
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.8V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.8" />
          <path d="M9.5 21v-6a2.5 2.5 0 0 1 5 0v6" />
        </svg>
      ),
    },
    {
      href: '/lotes',
      label: 'Lotes',
      active: pathname.startsWith('/lotes'),
      icon: (
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8h12l1 12H5L6 8Z" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
        </svg>
      ),
    },
    {
      href: '/painel',
      label: 'Mais opções',
      active: pathname.startsWith('/painel'),
      icon: (
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
        </svg>
      ),
    },
  ];

  return (
    <div className="bottom-nav-wrap">
      <nav className="bottom-nav" aria-label="Navegação principal">
        {items.map((item) => (
          <Link key={item.href} href={item.href} className="bottom-nav-item" data-active={item.active}>
            {item.icon}
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
