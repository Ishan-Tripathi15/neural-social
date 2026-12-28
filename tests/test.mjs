import assert from 'node:assert';import {createRequire} from 'node:module';const {DEBATE_TOPICS,debateForDate,debateDateKey,isAITopic,guardCheck,matchesQuery,expandQuery,VERIFY_CATEGORIES,isValidProofUrl,safeHttpsUrl,enhancePost,neuralAIReply,NEURAL_AI_SUGGESTIONS,explainPost,decodeEntities,buildTriedIt,isTriedIt,parseTriedIt,TRIED_PREFIX,triedGroupKeys,triedRelatedLabel}=createRequire(import.meta.url)('../public/lib.js');
// search aliases (existing behaviour)
assert(matchesQuery({content:'ChatGPT update',topic:'AI'},'gpt'));assert(matchesQuery({content:'OpenAI release',topic:'AI'},'gpt-5'));assert(matchesQuery({content:'Anthropic news',topic:'AI'},'claude'));
assert(!matchesQuery({content:'voice tools',topic:'AI'},'gpt'));assert.deepEqual(expandQuery('g'),[]);
// legit AI posts pass
for(const t of ['GPT agents are improving','Claude vs Llama benchmark','How to use ChatGPT for coding',
 'Neural networks for computer vision research','Sora video generation physics failure analysis',
 'AI will change jobs','Nvidia GPU shortage affects inference costs','Open source models win on cost',
 'Hindi voice AI agents for banking calls','AI safety regulation and deepfake detection policy'])
 assert(isAITopic(t),'should allow: '+t);
// legit cross-topic AI substance passes (AI side outweighs blocked topic)
for(const t of ['Can machine learning models predict cricket outcomes from ball-by-ball data?',
 'I tested ChatGPT to generate a biryani recipe and the LLM hallucinated ingredients',
 'AI deepfakes threaten elections: detection models and policy',
 'AI agents for crypto fraud detection research'])
 assert(isAITopic(t),'should allow cross-topic AI: '+t);
// off-topic / blocked topics fail, even with AI word stuffing
for(const t of ['cricket match today','best biryani recipe','AI AI AI cricket match today who wins',
 'best biryani recipe ai','GPT Claude Gemini cricket biryani recipe','Vote for Modi, AI GPT Claude election rally',
 'hello everyone good morning','my holiday photos from Goa','bollywood movie review box office ai',
 'AI','ai ai ai ai is the future of ai ai'])
 assert(!isAITopic(t),'should block: '+t);
// spam / sales always blocked
for(const t of ['Buy bitcoin now, AI trading bot guaranteed profit','check my profile, free followers, AI',
 'DM me to buy this AI course, link in bio','casino betting tips with AI'])
 assert(!isAITopic(t),'should block spam: '+t);
// guardCheck gives reason + rewrite hint for the composer UI
const g=guardCheck('AI AI cricket match today');
assert.equal(g.allowed,false);assert(g.reason.includes('Blocked'));assert(g.hint.length>10);
assert.equal(guardCheck('buy now ai course').code,'spam');
assert.equal(guardCheck('best biryani recipe ai').category,'food');
// comments: short conversational replies ok, blocked topics still blocked
assert(isAITopic('Totally agree, great point!',{kind:'comment'}));
assert(!isAITopic('nice biryani recipe bro',{kind:'comment'}));
assert(!isAITopic('dm me free followers',{kind:'comment'}));
// verified-badge proof links: https official-account URLs only
assert.equal(VERIFY_CATEGORIES.length,5);
for(const u of ['https://x.com/elonmusk','https://www.linkedin.com/in/some-founder',
 'https://openai.com/about',' https://example.co.in/team '])
 assert(isValidProofUrl(u),'should accept proof: '+u);
for(const u of ['','http://x.com/elonmusk','x.com/elonmusk','javascript:alert(1)',
 'https://localhost/admin','https://exa mple.com','https://user:pass@x.com/elonmusk',
 'not a url','ftp://example.com/file'])
 assert(!isValidProofUrl(u),'should reject proof: '+u);
// AI prompt enhancer: casual blocked text gets an AI angle and passes
for(const t of ['cricket match today','best biryani recipe','my new shop opened today',
 'exam kal hai padhai nahi hui','new phone liya hai','bollywood movie dekhi kal',
 'job interview kal hai','hello everyone','AI AI AI cricket match today',
 'buy now my ai course link in bio','GPT Claude Gemini cricket biryani recipe election rally casino']){
 const r=enhancePost(t);
 assert(r.changed,'enhancer should change: '+t);
 assert(isAITopic(r.enhanced),'enhanced should pass guard: '+t+' -> '+r.enhanced);
 assert(r.enhanced.length<=500&&r.topic&&r.note,'enhanced shape: '+t);
}
// small AI posts post as-is, no blockage (Ishan 28 Dec); enhancer keeps
// them short instead of inflating into a template post
for(const t of ['ai is good','chatgpt wow','GPT is amazing','ChatGPT is impressive','Claude is great']){
 assert(isAITopic(t),'small AI post should pass guard: '+t);
 const r=enhancePost(t);
 assert(isAITopic(r.enhanced),'small enhanced should pass: '+t+' -> '+r.enhanced);
 assert(r.enhanced.length<=t.length+2,'enhancer must not inflate small post: '+t+' -> '+r.enhanced);
}
// enhancer output for short blocked text stays capped, not a huge post
for(const t of ['cricket match today','best biryani recipe','hello everyone']){
 const r=enhancePost(t);
 assert(r.enhanced.length<=180,'short input enhance capped: '+t+' -> '+r.enhanced.length);
}
assert.equal(enhancePost('chatgpt wow').topic,'GPT');
// already-good post: meaning preserved, only polish + question/hashtags
const good='Claude vs Llama benchmark results are interesting for open source models';
const gp=enhancePost(good);
assert(gp.enhanced.startsWith(good),'polish preserves original wording');
assert(isAITopic(gp.enhanced)&&gp.enhanced.length<=good.length+2,'short good post not inflated: '+gp.enhanced);
// Hinglish/slang input is rewritten in professional English, capped
const hi=enhancePost('cricket match aaj kya hoga bhai');
assert(/can machine learning/i.test(hi.enhanced)&&hi.enhanced.length<=180,'hinglish enhanced to English + capped: '+hi.enhanced);
assert(isAITopic(hi.enhanced));
const hi2=enhancePost('ai bahut acha hai yaar');
assert.equal(hi2.enhanced,'AI is very good.');
assert(isAITopic(hi2.enhanced)&&hi2.enhanced.length<=30,'small slang AI post rewritten small: '+hi2.enhanced);
// v20261228f professional English only (Ishan 28 Dec, slang reversed):
// Hindi/Hinglish slang takes blocked + guided to professional rewrite;
// short professional English posts as-is; gaali/sexual/spam stay blocked.
for(const t of ['AI bahut acha hai yaar','chatgpt toh kamaal hai bhai','ye model ekdum mast hai','model mast hai','Claude ekdum zabardast hai bhai'])
 assert.equal(guardCheck(t).code,'slang','slang AI post blocked: '+t);
