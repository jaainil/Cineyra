import { describe, expect, it } from 'vitest';

import {
  countryCodeFromLocale,
  countryFlag,
  countryLabel,
  normalizeCountryCode,
  searchCountries,
  tmdbRegion,
} from '@/constants/countries';

describe('countries', () => {
  it('normalizes common spellings and locale casing', () => {
    expect(normalizeCountryCode('in')).toBe('IN');
    expect(normalizeCountryCode(' UK ')).toBe('GB');
    expect(normalizeCountryCode('UAE')).toBe('AE');
    expect(normalizeCountryCode('not-a-country')).toBeNull();
  });

  it('reads a region from device locales', () => {
    expect(countryCodeFromLocale('en-IN')).toBe('IN');
    expect(countryCodeFromLocale('zh-Hant-TW')).toBe('TW');
    expect(countryCodeFromLocale('en')).toBeNull();
    expect(countryCodeFromLocale('es-419')).toBeNull();
  });

  it('searches names without requiring accents', () => {
    expect(searchCountries('turkiye').map(({ code }) => code)).toEqual(['TR']);
    expect(searchCountries('cote').map(({ code }) => code)).toEqual(['CI']);
    expect(searchCountries('japan').map(({ code }) => code)).toEqual(['JP']);
    expect(searchCountries('JP').map(({ code }) => code)).toEqual(['JP']);
  });

  it('maps territories onto the storefront TMDB actually serves', () => {
    expect(tmdbRegion('JE')).toBe('GB');
    expect(tmdbRegion('AX')).toBe('FI');
    expect(tmdbRegion('US')).toBe('US');
    expect(tmdbRegion(null)).toBe('IN');
  });

  it('formats labels and flags', () => {
    expect(countryLabel('US')).toBe('United States');
    expect(countryLabel('XX')).toBe('India');
    expect(countryFlag('IN')).toBe('🇮🇳');
  });
});
