// Neural Social shared logic: AI-only guard + alias search (browser + Node tests)
//
// Guard design (mirrored server-side in supabase/ai_guard.sql):
//  - AI terms are scored by DISTINCT matches, so repeating "AI AI AI"
//    adds nothing (word stuffing is detected and blocked).
//  - A post needs meaningful AI context: a named model/concept plus a
//    context word (release, training, safety, predict, build, ...),
//    or several distinct AI concepts. A lone buzzword is not enough.
//  - Blocked topics (sports, food, politics, crypto, spam/sales, gossip)
//    raise the bar sharply: cross-topic posts only pass when the AI
//    substance clearly outweighs the blocked topic, e.g. "machine
//    learning models predicting cricket outcomes from ball-by-ball data"
//    passes, "AI AI cricket match today" does not.
//  - Hard spam/sales phrases (buy now, guaranteed profit, DM me, ...)
//    are always blocked.
const ALIASES={gpt:['gpt','chatgpt','openai'],chatgpt:['gpt','chatgpt','openai'],openai:['gpt','chatgpt','openai'],claude:['claude','anthropic'],anthropic:['claude','anthropic'],gemini:['gemini','google ai','bard'],llama:['llama','meta ai'],sora:['sora','openai video']};

const STRONG_AI_TERMS=['artificial intelligence','generative ai','genai','large language model','language model','llm','llms','chatgpt','gpt','openai','claude','anthropic','gemini','llama','mistral','deepseek','grok','sora','perplexity','copilot','midjourney','stable diffusion','diffusion model','machine learning','deep learning','neural network','transformer','multimodal','ai agent','ai agents','agentic','voice ai','video ai','image generation','text to image','text to video','speech recognition','computer vision','natural language processing','nlp','retrieval augmented','embedding','embeddings','fine-tuning','finetuning','inference','ai model','ai models','foundation model','open weights','open-weight','ai safety','ai alignment','ai regulation','ai act','deepfake','deepfakes','ai chip','ai chips','nvidia','hugging face','ai tool','ai tools','ai assistant','ai chatbot','chatbot','prompt engineering','ai research','robotics','humanoid robot','ai video','ai voice','ai generated','ai-generated','synthetic media','c2pa','watermarking'];
const MEDIUM_AI_TERMS=['agent','agents','model','models','prompt','prompts','robot','robots','automation','automated','dataset','datasets','benchmark','benchmarks','training data','token','tokens','context window','hallucination','hallucinations','alignment','gpu','gpus','chip','chips','semiconductor','semiconductors','open source','neural','algorithm','algorithms','data science','rag','quantization','latency','evals','eval','guardrails','workflow','workflows'];
const WEAK_AI_TERMS=['ai'];
const AI_TERMS=[...new Set([...WEAK_AI_TERMS,...MEDIUM_AI_TERMS,...STRONG_AI_TERMS])];

// Words that show the AI term is actually being discussed, not dropped in.
const CONTEXT_TERMS=['release','released','launch','launched','update','updates','research','study','studies','safety','policy','regulation','regulations','ethics','ethical','build','building','built','code','coding','generate','generated','generates','predict','predicts','prediction','predictions','analyse','analyze','analysis','detect','detection','train','training','deploy','deployed','tool','tools','app','apps','product','future','impact','transform','change','changes','vs','versus','compare','compared','better','faster','cheaper','accuracy','fail','fails','failure','trust','risk','risks','jobs','work','creator','creators','video','voice','image','images','language','hindi','india','improving','improve','improves','win','wins','guide','tips','how','why','what','data','compute','cost','costs','price','open','closed','local','on-device','privacy','consent','misinformation','fraud','hallucinated','tested','testing','review','workflow','task','tasks','delegate','autonomy','guardrails','sources','cited','reasoning','memory','context','multimodal','real-time','latency','scale','users','business','startup','startups','enterprise','developers','developer'];