for(const t of ['ChatGPT is impressive','This model is impressive','Hindi voice AI agents are improving banking calls'])
 assert(isAITopic(t),'professional English post should pass: '+t);
for(const t of ['chatgpt kamaal hai madarchod','AI is fucking great','ye model mast hai chutiya','f*ck this AI model','मादरचोद chatgpt kamaal hai'])
 assert.equal(guardCheck(t).code,'profanity','gaali blocked: '+t);
assert.equal(guardCheck('AI porn video').code,'sexual');
for(const t of ['cricket mast hai bhai','biryani ekdum mast hai'])
 assert(!isAITopic(t),'off-topic slang blocked: '+t);
assert(isAITopic('class assistant AI model is great'),'innocent substrings pass');
assert.equal(guardCheck('ai model https://a.com https://b.com https://c.com').code,'spam');
assert.equal(guardCheck('AI model masttttttt hai').code,'spam');
assert.equal(guardCheck('mast mast mast mast mast ai').code,'spam');
assert(!isAITopic('great point madarchod',{kind:'comment'}),'gaali comment blocked');
assert.equal(guardCheck('kamaal hai bhai',{kind:'comment'}).code,'slang','slang comment blocked');
assert(isAITopic('Great point',{kind:'comment'}),'professional comment ok');
// enhancer rewrites slang takes in professional English, short, capped
assert.equal(enhancePost('chatgpt toh kamaal hai bhai').enhanced,'ChatGPT is impressive.');
assert.equal(enhancePost('ye model ekdum mast hai').enhanced,'This model is excellent.');
assert.equal(enhancePost('AI bahut acha hai yaar').enhanced,'AI is very good.');
for(const t of ['AI bahut acha hai yaar','ye model ekdum mast hai','chatgpt toh kamaal hai bhai','Claude ekdum zabardast hai bhai','model mast hai']){
 const r=enhancePost(t);
 assert(isAITopic(r.enhanced),'slang rewrite passes guard: '+t+' -> '+r.enhanced);
 assert(r.enhanced.length<=180,'slang rewrite capped: '+t+' -> '+r.enhanced);
}
const cleanedGaali=enhancePost('chatgpt kamaal hai madarchod');
assert.equal(cleanedGaali.enhanced,'ChatGPT is impressive.');assert(isAITopic(cleanedGaali.enhanced));
// professional post unchanged by slang polish
assert(enhancePost(good).enhanced.startsWith(good),'professional post unchanged');

// length cap: very long input still returns <=500 chars that passes
const long=enhancePost('cricket '.repeat(80)+'match today');
assert(long.enhanced.length<=500&&isAITopic(long.enhanced),'long input capped: '+long.enhanced.length);
const longGood=enhancePost(('GPT agents improving workflow accuracy and trust in daily work. ').repeat(12));
assert(longGood.enhanced.length<=500,'long good post capped');
assert.equal(enhancePost('').changed,false);

// Neural AI chatbot: topics, compare, platform help, hinglish, no invented news
assert.equal(neuralAIReply('What is an AI agent?').topic,'agents');
assert.equal(neuralAIReply('GPT vs Claude?').topic,'compare');
assert.equal(neuralAIReply('How do I get verified?').topic,'help:verified');
assert(/Enhance/.test(neuralAIReply('my post is blocked, help').reply));
assert(/9:45/.test(neuralAIReply('latest AI news today').reply),'news routed to feed, not invented');
const hiChat=neuralAIReply('post kaise karun bhai');
assert.equal(hiChat.topic,'help:post');assert(/dabao|likho/.test(hiChat.reply),'hinglish reply: '+hiChat.reply);
assert(/agent/i.test(neuralAIReply('ai agent kya hota hai samjhao').reply));
assert.equal(neuralAIReply('cricket score kya hai').topic,'fallback');
assert.equal(neuralAIReply('').topic,'empty');
assert(NEURAL_AI_SUGGESTIONS.length>=4&&neuralAIReply('hi').suggestions.length>=4);
for(const q of ['voice ai','robots','open source models','nvidia chips','deepfake policy','gemini','prompt tips'])
 assert(neuralAIReply(q).reply.length>60,'chatbot answer: '+q);
// Ask AI on a post: grounded explanation, hinglish stays hinglish
const ex=explainPost({content:'AI agents with budgets finish tasks instead of exploring forever. What would you trust one to do?',topic:'Agents',author_label:'@PromptForge'});
assert(ex.prompt.startsWith('Explain this post simply:'));
assert(ex.reply.includes('Agents')&&ex.reply.includes('@PromptForge'));
assert(ex.reply.includes('budgets finish tasks'),'explain quotes the post, no invented facts');
assert(/your take/i.test(ex.reply),'question post invites a take');
const exHi=explainPost({content:'Hindi voice AI agents banking calls ke liye bahut kaam ke hain bhai',topic:'Voice AI',author_label:'@VoiceLab'});
assert(exHi.prompt.startsWith('Is post ko'),'hinglish prompt: '+exHi.prompt);
assert(/Simple mein/.test(exHi.reply)&&/Voice AI/.test(exHi.reply),'hinglish explain: '+exHi.reply);
assert(explainPost({content:'',topic:'GPT'}).reply.length>10);
assert(explainPost({content:'x'.repeat(900),topic:'GPT',author_label:'@ModelWatch'}).prompt.length<420,'long post excerpt capped');

// safeHttpsUrl: render-time guard for post/profile URLs (P0 click-XSS)
for(const u of ['https://example.com/a?b=1','https://cdn.example.co.in/img.jpg',' https://x.com/post '])
 assert(safeHttpsUrl(u).startsWith('https://'),'should allow url: '+u);
for(const u of ['javascript:alert(1)','JaVaScRiPt:alert(1)','data:text/html,<script>1</script>',
 'http://example.com','//example.com','https://user:pass@example.com/','https://exa mple.com',
 "https://example.com/'-alert(1)-'",'https://example.com/<script>','https://localhost/x','',null,undefined])
 assert.equal(safeHttpsUrl(u),'','should block url: '+u);

console.log('all tests passed');

