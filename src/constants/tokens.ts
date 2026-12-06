import { Platform } from 'react-native';

/**
 * Cinematic dark-first design tokens for Cineyra.
 */
export const colors = {
  ink: '#08080B',
  inkSoft: '#0D0D12',
  panel: '#121217',
  panelRaised: '#1A1A22',
  panelInset: '#0F0F14',
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.16)',
  text: '#F6F3EA',
  textSecondary: '#A5A2B2',
  textFaint: '#928E9F',
  gold: '#E9B64C',
  goldBright: '#FFD87A',
  goldDeep: '#B98A2E',
  crimson: '#E4573D',
  success: '#6BE3A2',
  danger: '#FF7268',
  white: '#FFFFFF',
  overlay: 'rgba(8,8,11,0.72)',
} as const;

export const fonts = {
  display: 'InstrumentSerif_400Regular',
  displayItalic: 'InstrumentSerif_400Regular_Italic',
  body: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  extraBold: 'Manrope_800ExtraBold',
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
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

export const touchTarget = 48;

export const typeSize = {
  caption: 12,
  secondary: 14,
  body: 16,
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
