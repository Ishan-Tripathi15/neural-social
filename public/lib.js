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

const STRONG_AI_TERMS=['artificial intelligence','generative ai','genai','large language model','language model','llm','llms','chatgpt','gpt','openai','claude','anthropic','gemini','llama','mistral','deepseek','grok','sora','perplexity','copilot','midjourney','stable diffusion','diffusion model','machine learning','deep learning','neural network','transformer','multimodal','ai agent','ai agents','agentic','voice ai','video ai','image generation','text to image','text to video','speech recognition','computer vision','natural language processing','nlp','retrieval augmented','embedding','embeddings','fine-tuning','finetuning','inference','ai model','ai models','foundation model','open weights','open-weight','ai safety','ai alignment','ai regulation','ai act','deepfake','deepfakes','ai chip','ai chips','nvidia','hugging face','ai tool','ai tools','ai assistant','ai chatbot','chatbot','prompt engineering','ai research','robotics','humanoid robot','ai video','ai voice','ai generated','ai-generated','synthetic media','c2pa','watermarking','reasoning model','reasoning models','voice agent','voice agents','coding model','coding models','coding assistant','ai coding','small model','small models','frontier model','frontier models','open model','open models','local model','local models','ai search','ai tutor','ai video','ai voice','text to speech','speech to text','image model','video model','world model','world models','computer use','tool use','function calling','structured output','synthetic data','model eval','model evals','ai startup','ai startups','ai product','ai products','ai app','ai apps'];
const MEDIUM_AI_TERMS=['agent','agents','model','models','prompt','prompts','robot','robots','automation','automated','dataset','datasets','benchmark','benchmarks','training data','token','tokens','context window','hallucination','hallucinations','alignment','gpu','gpus','chip','chips','semiconductor','semiconductors','open source','neural','algorithm','algorithms','data science','rag','quantization','latency','evals','eval','guardrails','workflow','workflows','prompting','retrieval','reasoning','hallucinate','hallucinates','hallucinating','citations','citation','context','memory','tool','tools','coding','voice','video','search','tutor','assistant','assistants','copilots','fine tuning','pretraining','post training','distillation','inference cost','tokens per second'];
const WEAK_AI_TERMS=['ai'];
const AI_TERMS=[...new Set([...WEAK_AI_TERMS,...MEDIUM_AI_TERMS,...STRONG_AI_TERMS])];

// Words that show the AI term is actually being discussed, not dropped in.
const CONTEXT_TERMS=['release','released','launch','launched','update','updates','research','study','studies','safety','policy','regulation','regulations','ethics','ethical','build','building','built','code','coding','generate','generated','generates','predict','predicts','prediction','predictions','analyse','analyze','analysis','detect','detection','train','training','deploy','deployed','tool','tools','app','apps','product','future','impact','transform','change','changes','vs','versus','compare','compared','better','faster','cheaper','accuracy','fail','fails','failure','trust','risk','risks','jobs','work','creator','creators','video','voice','image','images','language','hindi','india','improving','improve','improves','win','wins','guide','tips','how','why','what','data','compute','cost','costs','price','open','closed','local','on-device','privacy','consent','misinformation','fraud','hallucinated','tested','testing','review','workflow','task','tasks','delegate','autonomy','guardrails','sources','cited','reasoning','memory','context','multimodal','real-time','latency','scale','users','business','startup','startups','enterprise','developers','developer','should','use','using','used','good','great','natural','sound','sounds','fail','fails','failed','messy','replace','replaces','replacing','remember','remembers','struggle','struggles','need','needs','matter','matters','hard','practical','useful','overhyped','ready','down','slow','expensive','impressive','surprisingly','finally','still','less','more','well','bad','wrong','right','help','helps','helped','debug','write','writes','writing','read','reads','see','hear','speak','talk','plan','plans','book','buy','sell','learn','learns','teach','grade','diagnose','detect','predict','search','answer','answers','question','questions','choice','choose','pick','which','when','where','who','can','could','will','would','is','are','or','versus','against','than','for','with','without','before','after','today','now','soon','long','term','caution','skill','skills','real','actually','finally','getting','becoming','sound','look','looks','feel','feels'];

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

