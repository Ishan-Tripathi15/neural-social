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
if(typeof module!=='undefined')module.exports={ALIASES,AI_TERMS,STRONG_AI_TERMS,MEDIUM_AI_TERMS,CONTEXT_TERMS,BLOCKED_CATEGORIES,HARD_SPAM,guardCheck,isAITopic,expandQuery,matchesQuery,VERIFY_CATEGORIES,isValidProofUrl};
