'use client';

import Link from 'next/link';
import { GIFT_CARD_THEMES } from '@pixcard/core/browser';

export default function CartoesTematicosPage() {
  return (
    <main>
      <h1 className="page-title">Cartões Temáticos</h1>
      <p style={{ margin: '6px 0 18px', fontSize: 14, color: '#6c827d', lineHeight: 1.45 }}>
        Escolha um tema, personalize o seu cartão e, ao clicar em continuar, escolha entre envio individual ou envio em
        lote em um único Pix.
      </p>

      <div style={{ display: 'grid', gap: 11 }}>
        <Link href="/?igrejas=1" className="action-tile" style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
            <div
              style={{
                width: 56,
                height: 38,
                borderRadius: 11,
                background: 'linear-gradient(135deg, #1b3b36 0%, #0f5c4d 100%)',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'flex-end',
                padding: '4px 7px',
                color: '#fff',
                fontSize: 9.5,
                fontWeight: 800,
              }}
            >
              PIX
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontSize: 15.5, fontWeight: 750 }}>Líderes e convidados</span>
                <span
                  style={{
                    fontSize: 8.5,
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    padding: '2px 6px',
                    borderRadius: 999,
                    background: '#e6f7f1',
                    color: '#065f46',
                  }}
                >
                  Novo
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: '#6c827d', marginTop: 2 }}>
                Homenagem e premiação para líderes, professores e convidados especiais.
              </div>
            </div>
          </div>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#0f1f1d"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ flexShrink: 0 }}
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </Link>

        {GIFT_CARD_THEMES.map((theme) => (
          <Link key={theme.id} href={`/?tema=${theme.id}&novo=1`} className="action-tile" style={{ padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
              <div
                style={{
                  width: 56,
                  height: 38,
                  borderRadius: 11,
                  background: theme.gradient,
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'flex-end',
                  padding: '4px 7px',
                  color: '#fff',
                  fontSize: 9.5,
                  fontWeight: 800,
                }}
              >
                PIX
              </div>
              <div>
                <div style={{ fontSize: 15.5, fontWeight: 750 }}>{theme.name}</div>
                <div style={{ fontSize: 12.5, color: '#6c827d', marginTop: 2 }}>{theme.tagline}</div>
              </div>
            </div>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#0f1f1d"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ flexShrink: 0 }}
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </Link>
        ))}

        <Link
          href="/?tema=aniversario&novo=1&custom=1"
          className="action-tile"
          style={{ padding: 14, borderStyle: 'dashed', borderColor: '#9fb8b0', background: '#f8fbfa' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
            <div
              style={{
                width: 56,
                height: 38,
                borderRadius: 11,
                background: 'linear-gradient(135deg, #0b2e2a 0%, #059669 100%)',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: 18,
                fontWeight: 800,
              }}
            >
              +
            </div>
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 750, color: '#0b2e2a' }}>Personalize o seu</div>
              <div style={{ fontSize: 12.5, color: '#5c726d', marginTop: 2 }}>
                Crie do zero com sua cor, título, foto ou logo e envie para 1 pessoa ou em lote.
              </div>
            </div>
          </div>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#065f46"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ flexShrink: 0 }}
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </Link>
      </div>
    </main>
  );
}
