import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

export type SqlRow = Record<string, any>;
export type Sql = NeonQueryFunction<false, false>;

let client: Sql | null = null;

export function getSql(): Sql {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not configured');
    client = neon(url);
  }
  return client;
}
