import type { GiftCardThemeId } from '@pixcard/core/browser';

export type SectionKey = GiftCardThemeId | 'igrejas';

export interface CustomCardArtwork {
  id: string;
  section: SectionKey;
  backendThemeId: GiftCardThemeId;
  title: string;
  subtitle: string;
  badge: string;
  background: string;
  accent: string;
  defaultMessage: string;
}

export const CUSTOM_CARD_ARTWORKS: readonly CustomCardArtwork[] = [
  // === IGREJAS (Líderes e Convidados) ===
  {
    id: 'ig_escola_sabatina',
    section: 'igrejas',
    backendThemeId: 'bencao',
    title: 'Escola Sabatina',
    subtitle: 'Professores e Direção',
    badge: 'Ensino Bíblico',
    background: 'linear-gradient(135deg, #16332c 0%, #1f5447 100%)',
    accent: '#a7f3d0',
    defaultMessage: 'Obrigado pela dedicação no ensino da Palavra na Escola Sabatina.',
  },
  {
    id: 'ig_lideranca',
    section: 'igrejas',
    backendThemeId: 'bencao',
    title: 'Líder de Departamento',
    subtitle: 'Reconhecimento Ministerial',
    badge: 'Liderança',
    background: 'linear-gradient(135deg, #1b2838 0%, #2c435c 100%)',
    accent: '#bfdbfe',
    defaultMessage: 'Gratidão pela sua liderança fiel e dedicação à frente do departamento.',
  },
  {
    id: 'ig_convidado',
    section: 'igrejas',
    backendThemeId: 'bencao',
    title: 'Pregador & Convidado',
    subtitle: 'Gratidão pela Presença',
    badge: 'Convidado',
    background: 'linear-gradient(135deg, #3b1d2a 0%, #5c2b40 100%)',
    accent: '#fbcfe8',
    defaultMessage: 'Muito obrigado por abençoar nossa igreja com sua mensagem e presença.',
  },
  {
    id: 'ig_clubes_ja',
    section: 'igrejas',
    backendThemeId: 'bencao',
    title: 'Jovens & Clubes',
    subtitle: 'Desbravadores, Aventureiros e JA',
    badge: 'Nova Geração',
    background: 'linear-gradient(135deg, #1e293b 0%, #0f4c5c 100%)',
    accent: '#bae6fd',
    defaultMessage: 'Obrigado por investir sua vida formando e guiando nossa juventude.',
  },
  {
    id: 'ig_oficiais',
    section: 'igrejas',
    backendThemeId: 'bencao',
    title: 'Oficiais da Igreja',
    subtitle: 'Ancionato, Diaconato e Tesouraria',
    badge: 'Serviço Fiel',
    background: 'linear-gradient(135deg, #27272a 0%, #3f3f46 100%)',
    accent: '#e4e4e7',
    defaultMessage: 'Nosso reconhecimento pelo zelo, cuidado e serviço constante à igreja.',
  },
  {
    id: 'ig_bencao_comunidade',
    section: 'igrejas',
    backendThemeId: 'bencao',
    title: 'Bênção & Cuidado',
    subtitle: 'Ação Solidária e Carinho',
    badge: 'Comunhão',
    background: 'linear-gradient(135deg, #4a2e16 0%, #784820 100%)',
    accent: '#fde68a',
    defaultMessage: 'Que Deus abençoe ricamente sua vida e sua família.',
  },

  // === FELIZ ANIVERSÁRIO ===
  {
    id: 'aniv_classico',
    section: 'aniversario',
    backendThemeId: 'aniversario',
    title: 'Parabéns Clássico',
    subtitle: 'Celebrando seu novo ciclo',
    badge: 'Aniversário',
    background: 'linear-gradient(135deg, #0f766e 0%, #0ea5e9 100%)',
    accent: '#ccfbf1',
    defaultMessage: 'Feliz aniversário! Que seu novo ano seja repleto de saúde e conquistas.',
  },
  {
    id: 'aniv_dourado',
    section: 'aniversario',
    backendThemeId: 'aniversario',
    title: 'Noite Dourada',
    subtitle: 'Elegante e marcante',
    badge: 'Especial',
    background: 'linear-gradient(135deg, #1c1917 0%, #78511a 100%)',
    accent: '#fde68a',
    defaultMessage: 'Um presente especial para você celebrar o seu dia do seu jeito.',
  },
  {
    id: 'aniv_carinho',
    section: 'aniversario',
    backendThemeId: 'aniversario',
    title: 'Carinho & Alegria',
    subtitle: 'Para alguém muito querido',
    badge: 'Com Carinho',
    background: 'linear-gradient(135deg, #831843 0%, #be185d 100%)',
    accent: '#fbcfe8',
    defaultMessage: 'Parabéns! Aproveite esse mimo escolhido com muito carinho para você.',
  },
  {
    id: 'aniv_minimal',
    section: 'aniversario',
    backendThemeId: 'aniversario',
    title: 'Minimalista',
    subtitle: 'Direto e sofisticado',
    badge: 'Clean',
    background: 'linear-gradient(135deg, #111827 0%, #374151 100%)',
    accent: '#e5e7eb',
    defaultMessage: 'Feliz vida! Aproveite como preferir.',
  },

  // === DATAS ESPECIAIS ===
  {
    id: 'cel_casamento',
    section: 'celebracao',
    backendThemeId: 'celebracao',
    title: 'Casamento',
    subtitle: 'Felicidades aos noivos',
    badge: 'União',
    background: 'linear-gradient(135deg, #312e81 0%, #5b21b6 100%)',
    accent: '#ddd6fe',
    defaultMessage: 'Que a nova jornada de vocês seja cheia de amor, paz e prosperidade.',
  },
  {
    id: 'cel_formatura',
    section: 'celebracao',
    backendThemeId: 'celebracao',
    title: 'Formatura',
    subtitle: 'Parabéns pela conquista',
    badge: 'Conquista',
    background: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 100%)',
    accent: '#bfdbfe',
    defaultMessage: 'Parabéns pela formatura! Muito sucesso nessa nova etapa profissional.',
  },
  {
    id: 'cel_familia',
    section: 'celebracao',
    backendThemeId: 'celebracao',
    title: 'Dia das Mães / Pais',
    subtitle: 'Homenagem em família',
    badge: 'Família',
    background: 'linear-gradient(135deg, #4c1d95 0%, #9d174d 100%)',
    accent: '#f5d0fe',
    defaultMessage: 'Um pequeno gesto para retribuir tanto cuidado e amor.',
  },
  {
    id: 'cel_casa_nova',
    section: 'celebracao',
    backendThemeId: 'celebracao',
    title: 'Casa Nova',
    subtitle: 'Boas-vindas ao novo lar',
    badge: 'Novo Lar',
    background: 'linear-gradient(135deg, #134e4a 0%, #0f766e 100%)',
    accent: '#99f6e4',
    defaultMessage: 'Que o novo lar seja repleto de paz, alegria e boas memórias.',
  },

  // === GRATIDÃO ===
  {
    id: 'grat_obrigado',
    section: 'gratidao',
    backendThemeId: 'gratidao',
    title: 'Muito Obrigado',
    subtitle: 'Reconhecimento sincero',
    badge: 'Gratidão',
    background: 'linear-gradient(135deg, #065f46 0%, #10b981 100%)',
    accent: '#d1fae5',
    defaultMessage: 'Muito obrigado por todo o apoio e dedicação.',
  },
  {
    id: 'grat_diferenca',
    section: 'gratidao',
    backendThemeId: 'gratidao',
    title: 'Você Faz a Diferença',
    subtitle: 'Valorizando quem ajuda',
    badge: 'Reconhecimento',
    background: 'linear-gradient(135deg, #14532d 0%, #15803d 100%)',
    accent: '#bbf7d0',
    defaultMessage: 'Seu cuidado e comprometimento fazem toda a diferença.',
  },
  {
    id: 'grat_parceria',
    section: 'gratidao',
    backendThemeId: 'gratidao',
    title: 'Parceria & Amizade',
    subtitle: 'Um gesto prático',
    badge: 'Parceria',
    background: 'linear-gradient(135deg, #1e3a5f 0%, #0f766e 100%)',
    accent: '#ccfbf1',
    defaultMessage: 'Obrigado por caminhar junto e tornar tudo mais leve.',
  },
  {
    id: 'grat_cafe',
    section: 'gratidao',
    backendThemeId: 'gratidao',
    title: 'Por Minha Conta',
    subtitle: 'Um mimo instantâneo',
    badge: 'Mimo',
    background: 'linear-gradient(135deg, #3f2e21 0%, #6b4423 100%)',
    accent: '#fde68a',
    defaultMessage: 'Hoje o café ou almoço é por minha conta. Obrigado!',
  },

  // === PREMIAÇÃO & METAS ===
  {
    id: 'meta_destaque',
    section: 'metas',
    backendThemeId: 'metas',
    title: 'Destaque do Mês',
    subtitle: 'Excelência em resultados',
    badge: 'Destaque',
    background: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)',
    accent: '#93c5fd',
    defaultMessage: 'Parabéns pelo desempenho de destaque neste mês!',
  },
  {
    id: 'meta_batida',
    section: 'metas',
    backendThemeId: 'metas',
    title: 'Meta Batida',
    subtitle: 'Premiação imediata via Pix',
    badge: 'Resultado',
    background: 'linear-gradient(135deg, #064e3b 0%, #047857 100%)',
    accent: '#6ee7b7',
    defaultMessage: 'Meta superada com excelência! Aproveite sua premiação.',
  },
  {
    id: 'meta_lideranca',
    section: 'metas',
    backendThemeId: 'metas',
    title: 'Liderança Exemplar',
    subtitle: 'Gestão e inspiração',
    badge: 'Liderança',
    background: 'linear-gradient(135deg, #18181b 0%, #3f3f46 100%)',
    accent: '#e4e4e7',
    defaultMessage: 'Obrigado por liderar a equipe com clareza, foco e compromisso.',
  },
  {
    id: 'meta_bonus',
    section: 'metas',
    backendThemeId: 'metas',
    title: 'Bônus de Equipe',
    subtitle: 'Reconhecimento corporativo',
    badge: 'Corporativo',
    background: 'linear-gradient(135deg, #1e293b 0%, #0369a1 100%)',
    accent: '#7dd3fc',
    defaultMessage: 'Reconhecimento pelo trabalho em equipe e entrega de alto nível.',
  },

  // === CAMPANHA & BÊNÇÃO ===
  {
    id: 'bencao_fraterno',
    section: 'bencao',
    backendThemeId: 'bencao',
    title: 'Apoio Fraterno',
    subtitle: 'Ajuda direta e discreta',
    badge: 'Apoio',
    background: 'linear-gradient(135deg, #78350f 0%, #b45309 100%)',
    accent: '#fde68a',
    defaultMessage: 'Receba esse apoio com carinho e oração pela sua família.',
  },
  {
    id: 'bencao_asa',
    section: 'bencao',
    backendThemeId: 'bencao',
    title: 'Ação Solidária',
    subtitle: 'Generosidade na prática',
    badge: 'Solidário',
    background: 'linear-gradient(135deg, #164e63 0%, #0e7490 100%)',
    accent: '#a5f3fc',
    defaultMessage: 'Um gesto de solidariedade e cuidado direto para o que você precisar.',
  },
  {
    id: 'bencao_especial',
    section: 'bencao',
    backendThemeId: 'bencao',
    title: 'Bênção Especial',
    subtitle: 'Carinho e gratidão',
    badge: 'Bênção',
    background: 'linear-gradient(135deg, #1b3b2f 0%, #2d6a4f 100%)',
    accent: '#bbf7d0',
    defaultMessage: 'Que essa bênção chegue em boa hora e multiplique alegrias.',
  },
  {
    id: 'bencao_missao',
    section: 'bencao',
    backendThemeId: 'bencao',
    title: 'Apoio à Missão',
    subtitle: 'Incentivo para projetos',
    badge: 'Missão',
    background: 'linear-gradient(135deg, #312e81 0%, #1e40af 100%)',
    accent: '#c7d2fe',
    defaultMessage: 'Seguimos juntos apoiando sua missão e seu trabalho.',
  },
];

