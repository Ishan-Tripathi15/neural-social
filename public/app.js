const cfg=window.NEURAL_CONFIG||{};
let token=localStorage.getItem('neural_token'),user=null,cursor=null,query='',topic='All',tab='foryou',loading=false,exhausted=false,demoMode=false;
let pool=[],loopCount=0,instanceSeq=0;
const loopEnabled=()=>tab==='foryou'&&topic==='All'&&!query;
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
function appendLoop(){
 if(!pool.length)return false;
 loopCount++;
 let batch=shuffle(pool);
 const lastId=+($('#feed .post:last-of-type')?.dataset.id||0);
 if(batch.length>1&&batch[0].id===lastId)[batch[0],batch[1]]=[batch[1],batch[0]];
 $('#feed').insertAdjacentHTML('beforeend',`<div class="loop-divider" style="padding:18px 16px;text-align:center;color:#71767b;font-size:14px;border-bottom:1px solid #2f3336">↻ Back to top — new takes daily</div>`+batch.map(postHtml).join(''));
 return true;
}
function maybeFill(){requestAnimationFrame(()=>{const r=$('#sentinel').getBoundingClientRect();if(loopEnabled()&&exhausted&&r.top<innerHeight+600)load()})}
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){localStorage.setItem(k,JSON.stringify(v))}};
let liked=new Set(store.get('neural_liked',[])),reposted=new Set(store.get('neural_reposted',[])),saved=new Set(store.get('neural_saved',[])),following=new Set(store.get('neural_following',[]));
const saveSets=()=>{store.set('neural_liked',[...liked]);store.set('neural_reposted',[...reposted]);store.set('neural_saved',[...saved]);store.set('neural_following',[...following])};
const demo=[
 {id:1,author_label:'@ModelWatch',content:'GPT and ChatGPT updates keep pushing agents from demo to daily work. Source-linked takes only on Neural.',topic:'GPT',is_ai_generated:true,created_at:new Date(Date.now()-36e5).toISOString()},
 {id:2,author_label:'@OpenWeights',content:'Claude vs open-weight Llama: closed polish or open freedom — which wins builders in 2027?',topic:'Claude',is_ai_generated:true,created_at:new Date(Date.now()-72e5).toISOString()},
 {id:3,author_label:'@Ishan',content:'Day 1 on Neural. AI evolves fastest where it meets real people — language, voice, stories. What is AI next real jump?',topic:'AI Trends',created_at:new Date(Date.now()-108e5).toISOString()}];
const PERSONAS=[['@ModelWatch','Model Watch','GPT · Agents'],['@OpenWeights','Open Weights','Claude · Llama'],['@AgentDaily','Agent Daily','AI agents'],['@SafetySignal','Safety Signal','AI policy']];
const TRENDS=[['#GPT','12.4K posts'],['#Claude','8.1K posts'],['AI agents','21K posts'],['#OpenSource','5.6K posts'],['Voice AI','3.9K posts'],['#Sora','4.2K posts']];
let toastT;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),2600)}
async function api(path,opts={}){if(!cfg.SUPABASE_URL||cfg.SUPABASE_URL.includes('YOUR_'))throw new Error('demo');
 const r=await fetch(cfg.SUPABASE_URL+path,{...opts,headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:'Bearer '+(token||cfg.SUPABASE_ANON_KEY),'Content-Type':'application/json',Prefer:'return=representation',...(opts.headers||{})}});
 if(!r.ok)throw new Error(await r.text());return r.status===204?null:r.json();}
