/**
 * Design tokens: the same system as the web app. Neutral zinc greys, white surfaces on
 * #FAFAFA, hairline borders, ONE accent (teal #0F766E), Inter, radius 10.
 */
export const colors = {
  bg: '#FAFAFA',
  surface: '#FFFFFF',
  border: '#E4E4E7',       // zinc-200
  borderStrong: '#D4D4D8', // zinc-300
  pressed: '#F4F4F5',      // zinc-100
  subtle: '#F4F4F5',
  text: '#18181B',         // zinc-900
  text2: '#52525B',        // zinc-600
  muted: '#71717A',        // zinc-500
  faint: '#A1A1AA',        // zinc-400
  accent: '#0F766E',
  accentPressed: '#115E59',
  accentSoft: '#F0FDFA',
  danger: '#B91C1C',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#FECACA',
  warn: '#B45309',
  warnSoft: '#FFFBEB',
  warnBorder: '#FDE68A',
  success: '#047857',
  successSoft: '#ECFDF5',
  successBorder: '#A7F3D0',
  infoSoft: '#F4F4F5',
  white: '#FFFFFF',
} as const;

export const radius = 10; // one radius everywhere; the design spec for the sticker release
export const hairline = 1;
/** Minimum touch target on iOS and Android (Apple HIG 44pt). */
export const TOUCH = 44;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
} as const;

export type Weight = keyof typeof fonts;