export type ChurchAudienceTab = 'escola_sabatina' | 'departamentos' | 'convidados';

export interface ChurchQuickOption {
  id: string;
  label: string;
  detail: string;
  artworkId: string;
  suggestedMessage: string;
}

export const CHURCH_AUDIENCE_OPTIONS: Record<ChurchAudienceTab, readonly ChurchQuickOption[]> = {
  escola_sabatina: [
    {
      id: 'es_adultos',
      label: 'Prof. Adultos',
      detail: 'Escola Sabatina — Classe de Adultos',
      artworkId: 'ig_escola_sabatina',
      suggestedMessage: 'Destaque Escola Sabatina (Professor de Adultos). Muito obrigado pela sua dedicação ao ensino da Bíblia!',
    },
    {
      id: 'es_jovens',
      label: 'Prof. Jovens',
      detail: 'Escola Sabatina — Classe de Jovens',
      artworkId: 'ig_escola_sabatina',
      suggestedMessage: 'Destaque Escola Sabatina (Professor de Jovens). Obrigado por inspirar nossa juventude a cada sábado!',
    },
    {
      id: 'es_adolescentes',
      label: 'Prof. Adolescentes',
      detail: 'Escola Sabatina — Adolescentes / Juvenis',
      artworkId: 'ig_escola_sabatina',
      suggestedMessage: 'Destaque Escola Sabatina (Professor de Adolescentes/Juvenis). Gratidão pelo cuidado com essa geração!',
    },
    {
      id: 'es_infantil',
      label: 'Prof. Infantil',
      detail: 'Primários, Jardim e Rol do Berço',
      artworkId: 'ig_escola_sabatina',
      suggestedMessage: 'Destaque Escola Sabatina Infantil. Muito obrigado pelo amor e dedicação ensinando nossas crianças!',
    },
    {
      id: 'es_direcao',
      label: 'Direção ES',
      detail: 'Diretor(a) e Secretaria da Escola Sabatina',
      artworkId: 'ig_escola_sabatina',
      suggestedMessage: 'Reconhecimento à Direção da Escola Sabatina pelo excelente trabalho e organização!',
    },
    {
      id: 'es_pg',
      label: 'Líder de PG',
      detail: 'Pequenos Grupos e Comunhão',
      artworkId: 'ig_lideranca',
      suggestedMessage: 'Obrigado por liderar seu Pequeno Grupo com carinho, hospitalidade e missão!',
    },
  ],
  departamentos: [
    {
      id: 'dep_mipes',
      label: 'Ministério Pessoal',
      detail: 'MIPES e Missão Global',
      artworkId: 'ig_lideranca',
      suggestedMessage: 'Reconhecimento ao líder do Ministério Pessoal pela dedicação na missão da igreja!',
    },
    {
      id: 'dep_desbravadores',
      label: 'Desbravadores',
      detail: 'Direção e Conselheiros',
      artworkId: 'ig_clubes_ja',
      suggestedMessage: 'Premiação ao Clube de Desbravadores — obrigado pelo compromisso formando líderes!',
    },
    {
      id: 'dep_aventureiros',
      label: 'Aventureiros',
      detail: 'Direção e Conselheiros',
      artworkId: 'ig_clubes_ja',
      suggestedMessage: 'Premiação ao Clube de Aventureiros — gratidão por cuidar tão bem das crianças e famílias!',
    },
    {
      id: 'dep_ja',
      label: 'Ministério Jovem',
      detail: 'Liderança JA',
      artworkId: 'ig_clubes_ja',
      suggestedMessage: 'Reconhecimento à liderança do Ministério Jovem (JA) pela energia e dedicação!',
    },
    {
      id: 'dep_mulher',
      label: 'Min. da Mulher',
      detail: 'Liderança e Equipe',
      artworkId: 'ig_lideranca',
      suggestedMessage: 'Homenagem ao Ministério da Mulher pelo cuidado, inspiração e serviço à igreja!',
    },
    {
      id: 'dep_crianca_adol',
      label: 'Criança & Adol.',
      detail: 'Ministério da Criança e Adolescente',
      artworkId: 'ig_escola_sabatina',
      suggestedMessage: 'Obrigado por dedicar seu tempo ao Ministério da Criança e do Adolescente!',
    },
    {
      id: 'dep_familia',
      label: 'Min. da Família',
      detail: 'Casais e Lar Cristão',
      artworkId: 'ig_lideranca',
      suggestedMessage: 'Gratidão ao Ministério da Família por fortalecer os lares da nossa igreja!',
    },
    {
      id: 'dep_musica',
      label: 'Música & Louvor',
      detail: 'Regentes, Músicos e Louvor',
      artworkId: 'ig_lideranca',
      suggestedMessage: 'Obrigado por conduzir nossa igreja em louvor e adoração com excelência!',
    },
    {
      id: 'dep_comunicacao',
      label: 'Comunicação',
      detail: 'Mídia, Transmissão e Sonoplastia',
      artworkId: 'ig_lideranca',
      suggestedMessage: 'Reconhecimento à equipe de Comunicação e Sonoplastia pelo serviço fiel nos bastidores!',
    },
    {
      id: 'dep_asa',
      label: 'ASA & Saúde',
      detail: 'Ação Solidária e Ministério da Saúde',
      artworkId: 'ig_bencao_comunidade',
      suggestedMessage: 'Gratidão pelo serviço de compaixão na Ação Solidária Adventista (ASA) e Saúde!',
    },
    {
      id: 'dep_mordomia',
      label: 'Mordomia',
      detail: 'Mordomia Cristã e Recepção',
      artworkId: 'ig_lideranca',
      suggestedMessage: 'Obrigado pela dedicação em Mordomia Cristã e Recepção acolhendo nossa igreja!',
    },
    {
      id: 'dep_oficiais',
      label: 'Ancionato / Diac.',
      detail: 'Anciãos, Diáconos, Diaconisas, Secretaria e Tesouraria',
      artworkId: 'ig_oficiais',
      suggestedMessage: 'Nosso profundo reconhecimento pelo serviço fiel na liderança e administração da igreja!',
    },
  ],
  convidados: [
    {
      id: 'conv_pregador',
      label: 'Pregador',
      detail: 'Orador / Pastor Convidado',
      artworkId: 'ig_convidado',
      suggestedMessage: 'Muito obrigado por abençoar nossa igreja com uma mensagem tão especial!',
    },
    {
      id: 'conv_musico',
      label: 'Cantor / Músico',
      detail: 'Participação Musical Especial',
      artworkId: 'ig_convidado',
      suggestedMessage: 'Gratidão pela linda participação musical que elevou nossa adoração hoje!',
    },
    {
      id: 'conv_palestrante',
      label: 'Palestrante',
      detail: 'Seminário, Curso ou Encontro',
      artworkId: 'ig_convidado',
      suggestedMessage: 'Obrigado por compartilhar tanto conhecimento e bênçãos em nosso encontro!',
    },
    {
      id: 'conv_especial',
      label: 'Convidado Especial',
      detail: 'Homenagem ou Visita Especial',
      artworkId: 'ig_bencao_comunidade',
      suggestedMessage: 'Foi uma grande alegria receber você em nossa igreja. Deus te abençoe!',
    },
  ],
};