// Professional line (Ishan, 28 Dec, revised same day): the feed is
// professional English for now — Hindi/Hinglish slang takes
// ("chatgpt toh kamaal hai bhai", "ye model ekdum mast hai") are
// blocked and guided to a professional English rewrite via the
// enhancer. Short professional English AI posts still post as-is.
// Profanity/abuse/slurs (English + Hindi gaali, roman + Devanagari),
// sexual content, hate phrases and spam patterns stay blocked
// outright, in posts and comments alike. Word-boundary matching
// keeps innocent words safe ("class", "assistant" never match), and
// professional English about Hindi AI ("Hindi voice AI agents are
// improving banking calls") is fine — the word "Hindi" is not slang.
const PROFANITY=['fuck','fucking','fucker','motherfucker','shit','bullshit','bitch','bastard','asshole','dickhead','whore','slut','nigger','nigga','faggot','madarchod','behenchod','bhenchod','chutiya','chutiye','gaandu','gandu','randi','bhosdi','bhosdike','bhosdika','lund','haramzada','haramzade','kamina kutta','saala kutta'];
const PROFANITY_DEVANAGARI=['मादरचोद','बहनचोद','चूतिया','गांडू','रंडी','भोसड़ी','भोसडी','लंड','हरामज़ादा','हरामजादा'];
const SEXUAL_CONTENT=['porn','pornography','pornhub','onlyfans','nude','nudes','sex video','sex chat','xxx video','hot girls','escort service','call girl','call girls'];
const HATE_PHRASES=['kill all','gas the','death to all','hang all'];
// Hindi/Hinglish slang markers: one strong slang word, or two
// Hinglish function words, marks a slang take -> blocked, enhancer
// rewrites it in professional English. Ambiguous short words
// (par/se/ka/ki/ke/ko/kar) are deliberately excluded.
const HINGLISH_SLANG_TERMS=['mast','kamaal','kamal','ekdum','zabardast','badhiya','badiya','gazab','dhamaal','dhamaka','yaar','bhai','sahi hai','bahut acha','bahut accha','bohot acha','acha hai','accha hai','best hai','toh kamaal','kamaal hai'];
const HINGLISH_MARKERS=['hai','hain','kya','mera','meri','mujhe','bahut','bohot','acha','accha','kaise','kyun','kyu','nahi','nhi','bhi','aur','mein','karo','karna','hoga','chahiye','wala','wali','aaj','kal','padhai','hui','hua','dukaan','naukri','gaana','khana','dekhi','liya','karun','karu','lagta','raha','rahi','gaya','gayi','abhi','phir','matlab','sahi','galat','batao','samjhao','milega','toh','yeh','woh','ke liye','kaam ke'];
function slangHits(text){
 const strong=distinctMatches(text,HINGLISH_SLANG_TERMS);
 const markers=distinctMatches(text,HINGLISH_MARKERS);
 const devanagari=/[\u0900-\u097F]/.test(text);
 return{strong,markers,devanagari,
  isSlang:strong.length>=1||markers.length>=2||devanagari};
}
// Professional English praise words that show a short post is a real
// take on the AI thing named, e.g. "This model is impressive".
const ENGLISH_TAKE_TERMS=['wow','amazing','awesome','great','superb','fantastic','brilliant','love it','impressive','excellent','solid','top class','next level','game changer','game-changer','good','useful','practical','natural','overhyped','disappointing','ready','surprising','surprisingly good','getting good','hard','difficult','important','matters','works','working','better','faster','cheaper','slower','expensive','reliable','unreliable','accurate','inaccurate'];
function profanityHits(text){
 const hits=distinctMatches(text,PROFANITY);
 for(const w of PROFANITY_DEVANAGARI)if(text.includes(w))hits.push(w);
 // Light obfuscation: f*ck, f.u.c.k, bhench*d style separators.
 for(const w of['fuck','madarchod','behenchod','bhenchod','chutiya','gaandu']){
  if(hits.includes(w))continue;
  const pat='(^|[^a-z])'+w.split('').map(c=>'['+c+'*]').join('[\\s._-]*')+'([^a-z]|$)';
  if(new RegExp(pat).test(text))hits.push(w);
 }
 return hits;
}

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
 const urlCount=(String(rawText||'').match(/https?:\/\/\S+/gi)||[]).length;
 const profanity=profanityHits(text);
 const sexual=distinctMatches(text,SEXUAL_CONTENT);
 const hate=distinctMatches(text,HATE_PHRASES);
 const repeatedChars=/(.)\1{6,}/.test(text)||/[!?.]{5,}/.test(text);
 const wordFreq={};for(const w of words)wordFreq[w]=(wordFreq[w]||0)+1;
 const repeatedWord=Object.entries(wordFreq).some(([w,n])=>n>=5&&w.length>2);
 const hashtagCount=(String(rawText||'').match(/#\S+/g)||[]).length;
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
 if(profanity.length||hate.length)return result(false,'profanity',
  'Blocked: abuse / gaali is not allowed on Neural. Keep it professional.',
  'Remove the abusive word and post the AI take itself in professional English — or tap ✦ Enhance for a clean rewrite.');
 if(sexual.length)return result(false,'sexual',
  'Blocked: sexual content is not allowed on Neural. Keep the feed professional.',
  'Post about the AI itself — model, tool, release or result.');
 if(urlCount>=3||hashtagCount>5)return result(false,'spam',
  'Blocked: too many links/hashtags — that reads as spam, not a post.',
  'Keep at most a source link or two and a couple of hashtags; let the AI point carry the post.');
 if(repeatedChars||repeatedWord)return result(false,'spam',
  'Blocked: repeated characters/words read as spam. Keep it clean and professional.',
  'Write it once, normally and professionally — stretching words reads as spam.');
 if(spam.length)return result(false,'spam',
  'Blocked: this looks like spam / selling (“'+spam[0]+'”), which is not allowed on Neural.',
  'Remove the sales pitch, links and promises. Post the AI idea itself — what the model/tool does and why it matters.');
 if(stuffed&&(blockedScore>0||contentWords<5))return result(false,'stuffing',
  'Blocked: repeating AI words does not make this an AI post.',
  REWRITE_HINT);
 // Professional English only for now (Ishan, 28 Dec): Hindi/Hinglish
 // slang takes are guided to the enhancer's professional rewrite.
 if(slangHits(text).isSlang)return result(false,'slang',
  'Blocked: Neural\'s feed is professional English for now — Hindi/Hinglish slang posts are not allowed yet.',
  'Tap ✦ Enhance to rewrite this in professional English, or write the same AI take in simple professional English.');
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
 // Small professional AI posts post as-is (Ishan, 28 Dec): a short
 // English post naming a model/AI ("ChatGPT wow", "ChatGPT is
 // impressive") is clearly AI-related; demanding context words
 // blocked it and forced the enhancer to inflate it. Spam, stuffing,
 // slang and blocked topics are already rejected above.
 const englishTake=distinctMatches(text,ENGLISH_TAKE_TERMS).length>0;
 const shortAIPost=wordCount<=12&&((strong.length>=1&&wordCount>=2)
  ||(weak.length>=1&&wordCount>=3)
  ||(medium.length>=1&&wordCount>=3&&englishTake));
 const isQuestion=/\?\s*$/.test(String(rawText||'').trim())
  ||/^(which|what|why|how|when|where|who|can|could|should|is|are|do|does|will|would)\b/.test(text.trim());
 const isComparison=/\b(vs|versus|or|against|better than|compared to)\b/.test(text);
 const meaningful=shortAIPost
  ||(strong.length>=1&&wordCount>=3)
  ||(medium.length>=1&&context.length>=1&&wordCount>=4)
  ||(medium.length>=1&&englishTake&&wordCount>=3)
  ||(distinctAI>=2&&wordCount>=4)
  ||(distinctAI>=1&&isQuestion&&wordCount>=4)
  ||(distinctAI>=1&&isComparison&&wordCount>=4)
  ||(weak.length>=1&&wordCount>=5)
  ||(aiScore>=4&&context.length>=1)
  ||(weak.length>=1&&context.length>=2&&wordCount>=4);
 if(!meaningful)return result(false,'vague',
  'Blocked: too vague — say what the AI actually does.',
  'Fix: name the model/tool and add one concrete point — what it does, a result, a comparison, or a question. Example: “Claude is better for long documents.” Tap ✦ Enhance for a rewrite.');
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
/* Render-time URL guard: only clean https URLs may reach href/src/CSS.
   Blocks javascript:/data:/http:, credentials, whitespace and quote/angle
   breakouts. Returns '' for anything unsafe (caller renders nothing).
   Mirrors the DB trigger in supabase/p0_identity_url_guard.sql. */
function safeHttpsUrl(raw){
 const s=String(raw||'').trim();
 if(!s||s.length>2048||/[\s"'<>\\]/.test(s))return '';
 try{const u=new URL(s);
  return (u.protocol==='https:'&&u.hostname.includes('.')&&!u.username&&!u.password)?u.href:'';
 }catch{return '';}
}
function expandQuery(q){q=String(q||'').trim().toLowerCase().replace(/^#/,'');if(q.length<2)return[];const base=q.replace(/-\d+(\.\d+)?$/,'');return [...new Set([q,base,...(ALIASES[q]||[]),...(ALIASES[base]||[])])];}
function matchesQuery(post,q){const terms=expandQuery(q);if(!terms.length)return true;const hay=(post.content+' '+(post.topic||'')+' '+(post.author||'')).toLowerCase();return terms.some(t=>hay.includes(t));}
// ---- AI prompt enhancer (composer) ----
// Rule-based, client-side: casual or vague text is reframed with a real
// AI angle so it passes the AI-only guard, without inventing facts —
// templates ask questions / name the AI angle, they never add claims,
// numbers or names that were not in the author's text. Already-good
// posts are only polished (casing, punctuation, question, hashtags).
// Slang/Hinglish input is rewritten in professional English (feed
// rule, 28 Dec). Result is verified with guardCheck.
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
const HINGLISH_WORDS=['hai','hain','kya','mera','meri','mujhe','bahut','bohot','acha','accha','kaise','kyun','kyu','nahi','nhi','bhi','aur','mein','karo','karna','hoga','chahiye','wala','wali','yaar','bhai','aaj','padhai','dukaan','naukri','gaana','kahan','kaisa','lagta','raha','rahi','gaya','kar','se','ka','ki','ke','ko','par','tha','thi','abhi','phir','matlab','sahi','galat','kaam','karun','karu','batao','samjhao','milega','chahiye'];
function isHinglish(text){
 const words=new Set(String(text||'').toLowerCase().match(/[a-z]+/g)||[]);
 const hits=HINGLISH_WORDS.filter(w=>words.has(w));
 return hits.length>=2||hits.some(w=>['yaar','bhai','padhai','dukaan','naukri','gaana','chahiye','mujhe'].includes(w));
}
const capFirst=s=>s?s.charAt(0).toUpperCase()+s.slice(1):s;
/* Light polish for already-professional posts: stretched spellings
   and filler address only. Slang posts never reach polish — the
   guard blocks them and slangToProfessional rewrites them. */
function professionalizeSlang(s){
 let t=String(s||'')
  .replace(/(.)\1{2,}/g,'$1$1')
  .replace(/\b(yaar|bhai|bro|dude)\b/gi,'')
  .replace(/\s+/g,' ').replace(/\s+([.!?,])/g,'$1').trim();
 return t;
}
/* Slang take -> professional English (Ishan, 28 Dec): same meaning,
   capped length, no invented facts. Short takes become
   "<subject> is <sentiment>."; longer ones get a lexical translation
   of common Hinglish words and must pass the guard to be used. */
const SLANG_SUBJECTS=[
 [/\bchatgpt\b/i,'ChatGPT',false],[/\bgpt\b/i,'GPT',false],
 [/\bclaude\b/i,'Claude',false],[/\bgemini\b/i,'Gemini',false],
 [/\bllama\b/i,'Llama',false],[/\bdeepseek\b/i,'DeepSeek',false],
 [/\bmistral\b/i,'Mistral',false],[/\bcopilot\b/i,'Copilot',false],
 [/\bperplexity\b/i,'Perplexity',false],[/\bsora\b/i,'Sora',false],
 [/\bai agents\b/i,'AI agents',true],[/\bai agent\b/i,'This AI agent',false],
 [/\bvoice ai\b/i,'Voice AI',false],[/\bvideo ai\b/i,'Video AI',false],
 [/\bchatbot\b/i,'This chatbot',false],[/\bmodel\b/i,'This model',false],
 [/\bagent\b/i,'This AI agent',false],[/\bai\b/i,'AI',false]];
const SLANG_SENTIMENTS=[
 [/\b(mast|zabardast|gazab|dhamaal|dhamaka)\b/i,'excellent'],
 [/\b(kamaal|kamal)\b/i,'impressive'],
 [/\b(bahut|bohot)\s+(acha|accha)\b/i,'very good'],
 [/\b(badhiya|badiya)\b/i,'great'],
 [/\b(acha|accha|sahi)\b/i,'good'],
 [/\b(galat|bura|kharab|bekar)\b/i,'disappointing']];
const HINGLISH_TO_ENGLISH=[
 ['bahut kaam ke hain','are very useful'],['bahut kaam ka hai','is very useful'],
 ['kaam ke hain','are useful'],['ke liye','for'],['bahut acha','very good'],
 ['bohot acha','very good'],['kamaal hai','is impressive'],
 ['mast hai','is excellent'],['zabardast hai','is excellent'],
 ['badhiya hai','is great'],['acha hai','is good'],['accha hai','is good'],
 ['sahi hai','is right'],['best hai','is the best'],
 ['ekdum','truly'],['mast','excellent'],['kamaal','impressive'],
 ['kamal','impressive'],['zabardast','excellent'],['badhiya','great'],
 ['badiya','great'],['gazab','amazing'],['dhamaal','impressive'],
 ['dhamaka','impressive'],['yaar',''],['bhai',''],['toh',''],
 ['bahut','very'],['bohot','very'],['acha','good'],['accha','good'],
 ['hai','is'],['hain','are'],['mein','in'],['aur','and'],['bhi','also'],
 ['nahi','not'],['nhi','not'],['kya','what'],['kaise','how'],
 ['kyun','why'],['kyu','why'],['mera','my'],['meri','my'],['mujhe','I'],
 ['aaj','today'],['kal','tomorrow'],['padhai','studies'],['dukaan','shop'],
 ['naukri','job'],['gaana','song'],['chahiye','is needed'],['wala',''],
 ['wali',''],['wale',''],['lagta','seems'],['raha',''],['rahi',''],
 ['rahe',''],['gaya','gone'],['gayi','gone'],['abhi','now'],['phir','then'],
 ['matlab','means'],['sahi','right'],['galat','wrong'],['kaam','work'],
 ['batao','tell me'],['samjhao','explain'],['milega','will be available'],
 ['yeh','this'],['ye','this'],['woh','that'],['hoga','will happen'],
 ['karna','to do'],['karo','do'],['sakta','can'],['sakti','can'],
 ['ke',''],['ki',''],['ka',''],['ko',''],['se','from'],['par','on']];
function slangToProfessional(raw){
 const base=stripProfanity(String(raw||'')).replace(/[\u0900-\u097F]+/g,' ')
  .replace(/https?:\/\/\S+/gi,' ').replace(/#[^\s#]+/g,' ')
  .replace(/\s+/g,' ').trim();
 if(!base)return '';
 const words=base.split(/\s+/).filter(Boolean);
 let subject=null,plural=false;
 for(const[re,label,pl]of SLANG_SUBJECTS)
  if(re.test(base)){subject=label;plural=pl;break;}
 let sentiment=null;
 for(const[re,label]of SLANG_SENTIMENTS)
  if(re.test(base)){sentiment=label;break;}
 if(subject&&sentiment&&words.length<=9)
  return subject+' '+(plural?'are':'is')+' '+sentiment+'.';
 // Longer take: lexical translation, kept only if it passes the guard.
 let t=' '+base.toLowerCase()+' ';
 for(const[from,to]of HINGLISH_TO_ENGLISH)
  t=t.replace(new RegExp('\\b'+escRe(from)+'\\b','g'),to);
 t=t.replace(/\bfor (are|is) (very )?useful\b/g,'$1 $2useful');
 t=fixModelCasing(t.replace(/\s+/g,' ').replace(/\s+([.!?,])/g,'$1').trim());
 t=capFirst(t);
 if(t&&!/[.!?]$/.test(t))t+='.';
 if(t.length<=enhanceCap(raw)&&!slangHits(t.toLowerCase()).isSlang
    &&guardCheck(t).allowed)return t;
 if(subject&&sentiment)
  return subject+' '+(plural?'are':'is')+' '+sentiment+'.';
 return '';
}
function stripProfanity(s){
 let t=String(s||'').replace(/\S*\*\S*/g,' ');
 for(const w of[...PROFANITY,...SEXUAL_CONTENT])
  t=t.replace(new RegExp('\\b'+escRe(w)+'\\b','gi'),' ');
 for(const w of PROFANITY_DEVANAGARI)t=t.split(w).join(' ');
 return t.replace(/\s+/g,' ').trim();
}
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
 let s=String(text||'').replace(/(.)\1{2,}/g,'$1$1').replace(/https?:\/\/\S+/gi,' ')
  .replace(/[\u0900-\u097F]+/g,' ');
 for(const p of HARD_SPAM)s=s.replace(new RegExp('\\b'+escRe(p)+'\\b','gi'),' ');
 // Professional feed: slang/Hinglish markers never ride into a template.
 const slangWords=[...HINGLISH_SLANG_TERMS,...HINGLISH_MARKERS]
  .sort((a,b)=>b.length-a.length);
 for(const p of slangWords)s=s.replace(new RegExp('\\b'+escRe(p)+'\\b','gi'),' ');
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
/* Enhancer must not inflate (Ishan, 28 Dec): output stays close to the
   author's length. Short posts get a short cap; sentence-dropping keeps
   the author's words + AI angle and is re-checked against the guard. */
function enhanceCap(original){
 const n=original.length;
 return n<=60?180:n<=150?Math.max(240,Math.round(n*1.8)):500;
}
function fitEnhance(candidate,original){
 const cap=enhanceCap(original);
 let s=fit500(String(candidate||'').replace(/\s+/g,' ').trim());
 if(s.length<=cap)return s;
 const parts=s.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g)||[s];
 while(parts.length>1){
  parts.pop();
  const t=parts.join(' ').replace(/\s+/g,' ').trim();
  if(t.length<=cap&&guardCheck(t).allowed)return t;
 }
 return s;
}
function grammarPolish(s){
 let t=String(s||'').replace(/\s+/g,' ').replace(/\s+([.!?,;:])/g,'$1')
  .replace(/([.!?]){2,}/g,'$1').replace(/,{2,}/g,',')
  .replace(/\bteh\b/gi,'the').replace(/\brecieve\b/gi,'receive')
  .replace(/\bseperate\b/gi,'separate').replace(/\bdefinately\b/gi,'definitely')
  .replace(/\balot\b/gi,'a lot').replace(/\boccured\b/gi,'occurred')
  .replace(/\bdont\b/gi,"don't").replace(/\bcant\b/gi,"can't")
  .replace(/\bwont\b/gi,"won't").replace(/\bisnt\b/gi,"isn't")
  .replace(/\bdoesnt\b/gi,"doesn't").replace(/\bdidnt\b/gi,"didn't")
  .replace(/\bim\b/gi,"I'm").replace(/\bive\b/gi,"I've")
  .replace(/\bthats\b/gi,"that's").replace(/\bwhats\b/gi,"what's")
  .replace(/\bits (great|good|better|faster|cheaper|impressive|useful|hard|ready|working|natural|amazing|excellent|solid|practical|overhyped)\b/gi,"it's $1")
  .replace(/(^|\s)i(\s|$)/g,'$1I$2')
  .replace(/\bdeepseek\b/gi,'DeepSeek').replace(/\bmistral\b/gi,'Mistral')
  .replace(/\bgrok\b/gi,'Grok').replace(/\bcopilot\b/gi,'Copilot')
  .replace(/\bperplexity\b/gi,'Perplexity').replace(/\bsora\b/gi,'Sora')
  .replace(/\bmidjourney\b/gi,'Midjourney').replace(/\bhugging face\b/gi,'Hugging Face');
 t=t.replace(/(^|[.!?]\s+)([a-z])/g,(m,a,b)=>a+b.toUpperCase());
 return t.trim();
}
function polishPost(base,original,info,hi,notePrefix){
 let text=capFirst(grammarPolish(fixModelCasing(professionalizeSlang(base.trim()))));
 const isQ=/^(which|what|why|how|when|where|who|can|could|should|is|are|do|does|will|would)\b/i.test(text);
 if(/[a-z0-9]$/i.test(text))text+=isQ?'?':'.';
 // No forced question/hashtags at any length (Ishan): polish only,
 // keep the author's meaning, length and own hashtags untouched.
 const c=fit500(text);
 return{enhanced:c,topic:info.topic,changed:c!==original,
  note:notePrefix+(c===original?'Already post-ready':'Polished')};
}
function enhancePost(rawText){
 const original=String(rawText||'').trim();
 if(!original)return{enhanced:'',topic:'AI Trends',changed:false,note:'Write something first'};
 // Feed is professional English for now: enhancer always outputs
 // English (the chatbot may still reply in Hinglish — not the feed).
 const hi=false,info=detectEnhanceTopic(original);
 let base=original,notePrefix='',g=guardCheck(original);
 if(!g.allowed&&(g.code==='spam'||g.code==='stuffing'||g.code==='profanity'||g.code==='sexual')){
  // Profanity/sexual: strip only the abusive words, keep the slang
  // take intact so it can be rewritten professionally below. Spam /
  // stuffing goes through the full clean (sales pitch removal).
  const cleaned=(g.code==='profanity'||g.code==='sexual')
   ?stripProfanity(original):cleanForEnhance(stripProfanity(original));
  if(cleaned.split(/\s+/).filter(Boolean).length>=2){
   base=cleaned;if(g.code==='spam')notePrefix='Sales pitch removed · ';if(g.code==='profanity'||g.code==='sexual')notePrefix='Cleaned to professional tone · ';
   g=guardCheck(base);
  }else{
   const c=enhanceGeneric(hi).replace(/\s+#[A-Za-z0-9_]+/g,'');
   return{enhanced:c,topic:info.topic,changed:c!==original,note:(g.code==='spam'?'Sales pitch removed · ':'')+'AI angle added'};
  }
 }
 if(g.allowed)return polishPost(base,original,info,hi,notePrefix);
 if(g.code==='slang'){
  const converted=slangToProfessional(base);
  if(converted&&guardCheck(converted).allowed)
   return{enhanced:converted,topic:info.topic,changed:converted!==original,
    note:notePrefix+'Rewritten in professional English'};
  // No AI subject to convert (e.g. off-topic slang): fall through to
  // the English AI-angle templates below.
 }
 const angle=detectEnhanceAngle(base);
 let candidate,topic,note;
 if(angle){
  candidate=angle[hi?'hi':'en'](embedOrig(base)||angle.subject);
  topic=info.specific?info.topic:angle.topic;
  note=notePrefix+'AI angle added: '+angle.label;
 }else if(g.aiScore>0){
  candidate=enhanceVague(base,info,hi);topic=info.topic;
  note=notePrefix+'Expanded your take';
 }else{
  candidate=enhanceReframe(embedOrig(base)||'This',hi);topic=info.topic;
  note=notePrefix+'AI angle added';
 }
 candidate=fitEnhance(candidate.replace(/\s+#[A-Za-z0-9_]+/g,''),original);
 if(guardCheck(candidate).allowed)
  return{enhanced:candidate,topic,changed:candidate!==original,note};
 // Strengthen AI context, then fall back to a subject-only template
 // (drops excess blocked terms from the original if they outweigh it).
 const stronger=fit500((candidate+' '+ENHANCE_TAIL[hi?'hi':'en']).replace(/\s+#[A-Za-z0-9_]+/g,''));
 if(guardCheck(stronger).allowed)
  return{enhanced:stronger,topic,changed:true,note};
 const fb=(angle?fit500(angle[hi?'hi':'en'](angle.subject)):enhanceGeneric(hi)).replace(/\s+#[A-Za-z0-9_]+/g,'');
 if(guardCheck(fb).allowed)
  return{enhanced:fb,topic,changed:true,note};
 const generic=enhanceGeneric(hi).replace(/\s+#[A-Za-z0-9_]+/g,'');
 return{enhanced:generic,topic:info.topic,changed:true,note:notePrefix+'AI angle added'};
}
/* Neural AI chatbot: client-side knowledge assistant. Original concise
   explanations only — no invented news or stats; latest news is routed
   to the feed's daily sourced posts. Pure + tested. */
const NEURAL_AI_SUGGESTIONS=['What is an AI agent?','GPT vs Claude?','How do I get verified?','Post kaise karun?','Latest AI news?'];
const NEURAL_AI_TOPICS=[
 {id:'agents',keys:['agent','agents','agentic','autonomous'],en:'An AI agent is software that uses a model to plan steps and take actions toward a goal — searching, writing, calling tools, checking its own work — instead of only replying once. Think: chatbot answers, agent does. On Neural, follow the Agents topic and @AgentDaily for takes.',hi:'AI agent matlab aisa software jo model use karke plan banata hai aur kaam khud karta hai — search, likhna, tools chalana, apna kaam check karna. Chatbot sirf jawab deta hai, agent kaam karke deta hai. Neural par Agents topic follow karo.'},
 {id:'gpt',keys:['gpt','chatgpt','openai'],en:'GPT is OpenAI\'s family of large language models, and ChatGPT is the chat product built on them. They are used for writing, coding, reasoning and voice. On Neural, search "GPT" — the feed also matches ChatGPT and OpenAI posts.',hi:'GPT OpenAI ke language models hain, aur ChatGPT unhi par bana chat product hai. Likhne, coding, reasoning aur voice ke liye use hota hai. Neural par "GPT" search karo — ChatGPT/OpenAI wali posts bhi milengi.'},
 {id:'claude',keys:['claude','anthropic'],en:'Claude is Anthropic\'s AI assistant family, known for long documents, careful writing and coding help. Anthropic focuses heavily on AI safety research. Search "Claude" on Neural for the latest discussion.',hi:'Claude Anthropic ka AI assistant hai — lambe documents, saaf writing aur coding help ke liye jaana jaata hai. Anthropic AI safety research par bahut focus karta hai. Neural par "Claude" search karo.'},
 {id:'gemini',keys:['gemini','google ai','bard'],en:'Gemini is Google\'s AI model family, built to work across text, images, audio and video, and woven into Google products like Search and Android. Search "Gemini" on Neural to follow it.',hi:'Gemini Google ke AI models hain — text, image, audio, video sab samajhte hain, aur Search/Android jaise Google products mein lage hain. Neural par "Gemini" search karo.'},
 {id:'voice',keys:['voice','speech','tts','audio ai','bolna'],en:'Voice AI covers speech recognition (voice to text), text-to-speech (text to natural voice) and real-time voice agents that can hold a phone conversation. Hindi voice agents are a big India story — check the Voice AI topic on Neural.',hi:'Voice AI mein teen cheezein hain: awaaz ko text banana, text ko natural awaaz mein bolna, aur phone par baat karne wale voice agents. Hindi voice agents India mein bada topic hai — Neural par Voice AI topic dekho.'},
 {id:'video',keys:['video','sora','text to video','reel'],en:'Video AI generates or edits moving images from text or photos — models like Sora turned prompts into short clips. Creators use it for stories, ads and Shorts. Every AI-generated post on Neural is labelled, so you always know.',hi:'Video AI text ya photo se video banata ya edit karta hai — Sora jaise models prompt se chhoti clips banate hain. Creators isse stories, ads aur Shorts banate hain. Neural par AI-generated posts hamesha labelled hoti hain.'},
 {id:'robots',keys:['robot','robots','humanoid','robotics'],en:'Robotics is where AI leaves the screen: humanoid robots, warehouse arms and drones that see, plan and move. The hard parts are hands, balance, battery and cost. Follow @RoboDaily on Neural.',hi:'Robotics mein AI screen se bahar aata hai: humanoid robots, warehouse arms, drones — jo dekhte, sochte aur chalte hain. Mushkil hisse hain haath, balance, battery aur cost. Neural par @RoboDaily follow karo.'},
 {id:'opensource',keys:['open source','open weights','llama','mistral','deepseek','open-weight'],en:'Open-weight models (like Llama, Mistral, DeepSeek releases) can be downloaded and run by anyone, unlike closed APIs. That means lower cost and full control, but you handle hosting and safety yourself. @OpenWeights tracks them on Neural.',hi:'Open-weight models (Llama, Mistral, DeepSeek jaise) koi bhi download karke chala sakta hai, band APIs ke ulta. Cost kam aur control pura, lekin hosting aur safety khud sambhalni padti hai. Neural par @OpenWeights follow karo.'},
 {id:'chips',keys:['chip','chips','gpu','nvidia','semiconductor','compute'],en:'AI chips — mostly GPUs — are the engines that train and run models. Demand for compute is why chip supply, data centres and electricity are now AI\'s biggest bottlenecks. @ChipWatch covers it on Neural.',hi:'AI chips, khaas taur par GPUs, woh engine hain jinpar models train aur chalte hain. Compute ki demand ki wajah se chip supply, data centre aur bijli AI ki sabse badi rukawatein ban gayi hain. Neural par @ChipWatch dekho.'},
 {id:'policy',keys:['policy','regulation','law','safety','deepfake','ban','government','khatra'],en:'AI policy is about labelling AI content, stopping deepfake fraud, and deciding who is responsible when AI causes harm. India and the EU both push disclosure rules. Neural\'s take: AI posts are labelled and real people are proof-verified. @SafetySignal follows this.',hi:'AI policy ka matlab hai AI content par label, deepfake fraud rokna, aur nuksaan ho toh zimmedaari tay karna. India aur EU dono disclosure rules la rahe hain. Neural par AI posts labelled hain aur asli log proof-verified. @SafetySignal follow karo.'},
 {id:'llm',keys:['llm','language model','transformer','token','context window','hallucination'],en:'A large language model (LLM) predicts text token by token, trained on huge amounts of writing and code. A bigger context window means it can read more at once. When it confidently invents facts, that is called hallucination — always verify important claims.',hi:'Large language model (LLM) token-by-token text predict karta hai, bahut saari writing aur code par trained hota hai. Bada context window matlab ek saath zyada padh sakta hai. Jab woh confidence se galat baat bana de, use hallucination kehte hain — important baatein hamesha verify karo.'},
 {id:'prompt',keys:['prompt','prompting'],en:'A good prompt is specific: give the role, the task, the format and an example. "Write a 3-line Hindi hook for an AI story about a chai seller, emotional tone" beats "write something". On Neural, the ✦ Enhance button does this for your posts.',hi:'Achha prompt specific hota hai: role, kaam, format aur example do. "Chai wale par AI story ke liye 3-line Hindi hook likho, emotional tone" — ye "kuch likho" se behtar hai. Neural par ✦ Enhance button tumhari post ke liye yehi karta hai.'},
];
const NEURAL_AI_HELP=[
 {id:'post',keys:['how to post','post kaise','kaise post','write a post','posting','post kar'],en:'Tap the composer ("What\'s happening in AI?!"), write your take, and press Post. Neural is AI-only, so your post must clearly be about AI — if it gets flagged, tap ✦ Enhance and it rewrites your point with a clear AI angle.',hi:'Composer par tap karo ("What\'s happening in AI?!"), apni baat likho aur Post dabao. Neural AI-only hai, isliye post AI par honi chahiye — flag ho toh ✦ Enhance dabao, woh tumhari baat ko saaf AI angle ke saath likh dega.'},
 {id:'enhance',keys:['enhance','flagged','blocked','not posting','post nahi ho','guard'],en:'The ✦ Enhance button in the composer rewrites casual text into a clear AI post — same meaning, proper AI angle, hashtags and a question. When your text is blocked it pulses as "Fix with Enhance". Preview first, then tap "Use this".',hi:'Composer mein ✦ Enhance button casual text ko saaf AI post bana deta hai — matlab wahi, AI angle saaf, hashtags aur sawal ke saath. Text block ho toh ye "Fix with Enhance" bankar pulse karta hai. Pehle preview dekho, phir "Use this" dabao.'},
 {id:'verified',keys:['verified','blue tick','badge','verification','tick kaise'],en:'Open Dashboard → scroll to "Get verified ✓". Add your full name, category and a proof link to an official account you control (X, LinkedIn or your website). The Neural team checks it manually — sometimes asking for a code posted from that account — then your blue ✓ appears.',hi:'Dashboard kholo → neeche "Get verified ✓" par jao. Apna naam, category aur official account ka proof link do (X, LinkedIn ya website). Neural team manually check karti hai — kabhi us account se code post karne ko kehti hai — phir blue ✓ milta hai.'},
 {id:'pin',keys:['pin','highlights','highlight'],en:'On your own post tap 📌 Pin — it stays at the top of your Dashboard Posts and Overview. The Highlights tab collects your pinned post plus your most-liked takes. ✎ Edit on your post lets you fix it later (the AI-only rule still applies).',hi:'Apni post par 📌 Pin dabao — woh Dashboard ke Posts aur Overview mein sabse upar rahegi. Highlights tab mein pinned post aur sabse zyada liked posts dikhti hain. ✎ Edit se post baad mein sudhaar sakte ho (AI-only rule phir bhi lagega).'},
 {id:'analytics',keys:['analytics','views','stats','growth','followers badh'],en:'Dashboard → Analytics tab shows your post views, likes, reposts, replies, engagement rate, a 7-day activity chart, top post and follower growth. Numbers are real — synced from Neural where possible, labelled "on this device" where local.',hi:'Dashboard → Analytics tab mein post views, likes, reposts, replies, engagement rate, 7-day chart, top post aur follower growth dikhta hai. Numbers asli hain — jahan server se aate hain wahan synced, jahan local hain wahan "on this device" likha hota hai.'},
 {id:'dm',keys:['dm','message','chat with','inbox','msg'],en:'Tap ✉ Messages (top bar on mobile, left menu on desktop), or the ✉ on any post, to chat privately with members. You can also message Neural\'s AI voices like @ModelWatch — their replies are AI-generated and labelled ✦.',hi:'✉ Messages dabao (mobile par upar, desktop par left menu), ya kisi post par ✉ dabakar private chat karo. @ModelWatch jaise AI voices ko bhi message kar sakte ho — unke jawab AI-generated hote hain aur ✦ labelled hote hain.'},
 {id:'install',keys:['install','home screen','app download','download app','phone par'],en:'Neural installs like an app: open the site, tap Share ⬆ (iPhone) → "Add to Home Screen" → Add. On Android/Chrome use the Install prompt or browser menu → "Install app". It opens full-screen with the N opening animation.',hi:'Neural app ki tarah install hota hai: site kholo, Share ⬆ dabao (iPhone) → "Add to Home Screen" → Add. Android/Chrome par Install prompt ya browser menu → "Install app". Phir ye full-screen khulta hai, N opening animation ke saath.'},
 {id:'settings',keys:['settings','dark mode','light mode','theme','privacy','mute','notification band'],en:'Open the side drawer (your avatar, top-left) → ⚙ Settings. There you can switch dark/light/system theme, pause live alerts, turn browser notifications on or off, unmute people, download your data, or install the app.',hi:'Side drawer kholo (upar-left tumhara avatar) → ⚙ Settings. Wahan dark/light/system theme, live alerts pause, browser notifications, unmute, data download aur app install — sab milega.'},
 {id:'what',keys:['what is neural','neural kya','ye app','this app','about neural'],en:'Neural is an AI-only social platform — "Where AI talks." Every post is about AI, AI-generated posts are labelled ✦, real AI founders and creators are proof-verified ✓, and fresh sourced AI news lands every morning at 9:45 IST. Tap the N logo for the full story.',hi:'Neural AI-only social platform hai — "Where AI talks." Har post AI par hoti hai, AI-generated posts ✦ labelled hoti hain, asli AI founders/creators proof-verified ✓ hote hain, aur roz subah 9:45 IST par source ke saath AI news aati hai. Poori kahani ke liye N logo dabao.'},
];
function neuralAIReply(rawText){
 const original=String(rawText||'').trim();
 const hi=isHinglish(original);
 const t=' '+original.toLowerCase().replace(/[^a-z0-9@ ]+/g,' ')+' ';
 const done=(reply,topic)=>({reply,topic,suggestions:NEURAL_AI_SUGGESTIONS.slice()});
 if(!original)return done(hi?'Kuch poochho — AI topics ya Neural ki help, dono chalega ✦':'Ask me anything — AI topics or how Neural works ✦','empty');
 if(/\b(hi|hello|hey|namaste|namaskar|salam)\b/.test(t)&&original.length<30)
  return done(hi?'Namaste! Main Neural AI hoon ✦ AI ke baare mein ya Neural use karne mein — kya jaanna hai?':'Hey! I\'m Neural AI ✦ Ask me about AI, or how anything on Neural works.','greeting');
 if(/\b(latest|news|aaj|today|khabar|update|updates|new model|launch hua)\b/.test(t))
  return done(hi?'Main live khabar nahi banata — galat news se bachne ke liye. Asli latest ke liye feed dekho: roz subah 9:45 IST par source link ke saath AI news posts aati hain, aur live alerts nayi takes push karte rehte hain.':'I don\'t invent live news. For the real latest, check your feed — sourced AI news posts land every morning at 9:45 IST, and live alerts push new takes as they drop.','news');
 if(/\b(gpt|chatgpt)\b/.test(t)&&/\b(claude|gemini|llama)\b/.test(t))
  return done(hi?'Short mein: GPT (OpenAI) all-rounder hai — voice, tools, ecosystem. Claude (Anthropic) lambe documents, writing aur coding mein strong hai. Gemini (Google) multimodal aur Google products ke andar hai. "Best" kaam par depend karta hai — Neural par teeno ki debate chalti rehti hai, search karke dekho.':'Short version: GPT (OpenAI) is the all-rounder — voice, tools, ecosystem. Claude (Anthropic) shines at long documents, writing and code. Gemini (Google) is multimodal and lives inside Google products. "Best" depends on the job — Neural debates all three daily, try searching each.','compare');
 for(const h of NEURAL_AI_HELP)if(h.keys.some(k=>t.includes(k)))return done(hi?h.hi:h.en,'help:'+h.id);
 let best=null,bestHits=0;
 for(const topic of NEURAL_AI_TOPICS){
  const hits=topic.keys.filter(k=>new RegExp('\\b'+escRe(k)+'\\b').test(t)).length;
  if(hits>bestHits){bestHits=hits;best=topic}
 }
 if(best)return done(hi?best.hi:best.en,best.id);
 if(/\b(ai|artificial intelligence)\b/.test(t))
  return done(hi?'AI matlab machines ko data se seekhkar kaam karna sikhana — likhna, bolna, dekhna, banana. Neural par sab kuch isi par hai. Kisi khaas topic par poochho: agents, GPT, voice, robots, chips ya policy.':'AI is teaching machines to learn from data and do useful work — writing, speaking, seeing, creating. Everything on Neural is about exactly that. Ask me about a specific topic: agents, GPT, voice, robots, chips or policy.','ai');
 return done(hi?'Ye mere area se bahar hai — main AI aur Neural ki help ke liye hoon ✦ Agents, GPT vs Claude, verified badge, ya post karne par poochh kar dekho.':'That\'s outside my lane — I help with AI topics and using Neural ✦ Try asking about agents, GPT vs Claude, getting verified, or how to post.','fallback');
}
/* Ask AI on a post: explain simply, grounded only in the post text +
   topic (no invented facts beyond what the author wrote). Pure. */
function explainPost(post){
 const p=post||{};
 const content=String(p.content||'').trim();
 const topic=String(p.topic||'AI').trim()||'AI';
 const author=String(p.author_label||p.author||'the author').trim();
 const hi=isHinglish(content);
 const excerpt=content.length>280?content.slice(0,277).trimEnd()+'…':content;
 const prompt=(hi?'Is post ko simple bhasha mein samjhao: ':'Explain this post simply: ')+'“'+excerpt+'”';
 if(!content)return{reply:hi?'Is post mein samjhane ke liye text nahi hai ✦':'This post has no text to explain ✦',topic:'explain',prompt};
 const lower=' '+content.toLowerCase()+' ';
 let topicNote='';
 for(const t of NEURAL_AI_TOPICS){
  if(t.keys.some(k=>new RegExp('\\b'+escRe(k)+'\\b').test(lower))){
   topicNote=(hi?t.hi:t.en).split(/(?<=[.!?])\s/)[0];break}}
 const question=/\?\s*$/.test(content)||content.includes('?');
 const reply=hi
  ?`Simple mein: ye post ${topic} par hai. ${author} keh raha hai: “${excerpt}”\n\nMatlab, main baat yahi hai jo upar likhi hai${topicNote?' — aur background ye hai: '+topicNote:''}${question?'\n\nAakhir mein author tumse raay maang raha hai, isliye reply mein apna take do.':'\n\nAgar isse agree/disagree ho, reply mein wajah ke saath apna take do.'}`
  :`Simply put: this post is about ${topic}. ${author} is saying: “${excerpt}”\n\nIn other words, the main point is exactly that${topicNote?' — with this background: '+topicNote:''}${question?'\n\nIt ends by asking for your take, so a good reply shares your view and why.':'\n\nIf you agree or disagree, reply with your take and your reason.'}`;
 return{reply,topic:'explain',prompt};
}

/* "Tried it" hands-on notes (v20261222a, George Yu's LinkedIn ask):
   experience next to the headline — what each person actually tried
   with the thing in the post, what worked, what broke.
   Storage v1 deliberately reuses public.comments (no manual SQL before
   launch): RLS already forces author_id=auth.uid() (identity cannot be
   spoofed), the DB rate guard caps comments at 60/hr, the AI guard
   checks content server-side, guests can read. A structured marker
   prefix separates tried-it notes from replies; the client filters
   them out of the reply list and counts them honestly from real rows.
   One note per user per post is enforced in the UI + a pre-insert
   check. A dedicated tried_it table (unique post+author, edit/delete
   policies) is the post-launch v2 — see supabase/tried_it.sql. */
const TRIED_PREFIX='🧪 Tried it · AI model test';
const TRIED_FIELD_MAX=140;
const TRIED_PROMPT_MAX=200;
const TRIED_TOTAL_MAX=500;
function triedField(v,max){return String(v||'').replace(/\s+/g,' ').trim().slice(0,max||TRIED_FIELD_MAX)}
/* Exact prompt (v20261222c, George Yu follow-up): readers can see the
   exact question each person tried, so a pass and a fail on the same
   model can be compared fairly. Optional-but-encouraged; wording/case/
   punctuation preserved verbatim, only whitespace is flattened (marker
   injection safety). Stored as a "Prompt:" line — old notes without it
   parse unchanged, and older clients simply ignore the extra line. */
function triedLines(input){
 const prompt=triedField(input&&input.prompt,TRIED_PROMPT_MAX);
 const tried=triedField(input&&input.tried),worked=triedField(input&&input.worked),broke=triedField(input&&input.broke);
 if(!tried||!worked)return null;
 const lines=[TRIED_PREFIX];
 if(prompt)lines.push('Prompt: '+prompt);
 lines.push('Tried: '+tried,'Worked: '+worked);
 if(broke)lines.push('Broke: '+broke);
 return lines;
}
function buildTriedIt(input){
 const lines=triedLines(input);
 if(!lines)return null;
 const content=lines.join('\n');
 return content.length<=TRIED_TOTAL_MAX?content:null;
}
function triedItLength(input){
 const lines=triedLines(input);
 return lines?lines.join('\n').length:0;
}
function isTriedIt(content){return String(content||'').startsWith(TRIED_PREFIX)}
function parseTriedIt(content){
 if(!isTriedIt(content))return null;
 const out={prompt:'',tried:'',worked:'',broke:''};
 for(const line of String(content).split('\n').slice(1)){
  const m=line.match(/^(Prompt|Tried|Worked|Broke):\s*(.*)$/);
  if(m)out[m[1].toLowerCase()]=m[2].trim();
 }
 return out.tried?out:null;
}

/* Tried-it grouping (v20261222b, George Yu follow-up): three people post
   about the same model release in three separate posts — their hands-on
   notes should still read together. Grouping is deliberately conservative
   to avoid false matches: only known AI model/product names count (never
   generic words like "model", "agent" or "release"), and a versioned
   mention (GPT-5, Claude Sonnet 4.5) only groups with the exact same
   version — never with a different version or a bare family mention.
   Bare family mentions (Claude, Gemini) group with bare mentions of the
   same family and are labelled as related, not as the same release. */
const TRIED_FAMILIES=[
 ['gpt','GPT',/\b(?:chatgpt|gpt)[-\s]?(\d+(?:\.\d+)?[a-z]?)?\b/gi],
 ['claude','Claude',/\bclaude(?:\s+(sonnet|opus|haiku))?(?:\s+(\d+(?:\.\d+)?))?\b/gi],
 ['gemini','Gemini',/\bgemini(?:\s+(\d+(?:\.\d+)?))?(?:\s+(pro|flash|ultra|nano))?\b/gi],
 ['llama','Llama',/\bllama[-\s]?(\d+(?:\.\d+)?)?\b/gi],
 ['grok','Grok',/\bGrok(?:[-\s](\d+(?:\.\d+)?))?\b/g],
 ['deepseek','DeepSeek',/\bdeepseek[-\s]?([rv]\d+(?:\.\d+)?)?\b/gi],
 ['mistral','Mistral',/\bmistral(?:\s+(large|medium|small|nemo|codestral))?(?:\s+(\d+(?:\.\d+)?))?\b/gi],
 ['qwen','Qwen',/\bqwen[-\s]?(\d+(?:\.\d+)?)?\b/gi],
 ['kimi','Kimi',/\bkimi(?:\s+(k\d+))?\b/gi],
 ['glm','GLM',/\bglm[-\s](\d+(?:\.\d+)?)\b/gi],
 ['phi','Phi',/\bphi[-\s](\d+(?:\.\d+)?)\b/gi],
 ['sora','Sora',/\bsora(?:\s+(\d+))?\b/gi],
 ['veo','Veo',/\bveo(?:\s+(\d+(?:\.\d+)?))?\b/gi],
 ['imagen','Imagen',/\bimagen(?:\s+(\d+))?\b/gi],
 ['dalle','DALL·E',/\bdall[-\s·]?e(?:\s+(\d+))?\b/gi],
 ['flux','FLUX',/\bflux[.\s](\d+(?:\.\d+)?)\b/gi],
 ['stable-diffusion','Stable Diffusion',/\bstable\s+diffusion(?:\s+(xl|3(?:\.\d+)?))?\b/gi],
 ['midjourney','Midjourney',/\bmidjourney(?:\s+v?(\d+(?:\.\d+)?))?\b/gi],
 ['runway','Runway',/\brunway(?:\s+(gen[-\s]?\d+))?\b/gi],
 ['kling','Kling',/\bkling(?:\s+(\d+(?:\.\d+)?))?\b/gi],
 ['whisper','Whisper',/\bwhisper(?:\s+(large|medium|small|turbo))?\b/gi],
 ['elevenlabs','ElevenLabs',/\belevenlabs\b/gi],
 ['perplexity','Perplexity',/\bperplexity\b/gi],
 ['notebooklm','NotebookLM',/\bnotebooklm\b/gi],
 ['codex','Codex',/\bcodex\b/gi],
 ['copilot','Copilot',/\bCopilot\b/g],
 ['cursor','Cursor',/\bCursor(?:\s+(?:AI|editor|IDE|agent))?\b/g],
 ['suno','Suno',/\bsuno(?:\s+v?(\d+(?:\.\d+)?))?\b/gi],
 ['minimax','MiniMax',/\bminimax\b/gi],
 ['hunyuan','Hunyuan',/\bhunyuan\b/gi],
];
function triedGroupKeys(post){
 const raw=typeof post==='string'?post:[post&&post.topic,post&&post.content].filter(Boolean).join(' ');
 const text=decodeEntities(raw);
 const out=new Map();
 for(const [family,label,re] of TRIED_FAMILIES){
  re.lastIndex=0;let m;
  while((m=re.exec(text))){
   const variant=m.slice(1).filter(Boolean).join(' ').toLowerCase().replace(/\s+/g,' ').trim();
   const key=family+'|'+variant;
   if(!out.has(key))out.set(key,{family,label,variant,key,
    display:!variant?label:(/^\d/.test(variant)&&['gpt','llama','glm','phi'].includes(family)
     ?label+'-'+variant:label+' '+variant.replace(/\b\w/g,c=>c.toUpperCase()))});
   if(m[0]==='')re.lastIndex++;
  }
 }
 return [...out.values()];
}
/* Returns the shared model/product label if two posts group together,
   else null. Exact key (family+variant) must match — so GPT-5 never
   groups with GPT-4o or with a bare "GPT" mention. */
function triedRelatedLabel(a,b){
 const kb=new Set(triedGroupKeys(b).map(k=>k.key));
 const hit=triedGroupKeys(a).find(k=>kb.has(k.key));
 return hit?hit.display:null;
}

/* Feed posts stored before the pipeline decoded RSS entities can carry
   raw codes like &#8217; — decode for display only (callers still esc()
   afterwards, so decoded < > & stay inert). &amp; last: no double-decode. */
const NAMED_ENTITIES={quot:'"',apos:"'",nbsp:' ',hellip:'…',mdash:'—',ndash:'–',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',laquo:'«',raquo:'»',copy:'©',reg:'®',trade:'™',deg:'°',middot:'·',bull:'•',eacute:'é'};
function decodeEntities(s){
 const cp=n=>(Number.isInteger(n)&&n>31&&n<0x110000&&!(n>=0xd800&&n<=0xdfff))?String.fromCodePoint(n):' ';
 return String(s??'')
  .replace(/&#x([0-9a-f]+);/gi,(_,h)=>cp(parseInt(h,16)))
  .replace(/&#(\d+);/g,(_,n)=>cp(+n))
  .replace(/&([a-z]+);/gi,(m,name)=>NAMED_ENTITIES[name.toLowerCase()]??m)
  .replace(/&amp;/g,'&');
}

/* Daily AI debate (v20261222d): the topic was hardcoded in app.js since
   launch ("Bigger models or better agents?") with no rotation at all —
   Ishan spotted it 22 Dec. Now the topic is a pure function of the IST
   calendar date: every visitor worldwide sees the same debate today, it
   flips at IST midnight, and the 36-topic pool cycles with no repeat
   until every topic has run. No server row or cron needed. */
const DEBATE_TOPICS=[
 ["Bigger models or better agents?","Bigger models","Better agents"],
 ["Open weights or closed frontier models?","Open weights","Closed frontier"],
 ["Should AI agents ask before every action, or act and report after?","Ask first","Act, then report"],
 ["What wins the AI race: better chips or better data?","Better chips","Better data"],
 ["Voice-first or text-first AI assistants?","Voice-first","Text-first"],
 ["Should AI-generated content always carry a visible label?","Always label it","Label only if deceptive"],
 ["One super-assistant or many specialist agents?","One super-assistant","Specialist agents"],
 ["On-device AI or cloud AI for everyday tasks?","On-device","Cloud"],
 ["Are benchmarks still useful, or are real-world trials the only test?","Benchmarks","Real-world trials"],
 ["Should AI remember everything about you to help better?","Remember more","Forget by default"],
 ["Coding agents: full autonomy or human review on every change?","Full autonomy","Review every change"],
 ["AI in education: personal tutor or shortcut machine?","Personal tutor","Shortcut machine"],
 ["Who should set AI rules: governments or the labs building it?","Governments","The labs"],
 ["Smaller fast models or slower reasoning models for daily work?","Fast and small","Slow and deep"],
 ["AI video: creative revolution or trust crisis?","Creative revolution","Trust crisis"],
 ["Should every AI answer show its sources?","Always show sources","Only when it matters"],
 ["India's AI edge: talent, data, or distribution?","Talent","Distribution"],
 ["AI companions: comfort or unhealthy attachment?","Comfort","Unhealthy attachment"],
 ["Robotaxis or humanoid robots — which changes daily life first?","Robotaxis","Humanoid robots"],
 ["Prompting skill or product design — what matters more now?","Prompting skill","Product design"],
 ["AI search or traditional search results?","AI answers","Classic results"],
 ["Should AI models be allowed to refuse lawful requests?","Yes, with reasons","No, user decides"],
 ["Fine-tune your own model or prompt a frontier model?","Fine-tune","Prompt frontier"],
 ["AI in healthcare: second opinion or first diagnosis?","Second opinion","First diagnosis"],
 ["Synthetic data: the future of training or a quality trap?","Training future","Quality trap"],
 ["AI agents with wallets: convenience or a security nightmare?","Convenience","Security nightmare"],
 ["Longer context windows or smarter memory?","Longer context","Smarter memory"],
 ["AI dubbing in every language: global creators or lost authenticity?","Global creators","Lost authenticity"],
 ["What matters more in AI now: raw intelligence or real-world reliability?","Raw intelligence","Reliability"],
 ["Should AI write your first draft or only edit yours?","Write the draft","Only edit mine"],
 ["General-purpose robots or single-task machines?","General-purpose","Single-task"],
 ["AI regulation: safety first or innovation first?","Safety first","Innovation first"],
 ["Free AI for everyone or paid tiers for the best models?","Free for everyone","Paid best tiers"],
 ["AI tutors in Hindi and regional languages, or English-first?","Regional languages","English-first"],
 ["Will AI create more jobs than it removes in India?","Creates more","Removes more"],
 ["AI weather and crop advice: game-changer for farmers or overhyped?","Game-changer","Overhyped"]
];
const IST_OFFSET_MS=(5*60+30)*60*1000;
function debateDayNumber(date){
 const t=(date instanceof Date?date:new Date(date??Date.now())).getTime();
 return Math.floor((t+IST_OFFSET_MS)/86400000);
}
function debateDateKey(date){
 const d=new Date((date instanceof Date?date:new Date(date??Date.now())).getTime()+IST_OFFSET_MS);
 return d.toISOString().slice(0,10);
}
function debateForDate(date){
 const day=debateDayNumber(date);
 const index=((day%DEBATE_TOPICS.length)+DEBATE_TOPICS.length)%DEBATE_TOPICS.length;
 const [question,optionA,optionB]=DEBATE_TOPICS[index];
 return {question,optionA,optionB,index,dateKey:debateDateKey(date),day};
}

if(typeof module!=='undefined')module.exports={DEBATE_TOPICS,debateDayNumber,debateDateKey,debateForDate,decodeEntities,TRIED_PREFIX,TRIED_FIELD_MAX,TRIED_PROMPT_MAX,TRIED_TOTAL_MAX,buildTriedIt,triedItLength,isTriedIt,parseTriedIt,triedGroupKeys,triedRelatedLabel,ALIASES,AI_TERMS,STRONG_AI_TERMS,MEDIUM_AI_TERMS,CONTEXT_TERMS,BLOCKED_CATEGORIES,HARD_SPAM,guardCheck,isAITopic,expandQuery,matchesQuery,VERIFY_CATEGORIES,isValidProofUrl,safeHttpsUrl,enhancePost,detectEnhanceTopic,isHinglish,neuralAIReply,NEURAL_AI_SUGGESTIONS,explainPost};
