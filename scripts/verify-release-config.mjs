#!/usr/bin/env node
/**
 * Static release guardrails. Run in CI and before every production build.
 * This script never reads secret values from .env files.
 */
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';

const failures = [];
function check(name, condition, detail) {
  if (!condition) failures.push(detail ? `${name}: ${detail}` : name);
}

/** Hostname of a configured URL, or '' when unset or an unresolved ${VAR} placeholder. */
function hostnameOf(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  try {
    return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname;
  } catch {
    return '';
  }
}

const eas = JSON.parse(await readFile('eas.json', 'utf8'));
const preview = eas.build?.preview ?? {};
const production = eas.build?.production ?? {};
const previewEnv = preview.env ?? {};
const productionAuth = production.env?.EXPO_PUBLIC_NEON_AUTH_URL ?? '';
const previewAuth = previewEnv.EXPO_PUBLIC_NEON_AUTH_URL ?? '';

check('preview profile exists', Boolean(eas.build?.preview));
check(
  'preview must not point at the production API',
  hostnameOf(previewEnv.EXPO_PUBLIC_API_URL) !== 'cineyar.altctrlai.com',
  'use a staging origin or EAS preview environment variables'
);
check(
  'preview must not point at the production auth URL',
  !hostnameOf(previewAuth).endsWith('.ap-southeast-1.aws.neon.tech'),
  'remove the production Neon Auth URL from eas.json preview'
);
check(
  'preview must not bake production OPENROUTER_SITE_URL',
  previewEnv.OPENROUTER_SITE_URL !== 'https://cineyar.altctrlai.com'
);
check(
  'production must define the production origin',
  production.env?.EXPO_PUBLIC_APP_ORIGIN === 'https://cineyar.altctrlai.com'
);
check(
  'EAS CLI version is pinned',
  /^\d+\.\d+\.\d+$/.test(String(eas.cli?.version ?? '')),
  'set eas.cli.version to an exact version'
);

const vercel = JSON.parse(await readFile('vercel.json', 'utf8'));
const csp = (vercel.headers ?? [])
  .flatMap((entry) => entry.headers ?? [])
  .find((header) => header.key === 'Content-Security-Policy')?.value ?? '';
check('CSP is present', csp.includes("default-src 'self'"));
check(
  'CSP connect-src is not a blanket https: wildcard',
  !/connect-src[^;]*\bhttps:\s+wss:/.test(csp) && !/connect-src[^;]*\bhttps:\s*(?:;|$)/.test(csp),
  'list explicit API/auth origins in connect-src'
);

const envExample = await readFile('.env.example', 'utf8');
for (const key of [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'RATE_LIMIT_HMAC_SECRET',
  'AI_GLOBAL_DAILY_LIMIT',
  'MIGRATION_DATABASE_URL',
]) {
  check(`.env.example documents ${key}`, envExample.includes(`${key}=`));
}

for (const migration of [
  '0009_deletion_retries_and_hardening.sql',
  '0010_runtime_role.sql',
  '0011_release_reminder_notified.sql',
]) {
  try {
    await access(path.join('db', 'migrations', migration));
  } catch {
    failures.push(`missing required migration db/migrations/${migration}`);
  }
}
try {
  await access(path.join('db', 'rls.sql'));
} catch {
  failures.push('missing db/rls.sql policy suite');
}

const gitignore = await readFile('.gitignore', 'utf8');
check('.env files are ignored', gitignore.includes('.env') && gitignore.includes('!.env.example'));

if (failures.length) {
  console.error(`Release configuration check failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('Release configuration check passed.');
