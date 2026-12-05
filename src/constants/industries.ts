export type Industry = {
  key: string;
  label: string;
  language: string | null;
  description: string;
};

/** Industry choices map to TMDB original-language codes. */
export const INDUSTRIES: Industry[] = [
  { key: 'bollywood', label: 'Bollywood', language: 'hi', description: 'Hindi cinema' },
  { key: 'hollywood', label: 'Hollywood', language: 'en', description: 'English-language cinema' },
  { key: 'tollywood', label: 'Tollywood', language: 'te', description: 'Telugu cinema' },
  { key: 'kollywood', label: 'Kollywood', language: 'ta', description: 'Tamil cinema' },
  { key: 'mollywood', label: 'Mollywood', language: 'ml', description: 'Malayalam cinema' },
  { key: 'sandalwood', label: 'Sandalwood', language: 'kn', description: 'Kannada cinema' },
  { key: 'bengali', label: 'Bengali', language: 'bn', description: 'Bengali cinema' },
  { key: 'marathi', label: 'Marathi', language: 'mr', description: 'Marathi cinema' },
  { key: 'punjabi', label: 'Punjabi', language: 'pa', description: 'Punjabi cinema' },
  { key: 'korean', label: 'Korean', language: 'ko', description: 'Korean cinema' },
  { key: 'japanese', label: 'Japanese', language: 'ja', description: 'Japanese cinema' },
  { key: 'world', label: 'World cinema', language: null, description: 'International discoveries' },
];

export const INDUSTRY_BY_KEY = new Map(INDUSTRIES.map((industry) => [industry.key, industry]));

export function languagesForIndustries(keys: string[]) {
  return [
    ...new Set(
      keys
        .map((key) => INDUSTRY_BY_KEY.get(key)?.language)
        .filter((language): language is string => !!language)
    ),
  ];
}

export function industryLabels(keys: string[]) {
  return keys
    .map((key) => INDUSTRY_BY_KEY.get(key)?.label)
    .filter((label): label is string => !!label);
}