const BLOCKED_CATEGORIES={
 sports:{label:'sports',terms:['cricket','ipl','football','soccer','tennis','basketball','baseball','olympics','wicket','batsman','bowler','goalkeeper','premier league','world cup','live score','match score','kohli','dhoni','messi','ronaldo','fifa','badminton','kabaddi']},
 food:{label:'food',terms:['biryani','recipe','recipes','pizza','burger','restaurant','restaurants','cooking','chef','paneer','dosa','delicious','tasty','menu','diet plan','foodie','street food']},
 politics:{label:'politics',terms:['election','elections','vote for','voting for','campaign rally','political party','bjp','congress party','modi','rahul gandhi','trump','biden','parliament','rally','manifesto','vote bank']},
 crypto_finance:{label:'crypto / finance',terms:['bitcoin','crypto','cryptocurrency','ethereum','trading signal','trading signals','stock tip','stock tips','share market tip','forex','nft','memecoin','pump and dump','invest now','crypto coin']},
 gambling:{label:'gambling',terms:['casino','betting','bet now','lottery','gambling','jackpot','betting tips','satta']},
 gossip:{label:'entertainment / gossip',terms:['bollywood','movie review','box office','celebrity','dating','girlfriend','boyfriend','horoscope','astrology','vastu','gossip','reality show']},
 lifestyle:{label:'off-topic lifestyle',terms:['birthday wishes','good morning everyone','holiday photos','travel vlog','fashion sale','wedding photos','party tonight']}
};
// Sales/spam intent: blocked no matter how much AI vocabulary is stuffed in.
const HARD_SPAM=['buy now','order now','shop now','dm me','whatsapp me','whatsapp us','link in bio','promo code','discount code','guaranteed profit','guaranteed returns','double your money','free money','earn money online','make money fast','free followers','followers for sale','limited offer','sale ends','click the link','join my telegram','telegram channel for tips'];

const escRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const termRe=t=>new RegExp('\\b'+escRe(t)+'\\b','g');
function distinctMatches(text,terms){return terms.filter(t=>termRe(t).test(text));}
function occurrences(text,term){const m=text.match(termRe(term));return m?m.length:0;}