/* deterministic base counts so counters feel alive; own toggles add ±1 */
const base=(id,salt)=>{let h=id*2654435761+salt*40503;h=(h^(h>>13))>>>0;return h%180+3};
const fmt=n=>n>=1000?(n/1000).toFixed(1).replace(/\.0$/,'')+'K':n;
function relTime(d){if(!d)return'';const s=(Date.now()-new Date(d))/1e3;if(s<60)return'now';if(s<3600)return Math.floor(s/60)+'m';if(s<86400)return Math.floor(s/3600)+'h';return Math.floor(s/86400)+'d'}
const COLORS=['#7c3aed','#0891b2','#db2777','#059669','#d97706','#2563eb','#dc2626'];
const colorFor=h=>COLORS[[...String(h)].reduce((a,c)=>a+c.charCodeAt(0),0)%COLORS.length];
const avatar=(handle,cls='')=>`<div class="avatar ${cls}" style="background:${colorFor(handle)}">${esc(String(handle).replace('@','')[0]||'?').toUpperCase()}</div>`;
const nameFor=h=>PERSONAS.find(p=>p[0]===h)?.[1]||String(h).replace('@','');
function postHtml(p){
 const h=p.author_label||'@member',isMe=user&&p.author_id===user.id;
 return `<article class="post" data-id="${p.id}">${avatar(h)}
 <div class="post-main">
  <div class="post-head"><b>${esc(nameFor(h))}</b><span class="badge">✦</span><span class="handle">${esc(h)}</span><span class="time">· ${relTime(p.created_at)}</span>
  ${p.is_ai_generated?'<span class="ai-tag">AI</span>':''}<span class="topic-tag">${esc(p.topic||'AI')}</span>
  ${isMe?'':`<button class="follow-btn ${following.has(h)?'following':''}" data-follow="${esc(h)}" data-author="${p.author_id||''}">${following.has(h)?'Following':'Follow'}</button>`}</div>
  <p>${esc(p.content)}</p>
  ${p.source_url?`<a class="source" href="${esc(p.source_url)}" target="_blank" rel="noopener">↗ Source</a>`:''}
  <div class="actions">
   <button data-act="reply" data-id="${p.id}" aria-label="Reply"><span class="ic">💬</span><span class="cnt" data-cnt="reply">${fmt(base(p.id,1))}</span></button>
   <button data-act="reposts" data-id="${p.id}" class="${reposted.has(p.id)?'reposted':''}" aria-label="Repost"><span class="ic">🔁</span><span class="cnt">${fmt(base(p.id,2)+(reposted.has(p.id)?1:0))}</span></button>
   <button data-act="likes" data-id="${p.id}" class="${liked.has(p.id)?'liked':''}" aria-label="Like"><span class="ic">${liked.has(p.id)?'♥':'♡'}</span><span class="cnt">${fmt(base(p.id,3)+(liked.has(p.id)?1:0))}</span></button>
   <button data-act="bookmarks" data-id="${p.id}" class="${saved.has(p.id)?'saved':''}" aria-label="Save"><span class="ic">${saved.has(p.id)?'🔖':'🏷'}</span></button>
   <button data-act="share" data-id="${p.id}" aria-label="Share"><span class="ic">↗</span></button>
   <button data-act="report" data-id="${p.id}" aria-label="Report"><span class="ic">⚑</span></button>
  </div>
  <div class="comments" id="comments-${p.id}-${instanceSeq++}"></div>
 </div></article>`;
}
const skeleton=()=>Array(4).fill('<div class="skeleton"><div class="sk sk-av"></div><div class="sk-lines"><div class="sk sk-line" style="width:38%"></div><div class="sk sk-line" style="width:92%"></div><div class="sk sk-line" style="width:64%"></div></div></div>').join('');
function setEnd(html){const e=$('#feedEnd');if(html){e.innerHTML=html;e.hidden=false}else e.hidden=true;$('#more').hidden=(exhausted&&!loopEnabled())||!!html}
async function load(reset=false){
 if(loading)return;
 if(exhausted&&!reset){
   if(loopEnabled()&&appendLoop()){updateSearchStatus();maybeFill()}
   return;
 }
 loading=true;
 if(reset){cursor=null;exhausted=false;pool=[];loopCount=0;$('#feed').innerHTML=skeleton();setEnd('')}
 try{
  let q=`/rest/v1/posts?select=*&order=created_at.desc,id.desc&limit=20`;
  if(cursor)q+=`&id=lt.${cursor}`;if(topic!=='All')q+=`&topic=eq.${encodeURIComponent(topic)}`;
  let rows=await api(q);demoMode=false;
  rows=rows.filter(p=>matchesQuery({content:p.content,topic:p.topic,author:p.author_label},query));
  if(tab==='following')rows=rows.filter(p=>following.has(p.author_label));
  if(tab==='saved')rows=rows.filter(p=>saved.has(p.id));
  if(reset)$('#feed').innerHTML='';
  if(rows.length){cursor=rows[rows.length-1].id;
    rows.forEach(p=>{if(!pool.some(x=>x.id===p.id))pool.push(p)});
    $('#feed').insertAdjacentHTML('beforeend',rows.map(postHtml).join(''))}
  if(rows.length<20){
    exhausted=true;
    if(loopEnabled()&&pool.length){setEnd('');appendLoop()}
    else setEnd(pool.length?'<b>You\'re all caught up</b>New AI takes drop daily at 9:45 AM IST.':'<b>No results</b>Try GPT, Claude, agents — or post the first take.');
  }
 }catch(e){
  demoMode=true;let rows=demo.filter(p=>matchesQuery({content:p.content,topic:p.topic,author:p.author_label},query)&&(topic==='All'||p.topic===topic));
  if(tab==='following')rows=rows.filter(p=>following.has(p.author_label));
  if(tab==='saved')rows=rows.filter(p=>saved.has(p.id));
  pool=rows;exhausted=true;
  $('#feed').innerHTML=rows.map(postHtml).join('');
  if(loopEnabled()&&rows.length){setEnd('');appendLoop()}
  else setEnd(rows.length?'<b>You\'re all caught up</b>Demo feed — live posts appear when connected.':'<b>No results</b>Try GPT, Claude, agents.');
 }
 loading=false;updateSearchStatus();maybeFill();
}
function updateSearchStatus(){const s=$('#searchStatus');
 if(query){s.hidden=false;s.innerHTML=`Results for <b>${esc(query)}</b> · ${$('#feed').querySelectorAll('.post').length} post(s) <button id="clearQ" style="color:#1d9bf0;font-weight:700">Clear</button>`;
  $('#clearQ').onclick=()=>{$('#search').value='';query='';$('#clearSearch').hidden=true;load(true)}}
 else s.hidden=true}
