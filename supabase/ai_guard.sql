-- Neural Social AI-only guard (server-side, mirrors public/lib.js guardCheck).
-- Run once in Supabase SQL Editor (project neural-social). Idempotent:
-- safe to re-run. Rejects non-AI posts AND comments at the database, so
-- bypassing the web UI (direct REST calls, modified client) does not work.
--
-- Bypass: only direct DB / service-role writes (seed data, daily pipeline,
-- admin) skip the check. anon/authenticated API writes are always checked,
-- including rows that claim is_ai_generated=true.
create or replace function public.neural_ai_guard() returns trigger
language plpgsql as $$
declare
  txt text := lower(coalesce(new.content,''));
  role_name text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true),''),
    nullif(current_setting('request.jwt.claims', true),'')::jsonb->>'role');
  strong_n int; medium_n int; weak_n int; context_n int; blocked_n int;
  spam_n int; ai_score int; word_n int; ai_repeats int;
  profanity_n int; sexual_n int; slang_strong_n int; hinglish_n int;
  english_take_n int; url_n int; hashtag_n int;
begin
  if role_name is null or role_name = 'service_role' then
    return new; -- SQL editor / pipeline / admin only; API roles never null
  end if;
  url_n := coalesce(array_length(array(select regexp_matches(txt, 'https?://\S+', 'g')),1),0);
  hashtag_n := coalesce(array_length(array(select regexp_matches(txt, '#\S+', 'g')),1),0);
  txt := regexp_replace(txt, 'https?://\S+', ' ', 'g');
  select count(*) into strong_n  from unnest(array['artificial intelligence','generative ai','genai','large language model','language model','llm','llms','chatgpt','gpt','openai','claude','anthropic','gemini','llama','mistral','deepseek','grok','sora','perplexity','copilot','midjourney','stable diffusion','diffusion model','machine learning','deep learning','neural network','transformer','multimodal','ai agent','ai agents','agentic','voice ai','video ai','image generation','text to image','text to video','speech recognition','computer vision','natural language processing','nlp','retrieval augmented','embedding','embeddings','fine-tuning','finetuning','inference','ai model','ai models','foundation model','open weights','open-weight','ai safety','ai alignment','ai regulation','ai act','deepfake','deepfakes','ai chip','ai chips','nvidia','hugging face','ai tool','ai tools','ai assistant','ai chatbot','chatbot','prompt engineering','ai research','robotics','humanoid robot','ai video','ai voice','ai generated','ai-generated','synthetic media','c2pa','watermarking','reasoning model','reasoning models','voice agent','voice agents','coding model','coding models','coding assistant','ai coding','small model','small models','frontier model','frontier models','open model','open models','local model','local models','ai search','ai tutor','ai video','ai voice','text to speech','speech to text','image model','video model','world model','world models','computer use','tool use','function calling','structured output','synthetic data','model eval','model evals','ai startup','ai startups','ai product','ai products','ai app','ai apps']) t where txt ~ ('\m'||t||'\M');
  select count(*) into medium_n  from unnest(array['agent','agents','model','models','prompt','prompts','robot','robots','automation','automated','dataset','datasets','benchmark','benchmarks','training data','token','tokens','context window','hallucination','hallucinations','alignment','gpu','gpus','chip','chips','semiconductor','semiconductors','open source','neural','algorithm','algorithms','data science','rag','quantization','latency','evals','eval','guardrails','workflow','workflows','prompting','retrieval','reasoning','hallucinate','hallucinates','hallucinating','citations','citation','context','memory','tool','tools','coding','voice','video','search','tutor','assistant','assistants','copilots','fine tuning','pretraining','post training','distillation','inference cost','tokens per second']) t where txt ~ ('\m'||t||'\M');
  select count(*) into weak_n    from unnest(array['ai']) t where txt ~ ('\m'||t||'\M');
  select count(*) into context_n from unnest(array['release','released','launch','launched','update','updates','research','study','studies','safety','policy','regulation','regulations','ethics','ethical','build','building','built','code','coding','generate','generated','generates','predict','predicts','prediction','predictions','analyse','analyze','analysis','detect','detection','train','training','deploy','deployed','tool','tools','app','apps','product','future','impact','transform','change','changes','vs','versus','compare','compared','better','faster','cheaper','accuracy','fail','fails','failure','trust','risk','risks','jobs','work','creator','creators','video','voice','image','images','language','hindi','india','improving','improve','improves','win','wins','guide','tips','how','why','what','data','compute','cost','costs','price','open','closed','local','on-device','privacy','consent','misinformation','fraud','hallucinated','tested','testing','review','workflow','task','tasks','delegate','autonomy','guardrails','sources','cited','reasoning','memory','context','multimodal','real-time','latency','scale','users','business','startup','startups','enterprise','developers','developer','should','use','using','used','good','great','natural','sound','sounds','fail','fails','failed','messy','replace','replaces','replacing','remember','remembers','struggle','struggles','need','needs','matter','matters','hard','practical','useful','overhyped','ready','down','slow','expensive','impressive','surprisingly','finally','still','less','more','well','bad','wrong','right','help','helps','helped','debug','write','writes','writing','read','reads','see','hear','speak','talk','plan','plans','book','buy','sell','learn','learns','teach','grade','diagnose','detect','predict','search','answer','answers','question','questions','choice','choose','pick','which','when','where','who','can','could','will','would','is','are','or','versus','against','than','for','with','without','before','after','today','now','soon','long','term','caution','skill','skills','real','actually','finally','getting','becoming','sound','look','looks','feel','feels']) t where txt ~ ('\m'||t||'\M');
  select count(*) into blocked_n from unnest(array['cricket','ipl','football','soccer','tennis','basketball','baseball','olympics','wicket','batsman','bowler','goalkeeper','premier league','world cup','live score','match score','kohli','dhoni','messi','ronaldo','fifa','badminton','kabaddi','biryani','recipe','recipes','pizza','burger','restaurant','restaurants','cooking','chef','paneer','dosa','delicious','tasty','menu','diet plan','foodie','street food','election','elections','vote for','voting for','campaign rally','political party','bjp','congress party','modi','rahul gandhi','trump','biden','parliament','rally','manifesto','vote bank','bitcoin','crypto','cryptocurrency','ethereum','trading signal','trading signals','stock tip','stock tips','share market tip','forex','nft','memecoin','pump and dump','invest now','crypto coin','casino','betting','bet now','lottery','gambling','jackpot','betting tips','satta','bollywood','movie review','box office','celebrity','dating','girlfriend','boyfriend','horoscope','astrology','vastu','gossip','reality show','birthday wishes','good morning everyone','holiday photos','travel vlog','fashion sale','wedding photos','party tonight']) t where txt ~ ('\m'||t||'\M');
  select count(*) into spam_n    from unnest(array['buy now','order now','shop now','dm me','whatsapp me','whatsapp us','link in bio','promo code','discount code','guaranteed profit','guaranteed returns','double your money','free money','earn money online','make money fast','free followers','followers for sale','limited offer','sale ends','click the link','join my telegram','telegram channel for tips']) t where txt ~ ('\m'||t||'\M');
  -- v20261228d: fewer false blocks for professional English (questions,
-- comparisons, short takes, medium-term + context). Professional line: feed is professional
  -- English for now. Hindi/Hinglish slang takes blocked (client
  -- enhancer rewrites them professionally); profanity/gaali, sexual
  -- content and spam patterns blocked outright. Client also catches
  -- obfuscated gaali (f*ck) and repeated-word spam; those two are
  -- client-only (noted honestly), the rest mirror.
  select count(*) into profanity_n from unnest(array['fuck','fucking','fucker','motherfucker','shit','bullshit','bitch','bastard','asshole','dickhead','whore','slut','nigger','nigga','faggot','madarchod','behenchod','bhenchod','chutiya','chutiye','gaandu','gandu','randi','bhosdi','bhosdike','bhosdika','lund','haramzada','haramzade','kill all','gas the','death to all','hang all']) t where txt ~ ('\m'||t||'\M');
  profanity_n := profanity_n + (select count(*) from unnest(array['मादरचोद','बहनचोद','चूतिया','गांडू','रंडी','भोसड़ी','भोसडी','लंड','हरामज़ादा','हरामजादा']) t where position(t in txt) > 0);
  select count(*) into sexual_n from unnest(array['porn','pornography','pornhub','onlyfans','nude','nudes','sex video','sex chat','xxx video','hot girls','escort service','call girl','call girls']) t where txt ~ ('\m'||t||'\M');
  select count(*) into slang_strong_n from unnest(array['mast','kamaal','kamal','ekdum','zabardast','badhiya','badiya','gazab','dhamaal','dhamaka','yaar','bhai','sahi hai','bahut acha','bahut accha','bohot acha','acha hai','accha hai','best hai','toh kamaal','kamaal hai']) t where txt ~ ('\m'||t||'\M');
  select count(*) into hinglish_n from unnest(array['hai','hain','kya','mera','meri','mujhe','bahut','bohot','acha','accha','kaise','kyun','kyu','nahi','nhi','bhi','aur','mein','karo','karna','hoga','chahiye','wala','wali','aaj','kal','padhai','hui','hua','dukaan','naukri','gaana','khana','dekhi','liya','karun','karu','lagta','raha','rahi','gaya','gayi','abhi','phir','matlab','sahi','galat','batao','samjhao','milega','toh','yeh','woh','ke liye','kaam ke']) t where txt ~ ('\m'||t||'\M');
  select count(*) into english_take_n from unnest(array['wow','amazing','awesome','great','superb','fantastic','brilliant','love it','impressive','excellent','solid','top class','next level','game changer','game-changer','good','useful','practical','natural','overhyped','disappointing','ready','surprising','surprisingly good','getting good','hard','difficult','important','matters','works','working','better','faster','cheaper','slower','expensive','reliable','unreliable','accurate','inaccurate']) t where txt ~ ('\m'||t||'\M');
  ai_score := least(12, strong_n*3 + medium_n*2 + weak_n);
  word_n := coalesce(array_length(regexp_split_to_array(trim(txt), '\s+'),1),0);
  select count(*) into ai_repeats from regexp_matches(txt, '\mai\M', 'g');

  if profanity_n > 0 then
    raise exception 'AI_ONLY: Blocked: abuse / gaali is not allowed on Neural. Keep it professional.'
      using errcode = '23514';
  end if;
  if sexual_n > 0 then
    raise exception 'AI_ONLY: Blocked: sexual content is not allowed on Neural. Keep the feed professional.'
      using errcode = '23514';
  end if;
  if url_n >= 3 or hashtag_n > 5 or txt ~ '(.)\1{6,}' or txt ~ '[!?.]{5,}' then
    raise exception 'AI_ONLY: Blocked: too many links/hashtags or repeated characters — that reads as spam. Keep it clean and professional.'
      using errcode = '23514';
  end if;
  if spam_n > 0 then
    raise exception 'AI_ONLY: Blocked: spam / selling is not allowed on Neural. Remove the sales pitch and post the AI idea itself.'
      using errcode = '23514';
  end if;
  if ai_repeats >= 3 and (blocked_n > 0 or word_n < 8) then
    raise exception 'AI_ONLY: Blocked: repeating AI words does not make this an AI post. Name a model or tool and what it actually does.'
      using errcode = '23514';
  end if;
  if slang_strong_n >= 1 or hinglish_n >= 2 or txt ~ '[ऀ-ॿ]' then
    raise exception 'AI_ONLY: Blocked: Neural''s feed is professional English for now — Hindi/Hinglish slang posts are not allowed yet. Rewrite the same AI take in simple professional English.'
      using errcode = '23514';
  end if;
  if ai_score = 0 then
    -- Short conversational replies under an AI post are allowed (comments
    -- only, no blocked topic), matching the client guard.
    if tg_table_name = 'comments' and blocked_n = 0 and word_n <= 14 then
      return new;
    end if;
    raise exception 'AI_ONLY: Blocked: no AI topic found. Neural is AI-only — name a model, agent, or AI trend and what it does.'
      using errcode = '23514';
  end if;
  if blocked_n > 0 then
    if not (ai_score >= 5 and strong_n >= 1 and context_n >= 2 and ai_score > blocked_n*2) then
      raise exception 'AI_ONLY: Blocked: this reads as an off-topic subject, not AI — adding an AI word is not enough. Reframe around the AI with specifics: the model, the data, the result.'
        using errcode = '23514';
    end if;
    return new;
  end if;
  if not ((word_n <= 12 and ((strong_n >= 1 and word_n >= 2) or (weak_n >= 1 and word_n >= 3) or (medium_n >= 1 and word_n >= 3 and english_take_n >= 1)))
       or (strong_n >= 1 and word_n >= 3)
       or (medium_n >= 1 and context_n >= 1 and word_n >= 4)
       or (medium_n >= 1 and english_take_n >= 1 and word_n >= 3)
       or (strong_n+medium_n+weak_n >= 2 and word_n >= 4)
       or (strong_n+medium_n+weak_n >= 1 and word_n >= 4 and (txt ~ '\?\s*$' or txt ~ '\m(which|what|why|how|when|where|who|can|could|should|is|are|do|does|will|would|vs|versus|or|against)\M'))
       or (weak_n >= 1 and word_n >= 5)
       or (ai_score >= 4 and context_n >= 1)
       or (weak_n >= 1 and context_n >= 2 and word_n >= 4)) then
    raise exception 'AI_ONLY: Blocked: too vague — name the model/tool and add one concrete point (what it does, a result, a comparison, or a question).'
      using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists neural_ai_guard_posts on public.posts;
create trigger neural_ai_guard_posts
  before insert or update of content on public.posts
  for each row execute function public.neural_ai_guard();

drop trigger if exists neural_ai_guard_comments on public.comments;
create trigger neural_ai_guard_comments
  before insert or update of content on public.comments
  for each row execute function public.neural_ai_guard();

-- Verify (as an API user these inserts must FAIL with AI_ONLY; in the SQL
-- editor they bypass by design, so test from the live site / REST API):
--   insert into posts(author_label,content) values('@x','AI AI cricket match today');
--   insert into posts(author_label,content) values('@x','best biryani recipe ai');
--   insert into posts(author_label,content) values('@x','GPT agents improving at coding tasks'); -- must pass via API
--   insert into posts(author_label,content) values('@x','AI bahut acha hai yaar'); -- must FAIL (slang)
--   insert into posts(author_label,content) values('@x','ChatGPT is impressive'); -- must pass via API
