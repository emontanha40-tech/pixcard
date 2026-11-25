export interface GiftCardTheme {
  id: 'aniversario' | 'celebracao' | 'gratidao' | 'metas' | 'bencao';
  name: string;
  tagline: string;
  /** Solid, matte closed color — no glossy/AI gradients */
  gradient: string;
  accentColor: string;
  badge: string;
}

export const GIFT_CARD_THEMES: readonly GiftCardTheme[] = [
  {
    id: 'aniversario',
    name: 'Feliz Aniversário',
    tagline: 'Um presente em dinheiro com carinho e simplicidade.',
    gradient: '#1f242b',
    accentColor: '#d4d4d8',
    badge: 'Aniversário',
  },
  {
    id: 'celebracao',
    name: 'Datas Especiais',
    tagline: 'Para comemorar conquistas e momentos marcantes.',
    gradient: '#1d2d3d',
    accentColor: '#cbd5e1',
    badge: 'Celebração',
  },
  {
    id: 'gratidao',
    name: 'Gratidão',
    tagline: 'Um gesto prático para reconhecer quem faz a diferença.',
    gradient: '#1b342b',
    accentColor: '#d1fae5',
    badge: 'Reconhecimento',
  },
  {
    id: 'metas',
    name: 'Premiação & Metas',
    tagline: 'Reconhecimento direto para equipes, líderes e parceiros.',
    gradient: '#27272a',
    accentColor: '#e4e4e7',
    badge: 'Premiação',
  },
  {
    id: 'bencao',
    name: 'Igreja & Liderança',
    tagline: 'Homenagem, apoio e premiação para departamentos e professores.',
    gradient: '#3b2b20',
    accentColor: '#f3e8d8',
    badge: 'Igreja IASD',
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
