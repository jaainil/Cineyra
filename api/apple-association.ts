import type { IncomingMessage, ServerResponse } from 'node:http';

export default function handler(_req: IncomingMessage, res: ServerResponse) {
  const prefix = process.env.APPLE_APP_ID_PREFIX ?? '';
  if (!/^[A-Z0-9]{10}$/.test(prefix)) {
    res.statusCode = 503;
    res.setHeader('Cache-Control', 'no-store');
    res.end('Apple application identifier prefix is not configured');
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(JSON.stringify({ applinks: { apps: [], details: [{
    appID: prefix + '.com.juhenza.cineyra',
    paths: ['/s/movie/*', '/s/tv/*', '/s/review/*', '/movie/*', '/tv/*', '/review/*'],
  }] } }));
}
