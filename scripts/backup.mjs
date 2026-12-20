// Neural Social — daily logical backup (free tier has no Supabase backups).
// Run: SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/backup.mjs
// Cron: GitHub Actions (.github/workflows/backup.yml), artifact retained 30d.
//
// What this does: exports every public table reachable via PostgREST using
// the service-role/secret key (bypasses RLS, so private tables like
// messages, reports, verification_requests are included) to
// backup-output/<table>.json plus manifest.json (row counts + SHA-256 per
// file). Logs print table names, counts and the key TYPE only — never row
// contents, never secret values.
//
// Key handling (Supabase API keys, 2026): there are two key generations.
//   - New: sb_secret_... (service_role, bypasses RLS) and
//     sb_publishable_... (anon, RLS applies). These are NOT JWTs and must
//     be sent on the `apikey` header ONLY — sending one as
//     `Authorization: Bearer` makes the platform try to parse it as a JWT
//     and reject the request.
//   - Legacy: long eyJ... JWTs; the role is in the payload (`role` claim:
//     service_role bypasses RLS, anon does not). Legacy keys go on BOTH
//     `apikey` and `Authorization: Bearer`.
// If SUPABASE_SERVICE_KEY turns out to be a publishable/anon key, this
// script fails fast with instructions instead of silently producing a
// partial backup (public tables only, private tables 403).
// Note: bypassing RLS does not bypass table GRANTs. If a table was created
// without a SELECT grant for service_role, export gets HTTP 403 / Postgres
// 42501 even with the right key — fix is supabase/backup_service_role_grants.sql.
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
import { pathToFileURL } from 'node:url';

const PAGE_SIZE = 1000;

// Known tables (fallback if OpenAPI discovery fails). Discovery is preferred
// so new tables are backed up automatically without editing this file.
const KNOWN_TABLES = [
  'profiles', 'posts', 'comments', 'likes', 'reposts', 'bookmarks',
  'follows', 'polls', 'poll_votes', 'reports', 'notifications',
  'pipeline_runs', 'messages', 'community_members', 'verification_requests',
];

// Classify a Supabase API key by format only. Never returns the key itself.
export function classifySupabaseKey(key) {
  const k = String(key || '').trim();
  if (k.startsWith('sb_secret_')) {
    return { type: 'secret (sb_secret_)', role: 'service_role', bypassesRls: true, isJwt: false };
  }
  if (k.startsWith('sb_publishable_')) {
    return { type: 'publishable (sb_publishable_)', role: 'anon', bypassesRls: false, isJwt: false };
  }
  const parts = k.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      const role = typeof payload.role === 'string' ? payload.role : null;
      if (role === 'service_role') {
        return { type: 'legacy service_role JWT', role, bypassesRls: true, isJwt: true };
      }
      if (role === 'anon') {
        return { type: 'legacy anon JWT', role, bypassesRls: false, isJwt: true };
      }
      return { type: `legacy JWT (role: ${role || 'unknown'})`, role, bypassesRls: false, isJwt: true };
    } catch {
      return { type: 'unparseable JWT-like value', role: null, bypassesRls: false, isJwt: true };
    }
  }
  return { type: 'unknown format', role: null, bypassesRls: false, isJwt: false };
}

// Correct headers per key generation (see header comment). New sb_* keys:
// apikey only. Legacy JWTs: apikey + Authorization Bearer.
export function buildHeaders(key) {
  const info = classifySupabaseKey(key);
  const headers = { apikey: key, Accept: 'application/json' };
  if (info.isJwt) headers.Authorization = `Bearer ${key}`;
  return headers;
}

// Turn a PostgREST error response into a safe, actionable message.
// PostgREST error bodies carry code/message/hint only — no row data.
export function describeHttpFailure(status, bodyText, keyInfo) {
  let code = null;
  let message = '';
  try {
    const body = JSON.parse(bodyText);
    code = body.code || null;
    message = body.message || '';
  } catch {
    message = String(bodyText || '').slice(0, 200);
  }
  const base = `HTTP ${status}${code ? ` (Postgres ${code})` : ''}${message ? `: ${message}` : ''}`;
  if (!keyInfo.bypassesRls) {
    return `${base} — SUPABASE_SERVICE_KEY is a ${keyInfo.type}, so RLS/grants apply and private tables are unreadable. Replace the GitHub secret with the secret (sb_secret_) or legacy service_role key from Supabase Dashboard -> Settings -> API Keys.`;
  }
  if (status === 403 || code === '42501') {
    return `${base} — key bypasses RLS, so this is a missing table GRANT for service_role (grants are checked before RLS). Run supabase/backup_service_role_grants.sql in the Supabase SQL Editor, then re-run the backup.`;
  }
  if (status === 401) {
    return `${base} — key rejected. Check the SUPABASE_SERVICE_KEY secret value is the current secret/service_role key for this project (Settings -> API Keys) and was pasted without spaces or quotes.`;
  }
  return base;
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  const OUT_DIR = process.env.BACKUP_DIR || 'backup-output';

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

  const keyInfo = classifySupabaseKey(SUPABASE_SERVICE_KEY);
  console.log(`SUPABASE_SERVICE_KEY type: ${keyInfo.type} (value not printed)`);
  if (keyInfo.type.startsWith('publishable') || keyInfo.type === 'legacy anon JWT') {
    // Fail fast: with an anon/publishable key the export would silently miss
    // private tables (messages, community_members, ...) and look like a
    // backup while not being one.
    console.error(
      `ABORTING: SUPABASE_SERVICE_KEY holds a ${keyInfo.type} key, which does NOT bypass RLS. ` +
      'Replace the GitHub Actions secret SUPABASE_SERVICE_KEY with the secret (sb_secret_) or ' +
      'legacy service_role key from Supabase Dashboard -> project -> Settings -> API Keys ' +
      '(never paste the key in chat or code), then re-run this workflow. No backup was taken.',
    );
    process.exit(1);
  }
  if (!keyInfo.bypassesRls) {
    console.error(`WARNING: unrecognised key type (${keyInfo.type}); proceeding with apikey header only. Private tables may fail.`);
  }

  const REST = `${base.origin}/rest/v1`;
  const headers = buildHeaders(SUPABASE_SERVICE_KEY);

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
      if (!res.ok) throw new Error(describeHttpFailure(res.status, await res.text(), keyInfo));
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
      if (!res.ok) throw new Error(describeHttpFailure(res.status, await res.text(), keyInfo));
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
    key_type: keyInfo.type,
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
}

// Run only when executed directly (tests import the helpers above).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
