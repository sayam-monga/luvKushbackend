/**
 * Design tokens for workers who read little. Colour carries meaning everywhere, always paired with an icon:
 *   green  = done / OK          red    = stop / wrong
 *   teal   = pack (main work)   blue   = receive goods
 *   orange = urgent / not enough
 * Big text, big targets (gloves, one hand), strong contrast for a bright or dim warehouse.
 */
export const colors = {
  bg: '#F4F4F5', surface: '#FFFFFF',
  border: '#E4E4E7', borderStrong: '#A1A1AA', pressed: '#E4E4E7', subtle: '#F4F4F5',
  text: '#09090B', text2: '#27272A', muted: '#52525B', faint: '#A1A1AA',
  // pack (main action)
  accent: '#0F766E', accentPressed: '#115E59', accentSoft: '#CCFBF1', accentBorder: '#5EEAD4',
  // done / OK
  ok: '#15803D', okPressed: '#166534', okSoft: '#DCFCE7', okBorder: '#86EFAC',
  // receive goods
  receive: '#1D4ED8', receivePressed: '#1E40AF', receiveSoft: '#DBEAFE',
  // stop / wrong
  danger: '#DC2626', dangerPressed: '#B91C1C', dangerSoft: '#FEE2E2', dangerBorder: '#FCA5A5',
  // urgent / not enough
  urgent: '#C2410C', urgentStrong: '#EA580C', urgentSoft: '#FFEDD5', urgentBorder: '#FDBA74',
  white: '#FFFFFF', black: '#09090B',
} as const;

export const radius = 14;
export const hairline = 1;
/** Primary buttons are at least 64pt tall: gloves, one hand. */
export const BTN_H = 64;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const fonts = { regular: 'Inter_400Regular', medium: 'Inter_500Medium', semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold' } as const;
export type Weight = keyof typeof fonts;
