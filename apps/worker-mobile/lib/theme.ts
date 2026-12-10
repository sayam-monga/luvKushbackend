/** Design tokens: zinc greys on white/#FAFAFA, one sober teal accent, amber/red only for URGENT and errors. */
export const colors = {
  bg: '#FAFAFA', surface: '#FFFFFF',
  border: '#E4E4E7', borderStrong: '#D4D4D8', pressed: '#F4F4F5', subtle: '#F4F4F5',
  text: '#18181B', text2: '#3F3F46', muted: '#52525B', faint: '#A1A1AA',
  accent: '#0F766E', accentPressed: '#115E59', accentSoft: '#F0FDFA', accentBorder: '#99F6E4',
  danger: '#B91C1C', dangerPressed: '#991B1B', dangerSoft: '#FEF2F2', dangerBorder: '#FECACA',
  urgent: '#B45309', urgentStrong: '#D97706', urgentSoft: '#FFFBEB', urgentBorder: '#FCD34D',
  white: '#FFFFFF', black: '#09090B',
} as const;

export const radius = 10;
export const hairline = 1;
/** Primary buttons are at least 56pt tall: gloves, one hand. */
export const BTN_H = 56;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const fonts = { regular: 'Inter_400Regular', medium: 'Inter_500Medium', semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold' } as const;
export type Weight = keyof typeof fonts;
