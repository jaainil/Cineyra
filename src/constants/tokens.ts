import { Platform } from 'react-native';

/**
 * Cinematic dark-first design tokens for Cineyra.
 */
export const colors = {
  ink: '#0B0A08',
  inkSoft: '#12110E',
  panel: '#171512',
  panelRaised: '#201D18',
  panelInset: '#14120F',
  border: 'rgba(246,243,234,0.09)',
  borderStrong: 'rgba(246,243,234,0.17)',
  text: '#F6F1E7',
  textSecondary: '#ADA69B',
  textFaint: '#8E877B',
  gold: '#E3B341',
  goldBright: '#F2C94C',
  goldDeep: '#A87B24',
  crimson: '#D95336',
  success: '#7FB069',
  danger: '#E4573D',
  white: '#FFFFFF',
  overlay: 'rgba(11,10,8,0.72)',
  goldWash: 'rgba(233,182,76,0.04)',
  goldTint: 'rgba(233,182,76,0.10)',
  goldTintStrong: 'rgba(233,182,76,0.16)',
  goldBorder: 'rgba(233,182,76,0.28)',
  goldBorderStrong: 'rgba(233,182,76,0.55)',
  dangerTint: 'rgba(228,87,61,0.10)',
  inkGlass: 'rgba(8,8,11,0.72)',
} as const;

export const fonts = {
  display: 'InstrumentSerif_400Regular',
  displayItalic: 'InstrumentSerif_400Regular_Italic',
  body: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  extraBold: 'Manrope_800ExtraBold',
  mono: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const touchTarget = 44;

export const typeSize = {
  caption: 12,
  secondary: 13,
  body: 14,
} as const;

export const posterBase = 'https://image.tmdb.org/t/p';
const imageUrl = (path: string | null | undefined, size: string) =>
  path ? `${posterBase}/${size}${path.startsWith('/') ? path : `/${path}`}` : null;

export const posterUrl = (
  path: string | null | undefined,
  size: 'w185' | 'w342' | 'w500' | 'w780' | 'original' = 'w342'
) => imageUrl(path, size);

/** Backdrops are wider than posters, so they get their own hi-dpi sizes. */
export const backdropUrl = (
  path: string | null | undefined,
  size: 'w780' | 'w1280' | 'original' = 'w1280'
) => imageUrl(path, size);