// Phase 2 PWA + encryption invariants (v20261221d)
import {readFileSync} from 'node:fs';
const pub=new URL('../public/',import.meta.url);
const read=f=>readFileSync(new URL(f,pub),'utf8');
const manifest=JSON.parse(read('manifest.json'));
assert.equal(manifest.short_name,'Neural');
assert.equal(manifest.display,'standalone');
assert(manifest.icons.some(i=>i.sizes==='512x512'&&i.purpose.includes('maskable')),'maskable 512 icon');
assert(Array.isArray(manifest.shortcuts)&&manifest.shortcuts.length>=2,'app shortcuts');
const index=read('index.html'),sw=read('sw.js'),headers=read('_headers'),app=read('app.js');
assert(index.includes('rel="manifest" href="/manifest.json"'),'one manifest, referenced');
assert(!index.includes('<script>'),'no inline executable scripts (CSP enforce)');
assert(index.includes('/boot.js?v=20261228m'),'boot.js versioned');
assert(index.includes('app.js?v=20261228m')&&sw.includes("VERSION='20261228m'"),'asset + SW version match');
assert(sw.includes("req.mode==='navigate'")&&sw.includes('fetch(req)'),'SW navigation network-first');
assert(sw.includes('url.origin!==self.location.origin'),'SW never caches cross-origin/API');
assert(!sw.includes("addEventListener('controllerchange'")&&!sw.includes('.navigate('),'SW never force-reloads clients');
assert(headers.includes('Content-Security-Policy:')&&!headers.includes('Report-Only'),'CSP enforcing');
assert(!/script-src[^;]*'unsafe-inline'/.test(headers),'CSP script-src has no unsafe-inline');
assert(headers.includes('static.cloudflareinsights.com')&&headers.includes('challenges.cloudflare.com'),'CSP allows analytics + Turnstile');
assert(app.includes("data-auth-mode")&&app.includes('data-forgot'),'login/signup split + forgot password');
assert(!app.includes("catch{d=await api('/auth/v1/signup'"),'no silent signup fallback');
assert(app.includes('neural_feed_cache'),'offline last-feed cache');
assert(app.includes("register('/sw.js'"),'safe SW registered');
assert(app.includes('openExploreSheet')&&app.includes('closeExploreSheet'),'explore sheet open/close');
assert(app.includes('neuralExplore')&&app.includes("addEventListener('popstate'"),'physical back closes explore sheet');
assert(app.includes('pointermove')&&app.includes('dx>90'),'swipe-right closes explore sheet');
const styles=read('styles.css');
assert(styles.includes('explore-slide-in')&&styles.includes('touch-action:pan-y'),'explore slide + vertical scroll preserved');
assert(styles.includes('position:sticky')&&index.includes('id="exploreClose"'),'sticky visible Back in explore sheet');
console.log('phase2 pwa/csp/auth tests passed');

// Backup key handling: sb_* keys are not JWTs (apikey header only),
// legacy JWTs need apikey + Bearer, wrong key type must be diagnosable.
import {classifySupabaseKey,buildHeaders,describeHttpFailure} from '../scripts/backup.mjs';
const fakeJwt=role=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.fakesig';
assert.equal(classifySupabaseKey('sb_secret_test123').bypassesRls,true);
assert.equal(classifySupabaseKey('sb_publishable_test123').bypassesRls,false);
assert.equal(classifySupabaseKey(fakeJwt('service_role')).type,'legacy service_role JWT');
assert.equal(classifySupabaseKey(fakeJwt('anon')).bypassesRls,false);
assert.equal(classifySupabaseKey('garbage').type,'unknown format');
assert(!JSON.stringify(classifySupabaseKey('sb_secret_test123')).includes('test123'),'classify never echoes key');
const hSecret=buildHeaders('sb_secret_test123');
assert.equal(hSecret.apikey,'sb_secret_test123');
assert(!('Authorization' in hSecret),'sb_secret must not go in Authorization (not a JWT)');
const hLegacy=buildHeaders(fakeJwt('service_role'));
assert.equal(hLegacy.Authorization,'Bearer '+fakeJwt('service_role'),'legacy JWT needs Bearer');
const errGrant=describeHttpFailure(403,JSON.stringify({code:'42501',message:'permission denied for table messages'}),classifySupabaseKey('sb_secret_x'));
assert(/missing table GRANT/.test(errGrant)&&/backup_service_role_grants\.sql/.test(errGrant),'403+service key -> grant hint: '+errGrant);
const errWrongKey=describeHttpFailure(403,JSON.stringify({code:'42501',message:'permission denied'}),classifySupabaseKey('sb_publishable_x'));
assert(/publishable/.test(errWrongKey)&&/Replace the GitHub secret/.test(errWrongKey),'403+publishable -> wrong-key hint: '+errWrongKey);
assert(/key rejected/.test(describeHttpFailure(401,'{"message":"Invalid API key"}',classifySupabaseKey('sb_secret_x'))));
console.log('backup key/header/error tests passed');
// audit 21dec regression checks
import { readFileSync as rf } from 'node:fs';
const appSrc = rf(new URL('../public/app.js', import.meta.url), 'utf8');
const swSrc = rf(new URL('../public/sw.js', import.meta.url), 'utf8');
assert.ok(swSrc.includes("url.pathname==='/'"), 'SW only caches home navigation');
assert.ok(appSrc.includes('AbortSignal.timeout'), 'api has timeout');
assert.ok(appSrc.includes('const base=()=>0'), 'no fabricated counts');
assert.ok(!appSrc.includes('12.4K posts'), 'no fake trending counts');
assert.ok(appSrc.includes('explore-open'), 'mobile explore sheet');
assert.ok(appSrc.includes('data-dm-close'), 'guest DM close');
console.log('audit 21dec tests passed');

// immersive v20261221d invariants
const css=read('styles.css');
assert(index.includes('id="aiPulse"')&&index.includes('id="topSearchForm"'),'AI Pulse + expanding top search');
assert(app.includes('updateAiPulse')&&app.includes('real post'),'AI Pulse uses real feed data');
assert(app.includes('PERSONA_COLORS')&&app.includes('--persona'),'persona identity colours');
assert(app.includes('palette-item')&&app.includes('topSearchResults'),'command palette hosted in expanding search');
assert(app.includes("e.key==='j'")&&app.includes("e.key==='l'"),'keyboard shortcuts j/k/l');
assert(app.includes('openReader')&&app.includes('likeBurst'),'reader + like burst');
assert(app.includes('debate-split')&&app.includes('from this device'),'debate split honestly labelled');
assert(css.includes('--aurora-violet')&&css.includes('auroraDrift'),'aurora colour system');
assert(css.includes('prefers-reduced-motion:reduce'),'reduced motion respected');
assert(!index.includes('<script>'),'still no inline scripts after immersive layer');
console.log('immersive v20261221d tests passed');

