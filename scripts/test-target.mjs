/** Live smoke tests create users. Require explicit confirmation of the disposable endpoints. */
export function assertTestTarget({ authUrl, apiUrl, databaseUrl }) {
  if (!authUrl || !process.env.TEST_NEON_AUTH_URL ||
    new URL(authUrl).href !== new URL(process.env.TEST_NEON_AUTH_URL).href) {
    throw new Error('Set TEST_NEON_AUTH_URL to the exact Auth URL of the disposable test branch.');
  }
  if (apiUrl && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(apiUrl).hostname)) {
    throw new Error('Run the app API locally against the disposable test branch.');
  }
  if (databaseUrl && new URL(databaseUrl).hostname !== process.env.TEST_NEON_DATABASE_HOST) {
    throw new Error('Set TEST_NEON_DATABASE_HOST to the Postgres host of the disposable test branch.');
  }
}
