// Tema visual por marketplace/plataforma — usado no Studio e na apresentação
// pra ficar fácil identificar de qual canal são os dados só pela cor.
export type PlatformTheme = {
  accent: string;
  accentSoft: string;
  secondary: string;
  pillText: string;
};

type ThemeEntry = { keys: string[] } & PlatformTheme;

const THEMES: ThemeEntry[] = [
  { keys: ['mercado livre', 'mercadolivre', 'meli'], accent: '#FFE600', accentSoft: 'rgba(255,230,0,.20)', secondary: '#3483FA', pillText: '#141414' },
  { keys: ['shopee'], accent: '#EE4D2D', accentSoft: 'rgba(238,77,45,.20)', secondary: '#FF7A45', pillText: '#ffffff' },
  { keys: ['tiktok'], accent: '#25F4EE', accentSoft: 'rgba(37,244,238,.16)', secondary: '#FE2C55', pillText: '#0a0a0a' },
  { keys: ['amazon'], accent: '#FF9900', accentSoft: 'rgba(255,153,0,.18)', secondary: '#146EB4', pillText: '#141414' },
  { keys: ['shein'], accent: '#F6416C', accentSoft: 'rgba(246,65,108,.16)', secondary: '#1a1a1a', pillText: '#ffffff' },
  { keys: ['magalu', 'magazine luiza'], accent: '#0086FF', accentSoft: 'rgba(0,134,255,.18)', secondary: '#0BB6EF', pillText: '#ffffff' },
  { keys: ['americanas'], accent: '#E60014', accentSoft: 'rgba(230,0,20,.18)', secondary: '#ff4d5a', pillText: '#ffffff' },
  { keys: ['casas bahia'], accent: '#E2001A', accentSoft: 'rgba(226,0,26,.18)', secondary: '#0057B8', pillText: '#ffffff' },
  { keys: ['kwai'], accent: '#FF7A00', accentSoft: 'rgba(255,122,0,.18)', secondary: '#FFB800', pillText: '#141414' },
  { keys: ['shopify'], accent: '#95BF47', accentSoft: 'rgba(149,191,71,.18)', secondary: '#5E8E3E', pillText: '#141414' },
  { keys: ['instagram'], accent: '#C13584', accentSoft: 'rgba(193,53,132,.18)', secondary: '#5851DB', pillText: '#ffffff' },
  { keys: ['facebook', 'meta ads'], accent: '#1877F2', accentSoft: 'rgba(24,119,242,.18)', secondary: '#0866FF', pillText: '#ffffff' },
  { keys: ['google'], accent: '#4285F4', accentSoft: 'rgba(66,133,244,.18)', secondary: '#34A853', pillText: '#ffffff' },
];

const DEFAULT_THEME: PlatformTheme = { accent: '#22d3ee', accentSoft: 'rgba(34,211,238,.14)', secondary: '#8b5cf6', pillText: '#0a0a0a' };

function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function getPlatformTheme(name?: string | null): PlatformTheme {
  if (!name) return DEFAULT_THEME;
  const normalized = normalize(name);
  const found = THEMES.find((theme) => theme.keys.some((key) => normalized.includes(key)));
  return found || DEFAULT_THEME;
}

// Gradiente de fundo do palco (canvas/apresentação), sempre escuro na base
// pra manter contraste do texto branco, só com o brilho tingido na cor da marca.
export function platformStageBackground(theme: PlatformTheme) {
  return `radial-gradient(circle at 18% 16%, ${theme.accentSoft}, transparent 30%), radial-gradient(circle at 82% 20%, ${hexToRgba(theme.secondary, 0.14)}, transparent 30%), linear-gradient(145deg,#07131f,#02070d)`;
}

function hexToRgba(hex: string, alpha: number) {
  const clean = hex.replace('#', '');
  const bigint = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}