export function getArtworksForSection(section: SectionKey): readonly CustomCardArtwork[] {
  return CUSTOM_CARD_ARTWORKS.filter((art) => art.section === section);
}

export function getSectionTitle(section: SectionKey): string {
  switch (section) {
    case 'igrejas':
      return 'Igrejas — Líderes e convidados';
    case 'aniversario':
      return 'Feliz Aniversário';
    case 'celebracao':
      return 'Datas Especiais';
    case 'gratidao':
      return 'Gratidão';
    case 'metas':
      return 'Premiação & Metas';
    case 'bencao':
      return 'Campanha & Bênção';
  }
}

export interface CustomColorSwatch {
  id: string;
  label: string;
  hex: string;
}

export const CUSTOM_CARD_COLORS: readonly CustomColorSwatch[] = [
  { id: 'petroleo', label: 'Petróleo', hex: '#0b2e2a' },
  { id: 'esmeralda', label: 'Esmeralda', hex: '#065f46' },
  { id: 'marinho', label: 'Marinho', hex: '#1e3a5f' },
  { id: 'grafite', label: 'Grafite', hex: '#1f242b' },
  { id: 'vinho', label: 'Vinho', hex: '#4c1d30' },
  { id: 'bronze', label: 'Bronze', hex: '#5c3a21' },
  { id: 'indigo', label: 'Índigo', hex: '#312e81' },
  { id: 'carvao', label: 'Carvão', hex: '#27272a' },
] as const;

