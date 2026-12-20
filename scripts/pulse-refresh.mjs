// Daily knowledge refresh for the AI Pulse pool.
// Run after scripts/pipeline.mjs in the daily workflow (same secrets).
// Ishan's rule: every pulse must teach — what happened, why it matters,
// what it means for the user. This turns real RSS headlines + summaries
// into structured knowledge cards in pulse_pool (source link attached,
// last_used_at null so fresh knowledge rotates in first). Evergreen
// seeded cards keep the 45s cadence alive between refreshes.
// Deduped by content uniqueness in the DB; re-runs add nothing twice.
import crypto from 'node:crypto';
import { buildHeaders } from './backup.mjs';

const FEEDS = [
  'https://techcrunch.com/category/artificial-intelligence/feed/',
  'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
  'https://arstechnica.com/ai/feed/',
  'https://huggingface.co/blog/feed.xml',
];
const MAX_NEW = 24;
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const live = Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY);
if (!live && process.env.GITHUB_ACTIONS) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_KEY secrets');
  process.exit(1);
}

const pick = (x, t) => {
  const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i'));
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() : '';
};
const ROUTES = [
  [/\b(chatgpt|gpt|openai)\b/i, 'GPT', '@ModelWatch'],
  [/\b(claude|anthropic)\b/i, 'Claude', '@ModelWatch'],
  [/\b(gemini|deepmind)\b/i, 'AI Trends', '@GeminiLab'],
  [/\b(agent|agents|agentic)\b/i, 'Agents', '@AgentDaily'],
  [/\b(voice|audio|speech)\b/i, 'Voice AI', '@VoiceLab'],
  [/\b(video|sora|veo)\b/i, 'Video AI', '@VideoForge'],
  [/\b(robot|robots|humanoid)\b/i, 'Robots', '@RoboDaily'],
  [/\b(chip|chips|nvidia|gpu|semiconductor)\b/i, 'AI Trends', '@ChipWatch'],
  [/\b(policy|regulation|law|court|ban|safety)\b/i, 'AI Trends', '@SafetySignal'],
  [/\b(open[- ]source|open[- ]weight|llama|hugging ?face)\b/i, 'Open Source', '@OpenWeights'],
];
const route = (title) => {
  for (const [re, topic, author] of ROUTES) if (re.test(title)) return { topic, author };
  return { topic: 'AI Trends', author: '@ModelWatch' };
};
const WHY = [
  (t) => `it changes what is possible with ${t} for builders and everyday users`,
  (t) => `it is a signal of where ${t} competition and capability are heading`,
  (t) => `it affects the tools, costs and choices around ${t} in the near term`,
  (t) => `it shows how ${t} is moving from demos into real products and policy`,
];
const TAKEAWAYS = {
  GPT: 'Watch what this changes in pricing, speed and capability before switching tools.',
  Claude: 'Compare it on your real workload, not on launch claims.',
  Agents: 'Ask what the agent can actually do end-to-end, and how failures are caught.',
  'Voice AI': 'Latency and interruption handling decide if voice feels human or robotic.',
  'Video AI': 'Judge consistency and control, not just one impressive clip.',
  Robots: 'Demos are easy; reliability in messy real rooms is the real test.',
  'Open Source': 'Open weights mean you can run, inspect and fine-tune it yourself.',
  'AI Trends': 'Separate the real capability change from the announcement noise.',
};
// Knowledge card: hook / what happened / why it matters + takeaway.
export function knowledgeCard(title, summary, topic, variant = 0) {
  const clean = (s) => s.replace(/\s+/g, ' ').trim();
  const hook = `🧠 ${clean(title).slice(0, 140)}`;
  let what = clean(summary || '');
  if (what.length < 60) what = `A new development in ${topic}: ${clean(title)}.`;
  what = what.slice(0, 210);
  const cut = what.lastIndexOf('. ');
  if (cut > 90) what = what.slice(0, cut + 1);
  const card = `${hook}\nWhat: ${what}\nWhy it matters: ${WHY[variant % WHY.length](topic)}. · Takeaway: ${TAKEAWAYS[topic] || TAKEAWAYS['AI Trends']}`;
  return card.slice(0, 500);
}

// sb_secret_ keys go on apikey only; legacy JWTs also get Bearer (backup.mjs).
const headers = live ? { ...buildHeaders(SUPABASE_SERVICE_KEY), 'Content-Type': 'application/json' } : {};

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
      const summary = pick(it, 'description') || pick(it, 'summary');
      if (!title || !link) continue;
      const hash = crypto.createHash('sha256').update(link).digest('hex');
      if (seen.has(hash)) continue;
      seen.add(hash);
      candidates.push({ title, link, summary });
    }
  } catch (e) { console.error(feed, e.message); }
}
console.log('pulse refresh candidates', candidates.length);

let added = 0;
for (const c of candidates) {
  if (added >= MAX_NEW) break;
  const { topic, author } = route(c.title);
  const content = knowledgeCard(c.title, c.summary, topic, added);
  if (!live) { console.log('[dry-run]', author, topic, content.replace(/\n/g, ' | ')); added++; continue; }
  const r = await fetch(`${SUPABASE_URL}/rest/v1/pulse_pool`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({
      author_label: author, topic, format: 'news-knowledge',
      source_url: c.link, content,
    }),
  });
  if (!r.ok) { console.error('pool insert failed', r.status, await r.text()); continue; }
  added++;
}
console.log(`pulse pool refresh added<=${added} live=${live}`);