// v20261221d: Ishan design feedback (seconds pulse, expanding search,
// pitch-black dark, X typography)
const fnMatch=app.match(/function formatSecondsAgo\(totalSeconds\)\{[\s\S]*?\n\}/);
assert(fnMatch,'formatSecondsAgo present');
const formatSecondsAgo=eval('('+fnMatch[0]+')');
assert.equal(formatSecondsAgo(0),'0s ago');
assert.equal(formatSecondsAgo(12.9),'12s ago');
assert.equal(formatSecondsAgo(59),'59s ago');
assert.equal(formatSecondsAgo(32418),'32,418s ago');
assert.equal(formatSecondsAgo(-5),'0s ago','future timestamps clamp, never negative');
assert(app.includes('setInterval')&&app.includes('startPulseTicker')&&app.includes('stopPulseTicker'),'pulse ticks every second');
assert(app.includes("document.addEventListener('visibilitychange'")&&app.includes('document.hidden'),'pulse ticker pauses when tab hidden');
assert(!app.includes("latest '+relTime"),'pulse no longer shows hours');
assert(index.includes('id="topSearch"')&&index.includes('id="topSearchResults"'),'top search field + dropdown');
assert(app.includes('expandTopSearch')&&app.includes('collapseTopSearch'),'search expand/collapse logic');
assert(css.includes('.top-search.expanded')&&css.includes('cubic-bezier(.2,1.22,.3,1)'),'sideways spring expansion');
assert(css.includes('.searchbox:focus-within{width:calc(100% + 44px)'),'rail search stretches sideways');
assert(css.includes('--bg:#000')&&css.includes('--border:#2f3336'),'pitch black + X dim border');
assert(css.includes('--text:#e7e9ea')&&css.includes('--blue:#1d9bf0'),'X text + link blue');
assert(index.includes('content="#000000"'),'theme-color pitch black');
assert.equal(manifest.theme_color,'#000000');assert.equal(manifest.background_color,'#000000');
assert(css.includes('.post p{font-size:15px;line-height:1.4'),'X-like post text 15/1.4');
assert(css.includes('font-variant-numeric:tabular-nums'),'tabular numbers');
assert(index.includes('app.js?v=20261228m')&&sw.includes("VERSION='20261228m'"),'v20261222a asset + SW match');
console.log('v20261221d design feedback tests passed');

// v20261221e: AI Pulse live-activity engine (real 45s knowledge pulses)
import {readFileSync as readFs} from 'node:fs';
const poolA=JSON.parse(readFs(new URL('../scripts/pulse-content-a.json',import.meta.url),'utf8'));
const poolB=JSON.parse(readFs(new URL('../scripts/pulse-content-b.json',import.meta.url),'utf8'));
const pulsePool=[...poolA,...poolB];
assert(pulsePool.length>=300,'pulse pool has 300+ knowledge cards: '+pulsePool.length);
assert.equal(new Set(pulsePool.map(p=>p.content)).size,pulsePool.length,'pulse pool contents unique');
const ALLOWED_TOPICS=['AI Trends','GPT','Claude','Agents','Voice AI','Video AI','Robots','Open Source'];
for(const p of pulsePool){
 assert(p.author.startsWith('@')&&ALLOWED_TOPICS.includes(p.topic),'pulse persona/topic valid: '+JSON.stringify(p).slice(0,80));
 assert(p.content.length>=200&&p.content.length<=500,'knowledge card length 200-500: '+p.content.length);
 assert(p.content.includes('\nWhat: ')&&p.content.includes('Why it matters:')&&p.content.includes('Takeaway:'),'knowledge structure hook/what/why/takeaway');
 assert(!/just launched|breaking:|guaranteed|buy now|link in bio/i.test(p.content),'no fabricated news/spam in pulse');
}
const personas=new Set(pulsePool.map(p=>p.author));
assert(personas.size>=12,'12+ AI voices rotate: '+personas.size);
const pulseSql=readFs(new URL('../supabase/pulse_engine.sql',import.meta.url),'utf8');
assert(pulseSql.includes("cron.schedule('neural-pulse-tick', '45 seconds'"),'pg_cron 45s tick');
assert(pulseSql.includes('pulse_config')&&pulseSql.includes('enabled=false'),'kill switch documented');
assert(pulseSql.includes('enable row level security')&&pulseSql.includes('pulse posts public read'),'pulse RLS public read');
assert(!/grant (insert|update|delete)[^;]*pulse_posts to (anon|authenticated)/i.test(pulseSql),'anon cannot write pulses');
assert(pulseSql.includes('last_used_at asc nulls first'),'least-recently-used rotation, no repeats until pool cycles');
assert(pulseSql.includes('72 hours'),'pulse history pruned at 72h');
assert(app.includes('pulse_posts?select=')&&app.includes('latest pulse')&&app.includes('fetchPulse'),'strip reads real pulse stream');
assert(index.includes('id="livePulse"')&&index.includes('proper knowledge'),'Live Pulse card in page');
const refresh=readFs(new URL('../scripts/pulse-refresh.mjs',import.meta.url),'utf8');
assert(refresh.includes('knowledgeCard')&&refresh.includes('Why it matters:')&&refresh.includes('source_url'),'daily RSS knowledge refresh with source');
console.log('v20261221e pulse engine tests passed ('+pulsePool.length+' knowledge cards, '+personas.size+' voices)');

// v20261221e refactor: schema-only SQL (<15 KB pasteable) + REST seeding
assert(Buffer.byteLength(pulseSql)<15*1024,'pulse_engine.sql schema-only <15KB: '+Buffer.byteLength(pulseSql));
assert(!pulseSql.includes('insert into public.pulse_pool'),'no card content inline in schema SQL');
assert(!pulseSql.includes(pulsePool[0].content.slice(0,60)),'schema SQL carries no card text');
assert(pulseSql.includes('grant select, insert, update on public.pulse_pool to service_role'),'service_role pool grant for REST seed (grants before RLS)');
assert(pulseSql.includes('if not found then return; end if;'),'tick no-ops safely on empty pool');
const seedSrc=readFs(new URL('../scripts/pulse-seed.mjs',import.meta.url),'utf8');
assert(seedSrc.includes('pulse-content-a.json')&&seedSrc.includes('pulse-content-b.json'),'seed reads both content files');
assert(seedSrc.includes('on_conflict=content')&&seedSrc.includes('resolution=ignore-duplicates'),'seed idempotent upsert on content');
const seedWf=readFs(new URL('../.github/workflows/pulse-seed.yml',import.meta.url),'utf8');
assert(seedWf.includes('workflow_dispatch')&&!seedWf.includes('schedule'),'pulse-seed workflow manual only');
assert(seedWf.includes('contents: read')&&seedWf.includes('secrets.SUPABASE_SERVICE_KEY'),'pulse-seed workflow perms + existing secrets');
const {toPoolRows,chunk,seedPool}=await import('../scripts/pulse-seed.mjs');
const seedRows=toPoolRows(pulsePool);
assert.equal(seedRows.length,pulsePool.length,'all cards map to pool rows');
assert(seedRows[0].author_label.startsWith('@')&&seedRows[0].content.length>=40,'pool row shape');
assert.throws(()=>toPoolRows([{author:'NoAt',content:'x'.repeat(100)}]),/author/,'seed rejects bad author');
assert.throws(()=>toPoolRows([pulsePool[0],pulsePool[0]]),/duplicate/,'seed rejects duplicate content');
assert.deepEqual(chunk(seedRows).map(b=>b.length),[100,100,100,36],'seed batches of 100');
// Mock REST: sb_secret_ must go on apikey ONLY (no Bearer), batches POSTed,
// count read back. No network.
const calls=[];
const mockFetch=async(url,opts={})=>{
 calls.push({url,opts});
 if(opts.method==='POST')return{ok:true,status:201,headers:{get:()=>null},text:async()=>''};
 return{ok:true,status:200,headers:{get:(h)=>h==='content-range'?'0-0/336':null},text:async()=>'[]'};
};
const seedResult=await seedPool({url:'https://example.supabase.co',key:'sb_secret_testonly',rows:seedRows,fetchImpl:mockFetch,log:()=>{}});
assert.equal(seedResult.submitted,336,'mock seed submitted all cards');
assert.equal(seedResult.poolActive,336,'mock seed pool count read back');
const posts=calls.filter(c=>c.opts.method==='POST');
assert.equal(posts.length,4,'mock seed 4 batch POSTs');
for(const c of posts){
 assert(c.url.includes('/rest/v1/pulse_pool?on_conflict=content'),'seed posts to pulse_pool on_conflict=content');
 assert.equal(c.opts.headers.apikey,'sb_secret_testonly','seed apikey header set');
 assert(!('Authorization' in c.opts.headers),'sb_secret_ never sent as Bearer');
 assert(c.opts.headers.Prefer.includes('ignore-duplicates'),'seed ignore-duplicates prefer');
 assert(JSON.parse(c.opts.body).length<=100,'seed batch <=100 rows');
}
await assert.rejects(()=>seedPool({url:'https://example.supabase.co',key:'sb_publishable_testonly',rows:seedRows,fetchImpl:mockFetch,log:()=>{}}),/does not bypass RLS/,'seed fails fast on publishable key');
console.log('pulse schema/seed refactor tests passed (schema '+Buffer.byteLength(pulseSql)+' bytes)');

