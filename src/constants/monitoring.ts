/**
 * Public Bugsink DSN. A DSN is not a secret: it only identifies the ingestion
 * project. Override it with EXPO_PUBLIC_SENTRY_DSN for other environments.
 */
export const ERROR_DSN =
  process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() ||
  'https://7ab1b5d96aa34d56a017707e69fd5552@bugsink.altctrlai.com/1';
