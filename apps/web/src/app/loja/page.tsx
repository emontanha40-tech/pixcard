import Link from 'next/link';
import { GIFT_CARD_THEMES, GIFT_NET_PRESETS_CENTS } from '@pixcard/core/browser';

export const metadata = {
  title: 'PixCard Loja — Presentes Digitais via Pix | Connect',
  description:
    'Envie presentes em dinheiro via Pix com cartão personalizado, agendamento automático pelo WhatsApp e segurança bancária DICT.',
};

export default function PixCardStorefrontPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#f5f7f6', color: '#0f1f1d' }}>
      {/* Top Storefront Navbar */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          background: 'rgba(245, 247, 246, 0.88)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          borderBottom: '1px solid #e1e9e6',
        }}
      >
        <div
          style={{
            maxWidth: 1120,
            margin: '0 auto',
            padding: '14px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <Link href="/loja" className="brand-lockup" style={{ textDecoration: 'none' }}>
            <span className="brand-mark">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <path d="M12 2 22 12 12 22 2 12 12 2Z" />
              </svg>
            </span>
            <div>
              <div className="brand-name">PixCard</div>
              <div className="brand-tag">Loja de Presentes Digitais • Connect</div>
            </div>
          </Link>

          <nav style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <a
              href="#vitrine"
              className="store-nav-link"
              style={{ fontSize: 13.5, fontWeight: 650, color: '#334d48', textDecoration: 'none', padding: '8px 10px' }}
            >
              Cartões
            </a>
            <a
              href="#empresas"
              className="store-nav-link"
              style={{ fontSize: 13.5, fontWeight: 650, color: '#334d48', textDecoration: 'none', padding: '8px 10px' }}
            >
              Empresas &amp; Igrejas
            </a>
            <a
              href="#seguranca"
              className="store-nav-link"
              style={{ fontSize: 13.5, fontWeight: 650, color: '#334d48', textDecoration: 'none', padding: '8px 10px' }}
            >
              Segurança
            </a>
            <Link
              href="/"
              style={{
                padding: '9px 15px',
                borderRadius: 999,
                background: 'linear-gradient(135deg, #0b2e2a 0%, #059669 100%)',
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 750,
                textDecoration: 'none',
                boxShadow: '0 6px 16px rgba(5, 150, 105, 0.24)',
                whiteSpace: 'nowrap',
              }}
            >
              Abrir App →
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section style={{ maxWidth: 1120, margin: '0 auto', padding: '36px 20px 28px' }}>
        <div className="store-hero-grid">
          <div style={{ display: 'grid', gap: 16, alignContent: 'center' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                width: 'fit-content',
                padding: '5px 12px',
                borderRadius: 999,
                background: '#e6f7f1',
                color: '#065f46',
                fontSize: 12,
                fontWeight: 750,
              }}
            >
              ✦ Presenteie com liberdade total via Pix
            </span>
            <h1
              style={{
                margin: 0,
                fontSize: 'clamp(30px, 4.5vw, 46px)',
                fontWeight: 850,
                lineHeight: 1.08,
                letterSpacing: '-0.03em',
                color: '#0b2e2a',
              }}
            >
              Transforme um Pix em uma experiência inesquecível de presente.
            </h1>
            <p style={{ margin: 0, fontSize: 16, color: '#425955', lineHeight: 1.55, maxWidth: 540 }}>
              Personalize o cartão ao vivo com cor, nome, foto ou logo, valide o titular direto pela chave Pix e entregue
              na hora ou agendado pelo WhatsApp. Quem recebe usa o dinheiro como quiser.
            </p>

            {/* Quick amount chips */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
              {GIFT_NET_PRESETS_CENTS.map((preset) => (
                <Link
                  key={preset}
                  href={`/?tema=aniversario&novo=1`}
                  style={{
                    padding: '9px 14px',
                    borderRadius: 999,
                    background: '#ffffff',
                    border: '1px solid #d5e2dd',
                    color: '#0b2e2a',
                    fontSize: 13.5,
                    fontWeight: 750,
                    textDecoration: 'none',
                  }}
                >
                  R$ {preset / 100}
                </Link>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 6 }}>
              <Link
                href="/?tema=aniversario&novo=1"
                style={{
                  padding: '14px 24px',
                  borderRadius: 15,
                  background: 'linear-gradient(135deg, #0b2e2a 0%, #059669 100%)',
                  color: '#ffffff',
                  fontSize: 15.5,
                  fontWeight: 800,
                  textDecoration: 'none',
                  boxShadow: '0 10px 24px rgba(5, 150, 105, 0.28)',
                }}
              >
                Criar meu PixCard agora →
              </Link>
              <Link
                href="/lotes"
                style={{
                  padding: '14px 20px',
                  borderRadius: 15,
                  background: '#ffffff',
                  border: '1.5px solid #cdd9d4',
                  color: '#0b2e2a',
                  fontSize: 15,
                  fontWeight: 750,
                  textDecoration: 'none',
                }}
              >
                Ver catálogo completo
              </Link>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12.5, color: '#5b746f', fontWeight: 600 }}>
              <span>✓ Tarifa transparente de R$ 9,90 por fora</span>
              <span>✓ 100% líquido para quem recebe</span>
              <span>✓ Estorno automático em 30 dias</span>
            </div>
          </div>

          <div
            style={{
              borderRadius: 28,
              overflow: 'hidden',
              background: '#092522',
              boxShadow: '0 22px 48px rgba(11, 46, 42, 0.22)',
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          >
            <img
              src="/pixcard-hero.jpg?v=4"
              alt="Cartão 3D PixCard — Tainá Montanha — Você recebeu R$ 200,00"
              style={{ display: 'block', width: '100%', height: 'auto' }}
            />
          </div>
        </div>
      </section>

      {/* Storefront Catalog */}
      <section id="vitrine" style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 20px 36px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#059669', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              Vitrine de Cartões
            </div>
            <h2 style={{ margin: '4px 0 0', fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em' }}>
              Escolha a ocasião e personalize ao vivo
            </h2>
          </div>
          <Link href="/?tema=aniversario&novo=1&custom=1" style={{ fontSize: 14, fontWeight: 750, color: '#059669', textDecoration: 'none' }}>
            + Criar com minha cor e foto →
          </Link>
        </div>

        <div className="store-cards-grid">
          {GIFT_CARD_THEMES.map((theme) => (
            <Link
              key={theme.id}
              href={`/?tema=${theme.id}&novo=1`}
              style={{
                padding: 20,
                borderRadius: 22,
                background: theme.gradient,
                color: '#ffffff',
                textDecoration: 'none',
                minHeight: 148,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 10px 24px rgba(11, 46, 42, 0.14)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.92 }}>{theme.badge}</span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: '3px 9px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.2)',
                  }}
                >
                  Personalizável
                </span>
              </div>
              <div>
                <div style={{ fontSize: 19, fontWeight: 800 }}>{theme.name}</div>
                <div style={{ fontSize: 13, opacity: 0.9, marginTop: 4 }}>{theme.tagline}</div>
                <div style={{ fontSize: 13, fontWeight: 750, marginTop: 10 }}>Personalizar e enviar →</div>
              </div>
            </Link>
          ))}

          <Link
            href="/?igrejas=1"
            style={{
              padding: 20,
              borderRadius: 22,
              background: 'linear-gradient(135deg, #1b3b36 0%, #0f5c4d 100%)',
              color: '#ffffff',
              textDecoration: 'none',
              minHeight: 148,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              boxShadow: '0 10px 24px rgba(11, 46, 42, 0.16)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.92 }}>Igrejas &amp; Ministérios</span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: '#ffffff',
                  color: '#0b2e2a',
                  textTransform: 'uppercase',
                }}
              >
                Novo
              </span>
            </div>
            <div>
              <div style={{ fontSize: 19, fontWeight: 800 }}>Líderes e convidados</div>
              <div style={{ fontSize: 13, opacity: 0.9, marginTop: 4 }}>
                Escola Sabatina, departamentos, pregadores e homenagens especiais.
              </div>
              <div style={{ fontSize: 13, fontWeight: 750, marginTop: 10 }}>Personalizar e enviar →</div>
            </div>
          </Link>
        </div>
      </section>

      {/* Business, Stores & Churches Section */}
      <section id="empresas" style={{ maxWidth: 1120, margin: '0 auto', padding: '12px 20px 36px' }}>
        <div
          style={{
            borderRadius: 28,
            padding: '28px 24px',
            background: 'linear-gradient(135deg, #0b2e2a 0%, #0f4c43 60%, #065f46 100%)',
            color: '#ffffff',
            display: 'grid',
            gap: 20,
            boxShadow: '0 18px 40px rgba(11, 46, 42, 0.2)',
          }}
        >
          <div style={{ display: 'grid', gap: 8, maxWidth: 680 }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: '#6ee7b7', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              PixCard Business • Empresas, Lojas &amp; Igrejas
            </span>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em' }}>
              Envie dezenas ou centenas de presentes em um único Pix consolidado
            </h2>
            <p style={{ margin: 0, fontSize: 14.5, color: 'rgba(255,255,255,0.84)', lineHeight: 1.55 }}>
              Ideal para premiação de metas, campanhas de loja, reconhecimento de equipes e homenagens institucionais —
              com sua logo no cartão, validação por chave Pix e Nota Fiscal (NFS-e) automática apenas sobre a taxa.
            </p>
          </div>

          <div className="store-three-grid">
            <div style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 18, padding: 16 }}>
              <strong style={{ fontSize: 15 }}>Lote em 1 único Pix</strong>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.8)', lineHeight: 1.45 }}>
                Personalize o cartão uma vez, escolha Envio em Lote, cadastre ou importe CSV e pague tudo em uma única cobrança.
              </p>
            </div>
            <div style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 18, padding: 16 }}>
              <strong style={{ fontSize: 15 }}>NFS-e automática</strong>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.8)', lineHeight: 1.45 }}>
                O valor do presente vai 100% líquido ao destinatário e a nota fiscal é emitida exclusivamente sobre a tarifa.
              </p>
            </div>
            <div style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 18, padding: 16 }}>
              <strong style={{ fontSize: 15 }}>Central de Operações</strong>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.8)', lineHeight: 1.45 }}>
                Acompanhe custódia segregada, conciliação contábil, trilha de auditoria e simulador de margem no painel.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <Link
              href="/?tema=metas&novo=1"
              style={{
                padding: '12px 20px',
                borderRadius: 14,
                background: '#ffffff',
                color: '#0b2e2a',
                fontSize: 14.5,
                fontWeight: 800,
                textDecoration: 'none',
              }}
            >
              Enviar lote corporativo →
            </Link>
            <Link
              href="/painel"
              style={{
                padding: '12px 20px',
                borderRadius: 14,
                background: 'rgba(255,255,255,0.12)',
                border: '1px solid rgba(255,255,255,0.28)',
                color: '#ffffff',
                fontSize: 14.5,
                fontWeight: 750,
                textDecoration: 'none',
              }}
            >
              Acessar Central PixCard Business
            </Link>
          </div>
        </div>
      </section>

      {/* Bank-grade Security & LGPD */}
      <section id="seguranca" style={{ maxWidth: 1120, margin: '0 auto', padding: '12px 20px 48px' }}>
        <h2 style={{ margin: '0 0 16px', fontSize: 24, fontWeight: 800, letterSpacing: '-0.02em' }}>
          Segurança financeira de ponta a ponta
        </h2>
        <div className="store-four-grid">
          {[
            {
              num: '01',
              title: 'Validação DICT pela chave Pix',
              desc: 'Identifica nome, banco e trava o CPF do titular antes do pagamento — com CPF mascarado na tela (LGPD).',
            },
            {
              num: '02',
              title: 'Custódia segregada',
              desc: 'O valor do presente fica contabilizado em conta separada da receita operacional da Connect.',
            },
            {
              num: '03',
              title: 'Resgate blindado no CPF',
              desc: 'Código de 6 dígitos no WhatsApp + conferência obrigatória de titularidade do CPF na liquidação.',
            },
            {
              num: '04',
              title: 'Garantia de 30 dias',
              desc: 'Se o presente não for resgatado em até 30 dias, o valor integral volta automaticamente via Pix.',
            },
          ].map((item) => (
            <div
              key={item.num}
              style={{
                background: '#ffffff',
                border: '1px solid #e1e9e6',
                borderRadius: 20,
                padding: 18,
                display: 'grid',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 800, color: '#059669' }}>{item.num}</span>
              <strong style={{ fontSize: 15 }}>{item.title}</strong>
              <p style={{ margin: 0, fontSize: 13, color: '#5b746f', lineHeight: 1.5 }}>{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer style={{ borderTop: '1px solid #e1e9e6', background: '#ffffff', padding: '24px 20px' }}>
        <div
          style={{
            maxWidth: 1120,
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            fontSize: 13,
            color: '#5b746f',
          }}
        >
          <div>
            <strong style={{ color: '#0b2e2a' }}>PixCard</strong> • Connect Soluções Tecnológicas — Presentes digitais via Pix
          </div>
          <div style={{ display: 'flex', gap: 16 }}>
            <Link href="/" style={{ color: '#065f46', fontWeight: 700, textDecoration: 'none' }}>
              App PixCard
            </Link>
            <Link href="/lotes" style={{ color: '#065f46', fontWeight: 700, textDecoration: 'none' }}>
              Cartões Temáticos
            </Link>
            <Link href="/painel" style={{ color: '#065f46', fontWeight: 700, textDecoration: 'none' }}>
              Gestão Business
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
