// Stale-feed watchdog (v20261228m). Daily pipeline cadence is 09:45 IST;
// GitHub schedules run late/miss (feed went 21h stale on 23 Dec).
// Checks latest pipeline_runs row; if older than STALE_HOURS, runs the
// deduped pipeline ONCE (pipeline.mjs dedupes by source hash, so no
// duplicate posts), rechecks, and exits 1 if still stale so the GitHub
// Actions failure email alerts Ishan. Pulse freshness is reported too.
import { execFileSync } from 'node:child_process';
import { buildHeaders } from './backup.mjs';
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const STALE_HOURS = 30;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error('watchdog: missing Supabase secrets'); process.exit(1); }
async function latest(table) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=created_at&order=created_at.desc&limit=1`,
    { headers: buildHeaders(SUPABASE_SERVICE_KEY) });
  if (!r.ok) throw new Error(`${table} check HTTP ${r.status}`);
  const rows = await r.json();
  return rows[0] ? new Date(rows[0].created_at) : null;
}
const ageH = d => d ? (Date.now() - d) / 36e5 : Infinity;
let pipe = await latest('pipeline_runs');
console.log(`watchdog: latest pipeline run ${pipe?.toISOString() ?? 'never'} (${ageH(pipe).toFixed(1)}h ago)`);
try { const pulse = await latest('pulse_posts'); console.log(`watchdog: latest pulse ${pulse?.toISOString()} (${(ageH(pulse)*60).toFixed(1)}m ago)`); }
catch (e) { console.log('watchdog: pulse check skipped:', e.message); }
if (ageH(pipe) <= STALE_HOURS) { console.log('watchdog: feed fresh, no action'); process.exit(0); }
console.log('watchdog: STALE — running deduped pipeline once');
execFileSync('node', ['scripts/pipeline.mjs'], { stdio: 'inherit', env: process.env });
pipe = await latest('pipeline_runs');
if (ageH(pipe) <= STALE_HOURS) { console.log('watchdog: recovered, feed fresh'); process.exit(0); }
console.error(`::error::Neural feed still stale after watchdog recovery (latest pipeline ${pipe?.toISOString()})`);
process.exit(1);
