// Neural Worker (v20261228m): API routes in front of static assets.
// - POST /api/error-report : free error tracking. Sanitized, size-capped,
//   per-IP rate-limited, structured console log (Cloudflare Workers Logs,
//   free tier). No tokens/PII accepted or stored.
// - POST /api/moderate     : professional-English guard pre-check using the
//   SAME lib.js guardCheck the client + tests use (functions/api/moderate.js
//   was a Pages Function and never ran on this Workers deploy: it 404'd).
// - GET  /api/health       : version + liveness for watchdog checks.
// Everything else falls through to static assets (run_worker_first=/api/*).
import lib from '../public/lib.js';
const guardCheck = lib.guardCheck || lib.default?.guardCheck;
const VERSION = '20261228m';
const hits = new Map(); // ip -> [timestamps] best-effort per-isolate limit
function rateLimited(ip, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < windowMs);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}
const json = (obj, status = 200) => Response.json(obj, { status, headers: { 'cache-control': 'no-store' } });
async function readCapped(request, cap) {
  const text = await request.text();
  return text.length > cap ? null : text;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    if (url.pathname === '/api/health') return json({ ok: true, version: VERSION });
    if (url.pathname === '/api/error-report') {
      if (request.method !== 'POST') return json({ error: 'method' }, 405);
      if (rateLimited(ip, 20, 60000)) return new Response(null, { status: 429 });
      const raw = await readCapped(request, 2048);
      if (raw === null) return new Response(null, { status: 413 });
      let d = {}; try { d = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
      // Only allow-listed, truncated fields ever reach the log.
      console.error(JSON.stringify({ neural_client_error: true, version: String(d.version || '').slice(0, 32),
        message: String(d.message || 'error').slice(0, 300), path: String(d.url || '').slice(0, 120),
        at: String(d.at || '').slice(0, 40) }));
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/api/moderate') {
      if (request.method !== 'POST') return json({ error: 'method' }, 405);
      if (rateLimited(ip, 60, 60000)) return json({ error: 'rate_limited' }, 429);
      const raw = await readCapped(request, 4096);
      if (raw === null) return json({ error: 'too_large' }, 413);
      let d = {}; try { d = JSON.parse(raw); } catch { return json({ error: 'bad_json' }, 400); }
      return json(guardCheck(String(d.text || '').slice(0, 2000), d.kind === 'comment' ? 'comment' : 'post'));
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    return env.ASSETS.fetch(request);
  }
};