export function encodeCustomArtworkId(colorOrPresetRef: string, title: string, badge: string): string {
  const trimmed = colorOrPresetRef.trim();
  const safeBg =
    /^#[0-9a-fA-F]{6}$/.test(trimmed) || /^@[a-z0-9_]+$/i.test(trimmed) ? trimmed : '#0b2e2a';
  const safeTitle = title.replace(/\|/g, ' ').trim().slice(0, 48) || 'Meu PixCard';
  const safeBadge = badge.replace(/\|/g, ' ').trim().slice(0, 24) || 'Personalizado';
  return `custom:${safeBg}|${safeTitle}|${safeBadge}`;
}

export function parseCustomArtworkId(artworkId: string | null | undefined): {
  background: string;
  title: string;
  badge: string;
} | null {
  if (!artworkId || !artworkId.startsWith('custom:')) return null;
  const parts = artworkId.slice('custom:'.length).split('|');
  const rawBg = parts[0]?.trim() ?? '';
  let background = '#0b2e2a';
  if (/^#[0-9a-fA-F]{6}$/.test(rawBg)) {
    background = rawBg;
  } else if (rawBg.startsWith('@')) {
    const presetId = rawBg.slice(1);
    const preset = CUSTOM_CARD_ARTWORKS.find((a) => a.id === presetId);
    if (preset) {
      background = preset.background;
    }
  }
  const title = parts[1]?.trim() || 'PixCard Personalizado';
  const badge = parts[2]?.trim() || 'Personalizado';
  return { background, title, badge };
}