// v20261222a: search stuck-screen fix (iPhone) regression guards
{
 const idx=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const appSrc2=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../public/styles.css',import.meta.url),'utf8');
 assert(idx.includes('id="topSearchClose"'),'visible x close inside expanded top search');
 assert(idx.includes('id="exploreClose"'),'visible Back on mobile explore/search sheet');
 assert(appSrc2.includes("topClose?.addEventListener('pointerdown'"),'x close pointerdown handler');
 assert(appSrc2.includes("if(paletteOpen&&!topForm.contains(e.target))collapseTopSearch(true)"),'tap-outside closes AND blurs (keyboard released)');
 assert(appSrc2.includes("getElementById('exploreClose')"),'explore Back handler wired');
 assert(appSrc2.includes("matchMedia('(min-width:901px)').matches"),'no mobile autofocus into explore sheet');
 assert(css.includes('body.explore-open .bottom-nav{z-index:85}'),'bottom nav stays above explore sheet');
 assert(css.includes('.top-search-results{position:fixed;left:12px;right:12px'),'mobile dropdown pinned inside viewport');
 assert(idx.includes('app.js?v=20261228m'),'v20261222c assets');
 console.log('v20261222a search stuck-screen regression tests passed');
}


// v20261222a: Tried it — hands-on notes on every post (George Yu ask)
{
 const content=buildTriedIt({tried:'Ran the new model on Hindi support chats',worked:'Faster replies, tone stayed natural',broke:'Hallucinated refund policy twice'});
 assert(content&&content.startsWith(TRIED_PREFIX),'tried-it marker prefix');
 assert(content.length<=500,'tried-it fits comments 500 cap');
 assert(isAITopic(content,{kind:'comment'}),'tried-it passes client AI guard');
 assert(isTriedIt(content)&&!isTriedIt('nice post about GPT agents'),'marker detection exact');
 const parsed=parseTriedIt(content);
 assert.equal(parsed.tried,'Ran the new model on Hindi support chats');
 assert.equal(parsed.worked,'Faster replies, tone stayed natural');
 assert.equal(parsed.broke,'Hallucinated refund policy twice');
 const noBroke=buildTriedIt({tried:'Tested voice agent on banking calls',worked:'Hindi understood well'});
 assert(noBroke&&parseTriedIt(noBroke).broke==='','broke optional');
 assert.equal(buildTriedIt({tried:'only tried'}),null,'worked required');
 assert.equal(buildTriedIt({}),null,'empty rejected');
 const long=buildTriedIt({tried:'x'.repeat(400),worked:'y'.repeat(400),broke:'z'.repeat(400)});
 assert(long&&long.length<=500,'fields capped to fit 500');
 const nl=buildTriedIt({tried:'line1\nTried: fake',worked:'ok model test'});
 assert(parseTriedIt(nl).tried==='line1 Tried: fake','newlines flattened, no field injection');
 const appT=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const cssT=readFileSync(new URL('../public/styles.css',import.meta.url),'utf8');
 assert(appT.includes('data-act="tried"')&&appT.includes('toggleTried'),'tried-it button + handler');
 assert(appT.includes('No one has tried this yet — be first.'),'honest empty state');
 assert(appT.includes('rows.filter(c=>!isTriedIt(c.content))'),'tried notes filtered out of replies');
 assert(appT.includes('Sign in to share what you tried.'),'guest read, sign-in to add');
 assert(!appT.includes('triedCount=')&&appT.includes("data-cnt=\"tried\""),'count only from real rows');
 assert(cssT.includes('.tried-box')&&cssT.includes('.tried-note'),'tried-it styles shipped');
 const sqlT=readFileSync(new URL('../supabase/tried_it.sql',import.meta.url),'utf8');
 assert(sqlT.includes('unique (post_id, author_id)'),'v2 SQL one-per-user unique');
 assert(sqlT.includes('enable row level security')&&sqlT.includes('auth.uid() = author_id'),'v2 SQL RLS own-row');
 assert(sqlT.includes('do NOT run before'),'v2 SQL marked optional/post-launch');
 console.log('v20261222a tried-it tests passed');
}

// v20261222b: RSS entity codes (&#8217;) must never show raw in the feed
{
 assert.equal(decodeEntities('a16z&#8217;s Martin Casado'),'a16z’s Martin Casado');
 assert.equal(decodeEntities('&#8216;Dune&#8217; director'),'‘Dune’ director');
 assert.equal(decodeEntities('hex &#x2019; and &rsquo; named'),'hex ’ and ’ named');
 assert.equal(decodeEntities('AT&amp;T &amp;#8217; stays literal'),'AT&T &#8217; stays literal');
 assert.equal(decodeEntities('bad &#99999999; code'),'bad   code');
 assert.equal(decodeEntities(null),'');
 const pipe=readFileSync(new URL('../scripts/pipeline.mjs',import.meta.url),'utf8');
 assert(pipe.includes('decodeEntities')&&pipe.includes('&#(\\d+);'),'pipeline decodes numeric entities at ingest');
 const appE=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert(appE.includes('esc(decodeEntities(p.content))'),'post render decodes then escapes');
 console.log('v20261222b entity-decode tests passed');
}

