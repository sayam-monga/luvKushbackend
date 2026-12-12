/**
 * Design tokens. Neutral zinc greys with clear meaning colours: teal for the main action, green for
 * money in / done, red for overdue / errors, amber for warnings, blue for stock and the warehouse.
 * Bigger type and touch targets than a desktop UI: this app is used one-handed between customers.
 */
export const colors = {
  bg: '#F4F4F5',
  surface: '#FFFFFF',
  border: '#E4E4E7',       // zinc-200
  borderStrong: '#D4D4D8', // zinc-300
  pressed: '#F4F4F5',      // zinc-100
  subtle: '#F4F4F5',
  text: '#18181B',         // zinc-900
  text2: '#3F3F46',        // zinc-700
  muted: '#52525B',        // zinc-600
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
  info: '#1D4ED8',
  infoBg: '#DBEAFE',
  accentBorder: '#99F6E4',
  white: '#FFFFFF',
} as const;

export const radius = 12; // one radius everywhere
export const hairline = 1;
/** Minimum touch target. Above the 44pt platform minimum: used one-handed, often in a hurry. */
export const TOUCH = 48;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
} as const;

export type Weight = keyof typeof fonts;
