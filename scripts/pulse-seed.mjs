// Neural Social — seed the AI Pulse knowledge pool via REST.
// Run: SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/pulse-seed.mjs
// Manual only: GitHub Actions workflow .github/workflows/pulse-seed.yml
// (workflow_dispatch). Run AFTER supabase/pulse_engine.sql (schema-only)
// has been executed once in the Supabase SQL Editor.
//
// Why REST seeding: the 336 evergreen knowledge cards used to be inline in
// pulse_engine.sql (138 KB), which is too large to paste into the SQL
// Editor. Cards now live only in pulse-content-a/b.json and are upserted
// here. Idempotent: pulse_pool.content is unique and inserts use
// resolution=ignore-duplicates, so re-runs add nothing twice and never
// reset last_used_at/use_count rotation state.
// Logs print counts and the key TYPE only — never card contents or secrets.
// Without env vars it dry-runs (validates cards, no network); in GitHub
// Actions missing secrets fail the run.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { classifySupabaseKey, buildHeaders, describeHttpFailure } from './backup.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const BATCH_SIZE = 100;

export function loadCards() {
  return [
    ...JSON.parse(readFileSync(join(here, 'pulse-content-a.json'), 'utf8')),
    ...JSON.parse(readFileSync(join(here, 'pulse-content-b.json'), 'utf8')),
  ];
}

// Validate + map JSON cards to pulse_pool rows. Throws on any bad card so a
// broken content file fails before a single row is written.
export function toPoolRows(cards) {
  if (!Array.isArray(cards) || !cards.length) throw new Error('no pulse cards found');
  const seen = new Set();
  return cards.map((c, i) => {
    const author = String(c?.author || '').trim();
    const topic = String(c?.topic || 'AI Trends').trim();
    const format = String(c?.format || 'explain').trim();
    const content = String(c?.content || '');
    if (!author.startsWith('@')) throw new Error(`card ${i}: author must start with @`);
    if (content.length < 40 || content.length > 500) {
      throw new Error(`card ${i}: content length ${content.length} outside 40-500`);
    }
    if (seen.has(content)) throw new Error(`card ${i}: duplicate content`);
    seen.add(content);
    const row = { author_label: author, topic, format, content };
    if (c.source_url) row.source_url = String(c.source_url);
    return row;
  });
}

export function chunk(rows, size = BATCH_SIZE) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

// Upsert rows into pulse_pool in batches, then read back the active pool
// count. fetchImpl is injectable so tests run with a mock, no network.
export async function seedPool({ url, key, rows, fetchImpl = fetch, log = console.log }) {
  const keyInfo = classifySupabaseKey(key);
  if (!keyInfo.bypassesRls) {
    throw new Error(
      `SUPABASE_SERVICE_KEY is a ${keyInfo.type} and does not bypass RLS; ` +
      'pulse_pool is private, so seeding would fail. Use the secret ' +
      '(sb_secret_) or legacy service_role key.',
    );
  }
  const base = new URL(url);
  if (base.protocol !== 'https:') throw new Error('SUPABASE_URL is not a valid https URL');
  const headers = { ...buildHeaders(key), 'Content-Type': 'application/json' };
  const batches = chunk(rows);
  let submitted = 0;
  for (const [i, batch] of batches.entries()) {
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetchImpl(`${base.origin}/rest/v1/pulse_pool?on_conflict=content`, {
          method: 'POST',
          headers: { ...headers, Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(30000),
        });
      } catch (e) {
        if (attempt >= 2) throw e;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      if (res.status >= 500 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      break;
    }
    if (!res.ok) {
      throw new Error(`pulse_pool seed batch ${i + 1}/${batches.length} failed: ` +
        describeHttpFailure(res.status, await res.text(), keyInfo));
    }
    submitted += batch.length;
    log(`pulse seed batch ${i + 1}/${batches.length}: ${batch.length} cards submitted (duplicates ignored)`);
  }
  // Read back active pool size (counts only) so the run proves the pool is
  // populated before anyone waits on the 45s tick.
  const countRes = await fetchImpl(
    `${base.origin}/rest/v1/pulse_pool?select=id&active=eq.true`,
    { headers: { ...headers, Prefer: 'count=exact', Range: '0-0', 'Range-Unit': 'items' } },
  );
  let poolActive = null;
  if (countRes.ok) {
    const range = countRes.headers.get('content-range') || '';
    const total = Number(range.split('/')[1]);
    if (Number.isFinite(total)) poolActive = total;
  }
  return { submitted, batches: batches.length, poolActive, keyType: keyInfo.type };
}

async function main() {
  const rows = toPoolRows(loadCards());
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    if (process.env.GITHUB_ACTIONS) {
      console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_KEY secrets');
      process.exit(1);
    }
    console.log(`[dry-run] ${rows.length} knowledge cards valid, ` +
      `${chunk(rows).length} batches of <=${BATCH_SIZE}; no env vars, no network.`);
    return;
  }
  const keyInfo = classifySupabaseKey(SUPABASE_SERVICE_KEY);
  console.log(`SUPABASE_SERVICE_KEY type: ${keyInfo.type} (value not printed)`);
  const result = await seedPool({ url: SUPABASE_URL, key: SUPABASE_SERVICE_KEY, rows });
  console.log(`pulse seed done: submitted=${result.submitted} batches=${result.batches} ` +
    `pool_active=${result.poolActive ?? 'unknown'}`);
  if (result.poolActive !== null && result.poolActive < rows.length) {
    console.error(`pool_active ${result.poolActive} < ${rows.length} seeded cards — seeding incomplete`);
    process.exit(1);
  }
}

// Run only when executed directly (tests import the helpers above).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
