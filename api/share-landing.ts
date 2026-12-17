import type { IncomingMessage, ServerResponse } from 'node:http';
import { playStoreLink, sharedLink, sharedTarget } from '../src/lib/shared-links';

type Request = IncomingMessage & { query?: Record<string, string | string[] | undefined> };
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}
export default function handler(req: Request, res: ServerResponse) {
  const params = new URL(req.url ?? '/', 'https://cineyar.altctrlai.com').searchParams;
  const target = sharedTarget(req.query?.kind ?? params.get('kind'), req.query?.id ?? params.get('id'));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60');
  if (!target) { res.statusCode = 404; res.end('Shared link not found'); return; }
  const url = sharedLink(target.kind, target.id);
  const storeId = process.env.APPLE_APP_STORE_ID ?? '';
  const iosStore = /^\d{6,15}$/.test(storeId) ? 'https://apps.apple.com/app/id' + storeId : null;
  const kindLabel = target.kind === 'movie' ? 'film' : target.kind === 'tv' ? 'series' : 'review';
  const open = 'cineyra:///s/' + target.kind + '/' + target.id;
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open this ${kindLabel} in Cineyra</title><meta property="og:title" content="Open this ${kindLabel} in Cineyra"><meta property="og:description" content="Film diary, watchlist and reviews."><meta property="og:url" content="${escapeHtml(url)}">
${iosStore ? '<meta name="apple-itunes-app" content="app-id=' + storeId + ', app-argument=' + escapeHtml(url) + '">' : ''}
<style>body{background:#08080b;color:#f5f1e9;font:16px system-ui;margin:0}main{max-width:440px;margin:10vh auto;padding:24px}h1{font:normal 38px Georgia}p{line-height:1.6;color:#c4bdaf}.brand{color:#e9b64c;letter-spacing:.15em}a{display:block;padding:14px;margin:12px 0;border-radius:12px;background:#e9b64c;color:#08080b;text-align:center;text-decoration:none;font-weight:600}.secondary{background:#212128;color:#f5f1e9}input{box-sizing:border-box;width:100%;padding:12px;background:#212128;color:#fff;border:1px solid #777;border-radius:8px}button{font:inherit;padding:10px;color:#e9b64c;background:none;border:0;text-decoration:underline}</style></head>
<body><main><div class="brand">CINEYRA</div><h1>A ${kindLabel} worth sharing.</h1><p>Open this shared destination in Cineyra, or install the app to continue.</p>
<a href="${escapeHtml(open)}">Open Cineyra</a><a class="secondary" href="${escapeHtml(playStoreLink(target))}">Get it on Google Play</a>
${iosStore ? '<a class="secondary" href="' + iosStore + '">Download on the App Store</a>' : '<p>iOS download is not yet configured.</p>'}
<p>On iPhone, after installation reopen the original message, or copy this link and use “Open a shared link” on Cineyra Home. No clipboard access occurs automatically.</p>
<input id="shared" aria-label="Shared Cineyra link" readonly value="${escapeHtml(url)}"><button id="copy" type="button">Copy link</button><p id="status" role="status"></p>
<script>document.getElementById('copy').addEventListener('click',async()=>{const input=document.getElementById('shared');try{await navigator.clipboard.writeText(input.value);document.getElementById('status').textContent='Link copied.'}catch(e){input.select();document.getElementById('status').textContent='Select and copy the link manually.'}})</script></main></body></html>`);
}
