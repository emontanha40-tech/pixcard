'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function BottomNav() {
  const pathname = usePathname() ?? '/';

  if (pathname.startsWith('/v/') || pathname.startsWith('/loja')) {
    return null;
  }

  const isHome = pathname === '/';
  const isPresentes = pathname.startsWith('/lotes');
  const isGestao = pathname.startsWith('/painel');

  const items = [
    {
      href: '/',
      label: 'Início',
      active: isHome,
      icon: (
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4.5 10.6L11.2 4.9a1.25 1.25 0 0 1 1.6 0l6.7 5.7a1.25 1.25 0 0 1 .45.96V18.5a2 2 0 0 1-2 2H6.05a2 2 0 0 1-2-2v-6.94c0-.37.16-.72.45-.96Z"
            fill="currentColor"
            fillOpacity={isHome ? 0.22 : 0.1}
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M2.75 11.25L11.2 4.05a1.25 1.25 0 0 1 1.6 0l8.45 7.2"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9.5 20.5v-5.2a1.3 1.3 0 0 1 1.3-1.3h2.4a1.3 1.3 0 0 1 1.3 1.3v5.2"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
    },
    {
      href: '/lotes',
      label: 'Presentes',
      active: isPresentes,
      icon: (
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="4.25"
            y="11.25"
            width="15.5"
            height="9.25"
            rx="2.2"
            fill="currentColor"
            fillOpacity={isPresentes ? 0.22 : 0.1}
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <rect
            x="3"
            y="7.25"
            width="18"
            height="4"
            rx="1.4"
            fill="currentColor"
            fillOpacity={isPresentes ? 0.28 : 0.12}
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M12 7.25V20.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M12 7.25H8.35a2.1 2.1 0 1 1 0-4.2c2.25 0 3.65 2.4 3.65 4.2Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M12 7.25h3.65a2.1 2.1 0 1 0 0-4.2c-2.25 0-3.65 2.4-3.65 4.2Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
    },
    {
      href: '/painel',
      label: 'Gestão',
      active: isGestao,
      icon: (
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="3.25"
            y="3.75"
            width="17.5"
            height="16.5"
            rx="3.4"
            fill="currentColor"
            fillOpacity={isGestao ? 0.22 : 0.1}
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <path
            d="M7.5 15.25v-3.2M12 15.25V9.25M16.5 15.25v-4.6"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="16.5" cy="7.9" r="1.15" fill="currentColor" />
        </svg>
      ),
    },
  ];

  return (
    <div className="bottom-dock">
      <nav className="bottom-dock-inner" aria-label="Navegação principal">
        {items.map((item) => (
          <Link key={item.href} href={item.href} className="bottom-dock-item" data-active={item.active}>
            {item.icon}
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
