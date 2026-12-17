import { neon } from '@neondatabase/serverless';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const url = process.env.MIGRATION_DATABASE_URL
  ?? process.env.DATABASE_URL_UNPOOLED
  ?? process.env.DATABASE_URL;
if (!url) {
  console.error('Set MIGRATION_DATABASE_URL (owner/admin, preferred), DATABASE_URL_UNPOOLED or DATABASE_URL.');
  process.exit(1);
}

const sql = neon(url);
const dir = path.join(process.cwd(), 'db', 'migrations');

/** Split a migration into statements without breaking quotes, comments or $$ blocks. */
function splitStatements(text) {
  const statements = [];
  let current = '';
  let single = false;
  let double = false;
  let lineComment = false;
  let blockComment = false;
  let dollar = null;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (lineComment) {
      current += char;
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      current += char;
      if (char === '*' && next === '/') {
        current += next;
        index += 1;
        blockComment = false;
      }
      continue;
    }
    if (dollar) {
      current += char;
      if (text.startsWith(dollar, index)) {
        current += dollar.slice(1);
        index += dollar.length - 1;
        dollar = null;
      }
      continue;
    }
    if (single) {
      current += char;
      if (char === "'" && next === "'") {
        current += next;
        index += 1;
      } else if (char === "'") {
        single = false;
      }
      continue;
    }
    if (double) {
      current += char;
      if (char === '"') double = false;
      continue;
    }
    if (char === '-' && next === '-') {
      current += char + next;
      index += 1;
      lineComment = true;
      continue;
    }
    if (char === '/' && next === '*') {
      current += char + next;
      index += 1;
      blockComment = true;
      continue;
    }
    if (char === "'") {
      current += char;
      single = true;
      continue;
    }
    if (char === '"') {
      current += char;
      double = true;
      continue;
    }
    if (char === '$') {
      const match = text.slice(index).match(/^\$[A-Za-z0-9_]*\$/);
      if (match) {
        dollar = match[0];
        current += dollar;
        index += dollar.length - 1;
        continue;
      }
    }
    if (char === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }

  if (current.trim()) statements.push(current.trim());
  return statements;
}

await sql`
  create table if not exists public.schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )
`;

const files = (await readdir(dir))
  .filter((file) => file.endsWith('.sql'))
  .sort();
const applied = new Set(
  (await sql`select name from public.schema_migrations`).map((row) => row.name)
);

let count = 0;
for (const file of files) {
  if (applied.has(file)) {
    console.log(`skip   ${file}`);
    continue;
  }
  const contents = await readFile(path.join(dir, file), 'utf8');
  const statements = splitStatements(contents);
  if (!statements.length) {
    console.log(`skip   ${file} (empty)`);
    continue;
  }
  console.log(`apply  ${file} (${statements.length} statements)`);
  await sql.transaction([
    ...statements.map((statement) => sql.query(statement)),
    sql`insert into public.schema_migrations (name) values (${file})`,
  ]);
  count += 1;
}

console.log(count ? `Applied ${count} migration(s).` : 'Database is up to date.');
