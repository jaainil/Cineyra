import { Platform } from 'react-native';

/**
 * Cinematic dark-first design tokens for Cineyra.
 */
export const colors = {
  ink: '#0C0C0D',
  inkSoft: '#131214',
  panel: '#1A191B',
  panelRaised: '#29272B',
  panelInset: '#111012',
  border: 'rgba(248,241,229,0.12)',
  borderStrong: 'rgba(248,241,229,0.22)',
  text: '#FAF3E9',
  textSecondary: '#C2B9AE',
  textFaint: '#A49B92',
  gold: '#EBC789',
  goldBright: '#F5D9A6',
  goldDeep: '#AF8D53',
  crimson: '#B6483C',
  success: '#9AC989',
  danger: '#FF907F',
  white: '#FFFFFF',
  overlay: 'rgba(12,12,13,0.76)',
  goldWash: 'rgba(235,199,137,0.05)',
  goldTint: 'rgba(235,199,137,0.11)',
  goldTintStrong: 'rgba(235,199,137,0.18)',
  goldBorder: 'rgba(235,199,137,0.30)',
  goldBorderStrong: 'rgba(235,199,137,0.56)',
  dangerTint: 'rgba(255,144,127,0.11)',
  inkGlass: 'rgba(12,12,13,0.86)',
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
