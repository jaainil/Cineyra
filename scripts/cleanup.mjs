import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not configured. Run with --env-file=.env.local.');
  process.exit(1);
}

const sql = neon(url);
await sql`select public.cleanup_operational_data()`;
// Impressions are diagnostics, not user content. Keep a bounded window.
await sql`delete from public.recommendation_impressions where shown_at < now() - interval '180 days'`;
console.log('Operational data cleanup complete.');