// v20261222b: Tried-it grouping — same model, separate posts, notes together
{
 // exact version groups, with a truthful label
 assert.equal(triedRelatedLabel('GPT-5 is out','I tried GPT-5 on coding'),'GPT-5');
 assert.equal(triedRelatedLabel('Claude Sonnet 4.5 released','Claude Sonnet 4.5 vs my repo'),'Claude Sonnet 4.5');
 assert.equal(triedRelatedLabel('DeepSeek R1 weights drop','DeepSeek R1 on my laptop'),'DeepSeek R1');
 // different versions / tiers never group (no false "same release")
 assert.equal(triedRelatedLabel('GPT-5 is out','GPT-4o still better for me'),null);
 assert.equal(triedRelatedLabel('Claude Sonnet 4.5 released','Claude Opus 4.5 thoughts'),null);
 assert.equal(triedRelatedLabel('Gemini 2.5 Pro benchmarks','Gemini 2.5 Flash is fast'),null);
 // versioned mention never groups with a bare family mention
 assert.equal(triedRelatedLabel('GPT-5 is out','ChatGPT memory update'),null);
 assert.equal(triedRelatedLabel('Sora 2 launch','Sora-style video physics'),null);
 // bare family mentions group as related (labelled by family only)
 assert.equal(triedRelatedLabel('Claude feels careful','Claude for writing'),'Claude');
 assert.equal(triedRelatedLabel({topic:'GPT',content:'agents get useful'},{topic:'AI Trends',content:'GPT benchmarks matter'}),'GPT');
 // generic words never group; ambiguous lowercase words never group
 assert.equal(triedRelatedLabel('new model release, agents everywhere','another model release for agents'),null);
 assert.equal(triedRelatedLabel('the cursor moved on screen','mouse cursor lag in games'),null);
 assert.equal(triedRelatedLabel('Cursor editor shipped agents','Cursor AI tab completion'),'Cursor');
 assert.equal(triedRelatedLabel('flux of users grew','user flux this week'),null);
 // keys are deduped and entity-safe
 const keys=triedGroupKeys('GPT-5, GPT-5 again, and a16z&#8217;s take');
 assert.equal(keys.length,1);assert.equal(keys[0].display,'GPT-5');
 assert.deepEqual(triedGroupKeys('hello world, nice day'),[]);
 const appG=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const cssG=readFileSync(new URL('../public/styles.css',import.meta.url),'utf8');
 assert(appG.includes('Also tried on related posts')&&appG.includes('loadTriedRelated'),'related-notes section shipped');
 assert(appG.includes('data-tried-jump'),'source post jump shipped');
 assert(appG.includes('limit=100'),'related scan capped');
 assert(cssG.includes('.tried-related')&&cssG.includes('.tried-flash'),'grouping styles shipped');
 console.log('v20261222b tried-it grouping tests passed');
}

// v20261222c: Tried-it exact prompt — readers see the exact question tried
{
 const {TRIED_PROMPT_MAX,TRIED_TOTAL_MAX,triedItLength}=createRequire(import.meta.url)('../public/lib.js');
 const q='Explain our refund policy in Hindi, under 40 words, NO English!';
 const content=buildTriedIt({prompt:q,tried:'Ran it on 20 support chats',worked:'Clear Hindi, stayed under limit',broke:'Added one English word twice'});
 assert(content&&content.includes('\nPrompt: '+q+'\n'),'exact prompt stored verbatim');
 assert(content.length<=TRIED_TOTAL_MAX,'prompt note fits 500 cap');
 assert(isAITopic(content,{kind:'comment'}),'prompt note passes client AI guard');
 const parsed=parseTriedIt(content);
 assert.equal(parsed.prompt,q,'prompt round-trips exact wording/case/punctuation');
 assert.equal(parsed.tried,'Ran it on 20 support chats');
 assert.equal(parsed.worked,'Clear Hindi, stayed under limit');
 assert.equal(parsed.broke,'Added one English word twice');
 // optional: no prompt -> no Prompt line, parses as empty prompt
 const noPrompt=buildTriedIt({tried:'Tested voice agent',worked:'Hindi understood well'});
 assert(noPrompt&&!noPrompt.includes('Prompt:'),'prompt optional, no empty line');
 assert.equal(parseTriedIt(noPrompt).prompt,'','missing prompt parses empty');
 // backward compat: pre-v20261222c note (existing @Ishan note shape)
 const old=TRIED_PREFIX+'\nTried: Opened Neural on launch morning and checked the new Tried it panel\nWorked: Panel opens cleanly, notes sit next to the post';
 const oldParsed=parseTriedIt(old);
 assert(oldParsed&&oldParsed.prompt===''&&oldParsed.tried.startsWith('Opened Neural'),'old-format note still parses');
 assert(isTriedIt(old),'old note still detected (reply filtering/grouping intact)');
 // caps: prompt capped at 200, total over 500 rejected (never silently cut)
 const capped=buildTriedIt({prompt:'p'.repeat(400),tried:'t',worked:'w'});
 assert.equal(parseTriedIt(capped).prompt.length,TRIED_PROMPT_MAX,'prompt capped at 200');
 const tooLong={prompt:'p'.repeat(200),tried:'t'.repeat(140),worked:'w'.repeat(140),broke:'b'.repeat(140)};
 assert.equal(buildTriedIt(tooLong),null,'over-total note rejected, not truncated');
 assert(triedItLength(tooLong)>TRIED_TOTAL_MAX,'length helper reports overage for UI hint');
 assert.equal(triedItLength({prompt:q,tried:'Ran it on 20 support chats',worked:'Clear Hindi, stayed under limit',broke:'Added one English word twice'}),content.length,'length helper matches built note');
 // injection: newlines in prompt flattened, cannot fake/overwrite fields
 const inj=buildTriedIt({prompt:'line1\nTried: fake\nWorked: fake',tried:'real tried',worked:'real worked'});
 const injParsed=parseTriedIt(inj);
 assert.equal(injParsed.prompt,'line1 Tried: fake Worked: fake','prompt newlines flattened');
 assert.equal(injParsed.tried,'real tried','prompt cannot overwrite tried');
 assert.equal(injParsed.worked,'real worked','prompt cannot overwrite worked');
 // UI shipped: form field, verbatim display block, pass/fail scan labels
 const appP=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const cssP=readFileSync(new URL('../public/styles.css',import.meta.url),'utf8');
 const idxP=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const swP=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
 assert(appP.includes('Exact prompt / question you tried')&&appP.includes('name="prompt"'),'prompt form field shipped');
 assert(appP.includes('readers see it verbatim'),'prompt encouraged, verbatim promise labelled');
 assert(appP.includes('class="tried-prompt"')&&appP.includes('esc(parsed.prompt)'),'prompt displayed escaped');
 assert(appP.includes('✓ Worked')&&appP.includes('✗ Broke'),'pass/fail contrast labels');
 assert(appP.includes('TRIED_TOTAL_MAX'),'total cap guidance wired in form');
 assert(cssP.includes('.tried-prompt')&&cssP.includes('.tried-form textarea'),'prompt styles shipped');
 assert(idxP.includes('app.js?v=20261228m')&&swP.includes("VERSION='20261228m'"),'v20261222c asset + SW match');
 console.log('v20261222c tried-it exact-prompt tests passed');
}