const REWRITE_HINT='Try: “How would GPT / an AI agent change this?” — name a model or tool and what it actually does.';
function guardCheck(rawText,opts={}){
 const kind=opts.kind||'post';
 const text=String(rawText||'').toLowerCase().replace(/https?:\/\/\S+/g,' ');
 const words=text.match(/[a-z0-9][a-z0-9'-]*/g)||[];
 const wordCount=words.length;
 const strong=distinctMatches(text,STRONG_AI_TERMS);
 const medium=distinctMatches(text,MEDIUM_AI_TERMS);
 const weak=distinctMatches(text,WEAK_AI_TERMS);
 const context=distinctMatches(text,CONTEXT_TERMS);
 const aiScore=Math.min(12,strong.length*3+medium.length*2+weak.length);
 const distinctAI=strong.length+medium.length+weak.length;

 const blockedHits={};let blockedScore=0,topCategory=null,topHits=[];
 for(const[key,cat]of Object.entries(BLOCKED_CATEGORIES)){
  const hits=distinctMatches(text,cat.terms);
  if(hits.length){blockedHits[key]=hits;blockedScore+=hits.length*2;
   if(hits.length>topHits.length){topCategory=key;topHits=hits;}}
 }
 const spam=distinctMatches(text,HARD_SPAM);
 // Stuffing: same AI buzzword repeated, or AI tokens dominate a thin post.
 const aiTokenCount=['ai','gpt','chatgpt','claude','model','models','agent','agents'].reduce((n,t)=>n+occurrences(text,t),0);
 const repeatedAI=['ai','gpt','chatgpt','claude','model','agent'].some(t=>occurrences(text,t)>=3);
 const contentWords=new Set(words.filter(w=>w.length>2&&!AI_TERMS.includes(w))).size;
 const stuffed=repeatedAI||(wordCount>=8&&aiTokenCount>=4&&aiTokenCount/wordCount>0.35&&contentWords<8);

 const result=(allowed,code,reason,hint)=>({allowed,code,reason,hint:hint||REWRITE_HINT,
  score:aiScore-context.length*0+context.length-blockedScore,aiScore,contextScore:context.length,
  blockedScore,category:topCategory,matchedAI:[...strong,...medium,...weak],
  matchedBlocked:topHits,stuffed});

 if(!wordCount)return result(false,'empty','Write something about AI first.','Name a model, agent, or AI trend — e.g. “GPT agents are…”');
 if(spam.length)return result(false,'spam',
  'Blocked: this looks like spam / selling (“'+spam[0]+'”), which is not allowed on Neural.',
  'Remove the sales pitch, links and promises. Post the AI idea itself — what the model/tool does and why it matters.');
 if(stuffed&&(blockedScore>0||contentWords<5))return result(false,'stuffing',
  'Blocked: repeating AI words does not make this an AI post.',
  REWRITE_HINT);
 if(aiScore===0){
  // Short conversational replies are fine under an AI post, as long as
  // they bring no blocked topic or spam with them.
  if(kind==='comment'&&blockedScore===0&&wordCount<=14)return result(true,'ok','AI topic ✓','');
  return result(false,'no_ai',
   topCategory?('Blocked: this is about '+BLOCKED_CATEGORIES[topCategory].label+', not AI. Neural is AI-only.')
              :'Blocked: no AI topic found. Neural is AI-only.',
   REWRITE_HINT);
 }
 if(blockedScore>0){
  // Cross-topic posts must be substantively about the AI side.
  const substantive=aiScore>=5&&strong.length>=1&&context.length>=2&&aiScore>blockedScore;
  if(!substantive)return result(false,'blocked_topic',
   'Blocked: this reads as '+BLOCKED_CATEGORIES[topCategory].label+', not AI — adding an AI word is not enough.',
   'Reframe around the AI with specifics: how a model/agent/tool analyses, predicts, builds or affects this — e.g. the data, model and result.');
  return result(true,'ok','AI topic ✓','');
 }
 const meaningful=(strong.length>=1&&(context.length>=1||medium.length>=1||wordCount>=7))
  ||(aiScore>=4&&context.length>=1)
  ||(distinctAI>=2&&context.length>=1&&wordCount>=4)
  ||(weak.length>=1&&context.length>=2&&wordCount>=4);
 if(!meaningful)return result(false,'vague',
  'Blocked: too vague — say what the AI actually does.',
  'Add a specific angle: a release, benchmark, use case, risk or comparison. '+REWRITE_HINT);
 return result(true,'ok','AI topic ✓','');
}
function isAITopic(text,opts){return guardCheck(text,opts).allowed;}
// Verified-badge applications: categories + proof-link validation.
// Proof must be an https link to an official account/site the applicant
// controls (official X / LinkedIn / website); admin checks it manually
// and may ask for a code posted/DM'd from that account before approving.
const VERIFY_CATEGORIES=['AI founder','AI researcher','AI creator','AI company','Other AI professional'];
function isValidProofUrl(raw){
 const s=String(raw||'').trim();
 if(!s||s.length>500||/\s/.test(s))return false;
 try{const u=new URL(s);
  return u.protocol==='https:'&&u.hostname.includes('.')&&!u.username&&!u.password;
 }catch{return false;}
}
function expandQuery(q){q=String(q||'').trim().toLowerCase().replace(/^#/,'');if(q.length<2)return[];const base=q.replace(/-\d+(\.\d+)?$/,'');return [...new Set([q,base,...(ALIASES[q]||[]),...(ALIASES[base]||[])])];}
function matchesQuery(post,q){const terms=expandQuery(q);if(!terms.length)return true;const hay=(post.content+' '+(post.topic||'')+' '+(post.author||'')).toLowerCase();return terms.some(t=>hay.includes(t));}
// ---- AI prompt enhancer (composer) ----
// Rule-based, client-side: casual or vague text is reframed with a real
// AI angle so it passes the AI-only guard, without inventing facts —
// templates ask questions / name the AI angle, they never add claims,
// numbers or names that were not in the author's text. Already-good
// posts are only polished (casing, punctuation, question, hashtags).
// Hinglish input stays Hinglish. Result is verified with guardCheck.
const ENHANCE_TOPIC_RULES=[
 ['GPT','GPT',['#GPT','#ChatGPT'],/\b(gpt|chatgpt|openai|sora)\b/],
 ['Claude','Claude',['#Claude','#Anthropic'],/\b(claude|anthropic)\b/],
 ['Gemini','Gemini',['#Gemini','#GoogleAI'],/\b(gemini|bard)\b/],
 ['Voice AI','voice AI',['#VoiceAI','#AIVoice'],/\b(voice ai|ai voice|speech|text to speech|tts|elevenlabs|audio model)\b/],
 ['Video AI','video AI',['#VideoAI','#AIVideo'],/\b(video ai|ai video|text to video|video generation|runway|kling|veo)\b/],
 ['Robots','robots',['#Robotics','#HumanoidRobots'],/\b(robot|robots|robotics|humanoid)\b/],
 ['Open Source','open source AI',['#OpenSource','#OpenWeights'],/\b(open source|open weights|open-weight|llama|mistral|deepseek|hugging face)\b/],
 ['Chips','AI chips',['#AIChips','#Semiconductors'],/\b(ai chip|ai chips|gpu|gpus|nvidia|semiconductor|tpu)\b/],
 ['Policy','AI policy',['#AIPolicy','#AISafety'],/\b(ai regulation|ai act|ai safety|deepfake|deepfakes|watermarking|ai policy|alignment)\b/],
 ['Agents','AI agents',['#AIAgents','#Automation'],/\b(ai agent|ai agents|agentic|agents|automation|chatbot|ai assistant|copilot)\b/],
];
function detectEnhanceTopic(text){
 const t=String(text||'').toLowerCase();
 for(const[topic,label,tags,re]of ENHANCE_TOPIC_RULES)
  if(re.test(t))return{topic,label,tags,specific:true};
 return{topic:'AI Trends',label:'AI',tags:['#AI','#AITrends'],specific:false};
}
const HINGLISH_WORDS=['hai','hain','kya','mera','meri','mujhe','bahut','bohot','acha','accha','kaise','kyun','kyu','nahi','nhi','bhi','aur','mein','karo','karna','hoga','chahiye','wala','wali','yaar','bhai','aaj','padhai','dukaan','naukri','gaana','kahan','kaisa','lagta','raha','rahi','gaya','kar','se','ka','ki','ke','ko','par','tha','thi','abhi','phir','matlab','sahi','galat','kaam'];
function isHinglish(text){
 const words=new Set(String(text||'').toLowerCase().match(/[a-z]+/g)||[]);
 const hits=HINGLISH_WORDS.filter(w=>words.has(w));
 return hits.length>=2||hits.some(w=>['yaar','bhai','padhai','dukaan','naukri','gaana','chahiye','mujhe'].includes(w));
}
const capFirst=s=>s?s.charAt(0).toUpperCase()+s.slice(1):s;
function fixModelCasing(s){
 return s.replace(/\bchatgpt\b/gi,'ChatGPT').replace(/\bgpt\b/gi,'GPT')
  .replace(/\bclaude\b/gi,'Claude').replace(/\bgemini\b/gi,'Gemini')
  .replace(/\bopenai\b/gi,'OpenAI').replace(/\banthropic\b/gi,'Anthropic')
  .replace(/\bllama\b/gi,'Llama').replace(/\bnvidia\b/gi,'NVIDIA')
  .replace(/\bai\b/gi,'AI');
}
// Clean author text for embedding in a template: drop URLs, sales
// phrases and hashtags, collapse repeated words, keep at most one
// standalone "AI" (repeated AI words trip the guard's stuffing rule).
function cleanForEnhance(text){
 let s=String(text||'').replace(/https?:\/\/\S+/gi,' ');
 for(const p of HARD_SPAM)s=s.replace(new RegExp('\\b'+escRe(p)+'\\b','gi'),' ');
 s=s.replace(/#[^\s#]+/g,' ').replace(/\s+/g,' ').trim()
  .replace(/^[\s.!?,;:\-–—]+|[\s.!?,;:\-–—]+$/g,'');
 const buzzSeen=new Set();let prev='';
 s=s.split(' ').filter(w=>{
  const k=w.toLowerCase().replace(/[^a-z0-9'-]/g,'');
  if(k&&k===prev)return false; // collapse "very very" style repeats
  prev=k;
  if(['ai','gpt','chatgpt','claude','model','agent'].includes(k)){
   if(buzzSeen.has(k))return false;buzzSeen.add(k);}
  return true;
 }).join(' ');
 if(s.length>170){s=s.slice(0,170);s=s.slice(0,s.lastIndexOf(' ')).trim();}
 return fixModelCasing(s);
}
const embedOrig=text=>capFirst(cleanForEnhance(text));
// Casual subjects -> AI angle. Templates keep the author's words first,
// then ask the AI question; none of them assert new facts.
const ENHANCE_ANGLES=[
 {key:'sports',topic:'AI Trends',label:'Sports analytics',subject:'This match',
  terms:['cricket','ipl','football','soccer','tennis','basketball','olympics','wicket','batsman','bowler','world cup','kohli','dhoni','messi','ronaldo','fifa','badminton','kabaddi','match'],
  en:o=>`${o} — can machine learning models predict the result from ball-by-ball data? Neural network analysis is changing how fans read the game, but accuracy still has limits. What's your take? #MachineLearning`,
  hi:o=>`${o} — kya machine learning models ball-by-ball data se result predict kar sakte hain? Neural network analysis fans ka game samajhna badal raha hai, par accuracy ki limit hai. Aapka kya take hai? #MachineLearning`},
 {key:'food',topic:'AI Trends',label:'AI in the kitchen',subject:'This recipe',
  terms:['biryani','recipe','recipes','pizza','burger','restaurant','cooking','chef','paneer','dosa','delicious','tasty','foodie','street food','khana'],
  en:o=>`${o} — could a chatbot generate this well, or would the language model hallucinate the ingredients? Generative AI in the kitchen is fun, but accuracy and trust matter. Would you try it? #GenerativeAI`,
  hi:o=>`${o} — kya chatbot ye sahi se generate kar payega, ya language model ingredients hallucinate kar dega? Kitchen mein generative AI mazedaar hai, par accuracy aur trust zaroori hai. Aap try karoge? #GenerativeAI`},
 {key:'movies',topic:'Video AI',label:'Video AI',subject:'This film',
  terms:['movie','film','bollywood','box office','actor','actress','celebrity','series','trailer','movie review'],
  en:o=>`${o} — this is where video generation and deepfake detection get interesting: synthetic media tools can now create scenes, so watermarking and trust matter more than ever. What's your take? #VideoAI`,
  hi:o=>`${o} — yahi woh jagah hai jahan video generation aur deepfake detection interesting ho jata hai: synthetic media tools ab scenes bana sakte hain, isliye watermarking aur trust pehle se zyada zaroori hai. Aapka kya take hai? #VideoAI`},
 {key:'music',topic:'Voice AI',label:'Voice AI',subject:'This song',
  terms:['music','song','songs','singer','gaana','playlist'],
  en:o=>`${o} — voice AI and generative AI are changing how songs get made: creators can generate, remix and test ideas faster. Where does the human artist still win? #VoiceAI`,
  hi:o=>`${o} — voice AI aur generative AI gaane banane ka tareeka badal rahe hain: creators generate, remix aur ideas faster test kar sakte hain. Human artist ab bhi kahan jeet-ta hai? #VoiceAI`},
 {key:'politics',topic:'Policy',label:'Deepfakes & policy',subject:'This election',
  terms:['election','elections','vote for','voting for','campaign rally','political party','bjp','modi','rahul gandhi','trump','biden','parliament','rally','manifesto'],
  en:o=>`${o} — the real AI story here is deepfake detection: machine learning models, watermarking and policy guardrails against misinformation. How do we protect trust in elections? #AISafety`,
  hi:o=>`${o} — asli AI story yahan deepfake detection hai: machine learning models, watermarking aur policy guardrails misinformation ke against. Elections mein trust kaise bachega? #AISafety`},
 {key:'crypto',topic:'AI Trends',label:'Fraud detection',subject:'Crypto',
  terms:['bitcoin','crypto','cryptocurrency','ethereum','trading signal','stock tip','share market','forex','nft','memecoin'],
  en:o=>`${o} — the AI angle I care about: machine learning models for fraud detection and risk analysis. Automation without guardrails is just faster mistakes. What's your take? #MachineLearning`,
  hi:o=>`${o} — mujhe AI angle ismein dikhta hai: fraud detection aur risk analysis ke liye machine learning models. Guardrails ke bina automation matlab tez galtiyan. Aapka kya take hai? #MachineLearning`},
 {key:'gambling',topic:'Policy',label:'Risk & guardrails',subject:'Betting',
  terms:['casino','betting','lottery','gambling','jackpot','satta'],
  en:o=>`${o} — where AI actually matters here is risk detection: machine learning models, guardrails and policy against fraud. Prediction claims need accuracy data, not hype. What's your take? #AISafety`,
  hi:o=>`${o} — yahan AI asal mein risk detection mein kaam aata hai: machine learning models, guardrails aur fraud ke against policy. Prediction ke daawon ko accuracy data chahiye, hype nahi. Aapka kya take hai? #AISafety`},
 {key:'business',topic:'Agents',label:'Agents',subject:'This business',
  terms:['business','shop','dukaan','startup','customer','customers','sales','marketing','brand','store','client','clients','company'],
  en:o=>`${o} — where would AI agents actually help here: customer replies, billing, or follow-ups? Automation tools are changing small business workflows; the test is cost and trust. What's your take? #AIAgents`,
  hi:o=>`${o} — yahan AI agents asal mein kahan kaam aayenge: customer replies, billing, ya follow-ups? Automation tools small business workflows badal rahe hain; asli test cost aur trust hai. Aapka kya take hai? #AIAgents`},
 {key:'study',topic:'AI Trends',label:'AI tutor',subject:'Studying',
  terms:['study','exam','exams','school','college','homework','student','students','teacher','padhai','assignment','marks'],
  en:o=>`${o} — could a chatbot tutor actually help here? Language model tools can explain, quiz and give feedback in Hindi or English, but accuracy matters. Would you study this way? #AIinEducation`,
  hi:o=>`${o} — kya chatbot tutor yahan asal mein help kar sakta hai? Language model tools Hindi ya English mein samjha sakte hain, quiz aur feedback de sakte hain, par accuracy zaroori hai. Aap aise padhoge? #AIinEducation`},
 {key:'job',topic:'Agents',label:'Agents at work',subject:'This job',
  terms:['job','jobs','career','interview','resume','hiring','naukri','salary'],
  en:o=>`${o} — where do AI agents and automation actually change this job: the repetitive tasks, or the skilled work too? Models keep improving; cost, accuracy and trust decide. What's your take? #FutureOfWork`,
  hi:o=>`${o} — AI agents aur automation is job ko asal mein kahan badalte hain: repetitive tasks mein, ya skilled work mein bhi? Models improve ho rahe hain; cost, accuracy aur trust decide karega. Aapka kya take hai? #FutureOfWork`},
 {key:'phone',topic:'Chips',label:'On-device AI',subject:'This phone',
  terms:['phone','mobile','iphone','android','laptop','smartphone'],
  en:o=>`${o} — the AI story in phones now is on-device models: AI chips, faster inference and better privacy without the cloud. Latency and cost will decide who wins. What's your take? #AIChips`,
  hi:o=>`${o} — phones mein AI ki asli story ab on-device models hai: AI chips, faster inference aur cloud ke bina better privacy. Latency aur cost decide karega kaun jeetega. Aapka kya take hai? #AIChips`},
 {key:'health',topic:'AI Trends',label:'Health AI',subject:'Health',
  terms:['health','doctor','hospital','fitness','gym','medicine','patient'],
  en:o=>`${o} — where could machine learning actually help here: earlier detection from data, or better follow-up? Computer vision and models keep improving, but accuracy, risk and trust come first. What's your take? #HealthAI`,
  hi:o=>`${o} — machine learning yahan asal mein kahan help kar sakta hai: data se early detection, ya better follow-up? Computer vision aur models improve ho rahe hain, par accuracy, risk aur trust pehle hai. Aapka kya take hai? #HealthAI`},
 {key:'travel',topic:'Agents',label:'Agents',subject:'This trip',
  terms:['travel','trip','flight','hotel','vacation','tour','ghumne','holiday'],
  en:o=>`${o} — could an AI agent plan this better: routes, stays, budget and live changes? Automation tools are improving, but trust and real-time data matter. Would you let an agent book it? #AIAgents`,
  hi:o=>`${o} — kya AI agent ye better plan kar sakta hai: routes, stays, budget aur live changes? Automation tools improve ho rahe hain, par trust aur real-time data zaroori hai. Aap agent ko booking doge? #AIAgents`},
 {key:'coding',topic:'Agents',label:'AI coding',subject:'This code',
  terms:['code','coding','bug','debug','programming','developer','website'],
  en:o=>`${o} — this is exactly where AI coding tools and agents help: explain the bug, suggest a fix, then review it. Language model accuracy still needs a human check. How do you debug with AI? #AICoding`,
  hi:o=>`${o} — yahi woh jagah hai jahan AI coding tools aur agents help karte hain: bug samjhao, fix suggest karo, phir review karo. Language model ki accuracy ko human check chahiye. Aap AI se debug kaise karte ho? #AICoding`},
 {key:'gossip',topic:'AI Trends',label:'AI assistant',subject:'This',
  terms:['dating','girlfriend','boyfriend','horoscope','astrology','vastu','gossip','reality show'],
  en:o=>`${o} — could an AI assistant or chatbot actually help here, or is this where language model advice fails? Personal data, privacy and trust decide. What's your take? #AIAssistant`,
  hi:o=>`${o} — kya AI assistant ya chatbot yahan asal mein help kar sakta hai, ya yahi woh jagah hai jahan language model ki advice fail hoti hai? Personal data, privacy aur trust decide karega. Aapka kya take hai? #AIAssistant`},
 {key:'lifestyle',topic:'Video AI',label:'Generative media',subject:'This moment',
  terms:['birthday','wedding','party','fashion','travel vlog','holiday photos'],
  en:o=>`${o} — imagine an AI tool generating the photos and video for this: image generation models keep improving, but consent and trust matter. Would you use it? #GenerativeAI`,
  hi:o=>`${o} — socho AI tool iske photos aur video generate kare: image generation models improve ho rahe hain, par consent aur trust zaroori hai. Aap use karoge? #GenerativeAI`},
];
function detectEnhanceAngle(text){
 const t=String(text||'').toLowerCase();let best=null,bestHits=0;
 for(const a of ENHANCE_ANGLES){
  const hits=distinctMatches(t,a.terms).length;
  if(hits>bestHits){best=a;bestHits=hits;}
 }
 return best;
}
const ENHANCE_TAIL={
 en:'Machine learning models, neural network analysis and automation data show where prediction accuracy and trust actually improve.',
 hi:'Machine learning models aur neural network analysis se prediction accuracy aur trust ka asli data milta hai.'};
const enhanceGeneric=hi=>hi
 ?'Ek AI idea share kar raha hoon: AI agents aur machine learning models real tasks mein kaise help kar sakte hain — build karo, workflow test karo, accuracy aur trust measure karo. Aap sabse pehle kya automate karoge? #AIAgents'
 :'Sharing an AI idea: how AI agents and machine learning models can help with real tasks — build, test the workflow, and measure accuracy and trust. What would you automate first? #AIAgents';
const enhanceReframe=(o,hi)=>hi
 ?`${o} — AI agent ya machine learning model isse kaise badal sakta hai? Asli baat data, workflow aur automation hai: kahan help milti hai, kahan fail hota hai. Aapka kya take hai? #AIAgents`
 :`${o} — how would an AI agent or machine learning model change this? The interesting part is the data, the workflow and where automation actually helps vs fails. What's your take? #AIAgents`;
function enhanceVague(orig,info,hi){
 const o=embedOrig(orig),tag=info.tags[0];
 if(hi)return `${o} — par sabse zyada kaam kahan aata hai: agents, voice tools, ya video generation? Models fast improve ho rahe hain; asli test accuracy aur trust hai. Aapka kya take hai? ${tag}`;
 if(info.specific)return `${o} — but what actually impresses you most: coding, reasoning, or writing? Language model tools keep improving fast; accuracy and trust are the real test in daily work. What's your take? ${tag}`;
 return `${o} — but where does it actually help most: agents doing tasks, voice tools, or video generation? Models keep improving; accuracy, cost and trust decide what sticks. What's your take? ${tag}`;
}
function fit500(s){
 s=String(s||'').trim();
 if(s.length<=500)return s;
 const cut=s.slice(0,497);return cut.slice(0,cut.lastIndexOf(' ')).trim()+'…';
}
function polishPost(base,original,info,hi,notePrefix){
 let text=capFirst(fixModelCasing(base.trim()));
 if(/[a-z0-9]$/i.test(text))text+='.';
 const question=hi?'Aapka kya take hai?':"What's your take?";
 const needQ=!text.includes('?'),needTags=!/#[a-z0-9]/i.test(text);
 const withQ=t=>{const m=t.match(/^(.*?)\s*(#[^\s#]+(?:\s+#[^\s#]+)*)$/);
  return m?m[1]+' '+question+' '+m[2]:t+' '+question;};
 const tries=[];
 if(needQ&&needTags)tries.push([withQ(text)+' '+info.tags.join(' '),'Question + hashtags added']);
 if(needQ)tries.push([withQ(text),'Question added']);
 if(needTags)tries.push([text+' '+info.tags.join(' '),'Hashtags added']);
 tries.push([text,'Polished']);
 for(const[cand,note]of tries){
  const c=fit500(cand);
  if(c.length<=500&&guardCheck(c).allowed)
   return{enhanced:c,topic:info.topic,changed:c!==original,note:notePrefix+(c===original?'Already post-ready':note)};
 }
 const c=fit500(text);
 return{enhanced:c,topic:info.topic,changed:c!==original,note:notePrefix+'Polished'};
}
function enhancePost(rawText){
 const original=String(rawText||'').trim();
 if(!original)return{enhanced:'',topic:'AI Trends',changed:false,note:'Write something first'};
 const hi=isHinglish(original),info=detectEnhanceTopic(original);
 let base=original,notePrefix='',g=guardCheck(original);
 if(!g.allowed&&(g.code==='spam'||g.code==='stuffing')){
  const cleaned=cleanForEnhance(original);
  if(cleaned.split(/\s+/).filter(Boolean).length>=2){
   base=cleaned;if(g.code==='spam')notePrefix='Sales pitch removed · ';
   g=guardCheck(base);
  }else{
   const c=enhanceGeneric(hi);
   return{enhanced:c,topic:info.topic,changed:c!==original,note:(g.code==='spam'?'Sales pitch removed · ':'')+'AI angle added'};
  }
 }
 if(g.allowed)return polishPost(base,original,info,hi,notePrefix);
 const angle=detectEnhanceAngle(base);
 let candidate,topic,note;
 if(angle){
  candidate=angle[hi?'hi':'en'](embedOrig(base));
  topic=info.specific?info.topic:angle.topic;
  note=notePrefix+'AI angle added: '+angle.label;
 }else if(g.aiScore>0){
  candidate=enhanceVague(base,info,hi);topic=info.topic;
  note=notePrefix+'Expanded your take';
 }else{
  candidate=enhanceReframe(embedOrig(base),hi);topic=info.topic;
  note=notePrefix+'AI angle added';
 }
 candidate=fit500(candidate);
 if(guardCheck(candidate).allowed)
  return{enhanced:candidate,topic,changed:candidate!==original,note};
 // Strengthen AI context, then fall back to a subject-only template
 // (drops excess blocked terms from the original if they outweigh it).
 const stronger=fit500(candidate+' '+ENHANCE_TAIL[hi?'hi':'en']);
 if(guardCheck(stronger).allowed)
  return{enhanced:stronger,topic,changed:true,note};
 const fb=angle?fit500(angle[hi?'hi':'en'](angle.subject)):enhanceGeneric(hi);
 if(guardCheck(fb).allowed)
  return{enhanced:fb,topic,changed:true,note};
 const generic=enhanceGeneric(hi);
 return{enhanced:generic,topic:info.topic,changed:true,note:notePrefix+'AI angle added'};
}
if(typeof module!=='undefined')module.exports={ALIASES,AI_TERMS,STRONG_AI_TERMS,MEDIUM_AI_TERMS,CONTEXT_TERMS,BLOCKED_CATEGORIES,HARD_SPAM,guardCheck,isAITopic,expandQuery,matchesQuery,VERIFY_CATEGORIES,isValidProofUrl,enhancePost,detectEnhanceTopic,isHinglish};
