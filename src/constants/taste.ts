import type { Vibe } from '@/lib/vibes';
import type { RecommendationCompany } from '@/types/movie';

/**
 * A small, explicit bridge between the feelings a viewer chooses and the
 * genres that most often deliver them. This lets Mood Match work from
 * structured filters even before a movie has enough community vibe data.
 */
export const MOOD_GENRES: Record<Vibe, number[]> = {
  'Feel-good': [35, 10751, 16, 10402],
  Funny: [35, 16],
  Heartfelt: [18, 10749, 10751],
  Cozy: [35, 10751, 16],
  Tense: [53, 9648, 80],
  Dark: [53, 27, 80, 9648],
  Offbeat: [35, 18, 14, 878],
  'Thought-provoking': [18, 878, 9648],
  'Slow-burn': [18, 9648, 10749],
  Exciting: [28, 12, 878],
  Nostalgic: [18, 10749, 10402, 16],
  Dreamlike: [14, 878, 16],
};

export const COMPANY_GENRES: Record<RecommendationCompany, number[]> = {
  solo: [],
  partner: [10749, 18, 35],
  friends: [35, 28, 12, 27],
  family: [10751, 16, 35, 12],
};

/** Curated language list for onboarding. Codes are TMDB original_language values. */
export const LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'te', label: 'Telugu' },
  { code: 'ta', label: 'Tamil' },
  { code: 'ml', label: 'Malayalam' },
  { code: 'kn', label: 'Kannada' },
  { code: 'bn', label: 'Bengali' },
  { code: 'mr', label: 'Marathi' },
  { code: 'pa', label: 'Punjabi' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'ur', label: 'Urdu' },
  { code: 'ko', label: 'Korean' },
  { code: 'ja', label: 'Japanese' },
  { code: 'zh', label: 'Chinese' },
  { code: 'fr', label: 'French' },
  { code: 'es', label: 'Spanish' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'ru', label: 'Russian' },
  { code: 'tr', label: 'Turkish' },
  { code: 'ar', label: 'Arabic' },
  { code: 'fa', label: 'Persian' },
  { code: 'th', label: 'Thai' },
  { code: 'id', label: 'Indonesian' },
  { code: 'vi', label: 'Vietnamese' },
  { code: 'nl', label: 'Dutch' },
  { code: 'pl', label: 'Polish' },
  { code: 'sv', label: 'Swedish' },
  { code: 'uk', label: 'Ukrainian' },
];

export const LANGUAGE_LABEL = new Map(LANGUAGES.map(({ code, label }) => [code, label]));

export function languageLabel(code: string) {
  return LANGUAGE_LABEL.get(code) ?? code.toUpperCase();
}