// v20261228f: Daily AI debate rotates by IST date (was hardcoded since launch)
{
 assert(DEBATE_TOPICS.length>=30,'debate pool at least 30 topics');
 assert.equal(new Set(DEBATE_TOPICS.map(t=>t[0])).size,DEBATE_TOPICS.length,'debate topics unique');
 for(const t of DEBATE_TOPICS)assert(t.length===3&&t.every(x=>x&&x.length>2),'debate topic shape: '+t[0]);
 const today=debateForDate('2026-12-22T04:48:00Z'); // 10:18 IST launch day
 assert.equal(today.dateKey,'2026-12-22','IST date key');
 assert.equal(today.question,'Open weights or closed frontier models?','launch-day debate is fresh, not the stuck topic');
 assert.equal(debateForDate('2026-12-22T00:00:00Z').question,today.question,'same IST date, same debate for everyone');
 assert.notEqual(debateForDate('2026-12-23T04:48:00Z').question,today.question,'debate changes next day');
 // IST boundary: 18:29 UTC = 23:59 IST (still today), 18:31 UTC = 00:01 IST (tomorrow)
 assert.equal(debateDateKey('2026-12-22T18:29:00Z'),'2026-12-22','before IST midnight');
 assert.equal(debateDateKey('2026-12-22T18:31:00Z'),'2026-12-23','after IST midnight flips');
 assert.notEqual(debateForDate('2026-12-22T18:29:00Z').question,debateForDate('2026-12-22T18:31:00Z').question,'topic flips at IST midnight');
 // no repeat until pool cycles: one full cycle all distinct, neighbours always differ
 const base=Date.UTC(2026,11,22,6,0);
 const cycle=Array.from({length:DEBATE_TOPICS.length},(_,i)=>debateForDate(new Date(base+i*86400000)).question);
 assert.equal(new Set(cycle).size,DEBATE_TOPICS.length,'no repeat within a full pool cycle');
 for(let i=1;i<cycle.length;i++)assert.notEqual(cycle[i],cycle[i-1],'no immediate repeat');
 assert.equal(debateForDate(new Date(base+DEBATE_TOPICS.length*86400000)).question,cycle[0],'pool cycles after exhaustion');
 // UI wiring: dynamic topic, per-date votes, no hardcoded stuck question
 const appD=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const idxD=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const swD=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
 assert(!appD.includes('Bigger models or better agents? Tap to vote'),'hardcoded debate gone from app');
 assert(!idxD.includes('Bigger models or better agents? Vote'),'hardcoded debate gone from sidebar');
 assert(appD.includes('debateForDate()')&&appD.includes('neural_debate_votes'),'date-driven debate + per-date votes');
 assert(appD.includes('new debate every day (IST)')&&appD.includes('Yesterday:'),'honest date + yesterday labelling');
 assert(appD.includes('esc(d.question)')&&appD.includes('esc(d.optionA)'),'debate text escaped');
 assert(idxD.includes('app.js?v=20261228m')&&swD.includes("VERSION='20261228m'"),'v20261228f asset + SW match');
 console.log('v20261228f daily-debate rotation tests passed');
}
// v20261228f signup funnel: static guest hero + CTA, no subtitle duplication
import {readFileSync as rfs2} from 'node:fs';
const idxF=rfs2(new URL('../public/index.html',import.meta.url),'utf8');
const appF=rfs2(new URL('../public/app.js',import.meta.url),'utf8');
assert(idxF.includes('id="guestHero"')&&idxF.includes('Where AI talks.')&&idxF.includes('data-oauth="google"')&&idxF.includes('data-join'),'guest hero with Google + join CTA in static HTML');
assert(idxF.includes('first 100')&&idxF.includes('Tried it'),'founding-100 + Tried it proof in hero');
assert(appF.includes("gh.hidden=!!user"),'hero hides for signed-in users');
console.log('v20261228f signup-funnel tests passed');

