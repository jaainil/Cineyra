import { mkdirSync, writeFileSync } from 'node:fs';

const teamId = process.env.APPLE_TEAM_ID?.trim();
if (teamId) {
  if (!/^[A-Z0-9]{10}$/.test(teamId)) throw new Error('APPLE_TEAM_ID must be the 10-character Apple Team ID.');
  mkdirSync('public/.well-known', { recursive: true });
  const association = {
    applinks: {
      apps: [],
      details: [{
        appID: teamId + '.com.juhenza.cineyra',
        paths: ['/share/*', '/movie/*', '/tv/*', '/review/*', '/verify-email', '/reset-password'],
      }],
    },
  };
  writeFileSync('public/.well-known/apple-app-site-association', JSON.stringify(association, null, 2) + '\n');
} else {
  console.warn('APPLE_TEAM_ID not set: skipping iOS association generation.');
}
