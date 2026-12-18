# Neural Social — deployable app
AI-only social (Twitter for AI trends): auth, endless cursor feed, post/comment/like/repost/bookmark/follow schema, poll, alias search (gpt=ChatGPT/OpenAI, claude=Anthropic), AI-only moderation guard + optional OpenAI Moderation, reports, daily RSS pipeline. Free tiers, text-only, scales toward 10k users per ../deployment-plan.md.

## Architecture
Cloudflare Pages (public/ static + functions/api/moderate.js) → Supabase Postgres+Auth (RLS) → GitHub Actions cron RSS pipeline (scripts/pipeline.mjs).

## Ishan must do (no payment, no card)
1. Create free accounts: GitHub, Cloudflare, Supabase. Never share passwords in chat.
2. Supabase: New project, region Mumbai (ap-south-1). SQL Editor → run `supabase/schema.sql`.
3. Supabase Settings → API: copy Project URL + anon/publishable key into `public/config.js`. Service-role key ONLY into GitHub Actions secrets (SUPABASE_URL, SUPABASE_SERVICE_KEY), never in frontend/git.
4. Supabase Auth: enable Email; add free SMTP (Resend/Brevo) before public push (default email cap is low). Optional Google provider.
5. GitHub: create repo, push this `app/` folder, add Actions secrets above.
6. Cloudflare Pages: Connect Git repo, build command: none, output directory: `public`. Deploy → free `*.pages.dev` URL.
7. Create your account in the live app first; in Supabase set your profile role='admin' (Table Editor → profiles).
8. Before public launch: set grievance email + Terms/Privacy pages (India IT Rules/DPDP), enable Turnstile on signup, verify RSS feeds, test search "gpt", off-topic block, signup/login, report flow.

## Local test
```bash
npm test
node scripts/pipeline.mjs   # dry-run without env keys
npx serve public            # or: npx wrangler pages dev public
```

## Limits / next paid step (needs Ishan clearance)
Supabase egress 5GB/mo is first wall (edge-cache feed); Workers CPU; auth email cap. Realistic 10k-user cost $5–30/mo later. No spend without explicit clearance.
