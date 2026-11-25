export interface GiftCardTheme {
  id: 'aniversario' | 'celebracao' | 'gratidao' | 'metas' | 'bencao';
  name: string;
  tagline: string;
  gradient: string;
  accentColor: string;
  badge: string;
}

export const GIFT_CARD_THEMES: readonly GiftCardTheme[] = [
  {
    id: 'aniversario',
    name: 'Feliz Aniversário',
    tagline: 'Um presente em dinheiro com carinho e celebração.',
    gradient: 'linear-gradient(135deg, #0f766e 0%, #0ea5e9 100%)',
    accentColor: '#5eead4',
    badge: 'Aniversário',
  },
  {
    id: 'celebracao',
    name: 'Datas Especiais',
    tagline: 'Para comemorar conquistas e momentos inesquecíveis.',
    gradient: 'linear-gradient(135deg, #4338ca 0%, #7c3aed 100%)',
    accentColor: '#c4b5fd',
    badge: 'Celebração',
  },
  {
    id: 'gratidao',
    name: 'Gratidão',
    tagline: 'Um gesto prático para agradecer quem faz a diferença.',
    gradient: 'linear-gradient(135deg, #065f46 0%, #10b981 100%)',
    accentColor: '#6ee7b7',
    badge: 'Obrigado',
  },
  {
    id: 'metas',
    name: 'Premiação & Metas',
    tagline: 'Reconhecimento imediato para equipes e parceiros.',
    gradient: 'linear-gradient(135deg, #1e293b 0%, #0f172a 55%, #0284c7 100%)',
    accentColor: '#38bdf8',
    badge: 'Corporativo',
  },
  {
    id: 'bencao',
    name: 'Campanha & Bênção',
    tagline: 'Apoio, cuidado e generosidade direto via Pix.',
    gradient: 'linear-gradient(135deg, #92400e 0%, #d97706 100%)',
    accentColor: '#fde68a',
    badge: 'Comunidade',
  },
] as const;

export type GiftCardThemeId = GiftCardTheme['id'];

const THEME_ID_SET = new Set<string>(GIFT_CARD_THEMES.map((t) => t.id));

export class InvalidThemeError extends Error {
  constructor(themeId: string) {
    super(`Invalid gift card themeId: "${themeId}"`);
    this.name = 'InvalidThemeError';
  }
}

export function isValidThemeId(themeId: string): themeId is GiftCardThemeId {
  return THEME_ID_SET.has(themeId);
}

export function assertThemeId(themeId: string): GiftCardThemeId {
  if (!isValidThemeId(themeId)) {
    throw new InvalidThemeError(themeId);
  }
  return themeId;
}
