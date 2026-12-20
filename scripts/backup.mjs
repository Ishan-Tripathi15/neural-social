// Neural Social — daily logical backup (free tier has no Supabase backups).
// Run: SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/backup.mjs
// Cron: GitHub Actions (.github/workflows/backup.yml), artifact retained 30d.
//
// What this does: exports every public table reachable via PostgREST using
// the service-role key (bypasses RLS, so private tables like messages,
// reports, verification_requests are included) to backup-output/<table>.json
// plus manifest.json (row counts + SHA-256 per file). Logs print table names
// and counts only — never row contents, never secret values.
//
// What this does NOT cover (see system design doc §12):
//   - auth.users (passwords/sessions) — not exportable via REST. On restore,
//     auth users must be recreated/re-invited; profile UUIDs then need remapping
//     unless users are recreated with the same UUIDs via the Auth Admin API.
//   - Storage objects (avatars bucket files) — only their URLs in profiles.
//   - Schema DDL itself — schema lives in supabase/*.sql in git; restore
//     replays those first, then loads these JSON rows.
import crypto from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const OUT_DIR = process.env.BACKUP_DIR || 'backup-output';
const PAGE_SIZE = 1000;

// Known tables (fallback if OpenAPI discovery fails). Discovery is preferred
// so new tables are backed up automatically without editing this file.
const KNOWN_TABLES = [
  'profiles', 'posts', 'comments', 'likes', 'reposts', 'bookmarks',
  'follows', 'polls', 'poll_votes', 'reports', 'notifications',
  'pipeline_runs', 'messages', 'community_members', 'verification_requests',
];

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_KEY env vars — aborting, no backup taken.');
  process.exit(1);
}
let base;
try {
  base = new URL(SUPABASE_URL);
  if (base.protocol !== 'https:') throw new Error('not https');
} catch {
  console.error('SUPABASE_URL is not a valid https URL — aborting.');
  process.exit(1);
}
const REST = `${base.origin}/rest/v1`;
const headers = {
  apikey: SUPABASE_SERVICE_KEY,
  Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
  Accept: 'application/json',
};

async function fetchWithRetry(url, extraHeaders = {}, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        headers: { ...headers, ...extraHeaders },
        signal: AbortSignal.timeout(30000),
      });
      if (res.status >= 500 && i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  throw lastErr || new Error('fetch failed');
}

async function discoverTables() {
  try {
    const res = await fetchWithRetry(`${REST}/`);
    if (!res.ok) throw new Error(`discovery HTTP ${res.status}`);
    const spec = await res.json();
    const names = Object.keys(spec.definitions || {})
      .filter((n) => /^[a-z_][a-z0-9_]*$/.test(n))
      .sort();
    if (names.length) return { tables: names, source: 'openapi-discovery' };
    throw new Error('discovery returned no tables');
  } catch (e) {
    console.error(`Table discovery failed (${e.message}); falling back to known list.`);
    return { tables: KNOWN_TABLES, source: 'known-list-fallback' };
  }
}

async function exportTable(table) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const res = await fetchWithRetry(
      `${REST}/${encodeURIComponent(table)}?select=*`,
      { Range: `${offset}-${offset + PAGE_SIZE - 1}`, 'Range-Unit': 'items' },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error('unexpected non-array response');
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

await mkdir(OUT_DIR, { recursive: true });
const startedAt = new Date().toISOString();
const { tables, source } = await discoverTables();
const manifest = {
  backup: 'neural-social logical backup (PostgREST export, service role)',
  started_at: startedAt,
  table_source: source,
  includes: 'all public tables incl. private (messages, reports, verification_requests)',
  excludes: ['auth.users (not REST-exportable)', 'storage objects (avatars files)', 'schema DDL (in git supabase/*.sql)'],
  tables: {},
  failures: [],
};

for (const table of tables) {
  try {
    const rows = await exportTable(table);
    const body = JSON.stringify(rows);
    await writeFile(path.join(OUT_DIR, `${table}.json`), body);
    manifest.tables[table] = {
      rows: rows.length,
      bytes: Buffer.byteLength(body),
      sha256: crypto.createHash('sha256').update(body).digest('hex'),
    };
    console.log(`${table}: ${rows.length} rows`);
  } catch (e) {
    // Record and continue so one bad table does not lose the rest;
    // exit code below still fails the run so the gap is visible.
    manifest.failures.push({ table, error: e.message });
    console.error(`${table}: FAILED (${e.message})`);
  }
}

manifest.finished_at = new Date().toISOString();
manifest.total_rows = Object.values(manifest.tables).reduce((s, t) => s + t.rows, 0);
await writeFile(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`done: ${Object.keys(manifest.tables).length}/${tables.length} tables, ${manifest.total_rows} rows -> ${OUT_DIR}/`);

if (manifest.failures.length) {
  console.error(`INCOMPLETE BACKUP: ${manifest.failures.length} table(s) failed. Artifact still uploaded for partial recovery.`);
  process.exit(1);
}