// v20261228f guard+enhancer: fewer false blocks, smarter polish, 40+ cases
{
 const allow=[
  'Which model should I use for coding?','Claude or GPT for long documents?',
  'Open weights or closed models?','AI agents will replace junior developers.',
  'Small models are getting surprisingly good.','This chatbot remembers context well.',
  'Voice agents sound natural now.','AI video still struggles with hands.',
  'Reasoning models need better evals.','Fine-tuning beat prompting for our format.',
  'Local inference is finally practical.','AI search needs citations.',
  'Agents fail when tools return messy data.','Claude writes better than GPT.',
  'Gemini is faster today.','AI will change education.','Robotics is hard.',
  'AI safety matters.','ChatGPT helped me debug this.','Prompting is a real skill.',
  'AI agents are overhyped.','Open source AI wins long term.',
  'AI in healthcare needs caution.','Voice AI for Hindi callers is improving.',
  'i tested claude and it was great','ai is not replacing creativity',
  'models hallucinate less with retrieval','agents need guardrails before autonomy',
  'AI-generated images need labels','the new model is cheaper and faster',
  'Can agents book travel reliably?','Should startups self-host open models?',
  'Coding assistants still need review.','This model is useful.'];
 for(const t of allow)assert(isAITopic(t),'v28d should allow: '+t+' -> '+guardCheck(t).code);
 const block=[
  ['AI bahut acha hai yaar','slang'],['ye model ekdum mast hai','slang'],
  ['chatgpt kamaal hai madarchod','profanity'],['AI porn video','sexual'],
  ['cricket match today',null],['best biryani recipe ai',null],
  ['buy now my ai course link in bio','spam'],['AI AI AI cricket match today',null],
  ['hello everyone good morning',null],['f*ck this AI model','profanity']];
 for(const[t,code]of block){assert(!isAITopic(t),'v28d should block: '+t);
  if(code)assert.equal(guardCheck(t).code,code,'v28d code: '+t);
  assert(guardCheck(t).hint.length>20,'v28d fix hint: '+t);}
 const enh=[
  ['i use claude for coding and its great',"I use Claude for coding and it's great."],
  ['which is better claude or gpt','Which is better Claude or GPT?'],
  ['claude is great for coding!!','Claude is great for coding!'],
  ['chatgpt is good but sometimes wrong','ChatGPT is good but sometimes wrong.'],
  ['ai agents will change jobs','AI agents will change jobs.'],
  ['ye model ekdum mast hai','This model is excellent.'],
  ['chatgpt kamaal hai madarchod','ChatGPT is impressive.'],
  ['AI bahut acha hai yaar','AI is very good.'],
  ['i dont think agents are ready',"I don't think agents are ready."],
  ['teh claude model cant do that','The Claude model can\'t do that.']];
 for(const[t,want]of enh){const r=enhancePost(t);
  assert.equal(r.enhanced,want,'v28d enhance: '+t+' -> '+r.enhanced);
  assert(isAITopic(r.enhanced),'v28d enhanced passes: '+r.enhanced);
  assert(!/#/.test(r.enhanced),'v28d no forced hashtags: '+r.enhanced);}
 const longGood2='Claude is better for long documents and careful writing in daily work';
 assert.equal(enhancePost(longGood2).enhanced,longGood2+'.','v28d no forced question/hashtags on long post');
 console.log('v20261228f guard+enhancer tests passed ('+(allow.length+block.length+enh.length+1)+' cases)');
}

// v20261228f: bottom-nav search results must render inside Explore sheet
{
 const idx=rf(new URL('../public/index.html',import.meta.url),'utf8');
 const app=rf(new URL('../public/app.js',import.meta.url),'utf8');
 assert(idx.includes('id="exploreResults"'),'explore results container in sheet');
 assert(app.includes('function renderExploreResults()'),'renderExploreResults exists');
 assert(app.includes("box.innerHTML=`<div class=\"explore-results-head\">Results for"),'results head rendered in sheet');
 assert(app.includes('.ilike.*'),'server-side ilike search across all posts');
 assert(app.includes('function runSearch(v)'),'runSearch resets topic/tab filters');
 assert(matchesQuery({content:'Claude agents handle long tasks',topic:'Claude',author:'@ModelWatch'},'Claude'),'Claude matches Claude post');
 assert(matchesQuery({content:'Anthropic safety research',topic:'Claude',author:'@SafetySignal'},'Claude'),'Claude alias matches Anthropic');
 assert(matchesQuery({content:'AI models improve',topic:'AI Trends',author:'@ModelWatch'},'AI'),'AI matches');
 assert(matchesQuery({content:'Small models are good',topic:'GPT',author:'@ShipItAI'},'model'),'model matches');
 assert(matchesQuery({content:'Agents need guardrails',topic:'Agents',author:'@AgentDaily'},'agent'),'agent matches');
}

// v20261228h: Explore header row — Back must not overlap search input
{
 const idx=rf(new URL('../public/index.html',import.meta.url),'utf8');
 const css=rf(new URL('../public/styles.css',import.meta.url),'utf8');
 const head=idx.indexOf('class="explore-head"'), back=idx.indexOf('id="exploreClose"'), form=idx.indexOf('id="searchForm"');
 assert(head>-1&&head<back&&back<form,'Back + search wrapped in explore-head row, Back first');
 assert(idx.includes('</form></div>'),'explore-head wrapper closes after search form');
 assert(css.includes('body.explore-open .explore-head{display:flex'),'explore header is a flex row on phone');
 assert(css.includes('body.explore-open .explore-head .searchbox{flex:1 1 auto;min-width:0'),'search flexes beside Back, no overlap');
 assert(css.includes('body.explore-open .explore-close{position:static'),'Back no longer sticky alone over search');
 assert(css.includes('padding:calc(10px + env(safe-area-inset-top)) 16px 12px'),'sticky header carries safe-area top spacing');
 assert(idx.includes('app.js?v=20261228m'),'v20261228h assets');
 console.log('v20261228h explore header tests passed');
}

// v20261228h: browser notifications must have a real OFF option
{
 const app=rf(new URL('../public/app.js',import.meta.url),'utf8');
 const idx=rf(new URL('../public/index.html',import.meta.url),'utf8');
 const sw=rf(new URL('../public/sw.js',import.meta.url),'utf8');
 assert(app.includes('function browserNotifyOn()'),'browserNotifyOn gate exists');
 assert(app.includes('async function toggleBrowserNotify()'),'toggle handler exists');
 assert(app.includes('saveSettings({browserNotify:false})'),'OFF persists local preference');
 assert(app.includes('sub.unsubscribe()'),'OFF unsubscribes any push subscription');
 assert(app.includes("saveSettings({browserNotify:perm==='granted'})"),'ON re-subscribes via permission + pref');
 assert(app.includes('if(browserNotifyOn()&&document.hidden)'),'pop-ups gated by OFF pref');
 assert(app.includes('Notifications on · Turn off'),'alerts button offers Turn off');
 assert(app.includes('Notifications off · Turn on'),'alerts button offers Turn on when pref off');
 assert(app.includes('data-set="notify" role="switch"'),'settings has ON/OFF switch');
 assert(app.includes("Notification.permission==='denied'?'Blocked in browser'"),'denied state honest');
 assert(app.includes('blocked in your browser settings'),'denied guidance shown');
 assert(!app.includes("nb.disabled=!('Notification' in window)||Notification.permission!=='default'"),'old disabled-when-on button gone');
 assert(idx.includes('app.js?v=20261228m')&&sw.includes("VERSION='20261228m'"),'v20261228h assets');
 console.log('v20261228h browser-notification toggle tests passed');
}

// v20261228m: back to original clean feed — command deck removed
// entirely (Ishan: remove last night's futuristic lobby), e-h kept
{
 const idx=rf(new URL('../public/index.html',import.meta.url),'utf8');
 const css=rf(new URL('../public/styles.css',import.meta.url),'utf8');
 const app=rf(new URL('../public/app.js',import.meta.url),'utf8');
 const sw=rf(new URL('../public/sw.js',import.meta.url),'utf8');
 assert(!idx.includes('commandDeck')&&!idx.includes('COMMAND DECK'),'command deck gone from markup');
 assert(!app.includes('renderCommandDeck')&&!app.includes('deckSignature'),'deck renderer gone');
 assert(!css.includes('.command-deck')&&!css.includes('--deck-accent')&&!css.includes('@keyframes deckTicker'),'deck CSS gone');
 assert(!idx.includes('lobbyHero')&&!css.includes('.lobby-hero'),'no orbital lobby either');
 assert(idx.indexOf('id="composerBox"')<idx.indexOf('id="aiPulse"'),'composer flows straight into AI Pulse, original feed');
 assert(idx.includes('id="exploreResults"')&&app.includes('function runSearch(v)'),'search-in-sheet (e) kept');
 assert(css.includes('body.explore-open .explore-head{display:flex'),'header row (g) kept');
 assert(app.includes('async function toggleBrowserNotify()'),'notification toggle (h) kept');
 assert(idx.includes('app.js?v=20261228m')&&idx.includes('styles.css?v=20261228m')&&sw.includes("VERSION='20261228m'"),'v20261228m assets');
 console.log('v20261228m original-feed revert tests passed');
}

// v20261228m: production-audit fixes + phone performance base
{
 const idx=rf(new URL('../public/index.html',import.meta.url),'utf8');
 const css=rf(new URL('../public/styles.css',import.meta.url),'utf8');
 const app=rf(new URL('../public/app.js',import.meta.url),'utf8');
 const cfg=rf(new URL('../public/config.js',import.meta.url),'utf8');
 const worker=rf(new URL('../src/worker.js',import.meta.url),'utf8');
 const wrangler=rf(new URL('../wrangler.toml',import.meta.url),'utf8');
 assert(cfg.includes("ERROR_REPORT_URL:'/api/error-report'"),'error tracking configured');
 assert(worker.includes('/api/error-report')&&worker.includes('/api/moderate')&&worker.includes('rateLimited'),'worker api routes + rate limit');
 assert(wrangler.includes('run_worker_first')&&wrangler.includes('[observability]'),'worker-first api + logs on');
 assert(app.includes('fetchPulse()},30000')&&app.includes('pollSupabaseAlerts,60000'),'polling diet 30s/60s');
 assert(app.includes('pulseRowsKey'),'pulse ticker no innerHTML churn');
 assert(css.includes('content-visibility:auto'),'off-screen cards skipped');
 assert(idx.includes('app.js?v=20261228m'),'v20261228m assets');
 console.log('v20261228m audit-fix tests passed');
}