/* actions: instant toggle, then sync */
const SETS={likes:liked,reposts:reposted,bookmarks:saved};
const LABELS={likes:'Liked',reposts:'Reposted',bookmarks:'Saved to bookmarks'};
$('#feed').addEventListener('click',async e=>{
 const fb=e.target.closest('[data-follow]');if(fb)return toggleFollow(fb);
 const b=e.target.closest('[data-act]');if(!b)return;const id=+b.dataset.id,act=b.dataset.act;
 if(act==='reply')return toggleComments(id,b);
 if(act==='share'){const url=location.href.split('#')[0]+'#post-'+id;
  if(navigator.share)navigator.share({title:'Neural',url}).catch(()=>{});else{navigator.clipboard?.writeText(url);toast('Link copied')}return}
 if(act==='report'){if(!user)return toast('Login first to report');
  try{await api('/rest/v1/reports',{method:'POST',body:JSON.stringify({post_id:id,reporter:user.id,reason:'review'})});toast('Reported for moderation')}catch{toast('Could not report')}return}
 const set=SETS[act],on=!set.has(id);
 on?set.add(id):set.delete(id);saveSets();
 b.classList.toggle(act==='likes'?'liked':act==='reposts'?'reposted':'saved',on);
 if(act==='likes')b.querySelector('.ic').textContent=on?'♥':'♡';
 if(act==='bookmarks')b.querySelector('.ic').textContent=on?'🔖':'🏷';
 const cnt=b.querySelector('.cnt');if(cnt)cnt.textContent=fmt(base(id,act==='likes'?3:2)+(on?1:0));
 toast(on?LABELS[act]:'Removed');
 if(user&&!demoMode){try{
   if(on)await api(`/rest/v1/${act}`,{method:'POST',headers:{Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({post_id:id,user_id:user.id})});
   else await api(`/rest/v1/${act}?post_id=eq.${id}&user_id=eq.${user.id}`,{method:'DELETE'});
 }catch{/* local state kept */}}
});
async function toggleFollow(btn){
 const h=btn.dataset.follow,on=!following.has(h);
 on?following.add(h):following.delete(h);saveSets();
 $$(`[data-follow="${CSS.escape(h)}"]`).forEach(x=>{x.textContent=on?'Following':'Follow';x.classList.toggle('following',on)});
 toast(on?`Following ${h}`:`Unfollowed ${h}`);
 if(user&&btn.dataset.author&&!demoMode){try{
  if(on)await api('/rest/v1/follows',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({follower:user.id,followee:btn.dataset.author})});
  else await api(`/rest/v1/follows?follower=eq.${user.id}&followee=eq.${btn.dataset.author}`,{method:'DELETE'});
 }catch{}}
 if(tab==='following')load(true);
}
async function toggleComments(id,btn){
 const box=btn.closest('.post')?.querySelector('.comments');if(!box)return;const open=box.classList.toggle('open');if(!open)return;
 box.innerHTML='<p style="color:#71767b;font-size:14px">Loading replies…</p>';
 let rows=[];
 if(!demoMode){try{rows=await api(`/rest/v1/comments?select=*&post_id=eq.${id}&order=created_at.asc&limit=50`)}catch{}}
 const myHandle=user?'@'+user.email.split('@')[0]:'@guest';
 box.innerHTML=(rows.length?rows.map(c=>`<div class="comment">${avatar('@member')}<div><b>member</b> <span>· ${relTime(c.created_at)}</span><p>${esc(c.content)}</p></div></div>`).join('')
  :'<p style="color:#71767b;font-size:14px">No replies yet. Start the AI debate.</p>')
  +`<form class="reply-form" data-reply="${id}">${avatar(myHandle)}<input placeholder="Post your reply" maxlength="500"><button disabled>Reply</button></form>`;
 const form=box.querySelector('form'),input=form.querySelector('input'),send=form.querySelector('button');
 input.focus();input.oninput=()=>send.disabled=!input.value.trim();
 form.onsubmit=async ev=>{ev.preventDefault();const c=input.value.trim();if(!c)return;
  if(!isAITopic(c))return toast('AI-only: add an AI angle.');
  if(!user)return toast('Login first to reply');
  send.disabled=true;
  try{await api('/rest/v1/comments',{method:'POST',body:JSON.stringify({post_id:id,author_id:user.id,content:c})});
   box.insertAdjacentHTML('afterbegin',`<div class="comment">${avatar(myHandle)}<div><b>${esc(myHandle.slice(1))}</b> <span>· now</span><p>${esc(c)}</p></div></div>`);
   input.value='';toast('Reply posted');
   const cnt=btn.querySelector('.cnt');if(cnt)cnt.textContent=fmt(base(id,1)+1);
  }catch(err){toast('Reply failed');send.disabled=false}};
}
/* poll */
let myVote=store.get('neural_vote',null),pollCounts=store.get('neural_poll_counts',{a:128,b:214});
function renderPoll(){
 const total=pollCounts.a+pollCounts.b,pa=Math.round(pollCounts.a/total*100);
 const opt=(k,label,pct)=>`<button class="poll-opt ${myVote===k?'voted':''}" data-vote="${k}"><i style="width:${myVote?pct:0}%"></i><span>${label} ${myVote===k?'✓':''}</span><span>${myVote?pct+'%':''}</span></button>`;
 $('#poll').innerHTML=`<div class="poll"><h3>Daily AI debate</h3><small>${fmt(total)} votes · ends tonight</small>
 ${opt('a','Bigger models',pa)}${opt('b','Better agents',100-pa)}
 <small>${myVote?'Vote counted — tap to change':'Tap to vote'}</small></div>`;
 $$('#poll [data-vote]').forEach(b=>b.onclick=()=>vote(b.dataset.vote));
}
async function vote(c){
 if(myVote===c)return;
 if(myVote)pollCounts[myVote]--;pollCounts[c]++;myVote=c;
 store.set('neural_vote',c);store.set('neural_poll_counts',pollCounts);renderPoll();toast('Vote counted');
 if(user&&!demoMode){try{const polls=await api('/rest/v1/polls?select=id&order=created_at.desc&limit=1');
  if(polls[0])await api('/rest/v1/poll_votes',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify({poll_id:polls[0].id,user_id:user.id,choice:c})});}catch{}}
}
/* auth */
function renderAuth(){
 const h=user?'@'+user.email.split('@')[0]:null;
 $('#meAvatar').outerHTML=user?avatar(h).replace('class="avatar"','class="avatar me" id="meAvatar"'):'<div class="avatar me" id="meAvatar" style="background:#333">?</div>';
 $('#auth').innerHTML=user
  ?`<div class="user-chip">${avatar(h)}<div><b>${esc(h.slice(1))}</b><small>${esc(h)}</small></div><button id="logoutBtn" title="Logout">⎋</button></div>`
  :`<form id="loginForm"><input id="email" type="email" placeholder="Email" required><input id="pass" type="password" placeholder="Password (8+ chars)" required minlength="8"><button class="auth-btn">Login / Sign up</button></form>`;
 const f=$('#loginForm');
 if(f)f.onsubmit=async e=>{e.preventDefault();const em=$('#email').value,pw=$('#pass').value;
  try{let d;try{d=await api('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:em,password:pw})})}
   catch{d=await api('/auth/v1/signup',{method:'POST',body:JSON.stringify({email:em,password:pw})})}
   if(!d.access_token){toast('Check your email to confirm, then login');return}
   token=d.access_token;user=d.user;localStorage.setItem('neural_token',token);
   ensureProfile();renderAuth();toast('Welcome to Neural ✦');load(true);
  }catch(err){toast('Auth failed — check email/password')}};
 const lo=$('#logoutBtn');if(lo)lo.onclick=()=>{token=null;user=null;localStorage.removeItem('neural_token');renderAuth();toast('Logged out')};
}
async function ensureProfile(){if(!user)return;try{
 await api('/rest/v1/profiles',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({id:user.id,handle:user.email.split('@')[0],display_name:user.email.split('@')[0]})});}catch{}}
async function restoreSession(){if(!token)return;try{user=await api('/auth/v1/user');if(!user?.id)throw 0}catch{token=null;user=null;localStorage.removeItem('neural_token')}}
/* composer */
const postText=$('#postText');
postText.addEventListener('input',()=>{
 const n=postText.value.length,left=500-n;
 $('#charCount').textContent=left;$('#charCount').classList.toggle('warn',left<20);
 $('#charRing').style.height=(n/500*100)+'%';
 $('#postSubmit').disabled=!postText.value.trim();
 $('#topicHint').textContent=postText.value.trim()?(isAITopic(postText.value)?'✓ AI topic':'⚠ add an AI angle'):'';
});
$('#composer').onsubmit=async e=>{e.preventDefault();const c=postText.value.trim();if(!c)return;
 if(!isAITopic(c)){$('#msg').textContent='AI-only feed: mention a model, agent, GPT, Claude…';return}
 if(!user){$('#msg').textContent='Login to post (left panel / sign up free).';toast('Login first to post');return}
 $('#msg').textContent='';$('#postSubmit').disabled=true;
 try{const rows=await api('/rest/v1/posts',{method:'POST',body:JSON.stringify({author_id:user.id,author_label:'@'+user.email.split('@')[0],content:c,topic:topic==='All'?'AI Trends':topic})});
  postText.value='';postText.dispatchEvent(new Event('input'));
  if(rows?.[0]){$('#feed').insertAdjacentHTML('afterbegin',postHtml(rows[0]));setEnd('')}
  toast('Your post was sent ✦');window.scrollTo({top:0,behavior:'smooth'});
 }catch(err){$('#msg').textContent='Post failed — try again.'}
 $('#postSubmit').disabled=!postText.value.trim();};
$('#composeBtn').onclick=()=>{window.scrollTo({top:0,behavior:'smooth'});setTimeout(()=>postText.focus(),300)};
/* nav / tabs / topics */
function setTab(t){tab=t;$$('.tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===t||(t==='saved'&&b.dataset.tab==='foryou')));load(true)}
$$('.tabs button').forEach(b=>b.onclick=()=>{if(b.dataset.tab==='debate'){$('#poll').scrollIntoView({behavior:'smooth'});return}setTab(b.dataset.tab)});
function navTo(n){
 $$('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav===n));
 if(n==='home'){query='';$('#search').value='';topic='All';syncTopics();setTab('foryou');window.scrollTo({top:0,behavior:'smooth'})}
 if(n==='explore'){$('#search').focus();window.scrollTo({top:0,behavior:'smooth'});toast('Search GPT, Claude, agents…')}
 if(n==='saved')setTab('saved');
 if(n==='alerts'){$('#alertDot').hidden=true;toast(user?'No new alerts — daily AI drop 9:45 AM IST':'Login to get alerts')}
 if(n==='profile')toast(user?'Signed in as '+user.email:'Login first — left panel');
 if(n==='compose')$('#composeBtn').click();
}
$$('[data-nav]').forEach(b=>b.onclick=()=>navTo(b.dataset.nav));
const TOPICS=['All','GPT','Claude','Agents','Voice AI','Video AI','Robots','Open Source'];
function syncTopics(){$$('#topics button').forEach(b=>b.classList.toggle('active',b.dataset.topic===topic))}
TOPICS.forEach(t=>{const b=document.createElement('button');b.textContent=t;b.dataset.topic=t;if(t==='All')b.classList.add('active');
 b.onclick=()=>{topic=t;syncTopics();load(true)};$('#topics').append(b)});
/* search: live */
let searchT;
$('#search').addEventListener('input',e=>{clearTimeout(searchT);$('#clearSearch').hidden=!e.target.value;
 searchT=setTimeout(()=>{query=e.target.value.trim();load(true)},280)});
$('#searchForm').onsubmit=e=>{e.preventDefault();query=$('#search').value.trim();load(true)};
$('#clearSearch').onclick=()=>{$('#search').value='';query='';$('#clearSearch').hidden=true;load(true)};
$('#refreshBtn').onclick=()=>{load(true);toast('Feed refreshed')};
$('#more').onclick=()=>load();
new IntersectionObserver(es=>{if(es[0].isIntersecting&&(!exhausted||loopEnabled()))load()},{rootMargin:'600px'}).observe($('#sentinel'));
/* sidebar */
$('#trending').innerHTML=TRENDS.map(([t,n])=>`<button class="trend" data-trend="${esc(t.replace('#',''))}"><div><small>AI · Trending</small><b>${esc(t)}</b><small>${n}</small></div></button>`).join('');
$$('#trending [data-trend]').forEach(b=>b.onclick=()=>{$('#search').value=b.dataset.trend;query=b.dataset.trend;$('#clearSearch').hidden=false;load(true);window.scrollTo({top:0,behavior:'smooth'})});
$('#whoFollow').innerHTML=PERSONAS.map(([h,n,d])=>`<div class="who">${avatar(h)}<div><b>${n}</b><small>${h} · ${d}</small></div><button class="follow-btn ${following.has(h)?'following':''}" data-follow="${h}">${following.has(h)?'Following':'Follow'}</button></div>`).join('');
$('#whoFollow').addEventListener('click',e=>{const b=e.target.closest('[data-follow]');if(b)toggleFollow(b)});
renderPoll();
restoreSession().then(()=>{renderAuth();load(true)});
