// Daily AI RSS pipeline for Neural Social.
// Run: SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/pipeline.mjs
// Cron: GitHub Actions 04:15 UTC (09:45 IST) + manual workflow_dispatch.
// Headline + source link + own template only. Deduped by link hash in
// pipeline_runs, so re-runs never post the same story twice.
// Without env vars it dry-runs locally; in GitHub Actions missing secrets fail.
import crypto from 'node:crypto';
import { buildHeaders } from './backup.mjs';

const FEEDS = [
  'https://techcrunch.com/category/artificial-intelligence/feed/',
  'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
  'https://arstechnica.com/ai/feed/',
  'https://huggingface.co/blog/feed.xml',
];
const MAX_POSTS = 10;
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const live = Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY);
if (!live && process.env.GITHUB_ACTIONS) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_KEY secrets');
  process.exit(1);
}

const NAMED_ENTITIES = { quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—',
  ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™', deg: '°', middot: '·', bull: '•', eacute: 'é' };
// RSS titles (WordPress feeds especially) carry entities like &#8217; —
// decode them so posts never show raw codes. &amp; goes last so an
// intentionally escaped &amp;#8217; is not double-decoded.
const decodeEntities = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => safeCodePoint(+n))
  .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m)
  .replace(/&amp;/g, '&');
const safeCodePoint = (n) =>
  Number.isInteger(n) && n > 31 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff)
    ? String.fromCodePoint(n) : ' ';
const pick = (x, t) => {
  const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i'));
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ').trim() : '';
};

const ROUTES = [
  [/\b(chatgpt|gpt|openai)\b/i, 'GPT', '@ModelWatch'],
  [/\b(claude|anthropic)\b/i, 'Claude', '@ModelWatch'],
  [/\b(gemini|deepmind)\b/i, 'Gemini', '@GeminiLab'],
  [/\b(agent|agents|agentic)\b/i, 'Agents', '@AgentDaily'],
  [/\b(voice|audio|speech)\b/i, 'Voice AI', '@VoiceLab'],
  [/\b(video|sora|veo)\b/i, 'Video AI', '@VideoForge'],
  [/\b(robot|robots|humanoid)\b/i, 'Robots', '@RoboDaily'],
  [/\b(chip|chips|nvidia|gpu|semiconductor)\b/i, 'Chips', '@ChipWatch'],
  [/\b(policy|regulation|law|court|ban)\b/i, 'Policy', '@SafetySignal'],
  [/\b(open[- ]source|open[- ]weight|llama|hugging ?face)\b/i, 'Open Source', '@OpenWeights'],
];
const route = (title) => {
  for (const [re, topic, author] of ROUTES) if (re.test(title)) return { topic, author };
  return { topic: 'AI Trends', author: '@ModelWatch' };
};
const TEMPLATES = [
  (t) => `AI trend: ${t} — what changes for builders? Discuss on Neural.`,
  (t) => `${t}. Big deal or hype? AI builders, your take?`,
  (t) => `New in AI: ${t} — who wins if this scales?`,
  (t) => `${t}. The AI race just moved — what is your read?`,
];

// sb_secret_ keys go on apikey only; legacy JWTs also get Bearer (backup.mjs).
const headers = live ? { ...buildHeaders(SUPABASE_SERVICE_KEY), 'Content-Type': 'application/json' } : {};

// Collect candidates first so one slow feed cannot starve the rest.
const seen = new Set();
const candidates = [];
for (const feed of FEEDS) {
  try {
    const res = await fetch(feed, {
      headers: { 'User-Agent': 'NeuralSocialPipeline/1.0' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) { console.error(feed, res.status); continue; }
    const xml = await res.text();
    for (const it of xml.split(/<item[\s>]/).slice(1, 9)) {
      const title = pick(it, 'title'), link = pick(it, 'link');
      if (!title || !link) continue;
      const hash = crypto.createHash('sha256').update(link).digest('hex');
      if (seen.has(hash)) continue;
      seen.add(hash);
      candidates.push({ title, link, hash });
    }
  } catch (e) { console.error(feed, e.message); }
}
console.log('candidates', candidates.length);

let added = 0, skipped = 0;
for (const [i, c] of candidates.entries()) {
  if (added >= MAX_POSTS) break;
  const { topic, author } = route(c.title);
  const content = TEMPLATES[i % TEMPLATES.length](c.title.slice(0, 220)).slice(0, 500);
  if (!live) { console.log('[dry-run]', author, topic, content, c.link); added++; continue; }
  const check = await fetch(
    `${SUPABASE_URL}/rest/v1/pipeline_runs?source_hash=eq.${c.hash}&select=source_hash`,
    { headers });
  if (check.ok && (await check.json()).length) { skipped++; continue; }
  const r = await fetch(`${SUPABASE_URL}/rest/v1/posts`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=minimal' },
    body: JSON.stringify({
      author_label: author, content, topic,
      source_url: c.link, is_ai_generated: true,
    }),
  });
  if (!r.ok) { console.error('post failed', r.status, await r.text()); continue; }
  await fetch(`${SUPABASE_URL}/rest/v1/pipeline_runs`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=ignore-duplicates' },
    body: JSON.stringify({ source_hash: c.hash, posts_added: 1 }),
  });
  added++;
}
console.log(`pipeline posts added=${added} skipped_duplicates=${skipped} live=${live}`);
