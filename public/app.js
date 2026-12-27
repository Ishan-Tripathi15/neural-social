/* ===== Safe PWA + stuck-screen recovery (v20261221d) =====
   Real service worker, designed against the 19 Dec stale-cache incident:
   navigations network-first in sw.js, versioned caches, NO forced
   reload and NO controllerchange handler. Updates apply on the next
   natural navigation; a toast (never an auto-reload) offers refresh. */
(function(){
  function hideSplash(){var sp=document.getElementById('splash');
    if(sp){sp.classList.add('skip');sp.style.pointerEvents='none';
      setTimeout(function(){if(sp.parentNode)sp.remove()},200)}
    window.__neuralSplashDone=true;
    try{window.dispatchEvent(new Event('neural:splash-done'))}catch(e){}}
  setTimeout(hideSplash,2500); /* hard cap, whatever else happens */
  var errShown=false;
  function reportError(msg){
    try{
      var cfg0=window.NEURAL_CONFIG||{};
      if(cfg0.ERROR_REPORT_URL&&navigator.sendBeacon){
        navigator.sendBeacon(cfg0.ERROR_REPORT_URL,JSON.stringify({
          message:String(msg||'error').slice(0,300),url:location.pathname,
          version:'20261221d',at:new Date().toISOString()}));
      }
    }catch(e){}
  }
  function onError(ev){
    hideSplash();reportError(ev&&(ev.message||ev.reason));
    if(errShown||document.getElementById('neuralReloadBar'))return;
    errShown=true;
    var bar=document.createElement('div');bar.id='neuralReloadBar';
    bar.setAttribute('role','alert');
    bar.style.cssText='position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:16px;background:rgba(20,16,40,.92);color:#f4f4fb;font:600 14px Inter,system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.5);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)';
    bar.innerHTML='<span>Something hiccuped. Reload to get the fresh Neural.</span>';
    var btn=document.createElement('button');btn.textContent='Reload';
    btn.style.cssText='flex:none;border:0;border-radius:999px;padding:8px 16px;font:700 14px Inter,system-ui,sans-serif;color:#fff;background:linear-gradient(135deg,#7c3aed,#2563eb);cursor:pointer';
    btn.onclick=function(){location.reload()};
    var x=document.createElement('button');x.textContent='\u2715';x.setAttribute('aria-label','Dismiss');
    x.style.cssText='flex:none;border:0;background:none;color:#c9c9dd;font-size:15px;cursor:pointer;padding:4px';
    x.onclick=function(){bar.remove()};
    bar.appendChild(btn);bar.appendChild(x);
    (document.body||document.documentElement).appendChild(bar);
    setTimeout(function(){if(bar.parentNode)bar.remove()},12000);
  }
  window.addEventListener('error',onError);
  window.addEventListener('unhandledrejection',onError);
  /* Register the safe SW. updateViaCache none => sw.js itself is never
     served stale. A waiting worker only prompts; it never reloads. */
  if('serviceWorker' in navigator){
    window.addEventListener('load',function(){
      navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(function(reg){
        reg.addEventListener('updatefound',function(){
          var nw=reg.installing;if(!nw)return;
          nw.addEventListener('statechange',function(){
            if(nw.state==='installed'&&navigator.serviceWorker.controller){
              var t=document.getElementById('toast');
              if(t){t.textContent='New Neural ready — refresh when you like ✦';t.classList.add('show');
                setTimeout(function(){t.classList.remove('show')},4000)}
            }
          });
        });
      }).catch(function(){/* PWA is progressive enhancement; site works without it */});
    });
  }
  /* Offline/online state: clear banner, auto-retry feed on reconnect. */
  function netBanner(){
    var b=document.getElementById('neuralOfflineBar');
    if(navigator.onLine){if(b)b.remove();return}
    if(b)return;
    b=document.createElement('div');b.id='neuralOfflineBar';b.setAttribute('role','status');
    b.style.cssText='position:fixed;left:12px;right:12px;top:calc(10px + env(safe-area-inset-top));z-index:9998;padding:10px 14px;border-radius:14px;background:rgba(60,30,10,.94);color:#ffe9d2;font:600 13px Inter,system-ui,sans-serif;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.45)';
    b.textContent='Offline — showing your last Neural feed. Reconnect to refresh.';
    (document.body||document.documentElement).appendChild(b);
  }
  window.addEventListener('offline',netBanner);
  window.addEventListener('online',function(){netBanner();
    if(typeof load==='function')load(true)});
  if(!navigator.onLine)document.addEventListener('DOMContentLoaded',netBanner);
})();
const cfg=window.NEURAL_CONFIG||{};
let token=localStorage.getItem('neural_token'),user=null,cursor=null,query='',topic='All',tab='foryou',loading=false,exhausted=false,demoMode=false;
let pool=[],loopCount=0,instanceSeq=0,shownContent=new Set(),genSeq=0,genSeedIdx=0;
function appendHtml(el,html){const t=document.createElement('template');t.innerHTML=html;el.append(t.content)}
function loopTopic(){
 const t=genTopicFor(topic,query);
 if(t!==undefined)return t;
 /* Following never ends while following someone: unknown search terms
    fall back to the followed authors' own topics. */
 if(tab==='following'&&following.size)return null;
 return undefined;
}
const loopEnabled=()=>(tab==='foryou'||(tab==='following'&&following.size>0))&&loopTopic()!==undefined;
function appendLoop(){
 const t=loopTopic();if(t===undefined)return false;
 const authors=tab==='following'?[...following]:null;
 if(authors&&!authors.length)return false;
 loopCount++;
 let batch=null,posts=[];
 for(let tries=0;tries<3&&!posts.length;tries++){
  batch=makeGeneratedBatch({count:10,topic:t,authors,seen:shownContent,seqStart:genSeq,seedStart:genSeedIdx,interests:tab==='foryou'?getInterests():[]});
  genSeq=batch.seq;genSeedIdx=batch.seedIdx;
  posts=batch.posts.filter(p=>!getMutedSet().has(p.author_label));
 }
 if(!posts.length)return true;
 const label=authors?`✦ New from ${authors.map(esc).join(', ')} — generated, labelled AI`:`✦ New AI takes${t?' · '+esc(t):''} — generated for you, labelled AI`;
 appendHtml($('#feed'),`<div class="loop-divider" style="padding:18px 16px;text-align:center;color:#71767b;font-size:14px;border-bottom:1px solid #2f3336">${label}</div>`+posts.map(postHtml).join(''));
 trimFeed();return true;
}
const FEED_MAX_POSTS=60;
function trimFeed(){ /* cap endless DOM: paint/layout cost stays flat */
 const feed=$('#feed');if(!feed)return;
 let posts=feed.querySelectorAll(':scope > .post');
 if(posts.length<=FEED_MAX_POSTS)return;
 let removedH=0;
 while(posts.length>FEED_MAX_POSTS){
  const el=posts[0];removedH+=el.offsetHeight+14;el.remove();
  const d=feed.querySelector(':scope > .loop-divider');
  if(d&&d===feed.firstElementChild){removedH+=d.offsetHeight;d.remove()}
  posts=feed.querySelectorAll(':scope > .post');
 }
 if(removedH&&scrollY>removedH)scrollTo({top:scrollY-removedH,behavior:'instant'});
}
function maybeFill(){if(isPushAnimating()||panelIsOpen())return;requestAnimationFrame(()=>{const r=$('#sentinel').getBoundingClientRect();if(loopEnabled()&&exhausted&&r.top<innerHeight+600)load()})}
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store=(()=>{const pending=new Map();let t=null;
 const flush=()=>{clearTimeout(t);t=null;pending.forEach((v,k)=>{try{localStorage.setItem(k,v)}catch{}});pending.clear()};
 addEventListener('beforeunload',flush);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
 return{get(k,d){try{return JSON.parse(pending.get(k)??localStorage.getItem(k))??d}catch{return d}},
 set(k,v){pending.set(k,JSON.stringify(v));clearTimeout(t);t=setTimeout(flush,250)},flush}})();
let liked=new Set(store.get('neural_liked',[])),reposted=new Set(store.get('neural_reposted',[])),saved=new Set(store.get('neural_saved',[])),following=new Set(store.get('neural_following',[])),reported=new Set(store.get('neural_reported',[]));
const saveSets=()=>{store.set('neural_liked',[...liked]);store.set('neural_reposted',[...reposted]);store.set('neural_saved',[...saved]);store.set('neural_following',[...following]);store.set('neural_reported',[...reported])};
const postCache=new Map();
const userKey=()=>user?(user.email||user.id):'guest';
const getInterests=()=>store.get('neural_interests_'+userKey(),[]);
const getProfileLocal=()=>store.get('neural_profile_'+userKey(),{});
/* Defined early (v20261220f): renderAuth() runs during init for cached
   logged-in users and calls getSettings(); when settingsKey lived near
   line 2340 that threw a TDZ ReferenceError, killing the rest of the
   script before restoreSession/load ever ran — empty feed + banner. */
const settingsKey=()=>'neural_settings_'+userKey();
const mutedKey=()=>'neural_muted_'+userKey();
let myProfile={};
const emailName=()=>user?((user.email||'').split('@')[0]||user.user_metadata?.user_name||user.user_metadata?.name||'member'):'guest';
const myHandle=()=> '@'+(myProfile.handle||emailName());
const isVerified=()=>!!(myProfile.verified||myProfile.role==='admin');
const postLimit=()=>isVerified()?2000:500; /* verified/admin longer posts */
const verifiedBadge=()=>isVerified()?'<span class="verified" title="Verified on Neural" aria-label="Verified">✓</span>':'';
let verifiedHandles=new Set();
async function fetchVerifiedHandles(){try{const rows=await api('/rest/v1/profiles?select=handle,verified,role&or=(verified.eq.true,role.eq.admin)&limit=1000');
 verifiedHandles=new Set((rows||[]).map(r=>'@'+r.handle));
 if((rows||[]).some(r=>r.role==='admin'))verifiedHandles.add('@Ishan'); /* founder seed post */
}catch{}}
function logActivity(text){const k='neural_activity_'+userKey();const a=store.get(k,[]);a.unshift({text,at:new Date().toISOString()});store.set(k,a.slice(0,60))}
/* ===== persistent session (v20261220e) =====
   BUG FIXED: only the ~1h access token was stored; the refresh token
   Supabase returns was thrown away, so every visit after expiry forced
   a fresh login, and restoreSession deleted the token on ANY error
   (incl. a network blip). Now the full session (access + refresh +
   expiry + user snapshot) is stored synchronously, auto-refreshed
   before expiry, refreshed+retried on 401, and only cleared on a
   definitive invalid-grant or explicit logout. */
let session=null,refreshPromise=null,refreshTimer=0;
function jwtExp(t){try{const b=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
 return JSON.parse(atob(b+'='.repeat((4-b.length%4)%4))).exp||0}catch{return 0}}
function loadSession(){
 try{session=JSON.parse(localStorage.getItem('neural_session')||'null')}catch{session=null}
 if(!session?.access_token&&token)session={access_token:token,refresh_token:null,expires_at:jwtExp(token),user:null};
 if(session?.access_token)token=session.access_token;
 return session}
function saveSession(d){
 if(!d?.access_token)return;
 const prev=session||loadSession()||{};
 session={access_token:d.access_token,
  refresh_token:d.refresh_token||prev.refresh_token||null,
  expires_at:d.expires_at||(d.expires_in?Math.floor(Date.now()/1000)+(+d.expires_in):jwtExp(d.access_token)),
  user:d.user||prev.user||user||null};
 token=session.access_token;
 try{localStorage.setItem('neural_session',JSON.stringify(session));
     localStorage.setItem('neural_token',token)}catch{}
 scheduleTokenRefresh()}
function clearSession(){session=null;token=null;clearTimeout(refreshTimer);
 try{localStorage.removeItem('neural_session');localStorage.removeItem('neural_token')}catch{}}
function persistUserSnapshot(){if(session&&user){session.user={id:user.id,email:user.email,user_metadata:user.user_metadata||{}};
 try{localStorage.setItem('neural_session',JSON.stringify(session))}catch{}}}
function hydrateCachedUser(){loadSession();
 if(session?.user?.id&&!user){user=session.user;
  myProfile={...store.get('neural_profile_'+userKey(),{}),...myProfile};
  scheduleTokenRefresh()}
 return !!user}
function scheduleTokenRefresh(){clearTimeout(refreshTimer);
 const exp=session?.expires_at;if(!exp||!session?.refresh_token)return;
 const ms=Math.max(5000,exp*1000-Date.now()-120000);
 refreshTimer=setTimeout(()=>{refreshSession()},Math.min(ms,2147483647))}
async function refreshSession(){
 if(refreshPromise)return refreshPromise;
 const rt=(session||loadSession())?.refresh_token;
 if(!rt||!cfg.SUPABASE_URL)return false;
 refreshPromise=(async()=>{
  try{
   const r=await fetch(cfg.SUPABASE_URL+'/auth/v1/token?grant_type=refresh_token',
    {method:'POST',headers:{apikey:cfg.SUPABASE_ANON_KEY,'Content-Type':'application/json'},
     body:JSON.stringify({refresh_token:rt})});
   if(r.ok){const d=await r.json();if(d.access_token){saveSession(d);return true}return false}
   const txt=await r.text().catch(()=>'');
   if((r.status===400||r.status===401||r.status===403)&&/invalid|revoked|expired|not.?found/i.test(txt)){
    clearSession();return 'invalid'}
   return false; /* transient (5xx etc): keep session, retry later */
  }catch{return false} /* network blip: never log the user out */
  finally{refreshPromise=null}})();
 return refreshPromise}
async function ensureFreshToken(){
 const exp=(session||loadSession())?.expires_at;
 if(exp&&session?.refresh_token&&exp*1000-Date.now()<120000)await refreshSession()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)ensureFreshToken()});
function snapshotPost(id){const post=postCache.get(id);if(!post)return;const k='neural_snapshots_'+userKey();const m=store.get(k,{});m[id]=post;store.set(k,m)}
/* bookmark folders (per user, local): All + folders, counts, picker */
let activeBookmarkFolder='All';
const bookmarkFoldersKey=()=>'neural_bookmark_folders_'+userKey();
const bookmarkMapKey=()=>'neural_bookmark_folder_map_'+userKey();
const getBookmarkFolders=()=>{const f=store.get(bookmarkFoldersKey(),null);
 return Array.isArray(f)&&f.length?f:['Read later','Ideas','Research']};
const getBookmarkMap=()=>store.get(bookmarkMapKey(),{});
const bookmarkFolderOf=id=>getBookmarkMap()[id]||null;
const inActiveBookmarkFolder=id=>activeBookmarkFolder==='All'||bookmarkFolderOf(id)===activeBookmarkFolder;
function bookmarkFoldersHtml(){
 const map=getBookmarkMap(),folders=getBookmarkFolders();
 const count=f=>f==='All'?saved.size:[...saved].filter(id=>map[id]===f).length;
 return ['All',...folders].map(f=>`<button type="button" data-bookmark-folder="${esc(f)}" class="${activeBookmarkFolder===f?'on':''}" aria-pressed="${activeBookmarkFolder===f}">📁 ${esc(f)} <span class="folder-count">${count(f)}</span></button>`).join('')
  +'<button type="button" data-bookmark-new class="folder-new">＋ New folder</button>';
}
function wireBookmarkFolders(root,onChange){
 if(!root)return;
 root.querySelectorAll('[data-bookmark-folder]').forEach(b=>b.onclick=()=>{
  activeBookmarkFolder=b.dataset.bookmarkFolder;onChange()});
 const nb=root.querySelector('[data-bookmark-new]');
 if(nb)nb.onclick=()=>{
  const name=(prompt('New bookmark folder name')||'').trim().slice(0,24);
  if(!name)return;
  const folders=getBookmarkFolders();
  if(name==='All'||folders.some(f=>f.toLowerCase()===name.toLowerCase()))
   return toast('That folder already exists 📁');
  folders.push(name);store.set(bookmarkFoldersKey(),folders);
  activeBookmarkFolder=name;toast('Folder created 📁 '+name);onChange()};
 syncCapsule(root);
}
function renderBookmarkBar(){
 const bar=$('#bookmarkBar');if(!bar)return;
 bar.hidden=tab!=='saved';
 if(bar.hidden)return;
 bar.innerHTML=bookmarkFoldersHtml();
 wireBookmarkFolders(bar,()=>load(true));
}
function openFolderPicker(id){
 document.querySelector('.folder-picker-backdrop')?.remove();
 const cur=bookmarkFolderOf(id),folders=getBookmarkFolders();
 const bd=document.createElement('div');bd.className='folder-picker-backdrop';
 bd.innerHTML=`<div class="folder-picker" role="dialog" aria-label="Choose bookmark folder">
  <h3>📁 Save to folder</h3>
  ${folders.map(f=>`<button type="button" data-pick-folder="${esc(f)}" class="${cur===f?'on':''}">${cur===f?'✓ ':''}${esc(f)}</button>`).join('')}
  <button type="button" data-pick-folder="" class="${!cur?'on':''}">${!cur?'✓ ':''}No folder</button>
  <form class="folder-picker-new"><input maxlength="24" placeholder="New folder…" aria-label="New folder name"><button>Create</button></form>
  <button type="button" class="folder-picker-cancel">Cancel</button></div>`;
 document.body.appendChild(bd);
 requestAnimationFrame(()=>bd.classList.add('in'));
 const close=()=>{bd.classList.remove('in');setTimeout(()=>bd.remove(),reducedMotion()?0:220)};
 const assign=folder=>{
  const map=getBookmarkMap();
  if(folder)map[id]=folder;else delete map[id];
  store.set(bookmarkMapKey(),map);close();
  toast(folder?'Saved to 📁 '+folder:'Removed from folder');
  renderBookmarkBar();
  if(tab==='saved')load(true);
  if(!$('#dashboard').hidden&&dashTab==='saved')renderDashboard('saved');
  else if(!$('#dashboard').hidden)renderDashboard(dashTab)};
 bd.addEventListener('click',e=>{if(e.target===bd)close()});
 bd.querySelector('.folder-picker-cancel').onclick=close;
 bd.querySelectorAll('[data-pick-folder]').forEach(b=>b.onclick=()=>assign(b.dataset.pickFolder||null));
 bd.querySelector('.folder-picker-new').onsubmit=e=>{e.preventDefault();
  const name=bd.querySelector('input').value.trim().slice(0,24);if(!name)return;
  const fs=getBookmarkFolders();
  if(name!=='All'&&!fs.some(f=>f.toLowerCase()===name.toLowerCase())){
   fs.push(name);store.set(bookmarkFoldersKey(),fs)}
  assign(fs.find(f=>f.toLowerCase()===name.toLowerCase())||name)};
}
/* premium phase 1: edit post, pin post, highlights */
const pinnedKey=()=>'neural_pinned_'+userKey();
const getPinnedId=()=>{const v=store.get(pinnedKey(),null);if(v==='none')return null;if(v!=null)return v;return myProfile.pinned_post_id??null};
const isOwnPost=p=>!!(user&&p&&(p.author_id===user.id||(p.author_label||'')===myHandle()));
async function setPinned(id){store.set(pinnedKey(),id??'none');myProfile={...myProfile,pinned_post_id:id};
 store.set('neural_profile_'+userKey(),myProfile);
 if(user&&!demoMode){try{await api(`/rest/v1/profiles?id=eq.${user.id}`,{method:'PATCH',body:JSON.stringify({pinned_post_id:id})})}catch{/* column arrives with premium_phase1.sql; local pin kept */}}}
function pinnedPost(mine){const id=getPinnedId();if(id==null)return null;
 return (mine||[]).find(x=>x.id===id)||postCache.get(id)||store.get('neural_snapshots_'+userKey(),{})[id]||null}
function updateLocalPost(post){postCache.set(post.id,post);
 const mk='neural_my_posts_'+userKey(),mine=store.get(mk,[]);
 if(mine.some(x=>x.id===post.id))store.set(mk,mine.map(x=>x.id===post.id?{...x,...post}:x));
 const sk='neural_snapshots_'+userKey(),snaps=store.get(sk,{});
 if(snaps[post.id]){snaps[post.id]={...snaps[post.id],...post};store.set(sk,snaps)}}
/* premium phase 2: analytics — honest, local-first, never faked.
   Views are counted on this device (once per post per session);
   likes/reposts/replies sync from the server when available. */
const analyticsKey=()=>'neural_analytics_'+userKey();
const dayKey=(d=new Date())=>{const x=new Date(d);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')};
function getAnalytics(){const a=store.get(analyticsKey(),{});return{views:a.views||{},daily:a.daily||{},snapshots:a.snapshots||{}}}
function saveAnalytics(a){store.set(analyticsKey(),a)}
const seenThisSession=new Set((()=>{try{return JSON.parse(sessionStorage.getItem('neural_seen_own')||'[]')}catch{return[]}})());
function trackOwnView(post){try{if(!post||seenThisSession.has(post.id))return;
 seenThisSession.add(post.id);
 sessionStorage.setItem('neural_seen_own',JSON.stringify([...seenThisSession].slice(-300)));
 const a=getAnalytics();a.views[post.id]=(a.views[post.id]||0)+1;
 const d=dayKey();a.daily[d]={...(a.daily[d]||{}),views:((a.daily[d]||{}).views||0)+1};
 saveAnalytics(a)}catch{}}
function recordFollowerSnapshot(n){if(n==null||!user)return;const a=getAnalytics(),d=dayKey();
 if(a.snapshots[d]?.followers!==n){a.snapshots[d]={...(a.snapshots[d]||{}),followers:n};saveAnalytics(a)}}
let dashAnalytics=null,analyticsFetching=false;
async function fetchAnalytics(mine){
 if(!user||demoMode||analyticsFetching)return;
 const ids=(mine||[]).map(x=>x.id).filter(id=>id>0).slice(0,50);
 if(!ids.length){dashAnalytics={ok:true,likes:0,reposts:0,replies:0,perPost:{}};return}
 analyticsFetching=true;
 try{
  const q=t=>api(`/rest/v1/${t}?select=post_id&post_id=in.(${ids.join(',')})&limit=1000`);
  const [likesR,repostsR,commentsR]=await Promise.allSettled([q('likes'),q('reposts'),q('comments')]);
  const perPost={};const tally=(res,key)=>{let n=0;
   if(res.status==='fulfilled'&&Array.isArray(res.value))for(const r of res.value){n++;
    perPost[r.post_id]=perPost[r.post_id]||{likes:0,reposts:0,replies:0};perPost[r.post_id][key]++}
   return n};
  const likes=tally(likesR,'likes'),reposts=tally(repostsR,'reposts'),replies=tally(commentsR,'replies');
  const ok=[likesR,repostsR,commentsR].some(r=>r.status==='fulfilled');
  dashAnalytics={ok,likes,reposts,replies,perPost,at:Date.now()};
 }catch{dashAnalytics={ok:false,likes:0,reposts:0,replies:0,perPost:{}}}
 analyticsFetching=false;
}
function analyticsHtml({mine,acts,ints,followersKnown}){
 if(followersKnown!=null)recordFollowerSnapshot(followersKnown);
 const a=getAnalytics();
 const totalViews=Object.values(a.views).reduce((x,y)=>x+(+y||0),0);
 const server=dashAnalytics?.ok?dashAnalytics:null;
 const snaps=store.get('neural_snapshots_'+userKey(),{});
 const snapLikes=mine.reduce((n,x)=>n+(x.likes_count??x.like_count??snaps[x.id]?.likes_count??0),0);
 const likes=server?server.likes:(snapLikes||mine.filter(x=>liked.has(x.id)).length);
 const reposts=server?server.reposts:mine.filter(x=>reposted.has(x.id)).length;
 const replies=server?server.replies:0;
 const engagement=likes+reposts+replies;
 const rate=totalViews?((engagement/totalViews)*100).toFixed(1)+'%':'—';
 const srcLabel=server?'Synced from Neural':'On this device';
 const cards=[
  ['👁',fmt(totalViews),'Post views','On this device · once per session'],
  ['♥',fmt(likes),'Likes received',srcLabel],
  ['🔁',fmt(reposts),'Reposts',srcLabel],
  ['💬',fmt(replies),'Replies',srcLabel],
  ['👥',followersKnown==null?'—':fmt(followersKnown),'Followers',followersKnown==null?(user?'Syncing…':'Login to sync'):'Synced from Neural'],
  ['✦',rate,'Engagement rate',totalViews?'Engagement ÷ views':'Needs views first']];
 /* 7-day activity: your actions + alerts + posts + views, per local day */
 const localAlerts=store.get('neural_alerts_'+userKey(),[]);
 const days=[];let maxDay=1;
 for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const k=dayKey(d);
  const n=acts.filter(x=>dayKey(x.at)===k).length
   +localAlerts.filter(x=>x&&x.at&&dayKey(x.at)===k).length
   +mine.filter(x=>x.created_at&&dayKey(x.created_at)===k).length
   +((a.daily[k]||{}).views||0);
  maxDay=Math.max(maxDay,n);
  days.push({label:d.toLocaleDateString('en-IN',{weekday:'short'}),date:d.getDate(),n,today:i===0})}
 const chart=days.map(d=>`<div class="ana-day${d.today?' today':''}"><span class="ana-count">${d.n||''}</span><div class="ana-bar-wrap"><div class="ana-bar" style="--h:${Math.max(4,Math.round(d.n/maxDay*100))}%"></div></div><span class="ana-label">${d.label}</span><span class="ana-date">${d.date}</span></div>`).join('');
 /* top post + best topic by real engagement + views */
 const score=x=>{const sp=server?.perPost?.[x.id];
  return (sp?sp.likes+sp.reposts+sp.replies:(x.likes_count??x.like_count??0))+(a.views[x.id]||0)};
 const ranked=[...mine].sort((x,y)=>score(y)-score(x));
 const top=ranked[0]||null,topScore=top?score(top):0;
 const topicAgg={};mine.forEach(x=>{const t=x.topic||'AI Trends';
  topicAgg[t]=topicAgg[t]||{posts:0,score:0};topicAgg[t].posts++;topicAgg[t].score+=score(x)});
 const bestTopic=Object.entries(topicAgg).sort((x,y)=>(y[1].score-y[1].posts)-(x[1].score-x[1].posts))[0];
 /* follower growth from daily snapshots recorded on this device */
 const growth=Object.entries(a.snapshots).filter(([,v])=>v&&v.followers!=null).sort(([x],[y])=>x.localeCompare(y));
 let growthHtml;
 if(growth.length>=2){
  const vals=growth.map(([,v])=>v.followers),lo=Math.min(...vals),hi=Math.max(...vals),span=Math.max(1,hi-lo);
  const pts=vals.map((v,i)=>`${(i/(vals.length-1)*100).toFixed(1)},${(34-(v-lo)/span*28).toFixed(1)}`).join(' ');
  const delta=vals[vals.length-1]-vals[0];
  growthHtml=`<svg class="ana-spark" viewBox="0 0 100 38" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>
   <p><b style="color:var(--text)">${fmt(vals[vals.length-1])}</b> followers · ${delta>=0?'+':''}${delta} since ${esc(growth[0][0])} (recorded on this device)</p>`;
 }else{
  growthHtml=`<p>Growth tracking starts now${followersKnown!=null?` — <b style="color:var(--text)">${fmt(followersKnown)}</b> followers recorded today`:''}. Come back tomorrow and your growth line begins here.</p>`;
 }
 return `<div class="ana-head"><h3>📊 Analytics</h3><p>Your reach on Neural — real numbers only, labelled by source.</p></div>
 <div class="ana-grid">${cards.map(([ic,v,l,sub])=>`<div class="ana-card"><span class="ana-ic">${ic}</span><b>${v}</b><span class="ana-name">${l}</span><small>${sub}</small></div>`).join('')}</div>
 <div class="dash-sec ana-sec"><h3>Last 7 days</h3><p>Your actions, alerts, posts and post views per day.</p>
  <div class="ana-chart">${chart}</div></div>
 <div class="dash-sec ana-sec"><h3>Follower growth</h3>${growthHtml}</div>
 ${bestTopic?`<div class="dash-sec ana-sec"><h3>Best topic</h3><p><span class="topic-tag">${esc(bestTopic[0])}</span> ${bestTopic[1].posts} post${bestTopic[1].posts===1?'':'s'}${bestTopic[1].score?` · ${fmt(bestTopic[1].score)} engagement + views`:''}</p></div>`
  :ints.length?`<div class="dash-sec ana-sec"><h3>Best topic</h3><p><span class="topic-tag">${esc(ints[0])}</span> your top interest — post in it to start measuring.</p></div>`:''}
 ${top?`<div class="ana-head"><h3>${topScore?'🏆 Top post':'Latest post'}</h3><p>${topScore?'Most engagement + views among your posts.':'Engagement tracking just started — this is your latest take.'}</p></div>${postHtml(top)}`
  :'<div class="empty">Post your first AI take and analytics will light up here.</div>'}
 <p class="ana-note">Views are counted on this device, once per post per session, when your post renders. Likes, reposts and replies sync from Neural when available; otherwise they reflect this device. Nothing here is estimated.</p>`;
}
function rerenderPostInstances(id){const post=postCache.get(id);if(!post)return;
 $$(`.post[data-id="${id}"]`).forEach(el=>el.outerHTML=postHtml(post))}
const demo=[
 {id:1,author_label:'@ModelWatch',content:'GPT and ChatGPT updates keep pushing agents from demo to daily work. Source-linked takes only on Neural.',topic:'GPT',is_ai_generated:true,created_at:new Date(Date.now()-36e5).toISOString()},
 {id:2,author_label:'@OpenWeights',content:'Claude vs open-weight Llama: closed polish or open freedom — which wins builders in 2027?',topic:'Claude',is_ai_generated:true,created_at:new Date(Date.now()-72e5).toISOString()},
 {id:3,author_label:'@Ishan',content:'Day 1 on Neural. AI evolves fastest where it meets real people — language, voice, stories. What is AI next real jump?',topic:'AI Trends',created_at:new Date(Date.now()-108e5).toISOString()}];
const PERSONAS=[['@ModelWatch','Model Watch','GPT · Agents'],['@OpenWeights','Open Weights','Claude · Llama'],['@AgentDaily','Agent Daily','AI agents'],['@SafetySignal','Safety Signal','AI policy']];

/*FEEDGEN_START*/
/* Real new-feed engine: 60 curated seed takes first (skipping any already
   shown from the DB), then combinatorial persona takes — every batch is
   unique content, never a reshuffle of the same posts. All generated
   posts are labelled AI-generated. */
const SEED_POSTS=[["@ModelWatch","GPT","Builder take: GPT agents get useful when they can show their work — plan, sources, and a clear stop button. Autonomy without receipts is just vibes. What would you trust an agent to do unsupervised?"],["@PromptForge","GPT","The best ChatGPT prompts in 2026 look less like magic spells and more like good briefs: goal, constraints, examples, format. Prompting is becoming product spec writing."],["@ModelWatch","GPT","Signal to watch: OpenAI models moving from answering to operating — browsing, coding, and filing the boring parts of a workday. The interface is shifting from chat box to task list."],["@EvalLab","GPT","Hot take: GPT benchmarks matter less than failure modes. Show me how a model behaves when it is unsure, interrupted, or given messy data. That is where trust is built."],["@ShipItAI","GPT","Small teams are shipping GPT features in a weekend that used to need a quarter. The bottleneck is no longer building — it is deciding what not to build."],["@PromptForge","GPT","ChatGPT memory changes the game quietly: an assistant that remembers your projects, tone, and deadlines beats a smarter stranger. Personal context is the new moat."],["@AgentDaily","GPT","GPT + tools + a checklist beats GPT alone almost every time. The model is the brain, but workflows are the skeleton. Design the skeleton first."],["@OpenWeights","Claude","Claude's edge is taste: longer, calmer, more careful answers. In a world of fast models, the one that reads like a thoughtful colleague wins the writing desk."],["@CodeCompanion","Claude","Developers keep saying Claude feels like pair programming with someone who actually reads the whole repo. Context length is not a spec — it is a working style."],["@SafetySignal","Claude","Anthropic's bet: safety research as product feature. Enterprises do not just want a smart model, they want one they can defend in a board meeting."],["@EvalLab","Claude","Claude vs GPT is no longer about who is smarter. It is about fit: coding depth, writing voice, tool use, price. Model choice is becoming a portfolio decision."],["@OpenWeights","Claude","What to watch: Claude agents handling multi-hour tasks — research, drafts, revisions. The unit of AI work is stretching from minutes to afternoons."],["@ShipItAI","Claude","Founder note: we route support drafts to Claude, code reviews to another model, summaries to a cheap one. Multi-model stacks are the new normal."],["@GeminiLab","Gemini","Gemini's superpower is distribution: search, docs, mail, maps. The best AI assistant might simply be the one already inside the tools you open every morning."],["@ModelWatch","Gemini","Multimodal is Gemini's home turf — video, audio, images, code in one context. The next leap is not bigger text windows, it is understanding the whole scene."],["@EvalLab","Gemini","Google AI overviews changed how the web gets read. Creators now write for humans and for the model summarizing them. SEO is quietly becoming AEO."],["@GeminiLab","Gemini","Signal to watch: Gemini on-device. When the model lives on your phone, latency drops, privacy rises, and AI stops feeling like a website you visit."],["@PromptForge","Gemini","Gemini Deep Research-style reports are the sleeper feature: cited, structured, boring in the best way. Boring reliability is what workplaces actually buy."],["@ShipItAI","Gemini","Android + Gemini means AI features ship to billions by default. Distribution beats demos — every model lab knows it, Google lives it."],["@AgentDaily","Agents","Agents are the new apps. Instead of ten dashboards, one agent that books, writes, files, and follows up. The UI of the future is a to-do list that does itself."],["@AgentDaily","Agents","The agent stack is settling: planner, tools, memory, guardrails, human approval. Miss one layer and your demo becomes a support ticket."],["@ShipItAI","Agents","Real agent ROI shows up in boring places: invoice chasing, lead research, meeting notes, ticket triage. Glamorous demos, unglamorous profits."],["@EvalLab","Agents","Agent evals are the missing discipline. Test the whole trajectory, not just the final answer — one wrong tool call can cost more than ten slow ones."],["@SafetySignal","Agents","Permission design is agent design. Read-only by default, approval for spend, logs for everything. Trust scales when controls are visible."],["@CodeCompanion","Agents","Coding agents changed standups: the question is no longer who wrote it, but who reviewed it. Review skill is the new senior skill."],["@AgentDaily","Agents","Multi-agent teams sound cool until they argue in loops. One strong agent with good tools beats five confused ones with titles."],["@PromptForge","Agents","Give your agent a budget — tokens, time, and dollars. Constraints make agents finish tasks instead of exploring forever."],["@VoiceLab","Voice AI","Voice AI crossed the uncanny line: pauses, laughter, interruptions. Phone calls with AI now feel like calls, not menus. Customer support will never sound the same."],["@VoiceLab","Voice AI","Hindi voice AI is the unlock for Bharat: banking, farming advice, and commerce for people who never typed a search query. Voice is the real digital India interface."],["@ShipItAI","Voice AI","Voice agents that book appointments while you sleep — small clinics and salons are the early winners. The phone was always the front door."],["@EvalLab","Voice AI","Latency is the whole product in voice AI. Under 500ms feels human, over a second feels broken. Every millisecond is a feature."],["@VoiceLab","Voice AI","Real-time translation earbuds will do for travel what maps did for navigation. Language barriers are becoming a software bug."],["@SafetySignal","Voice AI","Voice cloning needs consent rails: watermarking, verification, and a family code word. The tech is magic, the safeguards must be boring and strong."],["@VideoForge","Video AI","AI video went from melting faces to consistent characters in two years. The next frontier is directing: camera control, continuity, and editing by description."],["@VideoForge","Video AI","Sora-style models turn a sentence into a scene. Filmmakers are not being replaced — previsualization just got a thousand times cheaper."],["@CreatorStack","Video AI","Short-form creators now test ten hooks with AI video before filming one. The algorithm rewards volume, AI supplies the drafts."],["@EvalLab","Video AI","Video AI's hard problem is physics: hands, water, gravity. When models truly learn how the world moves, simulation and cinema merge."],["@VideoForge","Video AI","Dubbing + lip-sync AI means a Hindi story can premiere in Spanish the same day. Every creator is suddenly global by default."],["@CreatorStack","Video AI","AI B-roll, captions, and cuts cut editing time in half. The editor's job is shifting from timeline labor to story judgment."],["@RoboDaily","Robots","Humanoid robots are leaving the lab: warehouses first, homes later. The demo videos are fun, the deployment contracts are the real signal."],["@RoboDaily","Robots","Robot hands are the bottleneck. Vision got smart, language got fluent, but picking up a wet glass still humbles million-dollar machines."],["@EvalLab","Robots","Simulation is robotics' cheat code: train a million falls in software, deploy one careful robot in reality. Sim-to-real gap is closing fast."],["@RoboDaily","Robots","Elder care may be robotics' most human use case: lifting, reminding, watching over. Dignity plus engineering is a powerful combination."],["@ShipItAI","Robots","Drones + AI inspection: bridges, farms, power lines. Robots that fly are quietly ahead of robots that walk."],["@SafetySignal","Robots","When robots share sidewalks and wards, safety cases matter as much as capability. Regulation will shape the robot decade."],["@OpenWeights","Open Source","Open-weight models keep closing the gap months after each frontier release. The open ecosystem is the world's second AI superpower."],["@OpenWeights","Open Source","Llama, Mistral, DeepSeek, Qwen — open models turned AI into infrastructure. Anyone can build, no permission slip required."],["@CodeCompanion","Open Source","Running a capable LLM on a laptop felt impossible recently. Quantization made local AI real: private, offline, yours."],["@EvalLab","Open Source","Open source evals and datasets are the immune system of AI progress. Shared benchmarks keep everyone honest."],["@ShipItAI","Open Source","Startups love open models for cost control: no per-token rent, full fine-tuning, data stays home. Unit economics decide architectures."],["@SafetySignal","Open Source","The open vs closed debate is really about who gets to participate. Open weights mean students in Kanpur build with the same tools as labs in California."],["@ChipWatch","Chips","AI runs on chips, and chips run on supply chains. GPU clusters are the new oil fields — everyone wants in, few can drill."],["@ChipWatch","Chips","Inference is where the money goes: training is a one-time bonfire, serving billions of answers is the daily bill. Efficient chips win."],["@EvalLab","Chips","Custom silicon is every big lab's insurance policy. When your model is your product, renting compute from a rival gets uncomfortable."],["@ChipWatch","Chips","Edge chips put AI in phones, cars, and cameras. The cloud taught models to think; edge chips teach them to be everywhere."],["@ShipItAI","Chips","Compute costs fall every year, capability rises. Yesterday's impossible feature is next quarter's free tier."],["@SafetySignal","Policy","AI labelling rules are arriving worldwide: disclose synthetic media, mark AI content, keep records. Creators who label early build trust cheaply."],["@SafetySignal","Policy","The EU AI Act and India's IT rules point the same way: high-risk AI needs documentation, oversight, and accountability. Compliance is becoming a feature."],["@EvalLab","Policy","Deepfake policy is a race between generation and detection. Provenance standards like C2PA may matter more than detectors."],["@CreatorStack","Policy","Platforms now reward original, disclosed AI content and punish mass-produced slop. The algorithm and the regulator finally agree on something."]];
const GEN_AUTHORS={'GPT':['@ModelWatch','@PromptForge','@EvalLab','@ShipItAI'],'Claude':['@OpenWeights','@CodeCompanion','@SafetySignal','@EvalLab'],'Gemini':['@GeminiLab','@ModelWatch','@EvalLab','@ShipItAI'],'Agents':['@AgentDaily','@ShipItAI','@EvalLab','@SafetySignal'],'Voice AI':['@VoiceLab','@ShipItAI','@EvalLab','@SafetySignal'],'Video AI':['@VideoForge','@CreatorStack','@EvalLab'],'Robots':['@RoboDaily','@EvalLab','@ShipItAI','@SafetySignal'],'Open Source':['@OpenWeights','@CodeCompanion','@ShipItAI','@EvalLab'],'Chips':['@ChipWatch','@EvalLab','@ShipItAI'],'Policy':['@SafetySignal','@EvalLab','@CreatorStack'],'AI Trends':['@ModelWatch','@AgentDaily','@OpenWeights','@ShipItAI']};
const AUTHOR_TOPICS={};for(const[t,list]of Object.entries(GEN_AUTHORS))for(const a of list)(AUTHOR_TOPICS[a]??=[]).push(t);
const GEN_BANKS={
'GPT':{s:['GPT agents','ChatGPT memory','OpenAI tool use','GPT coding help','ChatGPT voice mode','GPT research mode'],m:['is moving from demo to daily workflow','now shows its plan before acting','handles messier real-world data','is getting cheaper per task','works best with a human checklist'],a:['The winners will design guardrails, not just prompts','Trust comes from receipts: sources, logs, undo buttons','Small teams gain the most leverage here','The interface is shifting from chat to tasks'],q:['What would you delegate first?','Where does it still fail for you?','Is autonomy worth the risk yet?']},
'Claude':{s:['Claude coding sessions','Anthropic safety research','Claude long-context work','Claude writing voice','Claude agents'],m:['feels like a careful colleague, not a slot machine','wins on taste and restraint','handles whole-repo context gracefully','is built for multi-hour tasks','earns enterprise trust'],a:['Fit beats raw benchmark rank','Calm, cited, careful is a product strategy','Review skill matters more as generation gets cheap'],q:['Claude or GPT for your daily work?','What task do you trust it with most?']},
'Gemini':{s:['Gemini multimodal understanding','Gemini on Android','Google AI overviews','Gemini Deep Research','on-device Gemini'],m:['wins through distribution','reads video, audio and code in one context','changes how creators write for search','makes cited reports boring-reliable','cuts latency by living on the phone'],a:['The best assistant is the one already open','Distribution beats demos','Multimodal is the real frontier'],q:['Do you reach for Gemini daily yet?','Search or chat — which wins?']},
'Agents':{s:['AI agents','agent workflows','multi-agent teams','coding agents','support agents'],m:['are becoming the new apps','need budgets, logs and approval gates','shine in boring back-office work','fail without good evals','beat dashboards when they finish tasks'],a:['Planner + tools + memory + guardrails is the stack','Permission design is agent design','One strong agent beats five confused ones'],q:['Which task should agents own first?','How much autonomy is too much?']},
'Voice AI':{s:['voice AI agents','Hindi voice AI','real-time translation','voice cloning safeguards','phone-call AI'],m:['crossed the uncanny line','unlocks users who never type','lives or dies on latency','needs consent rails and watermarks','turns the phone into the front door'],a:['Voice is the real mass interface','Under 500ms feels human','Small clinics and salons win first'],q:['Would you let AI answer your calls?','Which language needs voice AI most?']},
'Video AI':{s:['AI video models','Sora-style generation','AI dubbing','creator video workflows','video physics modelling'],m:['keep characters consistent now','turn sentences into scenes','make every creator global by default','cut editing time in half','still struggle with hands and water'],a:['Directing is the next skill','Previsualization got a thousand times cheaper','Story judgment beats timeline labor'],q:['AI video: tool or threat for creators?','What scene would you generate first?']},
'Robots':{s:['humanoid robots','robot hands','sim-to-real training','elder-care robots','inspection drones'],m:['are leaving the lab for warehouses','remain the hardest engineering problem','train a million falls in software','bring dignity plus engineering','quietly outpace walking robots'],a:['Deployment contracts beat demo videos','Safety cases shape the robot decade','Vision got smart; touch is next'],q:['Robots at home — when?','Which job should robots take first?']},
'Open Source':{s:['open-weight models','local LLMs','Llama-class releases','open evals','fine-tuned open models'],m:['close the gap months after frontier launches','run privately on a laptop now','give builders control and cost clarity','keep the whole field honest','let anyone participate'],a:['Open is the second AI superpower','Unit economics decide architectures','No permission slip required'],q:['Open or closed for your stack?','What are you running locally?']},
'Chips':{s:['GPU clusters','inference chips','custom silicon','edge AI chips','compute costs'],m:['are the new oil fields','decide the daily serving bill','are every lab insurance policy','put AI in phones and cars','fall every year as capability rises'],a:['Efficiency wins the serving era','Supply chains shape AI geopolitics','Yesterday impossible is next quarter free'],q:['Who wins the chip race?','Cloud or edge for your AI?']},
'Policy':{s:['AI labelling rules','deepfake provenance','the EU AI Act','platform AI disclosure','synthetic media records'],m:['reward creators who disclose early','matter more than detectors','demand documentation for high-risk AI','punish mass-produced slop','build trust cheaply'],a:['Compliance is becoming a feature','C2PA-style provenance is the quiet standard','Regulator and algorithm finally agree'],q:['Should all AI content be labelled?','Who should police deepfakes?']},
'AI Trends':{s:['AI assistants','model releases','AI in small business','AI creators','AI research'],m:['keep compounding month after month','reward builders who ship weekly','change what small teams can attempt','move from novelty to infrastructure'],a:['Language, voice and stories are where AI meets people','Distribution plus taste wins'],q:['What is AI next real jump?','What are you building with AI?']}};
const GEN_TEMPLATES=[
 b=>`Builder take: ${b.s} ${b.m}. ${b.a} ${b.q}`,
 b=>`Signal to watch: ${b.s} ${b.m}. ${b.a}`,
 b=>`Hot take: ${b.a}. That is why ${b.s} ${b.m}. ${b.q}`,
 b=>`${cap(b.s)} ${b.m} — and it matters more than the headlines suggest. ${b.a}`,
 b=>`What I am seeing: ${b.s} ${b.m}. ${b.q}`,
 b=>`Unpopular opinion: ${b.a}. Meanwhile ${b.s} ${b.m}.`,
 b=>`Daily AI note: ${b.s} ${b.m}. ${b.a} ${b.q}`,
 b=>`Question for builders: as ${b.s} ${b.m}, what breaks first? ${b.a}`];
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const normContent=c=>String(c).toLowerCase().replace(/\s+/g,' ').trim();
/* Pure batch generator (unit-testable): unseen seed posts first, then
   unique combinatorial takes. seen = Set of normContent already shown. */
function makeGeneratedBatch({count=10,topic=null,authors=null,seen=new Set(),seqStart=0,seedStart=0,interests=[]}={}){
 const out=[];let seq=seqStart,seedIdx=seedStart;
 const authorSet=authors&&authors.length?new Set(authors):null;
 const authorList=authorSet?[...authorSet]:null;
 const topics=Object.keys(GEN_BANKS);
 const push=(author,content,t)=>{seen.add(normContent(content));out.push({id:-(1000000+seq++),author_label:author,content,topic:t,is_ai_generated:true,generated:true,created_at:new Date(Date.now()-(seq%90)*37000).toISOString()})};
 while(out.length<count){
   let progressed=false;
   const seedOrder=SEED_POSTS.map((x,i)=>i).sort((a,b)=>((interests.includes(SEED_POSTS[b][1])?1:0)-(interests.includes(SEED_POSTS[a][1])?1:0)));
   for(let i=0;i<SEED_POSTS.length&&out.length<count;i++){
     const [author,t,content]=SEED_POSTS[seedOrder[(seedIdx+i)%SEED_POSTS.length]];
     if(authorSet&&!authorSet.has(author))continue;
     if(topic&&t!==topic)continue;
     if(seen.has(normContent(content)))continue;
     push(author,content,t);progressed=true;
   }
   seedIdx+=SEED_POSTS.length;
   if(out.length>=count)break;
   if(!progressed){
     let guard=0;
     while(out.length<count&&guard++<500){
       const rnd=mulberry32(seq*104729+seedIdx*31+7);
       const pick=a=>a[Math.floor(rnd()*a.length)];
       /* Following feed: author first (followed only), topic follows the
          author's own beats unless a topic/search filter is selected. */
       const author=authorList?pick(authorList):null;
       let t=topic;
       if(!t){
         if(author)t=(AUTHOR_TOPICS[author]&&AUTHOR_TOPICS[author].length)?pick(AUTHOR_TOPICS[author]):'AI Trends';
         else if(interests.length&&mulberry32(seq*31+5)()<0.72)t=interests[Math.floor(mulberry32(seq*7919+13)()*interests.length)];else t=topics[Math.floor(mulberry32(seq*7919+13)()*topics.length)];
       }
       const bank=GEN_BANKS[t]||GEN_BANKS['AI Trends'];
       const content=pick(GEN_TEMPLATES)({s:pick(bank.s),m:pick(bank.m),a:pick(bank.a),q:pick(bank.q)});
       if(seen.has(normContent(content))){seq++;continue}
       push(author||pick(GEN_AUTHORS[t]||GEN_AUTHORS['AI Trends']),content,t);
     }
     break;
   }
 }
 return{posts:out,seq,seedIdx};
}
const QUERY_TOPIC={gpt:'GPT',chatgpt:'GPT',openai:'GPT',claude:'Claude',anthropic:'Claude',gemini:'Gemini',agent:'Agents',agents:'Agents',voice:'Voice AI',video:'Video AI',sora:'Video AI',robot:'Robots',robots:'Robots',llama:'Open Source','open source':'Open Source',chip:'Chips',chips:'Chips',gpu:'Chips',nvidia:'Chips',policy:'Policy',safety:'Policy',deepfake:'Policy'};
function genTopicFor(topicSel,queryStr){
 if(topicSel&&topicSel!=='All')return topicSel;
 const q=String(queryStr||'').trim().toLowerCase().replace(/^#/,'');
 if(!q)return null;
 if(QUERY_TOPIC[q])return QUERY_TOPIC[q];
 for(const k of Object.keys(QUERY_TOPIC))if(q.includes(k))return QUERY_TOPIC[k];
 return undefined; /* unknown search: finite, no generated filler */
}
/*FEEDGEN_END*/


/* report modal + reported state (injected so app.js is self-contained) */
(function(){const st=document.createElement('style');st.textContent=`
.actions button.reported{color:#f4212e}
.actions button.reported:hover{color:#f4212e;background:rgba(244,33,46,.1)}
.actions button.reported .ic{font-weight:900}
.report-overlay{position:fixed;inset:0;background:rgba(91,112,131,.4);z-index:80;display:flex;align-items:flex-start;justify-content:center;padding:24px 16px;overflow-y:auto}
.report-modal{background:#000;border:1px solid #2f3336;border-radius:16px;width:100%;max-width:440px;padding:20px;color:#e7e9ea;box-shadow:0 8px 40px rgba(0,0,0,.7)}
.report-modal h3{margin:0 32px 6px 0;font-size:20px}
.report-modal p{margin:0 0 14px;color:#71767b;font-size:14px;line-height:1.45}
.report-close{float:right;font-size:20px;color:#e7e9ea;padding:4px 10px;border-radius:999px}
.report-close:hover{background:#181818}
.report-reasons{display:grid;gap:8px;margin-bottom:12px}
.report-reason{text-align:left;border:1px solid #2f3336;border-radius:12px;padding:12px 14px;font-weight:700;color:#e7e9ea}
.report-reason:hover{background:#181818}
.report-reason.sel{border-color:#f4212e;background:rgba(244,33,46,.12)}
.report-details{width:100%;box-sizing:border-box;background:#000;border:1px solid #2f3336;border-radius:12px;color:#e7e9ea;padding:11px 12px;font:inherit;resize:vertical;min-height:64px}
.report-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}
.report-cancel{border:1px solid #536471;border-radius:999px;padding:9px 18px;font-weight:800;color:#e7e9ea}
.report-submit{background:#f4212e;color:#fff;border-radius:999px;padding:9px 20px;font-weight:800}
.report-submit:disabled{opacity:.45;cursor:default}
`;document.head.appendChild(st)})();
const REPORT_REASONS=['Spam or scam','Harassment or hate','Misinformation','Off-topic — not AI','Sexual or violent content','Other'];
function markReported(id){reported.add(id);saveSets();
 $$(`[data-act="report"][data-id="${id}"]`).forEach(x=>{x.classList.add('reported');x.setAttribute('aria-pressed','true');x.title='Reported — moderation will review';const ic=x.querySelector('.ic');if(ic)ic.textContent='⚑'});}
function openReportModal(id){
 document.querySelector('.report-overlay')?.remove();
 const already=reported.has(id);
 const ov=document.createElement('div');ov.className='report-overlay';ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');ov.setAttribute('aria-label','Report post');
 ov.innerHTML=`<div class="report-modal">
  <button class="report-close" aria-label="Close">×</button>
  <h3>Report this post</h3>
  <p>${already?'You already reported this post. You can send an updated reason below.':'Tell moderation what is wrong. AI-only rules apply — off-topic posts get removed.'}</p>
  <div class="report-reasons">${REPORT_REASONS.map(r=>`<button type="button" class="report-reason" data-reason="${esc(r)}">${esc(r)}</button>`).join('')}</div>
  <textarea class="report-details" maxlength="300" placeholder="Add details (optional)"></textarea>
  <div class="report-actions"><button type="button" class="report-cancel">Cancel</button><button type="button" class="report-submit" disabled>Submit report</button></div>
 </div>`;
 document.body.appendChild(ov);animatePanelIn(ov.querySelector('.report-modal'));ov.classList.add('overlay-in');syncCapsule(ov.querySelector('.report-reasons'),{noScroll:true});
 let reason='';
 const submit=ov.querySelector('.report-submit'),details=ov.querySelector('.report-details');
 let closed=false;const close=()=>{if(closed)return;closed=true;document.removeEventListener('keydown',onKey);ov.classList.add('overlay-out');ov.querySelector('.report-modal')?.classList.add('panel-exit');setTimeout(()=>ov.remove(),reducedMotion()?0:200)};
 const onKey=e=>{if(e.key==='Escape')close()};
 document.addEventListener('keydown',onKey);
 ov.addEventListener('click',e=>{if(e.target===ov)close()});
 ov.querySelector('.report-close').onclick=close;
 ov.querySelector('.report-cancel').onclick=close;
 ov.querySelectorAll('.report-reason').forEach(b=>b.onclick=()=>{reason=b.dataset.reason;ov.querySelectorAll('.report-reason').forEach(x=>x.classList.toggle('sel',x===b));syncCapsule(ov.querySelector('.report-reasons'),{noScroll:true});submit.disabled=false});
 ov.querySelector('.report-reason')?.focus();
 submit.onclick=async()=>{
  if(!reason)return;
  const full=details.value.trim()?`${reason}: ${details.value.trim()}`:reason;
  submit.disabled=true;submit.textContent='Sending…';
  if(user&&!demoMode&&id>0){
   try{await api('/rest/v1/reports',{method:'POST',body:JSON.stringify({post_id:id,reporter:user.id,reason:full})});
    markReported(id);logActivity('Reported a post: '+reason);close();toast('Reported — moderation will review. Thanks.');
   }catch{submit.disabled=false;submit.textContent='Submit report';toast('Could not send report — try again')}
   return;
  }
  /* generated/demo post or not logged in: keep the report on this device */
  const local=store.get('neural_local_reports',[]);local.push({post_id:id,reason:full,at:new Date().toISOString()});store.set('neural_local_reports',local);
  markReported(id);logActivity('Reported a post: '+reason);close();
  toast(user||id<0?'Report noted — thanks for flagging':'Report saved on this device — login to send it to moderation');
 };
}

const TRENDS=[['#GPT','AI topic'],['#Claude','AI topic'],['AI agents','AI topic'],['#OpenSource','AI topic'],['Voice AI','AI topic'],['#Sora','AI topic']];
/* ===== iOS push navigation + sliding capsule pills (v20261219z) =====
   Panels are fixed sheets appended to <body> (outside .center, whose
   backdrop-filter would otherwise become their containing block).
   Open: content renders first (callers), then the sheet slides in from
   the right over 420ms while the feed parallaxes left + dims.
   Close/back: sheet slides out right, feed returns. Panel-to-panel:
   incoming sheet (higher z) pushes over the outgoing one. */
const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const PUSH_PANELS=['#dashboard','#alertsPanel','#messagesPanel','#settingsPanel','#communitiesPanel'];
let pushZ=75,pushChromeRaf=0;
function panelGone(el){return !el||el.hidden||el.classList.contains('panel-exit')}
function initPushPanels(){PUSH_PANELS.forEach(sel=>{const el=$(sel);if(!el)return;
 el.classList.add('push-panel');document.body.appendChild(el)});
 if(!$('#pushDim')){const d=document.createElement('div');d.id='pushDim';
  d.setAttribute('aria-hidden','true');document.body.appendChild(d)}}
let pushAnimT=0,pushAnimUntil=0,capsuleSyncQueued=false;
const isPushAnimating=()=>performance.now()<pushAnimUntil;
function pushAnimating(){ /* will-change + no backdrop blur only while moving;
   pause endless-feed observer + timers so nothing reflows mid-slide */
 document.body.classList.add('push-animating');
 pushAnimUntil=performance.now()+(reducedMotion()?0:400);
 if(window.__sentinelObs)window.__sentinelObs.disconnect();
 clearTimeout(pushAnimT);
 pushAnimT=setTimeout(()=>{document.body.classList.remove('push-animating');
  if(window.__sentinelObs&&$('#sentinel'))window.__sentinelObs.observe($('#sentinel'));
  if(capsuleSyncQueued){capsuleSyncQueued=false;syncCapsules()}},
  reducedMotion()?0:400);
}
initPushPanels();
function syncPushChrome(){
 if(pushChromeRaf)return;
 pushChromeRaf=requestAnimationFrame(()=>{pushChromeRaf=0;
  const open=PUSH_PANELS.some(sel=>{const el=$(sel);
   return el&&!el.hidden&&!el.classList.contains('panel-exit')});
  document.body.classList.toggle('push-open',open);
  document.body.classList.toggle('push-lock',open);
 });
}
function animatePanelIn(el){
 if(!el)return;
 if(!el.classList.contains('push-panel')){ /* modals: fade+rise */
  el.classList.remove('panel-exit','panel-enter');void el.offsetWidth;
  if(!reducedMotion()){el.classList.add('panel-enter');
   el.addEventListener('animationend',()=>el.classList.remove('panel-enter'),{once:true})}
  return;
 }
 clearTimeout(el._exitT);el.classList.remove('panel-exit');
 const gen=(el._pushGen=(el._pushGen||0)+1);
 const wasIn=el.classList.contains('in');
 el.hidden=false;
 if(wasIn){syncPushChrome();return}
 el.scrollTop=0;
 pushZ=75+((pushZ-74)%8);el.style.zIndex=pushZ;
 if(reducedMotion()){el.classList.add('in');syncPushChrome();return}
 el.classList.remove('in');pushAnimating();
 void el.offsetWidth; /* paint off-canvas first so the slide is always seen */
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(el._pushGen!==gen)return; /* back tapped mid-enter: don't resurrect */
  el.classList.add('in');syncPushChrome()}));
 syncPushChrome();
}
function hidePanelAnimated(el){
 if(!el||el.hidden||el.classList.contains('panel-exit'))return;
 if(!el.classList.contains('push-panel')){el.hidden=true;return}
 el._pushGen=(el._pushGen||0)+1; /* cancel any pending enter */
 clearTimeout(el._fillT); /* no heavy dashboard fill during/after exit */
 el.classList.add('panel-exit');el.classList.remove('in');pushAnimating();
 syncPushChrome(); /* feed parallax returns while the sheet slides out */
 clearTimeout(el._exitT);
 if(reducedMotion()){el.hidden=true;el.classList.remove('panel-exit');
  syncPushChrome();if(typeof syncOverlayChrome==='function')syncOverlayChrome();return}
 el._exitT=setTimeout(()=>{
  el.hidden=true;el.classList.remove('panel-exit');
  el.style.transform='';el.style.transition='';
  syncPushChrome();
  if(typeof syncOverlayChrome==='function')syncOverlayChrome();
 },400);
}
function contentFade(el){
 if(!el||reducedMotion())return;
 el.classList.remove('content-fade');void el.offsetWidth;el.classList.add('content-fade');
 el.addEventListener('animationend',()=>el.classList.remove('content-fade'),{once:true});
}
/* sliding pill on every capsule/segmented group: one measured pill
   glides (spring 380ms) to the active button; scrollable rows scroll
   the active capsule into view. */
function capsulePill(group){
 let pill=group.querySelector(':scope > .capsule-pill');
 if(!pill){pill=document.createElement('i');pill.className='capsule-pill';
  pill.setAttribute('aria-hidden','true');group.prepend(pill)}
 return pill;
}
function capsuleFrom(group){
 const pill=group?.querySelector(':scope > .capsule-pill');
 if(!pill||!pill._placed)return null;
 const m=/translate3d\(([-\d.]+)px,\s*([-\d.]+)px,[^)]*\)\s*scaleX\(([-\d.]+)\)/.exec(pill.style.transform||'');
 return m?{x:+m[1],y:+m[2],w:100*+m[3],h:pill.offsetHeight}:null;
}
function syncCapsule(group,opts={}){
 if(!group)return;
 if(group.closest('.push-panel')?.hidden)return; /* never measure a hidden sheet */
 const pill=capsulePill(group);
 const btn=group.querySelector(':scope > button.active,:scope > button.on,:scope > button.sel');
 if(!btn){pill.style.opacity='0';return}
 const place=(x,y,w,h)=>{ /* fixed 100px base + scaleX: transform-only, no layout */
  if(!pill._baseW){pill.style.width='100px';pill._baseW=100}
  pill.style.height=h+'px';
  pill.style.transform=`translate3d(${x}px,${y}px,0) scaleX(${w/100})`};
 pill.style.opacity='1';
 if(opts.from&&!reducedMotion()){
  pill.classList.add('no-anim');
  place(opts.from.x,opts.from.y,opts.from.w,opts.from.h);
  void pill.offsetWidth;pill.classList.remove('no-anim');
 }else if(!pill._placed){
  pill.classList.add('no-anim');
  place(btn.offsetLeft,btn.offsetTop,btn.offsetWidth,btn.offsetHeight);
  void pill.offsetWidth;pill.classList.remove('no-anim');
  pill._placed=true;scrollCapsuleIntoView(group,btn,opts);return;
 }
 place(btn.offsetLeft,btn.offsetTop,btn.offsetWidth,btn.offsetHeight);
 pill._placed=true;
 scrollCapsuleIntoView(group,btn,opts);
}
function scrollCapsuleIntoView(group,btn,opts){
 if(opts.noScroll||group.scrollWidth<=group.clientWidth+4)return;
 const target=btn.offsetLeft-(group.clientWidth-btn.offsetWidth)/2;
 group.scrollTo({left:Math.max(0,target),behavior:reducedMotion()?'auto':'smooth'});
}
function syncCapsules(){
 if(isPushAnimating()){capsuleSyncQueued=true;return}
 syncCapsule($('.tabs'),{noScroll:true});
 syncCapsule($('#topics'));
 syncCapsule($('.dash-tabs'));
 syncCapsule($('.set-seg'),{noScroll:true});
 syncCapsule($('.comm-topic-chips'));
 $$('.bookmark-folders').forEach(g=>syncCapsule(g));
}
/* Back/close for every push panel via ONE delegated capture handler.
   BUG FIXED: the dashboard back button was only bound inside
   syncCapsules(), and every dashboard re-render (deferred fill,
   refreshDashData) recreated it unbound -> taps did nothing.
   Delegation survives re-renders; capture + stopPropagation also
   pre-empts the per-render onclick bindings so nav fires once. */
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-dash-close],[data-set-close],[data-comm-close],[data-dm-close],#alertCloseBtn');
 if(!b)return;
 e.preventDefault();e.stopPropagation();
 navTo('home',{pop:true});
},true);
/* edge swipe-back: drag from the left edge, release past 90px to pop */
PUSH_PANELS.forEach(sel=>{const el=$(sel);if(!el)return;
 let sx=null,dx=0;
 el.addEventListener('pointerdown',e=>{
  if(reducedMotion()||e.clientX>18||!el.classList.contains('in'))return;
  if(e.target.closest('button,a,[role=button]'))return; /* taps stay taps */
  if(e.target.closest('input,textarea,select,.dash-tabs,#topics,.comm-topic-chips,.chips'))return;
  sx=e.clientX;dx=0});
 el.addEventListener('pointermove',e=>{
  if(sx===null)return;dx=Math.max(0,e.clientX-sx);
  if(dx>4){document.body.classList.add('push-animating');el.style.transition='none';el.style.transform=`translate3d(${dx}px,0,0)`}});
 const end=()=>{if(sx===null)return;const go=dx>90;sx=null;dx=0;
  el.style.transition='';el.style.transform='';pushAnimating();
  if(go)navTo('home',{pop:true})};
 el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
});
let capsuleRaf=0;addEventListener('resize',()=>{cancelAnimationFrame(capsuleRaf);capsuleRaf=requestAnimationFrame(()=>syncCapsules())},{passive:true});
if(document.fonts?.ready)document.fonts.ready.then(()=>syncCapsules());
let toastT;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),2600)}
async function api(path,opts={},_retried=false){if(!cfg.SUPABASE_URL||cfg.SUPABASE_URL.includes('YOUR_'))throw new Error('demo');
 const isAuth=path.startsWith('/auth/')&&path!=='/auth/v1/user';
 if(token&&!isAuth)await ensureFreshToken();
 const r=await fetch(cfg.SUPABASE_URL+path,{signal:opts.signal||(AbortSignal.timeout?AbortSignal.timeout(10000):undefined),...opts,headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:'Bearer '+(!isAuth&&token?token:cfg.SUPABASE_ANON_KEY),'Content-Type':'application/json',Prefer:'return=representation',...(opts.headers||{})}});
 if(r.status===401&&token&&!isAuth&&!_retried&&(session||loadSession())?.refresh_token){
  if(await refreshSession()===true)return api(path,opts,true)}
 if(!r.ok){const e=new Error(await r.text());e.status=r.status;throw e}
 return r.status===204?null:r.json();}
/* honest counts: no fabricated engagement; own toggles add +1.
   Real server counts are staged post-launch (likes/replies tables). */
const base=()=>0;
const fmt=n=>n>=1000?(n/1000).toFixed(1).replace(/\.0$/,'')+'K':n;
function relTime(d){if(!d)return'';const s=(Date.now()-new Date(d))/1e3;if(s<60)return'now';if(s<3600)return Math.floor(s/60)+'m';if(s<86400)return Math.floor(s/3600)+'h';return Math.floor(s/86400)+'d'}
const COLORS=['#7c3aed','#0891b2','#db2777','#059669','#d97706','#2563eb','#dc2626'];
const PERSONA_COLORS={'@ModelWatch':'#38bdf8','@OpenWeights':'#a78bfa','@AgentDaily':'#22d3ee','@SafetySignal':'#f6c343','@PromptForge':'#e879f9','@EvalLab':'#34d399','@ShipItAI':'#fb7185','@CodeCompanion':'#60a5fa','@GeminiLab':'#818cf8','@VoiceLab':'#f472b6','@VideoForge':'#f97316','@CreatorStack':'#2dd4bf','@RoboDaily':'#94a3b8','@ChipWatch':'#facc15','@Ishan':'#8b5cf6'};
const colorFor=h=>PERSONA_COLORS[h]||COLORS[[...String(h)].reduce((a,c)=>a+c.charCodeAt(0),0)%COLORS.length];
const avatar=(handle,cls='',img='')=>{
 const mine=user&&handle===myHandle();
 const src=safeHttpsUrl(img||(mine?myProfile.avatar_url:''));
 if(src)return `<div class="avatar ${cls} has-photo" style="--persona:${esc(colorFor(handle))}"><img src="${esc(src)}" alt="${esc(handle)} profile photo" loading="lazy" decoding="async"></div>`;
 const bg=mine&&myProfile.color?myProfile.color:colorFor(handle);
 return `<div class="avatar ${cls}" style="--persona:${esc(colorFor(handle))};background:${esc(bg)}">${esc(String(handle).replace('@','')[0]||'?').toUpperCase()}</div>`};
const NAMES={'@ModelWatch':'Model Watch','@OpenWeights':'Open Weights','@AgentDaily':'Agent Daily','@SafetySignal':'Safety Signal','@PromptForge':'Prompt Forge','@EvalLab':'Eval Lab','@ShipItAI':'Ship It AI','@CodeCompanion':'Code Companion','@GeminiLab':'Gemini Lab','@VoiceLab':'Voice Lab','@VideoForge':'Video Forge','@CreatorStack':'Creator Stack','@RoboDaily':'Robo Daily','@ChipWatch':'Chip Watch','@Ishan':'Ishan'};
const nameFor=h=>NAMES[h]||PERSONAS.find(p=>p[0]===h)?.[1]||String(h).replace('@','');
function postHtml(p){postCache.set(p.id,p);
 const h=p.author_label||'@member',isMe=user&&(p.author_id===user.id||h===myHandle());
 const pinned=isMe&&getPinnedId()===p.id;
 if(isMe)trackOwnView(p);
 return `<article class="post${pinned?' is-pinned':''}" data-id="${p.id}" style="--persona:${esc(colorFor(h))}">${avatar(h)}
 <div class="post-main">
  ${pinned?'<div class="pinned-label">📌 Pinned</div>':''}
  <div class="post-head"><b>${esc(isMe?(myProfile.display_name||nameFor(h)):nameFor(h))}</b>${(isMe&&isVerified())||verifiedHandles.has(h)?'<span class="verified" title="Verified on Neural" aria-label="Verified">✓</span>':p.is_ai_generated?'<span class="badge" title="AI voice">✦</span>':''}<span class="handle">${esc(h)}</span><span class="time">· ${relTime(p.created_at)}</span>${p.edited_at?'<span class="edited-label" title="Edited">· edited</span>':''}
  ${p.is_ai_generated?'<span class="ai-tag">AI</span>':''}<span class="topic-tag">${esc(p.topic||'AI')}</span>
  ${isMe?'':`<button class="dm-mini-btn" data-dm="${esc(h)}" data-author="${p.author_id||''}" aria-label="Message ${esc(h)}" title="Message ${esc(h)}">✉</button><button class="follow-btn ${following.has(h)?'following':''}" data-follow="${esc(h)}" data-author="${p.author_id||''}">${following.has(h)?'Following':'Follow'}</button><button class="mute-btn" data-act="mute" data-id="${p.id}" data-handle="${esc(h)}" aria-label="Mute ${esc(h)}" title="Mute ${esc(h)}">🔇</button>`}</div>
  <p>${esc(decodeEntities(p.content))}</p>
  ${safeHttpsUrl(p.image_url)?`<img class="post-image" src="${esc(safeHttpsUrl(p.image_url))}" alt="Post image" loading="lazy" decoding="async">`:''}
  ${safeHttpsUrl(p.source_url)?`<a class="source" href="${esc(safeHttpsUrl(p.source_url))}" target="_blank" rel="noopener noreferrer">↗ Source</a>`:''}
  <div class="actions">
   <button data-act="reply" data-id="${p.id}" aria-label="Reply"><span class="ic">💬</span><span class="cnt" data-cnt="reply">${fmt(base(p.id,1))}</span></button>
   <button data-act="tried" data-id="${p.id}" class="tried-act" aria-label="Tried it — hands-on experiences with this" title="Tried it — what people actually tried, what worked, what broke"><span class="ic">🧪</span>Tried it<span class="cnt" data-cnt="tried"></span></button>
   <button data-act="reposts" data-id="${p.id}" class="${reposted.has(p.id)?'reposted':''}" aria-label="Repost"><span class="ic">🔁</span><span class="cnt">${fmt(base(p.id,2)+(reposted.has(p.id)?1:0))}</span></button>
   <button data-act="likes" data-id="${p.id}" class="${liked.has(p.id)?'liked':''}" aria-label="Like"><span class="ic">${liked.has(p.id)?'♥':'♡'}</span><span class="cnt">${fmt(base(p.id,3)+(liked.has(p.id)?1:0))}</span></button>
   <button data-act="bookmarks" data-id="${p.id}" class="${saved.has(p.id)?'saved':''}" aria-label="Save"><span class="ic">${saved.has(p.id)?'🔖':'🏷'}</span></button>
   ${saved.has(p.id)?`<button data-act="folder" data-id="${p.id}" class="folder-act" aria-label="Choose bookmark folder" title="Folder: ${esc(bookmarkFolderOf(p.id)||'none')} — tap to change"><span class="ic">📁</span>${bookmarkFolderOf(p.id)?esc(bookmarkFolderOf(p.id)):''}</button>`:''}
   <button data-act="askai" data-id="${p.id}" class="ask-ai-act" aria-label="Ask AI to explain this post" title="Ask AI — explain this post simply"><span class="ic">✦</span>Ask AI</button>
   <button data-act="share" data-id="${p.id}" aria-label="Share"><span class="ic">↗</span></button>
   ${isMe?`<button data-act="edit" data-id="${p.id}" class="own-act" aria-label="Edit post" title="Edit post"><span class="ic">✎</span>Edit</button>
   <button data-act="pin" data-id="${p.id}" class="own-act${pinned?' pinned-on':''}" aria-label="${pinned?'Unpin post':'Pin post'}" aria-pressed="${pinned}" title="${pinned?'Unpin from your profile':'Pin to your profile'}"><span class="ic">📌</span>${pinned?'Unpin':'Pin'}</button>`:''}
   <button data-act="report" data-id="${p.id}" class="${reported.has(p.id)?'reported':''}" aria-label="${reported.has(p.id)?'Reported':'Report'}" aria-pressed="${reported.has(p.id)}" title="${reported.has(p.id)?'Reported — moderation will review':'Report this post'}"><span class="ic">⚑</span></button>
  </div>
  <div class="comments" id="comments-${p.id}-${instanceSeq++}"></div>
  <div class="tried-box" hidden></div>
 </div></article>`;
}
const skeleton=()=>Array(4).fill('<div class="skeleton"><div class="sk sk-av"></div><div class="sk-lines"><div class="sk sk-line" style="width:38%"></div><div class="sk sk-line" style="width:92%"></div><div class="sk sk-line" style="width:64%"></div></div></div>').join('');
function setEnd(html){const e=$('#feedEnd');if(html){e.innerHTML=html;e.hidden=false}else e.hidden=true;$('#more').hidden=(exhausted&&!loopEnabled())||!!html}
let loadPending=false;
async function load(reset=false){
 renderBookmarkBar();
 if(loading){if(reset)loadPending=true;return}
 if(exhausted&&!reset){
   if(loopEnabled()&&appendLoop()){updateSearchStatus();maybeFill()}
   return;
 }
 loading=true;
 if(reset){cursor=null;exhausted=false;pool=[];loopCount=0;shownContent=new Set();genSeq=0;genSeedIdx=0;$('#feed').innerHTML=skeleton();setEnd('')}
 try{
  let q=`/rest/v1/posts?select=*&order=created_at.desc,id.desc&limit=20`;
  if(query){/* server-side search across ALL posts, not only latest 100 */
   const terms=expandQuery(query).map(t=>t.replace(/[^a-z0-9 -]/gi,'').trim()).filter(t=>t.length>=2).slice(0,4);
   if(terms.length)q+='&or=('+terms.flatMap(t=>['content','topic','author_label'].map(c=>`${c}.ilike.*${encodeURIComponent(t)}*`)).join(',')+')'}
  if(cursor)q+=`&id=lt.${cursor}`;if(topic!=='All')q+=`&topic=eq.${encodeURIComponent(topic)}`;
  if(tab==='following'&&following.size)q+=`&author_label=in.(${[...following].map(h=>encodeURIComponent('"'+String(h).replace(/"/g,'')+'"')).join(',')})`;
  /* Loop-fetch raw pages until 20 matches or raw exhaustion (max 5 pages):
     search/saved/following filter client-side, so one raw page of 20 can
     hide older matches and falsely declare "no results". */
  let rows=[],rawCount=0,pageCursor=cursor;
  for(let page=0;page<5;page++){
   let pq=q;if(pageCursor&&page>0)pq=q.replace(/&id=lt\.\d+/,'')+`&id=lt.${pageCursor}`;
   const raw=await api(pq);demoMode=false;rawCount=raw.length;
   if(reset&&page===0&&raw.length){try{localStorage.setItem('neural_feed_cache',JSON.stringify({at:Date.now(),rows:raw.slice(0,20)}))}catch(e){}}
   if(raw.length)pageCursor=raw[raw.length-1].id;
   let m=raw.filter(p=>matchesQuery({content:p.content,topic:p.topic,author:p.author_label},query));
   if(tab==='following')m=m.filter(p=>following.has(p.author_label));
   if(tab==='saved')m=m.filter(p=>saved.has(p.id)&&inActiveBookmarkFolder(p.id));
   if(tab!=='saved')m=m.filter(p=>!getMutedSet().has(p.author_label));
   rows=rows.concat(m);
   if(rows.length>=20||rawCount<20)break;
  }
  if(tab==='foryou'){const ints=getInterests();if(ints.length)rows.sort((a,b)=>(ints.includes(b.topic)?1:0)-(ints.includes(a.topic)?1:0)||String(b.created_at).localeCompare(String(a.created_at)))}
  if(reset)$('#feed').innerHTML='';
  if(rows.length){cursor=pageCursor;
    rows.forEach(p=>{shownContent.add(normContent(p.content));if(!pool.some(x=>x.id===p.id))pool.push(p)});
    appendHtml($('#feed'),rows.map(postHtml).join(''));trimFeed()}
  if(rawCount<20){
    exhausted=true;
    if(loopEnabled()){setEnd('');appendLoop()}
    else setEnd(tab==='following'&&!following.size?'<b>Not following anyone yet</b>Follow AI voices and their new takes will flow here endlessly.':pool.length?'<b>You\'re all caught up</b>New AI takes drop daily at 9:45 AM IST.':(tab==='saved'?'<b>Nothing in this folder</b>Save a post, then tap 📁 to file it here.':'<b>No results</b>Try GPT, Claude, agents — or post the first take.'));
  }
 }catch(e){
  /* Offline/failure: last real feed first (never blank), demo last. */
  let cached=null;try{cached=JSON.parse(localStorage.getItem('neural_feed_cache')||'null')}catch(err){}
  if(reset&&cached&&Array.isArray(cached.rows)&&cached.rows.length){
   demoMode=true;exhausted=true;pool=cached.rows;
   cached.rows.forEach(p=>shownContent.add(normContent(p.content)));
   $('#feed').innerHTML=cached.rows.map(postHtml).join('');
   setEnd('<b>You are offline</b>Showing your last Neural feed from '+new Date(cached.at).toLocaleTimeString()+'.<button id="feedRetry" style="color:#1d9bf0;font-weight:700;margin-top:8px">↻ Retry live feed</button>');
   const rb2=$('#feedRetry');if(rb2)rb2.onclick=()=>load(true);
   loading=false;updateSearchStatus();renderExploreResults();return;
  }
  demoMode=true;let rows=demo.filter(p=>matchesQuery({content:p.content,topic:p.topic,author:p.author_label},query)&&(topic==='All'||p.topic===topic));
  if(tab==='following')rows=rows.filter(p=>following.has(p.author_label));
  if(tab==='saved')rows=rows.filter(p=>saved.has(p.id)&&inActiveBookmarkFolder(p.id));
  if(tab!=='saved')rows=rows.filter(p=>!getMutedSet().has(p.author_label));
  pool=rows;rows.forEach(p=>shownContent.add(normContent(p.content)));exhausted=true;
  $('#feed').innerHTML=rows.map(postHtml).join('');
  if(loopEnabled()){setEnd('');appendLoop()}
  else{setEnd((tab==='following'&&!following.size?'<b>Not following anyone yet</b>Follow AI voices and their new takes will flow here endlessly.':rows.length?'<b>Live feed hiccuped</b>Showing the demo feed — your connection or our server blinked.':'<b>No results</b>Try GPT, Claude, agents.')+'<button id="feedRetry" style="color:#1d9bf0;font-weight:700;margin-top:8px">↻ Retry live feed</button>');
   const rb=$('#feedRetry');if(rb)rb.onclick=()=>load(true)}
 }
 loading=false;updateSearchStatus();renderExploreResults();updateAiPulse();maybeFill();
 if(loadPending){loadPending=false;load(true)}
}
/* v20261228e search fix: bottom-nav Explore sheet is a full-screen
   overlay, so feed results rendered behind it were invisible — searching
   "Claude" looked like nothing happened. Mirror results INSIDE the sheet. */
function renderExploreResults(){
 const box=$('#exploreResults');if(!box)return;
 if(!query){box.hidden=true;box.innerHTML='';return}
 const posts=pool.filter(p=>matchesQuery({content:p.content,topic:p.topic,author:p.author_label},query));
 const personas=[...new Set(posts.map(p=>p.author_label))].slice(0,6);
 box.hidden=false;
 box.innerHTML=`<div class="explore-results-head">Results for <b>${esc(query)}</b> · ${posts.length} post(s)</div>`
  +(personas.length?`<div class="explore-personas">${personas.map(h=>`<button type="button" class="explore-persona" data-persona="${esc(h)}">${avatar(h,'sm')}<span><b>${esc(nameFor(h))}</b><small>${esc(h)}</small></span></button>`).join('')}</div>`:'')
  +(posts.length?posts.slice(0,20).map(postHtml).join(''):'<div class="explore-empty"><b>No results for '+esc(query)+'</b><span>Try GPT, Claude, agents, model — or post the first take.</span></div>');
 box.querySelectorAll('[data-persona]').forEach(b=>b.onclick=()=>{$('#search').value=b.dataset.persona;query=b.dataset.persona;$('#clearSearch').hidden=false;load(true)});
}
function updateSearchStatus(){const s=$('#searchStatus');
 if(query){s.hidden=false;s.innerHTML=`Results for <b>${esc(query)}</b> · ${$('#feed').querySelectorAll('.post').length} post(s) <button id="clearQ" style="color:#1d9bf0;font-weight:700">Clear</button>`;
  $('#clearQ').onclick=()=>{$('#search').value='';query='';$('#clearSearch').hidden=true;load(true)}}
 else s.hidden=true}
/* actions: instant toggle, then sync */
const SETS={likes:liked,reposts:reposted,bookmarks:saved};
const LABELS={likes:'Liked',reposts:'Reposted',bookmarks:'Saved to bookmarks'};
async function feedClick(e){
 const fb=e.target.closest('[data-follow]');if(fb)return toggleFollow(fb);
 const b=e.target.closest('[data-act]');if(!b)return;const id=+b.dataset.id,act=b.dataset.act;
 if(act==='reply')return toggleComments(id,b);
 if(act==='tried')return toggleTried(id,b);
 if(act==='share'){const url=location.href.split('#')[0]+'#post-'+id;
  if(navigator.share)navigator.share({title:'Neural',url}).catch(()=>{});else{navigator.clipboard?.writeText(url);toast('Link copied')}return}
 if(act==='report')return openReportModal(id);
 if(act==='edit')return startEditPost(id,b);
 if(act==='pin')return togglePinPost(id);
 if(act==='mute')return toggleMuteAuthor(b.dataset.handle);
 if(act==='folder')return openFolderPicker(id);
 if(act==='askai')return askAiAboutPost(id);
 if(act==='reader')return openReader(id);
 const set=SETS[act],on=!set.has(id);
 on?set.add(id):set.delete(id);saveSets();if(on)snapshotPost(id);
 if(act==='bookmarks'&&!on){const m=getBookmarkMap();delete m[id];store.set(bookmarkMapKey(),m)}
 if(act==='bookmarks'){renderBookmarkBar();
  if(tab==='saved')setTimeout(()=>load(true),60);
  else if(!$('#dashboard').hidden&&dashTab==='saved')setTimeout(()=>renderDashboard('saved'),60)}logActivity((on?LABELS[act]:'Removed '+act)+' a post');
 b.classList.toggle(act==='likes'?'liked':act==='reposts'?'reposted':'saved',on);
 if(act==='likes'){b.querySelector('.ic').textContent=on?'♥':'♡';if(on)likeBurst(b)}
 if(act==='bookmarks')b.querySelector('.ic').textContent=on?'🔖':'🏷';
 const cnt=b.querySelector('.cnt');if(cnt)cnt.textContent=fmt(base(id,act==='likes'?3:2)+(on?1:0));
 toast(on?LABELS[act]:'Removed');
 if(user&&!demoMode&&id>0){try{
   if(on)await api(`/rest/v1/${act}`,{method:'POST',headers:{Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({post_id:id,user_id:user.id})});
   else await api(`/rest/v1/${act}?post_id=eq.${id}&user_id=eq.${user.id}`,{method:'DELETE'});
 }catch{/* local state kept */}}
}
$('#feed').addEventListener('click',feedClick);
$('#exploreResults')?.addEventListener('click',feedClick);
function startEditPost(id,btn){
 const article=btn.closest('.post'),post=postCache.get(id);
 if(!article||!post||article.querySelector('.edit-box'))return;
 const textEl=article.querySelector('.post-main > p');if(!textEl)return;
 textEl.hidden=true;
 const box=document.createElement('div');box.className='edit-box';
 box.innerHTML=`<textarea maxlength="${postLimit()}" rows="4" aria-label="Edit post">${esc(post.content)}</textarea>
  <div class="edit-hint" role="status"></div>
  <div class="edit-row"><span class="edit-count"></span>
  <button type="button" class="edit-cancel">Cancel</button>
  <button type="button" class="edit-save primary">Save</button></div>`;
 textEl.after(box);
 const ta=box.querySelector('textarea'),hint=box.querySelector('.edit-hint'),
  save=box.querySelector('.edit-save'),count=box.querySelector('.edit-count');
 const check=()=>{const v=ta.value.trim(),g=guardCheck(v);
  count.textContent=(postLimit()-ta.value.length)+' left'+(isVerified()?' · Verified · 2000':'');
  hint.textContent=!v?'Post cannot be empty.':!g.allowed?(g.reason+' '+g.hint):'';
  hint.classList.toggle('bad',!!hint.textContent);
  save.disabled=!v||ta.value.length>postLimit()||!g.allowed||v===post.content};
 ta.addEventListener('input',check);check();ta.focus();
 ta.setSelectionRange(ta.value.length,ta.value.length);
 box.querySelector('.edit-cancel').onclick=()=>{box.remove();textEl.hidden=false};
 save.onclick=async()=>{const v=ta.value.trim(),g=guardCheck(v);
  if(!v||!g.allowed)return check();
  save.disabled=true;save.textContent='Saving…';
  const updated={...post,content:v,edited_at:new Date().toISOString()};
  updateLocalPost(updated);
  let remote=true;
  if(user&&!demoMode&&id>0){
   try{const rows=await api(`/rest/v1/posts?id=eq.${id}`,{method:'PATCH',body:JSON.stringify({content:v,edited_at:updated.edited_at})});
    if(!rows?.length)throw 0}
   catch{try{const rows=await api(`/rest/v1/posts?id=eq.${id}`,{method:'PATCH',body:JSON.stringify({content:v})});
     if(!rows?.length)throw 0}catch{remote=false}}}
  rerenderPostInstances(id);
  if(!$('#dashboard').hidden)renderDashboard(dashTab);
  logActivity('Edited a post');
  toast(remote?'Post updated ✎':'Updated on this device ✎')};
}
async function togglePinPost(id){
 const cur=getPinnedId(),next=cur===id?null:id;
 await setPinned(next);
 [cur,next].filter(x=>x!=null).forEach(rerenderPostInstances);
 if(!$('#dashboard').hidden)renderDashboard(dashTab);
 logActivity(next?'Pinned a post':'Unpinned post');
 toast(next?'📌 Pinned to your profile':'Unpinned');
}
async function toggleFollow(btn){
 const h=btn.dataset.follow,on=!following.has(h);
 on?following.add(h):following.delete(h);saveSets();
 $$(`[data-follow="${CSS.escape(h)}"]`).forEach(x=>{x.textContent=on?'Following':'Follow';x.classList.toggle('following',on)});
 toast(on?`Following ${h}`:`Unfollowed ${h}`);logActivity((on?'Followed ':'Unfollowed ')+h);if(!$('#dashboard').hidden)renderDashboard(dashTab);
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
 if(!demoMode&&id>0){try{rows=await api(`/rest/v1/comments?select=*,profiles(handle)&post_id=eq.${id}&order=created_at.asc&limit=50`);if(Array.isArray(rows))rows=rows.filter(c=>!isTriedIt(c.content))}catch{rows=null}}
 const replyHandle=myHandle();
 box.innerHTML=(rows===null?'<p style="color:#71767b;font-size:14px">Could not load replies — tap Reply again to retry.</p>':rows.length?rows.map(c=>{const ch='@'+(c.profiles?.handle||'member');return `<div class="comment">${avatar(ch)}<div><b>${esc(ch.slice(1))}</b> <span>· ${relTime(c.created_at)}</span><p>${esc(c.content)}</p></div></div>`}).join('')
  :'<p style="color:#71767b;font-size:14px">No replies yet. Start the AI debate.</p>')
  +`<form class="reply-form" data-reply="${id}">${avatar(replyHandle)}<input placeholder="Reply — AI angle required" maxlength="500" aria-label="Reply, AI angle required"><button disabled>Reply</button></form><div class="reply-hint" role="status"></div>`;
 const form=box.querySelector('form'),input=form.querySelector('input'),send=form.querySelector('button'),hint=box.querySelector('.reply-hint');
 input.focus();
 const checkReply=()=>{const v=input.value.trim();if(!v){send.disabled=true;hint.textContent='';input.classList.remove('blocked');return null}
  const g=guardCheck(v,{kind:'comment'});send.disabled=!g.allowed;input.classList.toggle('blocked',!g.allowed);
  input.setAttribute('aria-invalid',String(!g.allowed));
  hint.textContent=g.allowed?'✓ AI topic':g.reason+' '+g.hint;hint.className='reply-hint '+(g.allowed?'ok':'warn');return g};
 input.oninput=checkReply;
 form.onsubmit=async ev=>{ev.preventDefault();const c=input.value.trim();if(!c)return;
  const g=checkReply();if(!g||!g.allowed)return toast(g?g.reason:'AI-only: add an AI angle.');
  if(!user)return toast('Login first to reply');
  send.disabled=true;
  if(id<0){box.insertAdjacentHTML('afterbegin',`<div class="comment">${avatar(replyHandle)}<div><b>${esc(replyHandle.slice(1))}</b> <span>· now</span><p>${esc(c)}</p></div></div>`);input.value='';send.disabled=true;hint.textContent='';toast('Reply posted');return}
  try{await api('/rest/v1/comments',{method:'POST',body:JSON.stringify({post_id:id,author_id:user.id,content:c})});
   box.insertAdjacentHTML('afterbegin',`<div class="comment">${avatar(replyHandle)}<div><b>${esc(replyHandle.slice(1))}</b> <span>· now</span><p>${esc(c)}</p></div></div>`);
   input.value='';hint.textContent='';toast('Reply posted');
   const cnt=btn.querySelector('.cnt');if(cnt)cnt.textContent=fmt(base(id,1)+1);
  }catch(err){const m=String(err&&err.message||err);const ai=m.match(/AI_ONLY:[^"\\]+/);toast(ai?ai[0].replace('AI_ONLY:','').trim():'Reply failed');send.disabled=false}};
}


/* "Tried it" (v20261222a): hands-on experience attached to a post —
   what each person actually tried, what worked, what broke. Real rows
   only (comments table, structured marker; see lib.js). Guests read,
   signed-in members add one note per post. No fake counts: the button
   count appears only after real rows load. */
function triedNoteHtml(c){
 const parsed=parseTriedIt(c.content);if(!parsed)return'';
 const ch='@'+(c.profiles?.handle||'member');
 const row=(label,val,cls)=>val?`<p class="tried-line ${cls}"><b>${label}</b> ${esc(val)}</p>`:'';
 const promptHtml=parsed.prompt?`<figure class="tried-prompt"><figcaption>Exact prompt</figcaption><blockquote>${esc(parsed.prompt)}</blockquote></figure>`:'';
 return `<div class="tried-note">${avatar(ch)}<div class="tried-note-main">
  <div class="tried-note-head"><b>${esc(ch.slice(1))}</b><span class="handle">${esc(ch)}</span><span class="time">· ${relTime(c.created_at)}</span><span class="tried-badge">🧪 tried it</span></div>
  ${promptHtml}${row('Tried',parsed.tried,'')}${row('✓ Worked',parsed.worked,'ok')}${row('✗ Broke',parsed.broke,'bad')}
 </div></div>`;
}
/* Grouping (v20261222b): notes from OTHER posts about the same
   model/product read together here, labelled with their source post.
   Matching is conservative (lib.js triedRelatedLabel: known model names,
   exact version). Loaded only when the panel opens — feed stays fast.
   Scans the latest 100 posts, shows at most 20 related notes. */
async function loadTriedRelated(id,box){
 const slot=box.querySelector('.tried-related');if(!slot)return;
 const cur=postCache.get(id);if(!cur){slot.remove();return}
 try{
  const cand=await api(`/rest/v1/posts?select=id,content,topic,author_label,created_at&id=neq.${id}&order=created_at.desc,id.desc&limit=100`);
  const rel=(Array.isArray(cand)?cand:[]).map(p=>({p,label:triedRelatedLabel(cur,p)})).filter(x=>x.label).slice(0,12);
  if(!rel.length){slot.remove();return}
  const notes=await api(`/rest/v1/comments?select=id,post_id,author_id,content,created_at,profiles(handle)&post_id=in.(${rel.map(x=>x.p.id).join(',')})&order=created_at.desc&limit=100`);
  const byId=new Map(rel.map(x=>[x.p.id,x]));
  const rows=(Array.isArray(notes)?notes:[]).filter(c=>isTriedIt(c.content)&&byId.has(c.post_id)).slice(0,20);
  if(!box.isConnected||box.hidden)return;
  if(!rows.length){slot.remove();return}
  const labels=[...new Set(rows.map(c=>byId.get(c.post_id).label))].join(', ');
  slot.innerHTML=`<div class="tried-related-head"><b>Also tried on related posts</b><span>${rows.length>=20?'latest 20':rows.length} note${rows.length===1?'':'s'} · same ${esc(labels)}, different posts</span></div>`
   +rows.map(c=>{const s=byId.get(c.post_id),snip=decodeEntities(s.p.content);
     return `<div class="tried-related-item"><button type="button" class="tried-source" data-tried-jump="${s.p.id}">on ${esc(s.p.author_label||'@member')}’s post: “${esc(snip.slice(0,90))}${snip.length>90?'…':''}” ↗</button>${triedNoteHtml(c)}</div>`}).join('');
 }catch{if(box.isConnected&&!box.hidden)slot.innerHTML='<p class="tried-empty">Could not load related tried-it notes.</p>'}
}
async function toggleTried(id,btn){
 const article=btn.closest('.post'),box=article?.querySelector('.tried-box');if(!box)return;
 if(!box.hidden){box.hidden=true;btn.classList.remove('tried-open');return}
 box.hidden=false;btn.classList.add('tried-open');
 box.innerHTML='<p class="tried-empty">Loading hands-on notes…</p>';
 let rows=null;
 if(id>0){
  try{const all=await api(`/rest/v1/comments?select=id,author_id,content,created_at,profiles(handle)&post_id=eq.${id}&order=created_at.desc&limit=100`);
   rows=Array.isArray(all)?all.filter(c=>isTriedIt(c.content)):null}catch{rows=null}
 }
 if(rows===null){box.innerHTML='<p class="tried-empty">Could not load tried-it notes — tap Tried it again to retry.</p>';return}
 const cnt=btn.querySelector('[data-cnt="tried"]');if(cnt)cnt.textContent=rows.length?fmt(rows.length):'';
 const mine=user?rows.find(c=>c.author_id===user.id):null;
 const head=`<div class="tried-head"><b>🧪 Tried it</b><span>${rows.length?rows.length+' hands-on note'+(rows.length===1?'':'s')+' · experience next to the headline':'No one has tried this yet — be first.'}</span></div>`;
 const list=rows.map(triedNoteHtml).join('');
 let formHtml='';
 if(!user)formHtml='<p class="tried-empty">Sign in to share what you tried.</p>';
 else if(mine)formHtml='<p class="tried-empty">✓ Your tried-it note is on this post.</p>';
 else formHtml=`<form class="tried-form" data-tried="${id}">
   <label>What did you try?<input name="tried" maxlength="${TRIED_FIELD_MAX}" placeholder="e.g. Ran the new model on my Hindi support chats" autocomplete="off"></label>
   <label>Exact prompt / question you tried <span>(optional — readers see it verbatim)</span><textarea name="prompt" rows="2" maxlength="${TRIED_PROMPT_MAX}" placeholder="e.g. Explain our refund policy in Hindi, under 40 words, no English."></textarea></label>
   <label>What worked?<input name="worked" maxlength="${TRIED_FIELD_MAX}" placeholder="e.g. Faster replies, tone stayed natural" autocomplete="off"></label>
   <label>What broke? <span>(optional)</span><input name="broke" maxlength="${TRIED_FIELD_MAX}" placeholder="e.g. Hallucinated refund policy twice" autocomplete="off"></label>
   <div class="tried-row"><span class="tried-hint" role="status"></span><button type="submit" disabled>Post tried-it</button></div>
  </form>`;
 const curPost=postCache.get(id);
 const relatedHtml=(id>0&&curPost&&triedGroupKeys(curPost).length)
  ?'<div class="tried-related"><p class="tried-empty">Checking related posts for tried-it notes…</p></div>':'';
 box.innerHTML=head+list+relatedHtml+formHtml;
 box.onclick=ev=>{const j=ev.target.closest('[data-tried-jump]');if(!j)return;
  const el=document.querySelector(`.post[data-id="${j.dataset.triedJump}"]`);
  if(el&&el!==article){el.scrollIntoView({behavior:'smooth',block:'start'});
   el.classList.add('tried-flash');setTimeout(()=>el.classList.remove('tried-flash'),1600)}
  else if(!el)location.hash='post-'+j.dataset.triedJump};
 if(relatedHtml)loadTriedRelated(id,box);
 const form=box.querySelector('.tried-form');if(!form)return;
 const send=form.querySelector('button[type="submit"]'),hint=form.querySelector('.tried-hint');
 const check=()=>{
  const draft={prompt:form.prompt.value,tried:form.tried.value,worked:form.worked.value,broke:form.broke.value};
  const content=buildTriedIt(draft);
  if(!content){send.disabled=true;
   hint.textContent=(!form.tried.value.trim()||!form.worked.value.trim())
    ?'Fill “tried” and “worked” to post. Adding the exact prompt helps readers compare.'
    :'Too long — '+triedItLength(draft)+'/'+TRIED_TOTAL_MAX+' characters. Shorten a field.';
   hint.className='tried-hint warn';return null}
  const g=guardCheck(content,{kind:'comment'});
  send.disabled=!g.allowed;
  hint.textContent=g.allowed?'✓ Hands-on, AI-only · '+content.length+'/'+TRIED_TOTAL_MAX:g.reason;
  hint.className='tried-hint '+(g.allowed?'ok':'warn');
  return g.allowed?content:null;
 };
 form.addEventListener('input',check);check();
 form.onsubmit=async ev=>{
  ev.preventDefault();const content=check();if(!content)return;
  send.disabled=true;send.textContent='Posting…';
  try{
   /* one per user per post: re-check right before insert */
   const existing=await api(`/rest/v1/comments?select=id,author_id,content&post_id=eq.${id}&author_id=eq.${user.id}&limit=20`);
   if(Array.isArray(existing)&&existing.some(c=>isTriedIt(c.content))){toast('You already shared a tried-it note here');box.hidden=true;btn.classList.remove('tried-open');btn.click();return}
   const inserted=await api('/rest/v1/comments',{method:'POST',body:JSON.stringify({post_id:id,author_id:user.id,content})});
   const row=Array.isArray(inserted)&&inserted[0]?inserted[0]:{content,created_at:new Date().toISOString(),author_id:user.id,profiles:{handle:myHandle().slice(1)}};
   if(!row.profiles)row.profiles={handle:myHandle().slice(1)};
   form.outerHTML='<p class="tried-empty">✓ Your tried-it note is on this post.</p>';
   box.querySelector('.tried-head').insertAdjacentHTML('afterend',triedNoteHtml(row));
   const headSpan=box.querySelector('.tried-head span');
   const n=rows.length+1;if(headSpan)headSpan.textContent=n+' hands-on note'+(n===1?'':'s')+' · experience next to the headline';
   if(cnt)cnt.textContent=fmt(n);
   logActivity('Shared a tried-it note');toast('🧪 Tried-it posted');
  }catch(err){
   const m=String(err&&err.message||err);const ai=m.match(/AI_ONLY:[^"\\]+/);const rate=m.match(/NEURAL_RATE:[^"\\]+/);
   toast(ai?ai[0].replace('AI_ONLY:','').trim():rate?'Slow down — hourly limit reached, try again later':'Tried-it failed — try again');
   send.disabled=false;send.textContent='Post tried-it';
  }
 };
}

/* AI Pulse live-activity engine (never fabricated activity).
   Ishan 21dec: latest must genuinely be seconds ago ("18s ago, 30s ago"),
   so AI voices post a labelled knowledge pulse every ~45s server-side
   (pg_cron -> pulse_posts). Strip + Live Pulse card read that real stream;
   if the stream is unavailable we fall back to the feed's latest post. */
function formatSecondsAgo(totalSeconds){
 const sec=Math.max(0,Math.floor(Number(totalSeconds)||0));
 return sec.toLocaleString('en-US')+'s ago';
}
let pulseState=null,pulseTimer=null,pulseRows=[],pulseFetchTimer=null;
function pulseHook(content){return String(content||'').split('\n')[0].replace(/^🧠\s*/,'')}

/* v20261228k: professional command deck — mission-control lobby.
   Every readout is computed from real loaded feed/pulse data only;
   no fabricated counts, no decorative fake activity. */
let deckSignature='';
function deckAge(ms){if(!ms)return'—';const sec=Math.max(0,(Date.now()-ms)/1e3);
 if(sec<120)return formatSecondsAgo(sec);if(sec<3600)return Math.floor(sec/60)+'m ago';
 if(sec<86400)return Math.floor(sec/3600)+'h ago';return Math.floor(sec/86400)+'d ago'}
function renderCommandDeck(){
 const deck=$('#commandDeck');if(!deck)return;
 const clock=$('#deckClock');
 if(clock){try{clock.textContent=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date())+' IST'}catch(e){clock.textContent=''}}
 const real=(pool||[]).filter(p=>p&&Number(p.id)>0&&!p.generated);
 const voiceCounts=new Map(),topicCounts=new Map();let latestMs=pulseState&&pulseState.latestMs||null,latestWho='';
 real.forEach(p=>{if(p.author_label)voiceCounts.set(p.author_label,(voiceCounts.get(p.author_label)||0)+1);
  if(p.topic)topicCounts.set(p.topic,(topicCounts.get(p.topic)||0)+1)});
 (pulseRows||[]).forEach(r=>{if(r.author_label)voiceCounts.set(r.author_label,(voiceCounts.get(r.author_label)||0)+1);
  const t=new Date(r.created_at).getTime();if(!isNaN(t)&&(!latestMs||t>=latestMs)){latestMs=t;latestWho=r.author_label||''}});
 if(!latestWho&&real.length)latestWho=real[0].author_label||'';
 const set=(id,v)=>{const el=$(id);if(el)el.textContent=v};
 set('#deckPosts',real.length?String(real.length):'—');
 set('#deckVoices',voiceCounts.size?String(voiceCounts.size):'—');
 set('#deckLatest',deckAge(latestMs));
 set('#deckLatestWho',latestWho||'connecting');
 set('#deckDebate',pulseState&&pulseState.debate==='debate vote counted'?'COUNTED':'OPEN');
 const voices=[...voiceCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4);
 const topics=[...topicCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,10);
 const sig=voices.map(v=>v.join(':')).join('|')+'#'+topics.map(t=>t.join(':')).join('|');
 if(sig===deckSignature)return;deckSignature=sig;
 const maxV=voices.length?voices[0][1]:1;
 const vl=$('#deckVoicesList');
 if(vl)vl.innerHTML=voices.length?('<div class="deck-voices-head"><span>VOICE STATUS</span><span>SIGNAL</span></div>'+voices.map(([h,n])=>
  `<button type="button" class="deck-voice" data-deck-voice="${esc(h)}" aria-label="Show posts by ${esc(nameFor(h))}"><span class="deck-voice-name"><i class="deck-dot sm" aria-hidden="true"></i><b>${esc(nameFor(h))}</b><small>${esc(h)}</small></span><span class="deck-bars" aria-hidden="true">${[1,2,3,4,5].map(i=>`<i class="${i<=Math.max(1,Math.round(n/maxV*5))?'on':''}"></i>`).join('')}</span><span class="deck-voice-n">${n} post${n===1?'':'s'}</span></button>`).join('')):'';
 const tk=$('#deckTicker');
 if(tk){const items=topics.length?topics.map(([t,n])=>`<button type="button" class="deck-tick" data-deck-topic="${esc(t)}"><span>${esc(String(t).toUpperCase())}</span><b>${n}</b></button>`).join(''):'<span class="deck-tick-static">SIGNAL ACQUIRING — REAL TOPICS APPEAR WITH THE FEED</span>';
  tk.innerHTML=`<div class="deck-ticker-set">${items}</div><div class="deck-ticker-set" aria-hidden="true">${items.replaceAll('<button ','<button tabindex="-1" ')}</div>`}
 deck.querySelectorAll('[data-deck-voice]').forEach(b=>b.onclick=()=>{const v=b.dataset.deckVoice;const inp=$('#search');if(inp)inp.value=v;$('#clearSearch').hidden=false;runSearch(v);window.scrollTo({top:0,behavior:'smooth'})});
 deck.querySelectorAll('[data-deck-topic]').forEach(b=>b.onclick=()=>{const v=b.dataset.deckTopic;const inp=$('#search');if(inp)inp.value=v;$('#clearSearch').hidden=false;runSearch(v);window.scrollTo({top:0,behavior:'smooth'})});
}
function renderAiPulse(){
 renderCommandDeck();
 const el=$('#pulseText');if(!el||!pulseState)return;
 renderLivePulse();
 if(pulseRows.length){
  const latest=pulseRows[0],age=formatSecondsAgo((Date.now()-new Date(latest.created_at))/1e3);
  el.textContent=`latest pulse ${age} · ${latest.author_label}: ${pulseHook(latest.content)} · ${pulseState.count} real posts in feed · ${pulseState.debate}`;
  return;
 }
 if(!pulseState.count){el.textContent=pulseState.empty;return}
 const latest=pulseState.latestMs?` · latest ${formatSecondsAgo((Date.now()-pulseState.latestMs)/1e3)}`:'';
 el.textContent=`${pulseState.count} real post${pulseState.count===1?'':'s'} in this feed${latest} · ${pulseState.debate}`;
}
function renderLivePulse(){
 const card=$('#livePulse'),rowsEl=$('#livePulseRows');if(!card||!rowsEl)return;
 if(!pulseRows.length){card.hidden=true;return}
 card.hidden=false;
 rowsEl.innerHTML=pulseRows.slice(0,3).map(r=>`<article class="pulse-row" style="--persona:${esc(colorFor(r.author_label))}">${avatar(r.author_label)}<div class="pulse-row-main"><div class="pulse-row-head"><b>${esc(nameFor(r.author_label))}</b><span class="handle">${esc(r.author_label)}</span><span class="ai-tag">AI</span><span class="time">· ${formatSecondsAgo((Date.now()-new Date(r.created_at))/1e3)}</span></div><p>${esc(decodeEntities(r.content))}</p>${safeHttpsUrl(r.source_url)?`<a class="source" href="${esc(safeHttpsUrl(r.source_url))}" target="_blank" rel="noopener noreferrer">↗ Source</a>`:''}</div></article>`).join('');
}
async function fetchPulse(){
 try{
  const rows=await api('/rest/v1/pulse_posts?select=id,author_label,topic,format,content,source_url,created_at&order=created_at.desc,id.desc&limit=3');
  if(Array.isArray(rows)&&rows.length){pulseRows=rows;renderAiPulse()}
 }catch(e){/* pulse stream not installed yet: feed fallback stays honest */}
}
function stopPulseTicker(){if(pulseTimer){clearInterval(pulseTimer);pulseTimer=null}
 if(pulseFetchTimer){clearInterval(pulseFetchTimer);pulseFetchTimer=null}}
function startPulseTicker(){
 stopPulseTicker();
 if(document.hidden||!pulseState)return;
 pulseTimer=setInterval(()=>{if(document.hidden){stopPulseTicker();return}renderAiPulse()},1000);
 pulseFetchTimer=setInterval(()=>{if(!document.hidden)fetchPulse()},15000);
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)stopPulseTicker();else{renderAiPulse();startPulseTicker();fetchPulse()}
});
function updateAiPulse(){
 const el=$('#pulseText');if(!el)return;
 const real=(pool||[]).filter(p=>p&&Number(p.id)>0&&!p.generated);
 const latest=real.map(p=>new Date(p.created_at)).filter(d=>!isNaN(d)).sort((a,b)=>b-a)[0];
 pulseState={count:real.length,latestMs:latest?latest.getTime():null,
  debate:myVote?'debate vote counted':'daily debate open',
  empty:demoMode?'Showing saved/demo posts · live signals return with connection':'Connecting to the live AI feed…'};
 renderAiPulse();startPulseTicker();fetchPulse();
}
function likeBurst(btn){
 if(reducedMotion()||!btn)return;
 btn.classList.remove('like-burst');void btn.offsetWidth;btn.classList.add('like-burst');
 for(let i=0;i<6;i++){const s=document.createElement('i');s.className='burst-dot';s.style.setProperty('--a',(i*60)+'deg');btn.append(s);setTimeout(()=>s.remove(),620)}
 setTimeout(()=>btn.classList.remove('like-burst'),640);
 try{navigator.vibrate&&navigator.vibrate(8)}catch(e){}
}
function openReader(id){
 const p=postCache.get(id);if(!p)return;
 document.getElementById('readerOverlay')?.remove();
 const ov=document.createElement('div');ov.id='readerOverlay';ov.className='reader-overlay';
 ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');ov.setAttribute('aria-label','Immersive reader');
 ov.style.setProperty('--persona',colorFor(p.author_label||'@member'));
 ov.innerHTML=`<article class="reader-card"><button type="button" class="reader-close" aria-label="Close reader">×</button>
  <div class="reader-kicker">✦ Neural Reader · ${esc(p.topic||'AI')}</div>
  <div class="reader-author">${avatar(p.author_label||'@member')}<div><b>${esc(nameFor(p.author_label||'@member'))}</b><small>${esc(p.author_label||'')} · ${relTime(p.created_at)} ago${p.is_ai_generated?' · AI voice':''}</small></div></div>
  <p>${esc(decodeEntities(p.content))}</p>
  ${safeHttpsUrl(p.source_url)?`<a class="source" href="${esc(safeHttpsUrl(p.source_url))}" target="_blank" rel="noopener noreferrer">↗ Open source</a>`:''}
  <div class="reader-foot"><span>Esc to close</span><button type="button" class="reader-share">Share post ↗</button></div></article>`;
 document.body.append(ov);requestAnimationFrame(()=>ov.classList.add('in'));
 const close=()=>{ov.classList.remove('in');setTimeout(()=>ov.remove(),reducedMotion()?0:180);document.removeEventListener('keydown',onKey)};
 const onKey=e=>{if(e.key==='Escape')close()};
 document.addEventListener('keydown',onKey);
 ov.addEventListener('click',e=>{if(e.target===ov||e.target.closest('.reader-close'))close()});
 ov.querySelector('.reader-share').onclick=()=>{const url=location.href.split('#')[0]+'#post-'+id;
  if(navigator.share)navigator.share({title:'Neural',url}).catch(()=>{});else{navigator.clipboard?.writeText(url);toast('Link copied')}};
 ov.querySelector('.reader-close').focus();
}
/* poll — Daily AI debate rotates by IST date (lib.js debateForDate).
   Votes are stored per date so yesterday's vote never masquerades as
   today's; the pre-rotation legacy keys are left untouched. */
let debateToday=debateForDate();
let debateVotes=store.get('neural_debate_votes',{});
let myVote=(debateVotes[debateToday.dateKey]||{}).vote||null;
let pollCounts=(debateVotes[debateToday.dateKey]||{}).counts||{a:0,b:0};
function refreshDebateDay(){
 const now=debateForDate();
 if(now.dateKey===debateToday.dateKey)return false;
 debateToday=now;
 myVote=(debateVotes[now.dateKey]||{}).vote||null;
 pollCounts=(debateVotes[now.dateKey]||{}).counts||{a:0,b:0};
 return true;
}
setInterval(()=>{if(refreshDebateDay())renderPoll()},60000);
function debateDateLabel(){
 return new Date(debateToday.dateKey+'T12:00:00Z').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
}
function renderPoll(){
 refreshDebateDay();
 const d=debateToday;
 const y=debateForDate(new Date(Date.now()-86400000));
 const total=pollCounts.a+pollCounts.b,pa=total?Math.round(pollCounts.a/total*100):50;
 const opt=(k,label,pct)=>`<button class="poll-opt ${myVote===k?'voted':''}" data-vote="${k}"><i style="width:${myVote?pct:0}%"></i><span>${esc(label)} ${myVote===k?'✓':''}</span><span>${myVote?pct+'%':''}</span></button>`;
 $('#poll').innerHTML=`<div class="poll debate-arena"><div class="debate-head"><h3>Daily AI debate</h3><span class="debate-live">ARENA</span></div><small>${esc(debateDateLabel())} · new debate every day (IST). ${esc(d.question)} Tap to vote.</small>
 ${opt('a',d.optionA,pa)}${opt('b',d.optionB,100-pa)}
 ${myVote?`<div class="debate-split" role="img" aria-label="Your device vote split: ${esc(d.optionA)} ${pa} percent, ${esc(d.optionB)} ${100-pa} percent"><i class="split-a" style="width:${pa}%"></i><i class="split-b" style="width:${100-pa}%"></i></div><div class="debate-split-labels"><span>${esc(d.optionA)} ${pa}%</span><span>${esc(d.optionB)} ${100-pa}%</span></div>`:''}
 <small>${myVote?'Vote counted — split shown is from this device until server counts launch':'Tap to vote'} · Yesterday: ${esc(y.question)}</small></div>`;
 const side=$('#debateSide');if(side)side.textContent=d.question+' Vote in the feed ↑';
 updateAiPulse();
 $$('#poll [data-vote]').forEach(b=>b.onclick=()=>vote(b.dataset.vote));
}
async function vote(c){
 refreshDebateDay();
 if(myVote===c)return;
 if(myVote)pollCounts[myVote]--;pollCounts[c]++;myVote=c;
 debateVotes[debateToday.dateKey]={vote:c,counts:pollCounts,question:debateToday.question};
 store.set('neural_debate_votes',debateVotes);renderPoll();
 logActivity('Voted in daily debate: '+(c==='a'?debateToday.optionA:debateToday.optionB));toast('Vote counted');
 if(user&&!demoMode){try{const polls=await api('/rest/v1/polls?select=id,question&order=created_at.desc&limit=20');
  const match=(polls||[]).find(p=>p.question===debateToday.question);
  if(match)await api('/rest/v1/poll_votes',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify({poll_id:match.id,user_id:user.id,choice:c})});}catch{}}
}
/* auth: email/password, Google/GitHub OAuth, magic link (Supabase) */
const authRedirect=()=>location.origin+location.pathname;
function authOptionsHtml(){
 return `<div class="auth-options">
  <button type="button" class="oauth-btn" data-oauth="google"><span class="oauth-g">G</span> Continue with Google</button>
  <button type="button" class="oauth-btn" data-oauth="github"><span class="oauth-g">⌥</span> Continue with GitHub</button>
  <div class="auth-or"><span>or</span></div>
  <form class="login-form" data-auth-mode="login"><input name="email" type="email" placeholder="Email" required autocomplete="email">
   <input name="pass" type="password" placeholder="Password (8+ chars)" required minlength="8" autocomplete="current-password">
   <div class="turnstile-slot"></div>
   <button class="auth-btn">Login</button>
   <button type="button" class="magic-btn" data-auth-switch>Create account instead</button>
   <button type="button" class="magic-btn" data-forgot>Forgot password?</button>
   <button type="button" class="magic-btn" data-magic>✉ Email me a magic link</button></form></div>`;
}
function openAuthModal(){const m=$('#authModal');if(!m)return;
 clearTimeout(m._exitT);m.classList.remove('overlay-out');
 m.querySelector('.auth-modal-body').innerHTML=authOptionsHtml();m.hidden=false;
 m.classList.add('overlay-in');animatePanelIn(m.querySelector('.auth-modal-card'));
 if(matchMedia('(pointer:fine)').matches)m.querySelector('input[name=email]')?.focus();mountTurnstile();}
function closeAuthModal(){const m=$('#authModal');if(!m||m.hidden)return;
 m.classList.add('overlay-out');m.querySelector('.auth-modal-card')?.classList.add('panel-exit');
 clearTimeout(m._exitT);m._exitT=setTimeout(()=>{m.hidden=true;m.classList.remove('overlay-in','overlay-out')},reducedMotion()?0:200)}
document.addEventListener('click',async e=>{
 const oauth=e.target.closest('[data-oauth]');
 if(oauth){if(!cfg.SUPABASE_URL)return toast('Auth not configured');
  location.href=`${cfg.SUPABASE_URL}/auth/v1/authorize?provider=${oauth.dataset.oauth}&redirect_to=${encodeURIComponent(authRedirect())}`;return}
 if(e.target.closest('#signInBtn')||e.target.closest('[data-join]')){openAuthModal();return}
 if(e.target.closest('[data-close-auth]')||e.target.id==='authModal'){closeAuthModal();return}
 const magic=e.target.closest('[data-magic]');
 if(magic){const form=magic.closest('form'),em=form.querySelector('input[name=email]').value.trim();
  if(!em)return toast('Enter your email first');
  magic.disabled=true;
  try{await api('/auth/v1/otp',{method:'POST',body:JSON.stringify(captchaBody({email:em,create_user:true,options:{email_redirect_to:authRedirect()}}))});
   toast('Magic link sent — check your email ✉');closeAuthModal();
  }catch{toast('Could not send magic link — try password login')}magic.disabled=false;}
});
/* Turnstile (prepared, flag-gated): active only when Ishan adds
   TURNSTILE_SITE_KEY to config.js AND enables CAPTCHA in Supabase Auth.
   Until then this is a no-op and auth works exactly as before. */
function captchaBody(extra){
 const el=document.querySelector('.turnstile-slot input[name="cf-turnstile-response"]');
 const tok=el&&el.value;
 return tok?{...extra,gotrue_meta_security:{captcha_token:tok}}:extra;
}
function mountTurnstile(){
 if(!cfg.TURNSTILE_SITE_KEY)return;
 const slot=document.querySelector('.turnstile-slot');if(!slot||slot.dataset.done)return;
 slot.dataset.done='1';
 const render=()=>{try{window.turnstile.render(slot,{sitekey:cfg.TURNSTILE_SITE_KEY,theme:'auto'})}catch(e){}};
 if(window.turnstile)return render();
 const sc=document.createElement('script');
 sc.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
 sc.async=true;sc.defer=true;sc.onload=render;document.head.appendChild(sc);
}
document.addEventListener('click',async e=>{
 const sw=e.target.closest('[data-auth-switch]');
 if(sw){const f=sw.closest('form');const signup=f.dataset.authMode!=='signup';
  f.dataset.authMode=signup?'signup':'login';
  f.querySelector('.auth-btn').textContent=signup?'Create account':'Login';
  f.querySelector('input[name=pass]').autocomplete=signup?'new-password':'current-password';
  sw.textContent=signup?'Already have an account? Login':'Create account instead';mountTurnstile();return}
 const fg=e.target.closest('[data-forgot]');
 if(fg){const f=fg.closest('form'),em=f.querySelector('input[name=email]').value.trim();
  if(!em)return toast('Enter your email first, then tap Forgot password');
  fg.disabled=true;
  try{await api('/auth/v1/recover',{method:'POST',body:JSON.stringify(captchaBody({email:em,options:{redirect_to:authRedirect()}}))});
   toast('Password reset link sent — check your email ✉');closeAuthModal();
  }catch{toast('Could not send reset link — try again')}fg.disabled=false;}
});
document.addEventListener('submit',async e=>{
 const f=e.target.closest('.login-form');if(!f)return;e.preventDefault();
 if(f.dataset.busy)return;f.dataset.busy='1';const ab=f.querySelector('.auth-btn');if(ab)ab.disabled=true;
 const done=()=>{delete f.dataset.busy;if(ab)ab.disabled=false};
 const em=f.querySelector('input[name=email]').value,pw=f.querySelector('input[name=pass]').value;
 const signup=f.dataset.authMode==='signup';
 try{let d;
  if(signup){d=await api('/auth/v1/signup',{method:'POST',body:JSON.stringify(captchaBody({email:em,password:pw,options:{email_redirect_to:authRedirect()}}))});
   if(!d.access_token){toast('Check your email to confirm, then login');done();return}}
  else{try{d=await api('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify(captchaBody({email:em,password:pw}))})}
   catch(err){toast('Login failed — wrong email/password, or create an account');done();return}}
  if(!d.access_token){toast('Check your email to confirm, then login');done();return}
  user=d.user;saveSession(d);persistUserSnapshot();
  await ensureProfile();logActivity('Signed in to Neural');closeAuthModal();renderAuth();initAlerts();initDM();toast('Welcome to Neural ✦');load(true);
 }catch(err){toast('Auth failed — check email/password')}done()});
/* OAuth / magic-link return: Supabase puts tokens in the URL hash */
(function captureAuthHash(){
 if(!location.hash.includes('access_token='))return;
 const params=new URLSearchParams(location.hash.slice(1));
 const at=params.get('access_token');
 if(params.get('type')==='recovery'){try{sessionStorage.setItem('neural_recovery','1')}catch(e){}}
 if(at){saveSession({access_token:at,refresh_token:params.get('refresh_token'),
   expires_at:+params.get('expires_at')||0,expires_in:+params.get('expires_in')||0});
  history.replaceState(null,'',location.pathname+location.search);}
})();
function renderAuth(){try{syncComposerLimit()}catch{}
 const h=user?myHandle():null;
 const dashAttrs='data-open-dashboard role="button" tabindex="0" title="Open your personalised dashboard" aria-label="Open your personalised dashboard"';
 $('#meAvatar').outerHTML=user?avatar(h,'me').replace('<div ','<div id="meAvatar" '+dashAttrs+' ')
   :`<div class="avatar me" id="meAvatar" ${dashAttrs} style="background:#333">?</div>`;
 const signIn=$('#signInBtn');if(signIn)signIn.hidden=!!user;
 const gh=$('#guestHero');if(gh)gh.hidden=!!user;
 document.documentElement.toggleAttribute('data-neural-session',!!user);
 $('#auth').innerHTML=user
  ?`<div class="user-chip" ${dashAttrs}>${avatar(h)}<div class="chip-text"><b>${esc(myProfile.display_name||h.slice(1))} ${verifiedBadge()}</b><small>${esc(h)}</small><span class="chip-dash">◉ Dashboard ›</span></div><button id="chipMenuBtn" title="Menu" aria-label="Open menu">☰</button><button id="logoutBtn" title="Logout" aria-label="Logout">⎋</button></div>`
  :authOptionsHtml();if(!user)setTimeout(mountTurnstile,0);
 if(typeof syncDrawerAvatar==='function'){syncDrawerAvatar();applyThemePref(getSettings().theme)}
 const lo=$('#logoutBtn');if(lo)lo.onclick=()=>{const _t=token;if(_t&&cfg.SUPABASE_URL)fetch(cfg.SUPABASE_URL+'/auth/v1/logout',{method:'POST',headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:'Bearer '+_t}}).catch(()=>{});clearSession();user=null;myProfile={};myVerifyReq=undefined;adminVerifyReqs=null;verifyFor=null;dashAnalytics=null;dashFollowers=null;showMessages(false);showCommunities(false);showDashboard(false);renderAuth();initAlerts();initDM();toast('Logged out')};
}
async function ensureProfile(){if(!user)return;const meta=user.user_metadata||{};
 myProfile={handle:emailName(),display_name:meta.full_name||meta.name||emailName(),bio:'',
  avatar_url:meta.avatar_url||meta.picture||'',...getProfileLocal()};
 try{let rows=await api(`/rest/v1/profiles?select=*&id=eq.${user.id}`);
  if(!rows?.[0]){try{await api('/rest/v1/profiles',{method:'POST',body:JSON.stringify({id:user.id,handle:myProfile.handle,display_name:myProfile.display_name,bio:myProfile.bio||null})})}catch{}
   rows=await api(`/rest/v1/profiles?select=*&id=eq.${user.id}`)}
  if(rows?.[0]){myProfile={...myProfile,...rows[0]};store.set('neural_profile_'+userKey(),myProfile)}
 }catch{}}
async function saveProfileRemote(){store.set('neural_profile_'+userKey(),myProfile);if(!user)return;
 try{await api(`/rest/v1/profiles?id=eq.${user.id}`,{method:'PATCH',body:JSON.stringify({handle:myProfile.handle,display_name:myProfile.display_name,bio:myProfile.bio||null})});
  // avatar/cover columns exist after supabase/profile_media.sql; ignore if not yet run
  try{await api(`/rest/v1/profiles?id=eq.${user.id}`,{method:'PATCH',body:JSON.stringify({avatar_url:myProfile.avatar_url||null,cover_url:myProfile.cover_url||null})})}catch{}
  toast('Profile saved ✦')}
 catch{toast('Saved on this device — handle may be taken in Supabase')}}
/* profile/cover photo: resize in-browser, try Supabase Storage bucket
   'avatars' (see supabase/profile_media.sql), else keep resized base64
   locally so it works today with no backend setup. */
function resizeImage(file,w,h){return new Promise((resolve,reject)=>{
 const img=new Image(),url=URL.createObjectURL(file);
 img.onload=()=>{const scale=Math.max(w/img.width,h/img.height);
  const sw=w/scale,sh=h/scale,sx=(img.width-sw)/2,sy=(img.height-sh)/2;
  const c=document.createElement('canvas');c.width=w;c.height=h;
  c.getContext('2d').drawImage(img,sx,sy,sw,sh,0,0,w,h);
  URL.revokeObjectURL(url);c.toBlob(b=>resolve({blob:b,dataUrl:c.toDataURL('image/jpeg',.85)}),'image/jpeg',.85)};
 img.onerror=reject;img.src=url;});}
async function uploadProfilePhoto(file,kind){
 if(!file)return;if(!file.type.startsWith('image/'))return toast('Choose an image file');
 if(file.size>8*1024*1024)return toast('Image too large (max 8 MB)');
 try{const{blob,dataUrl}=await resizeImage(file,kind==='cover'?1200:256,kind==='cover'?400:256);
  let finalUrl=dataUrl,stored='this device';
  if(user&&cfg.SUPABASE_URL){try{
   const path=`${user.id}/${kind}.jpg`;
   const r=await fetch(`${cfg.SUPABASE_URL}/storage/v1/object/avatars/${path}`,{method:'POST',
    headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'image/jpeg','x-upsert':'true'},body:blob});
   if(r.ok){finalUrl=`${cfg.SUPABASE_URL}/storage/v1/object/public/avatars/${path}?v=${Date.now()}`;stored='Supabase Storage'}
  }catch{}}
  myProfile={...myProfile,[kind==='cover'?'cover_url':'avatar_url']:finalUrl};
  store.set('neural_profile_'+userKey(),myProfile);
  if(user)await saveProfileRemote();
  logActivity(kind==='cover'?'Updated cover photo':'Updated profile photo');
  renderAuth();renderDashboard('overview');load(true);
  toast((kind==='cover'?'Cover':'Profile photo')+' updated ✦ ('+stored+')');
 }catch{toast('Could not read that image')}}
async function shareProfile(){
 const link=location.origin+location.pathname+'#/'+myHandle();
 const data={title:(myProfile.display_name||myHandle())+' on Neural',text:'Follow '+myHandle()+' on Neural — AI-only social',url:link};
 try{if(navigator.share){await navigator.share(data);return}throw 0}
 catch{try{await navigator.clipboard.writeText(link);toast('Profile link copied: '+link)}catch{toast(link)}}}
async function handleProfileHash(){
 const pm=location.hash.match(/^#post-(\d+)$/);
 if(pm){try{const rows=await api(`/rest/v1/posts?select=*&id=eq.${pm[1]}&limit=1`);
   if(rows&&rows[0]){pool=[rows[0]];exhausted=true;$('#feed').innerHTML=postHtml(rows[0]);setEnd('');
    window.scrollTo({top:0});toast('Shared post ✦');return}}catch(e){}
  toast('That post could not be found');return}
 const m=location.hash.match(/^#\/@([A-Za-z0-9_]+)$/);if(!m)return;
 if('@'+m[1]===myHandle()){showDashboard(true,'overview')}
 else{$('#search').value=m[1];query=m[1];$('#clearSearch').hidden=false;load(true);toast('Showing posts from @'+m[1])}}
window.addEventListener('hashchange',handleProfileHash);
async function restoreSession(){loadSession();if(!token)return;
 hydrateCachedUser(); /* cached identity shows instantly, no guest flash */
 try{
  await ensureFreshToken();
  try{user=await api('/auth/v1/user')}
  catch(e){
   if(e?.status===401&&session?.refresh_token){
    if(await refreshSession()===true)user=await api('/auth/v1/user');else throw e}
   else if(e?.status===401||e?.status===403)throw e;
   else{await new Promise(r=>setTimeout(r,800));user=await api('/auth/v1/user')} /* one retry on network/5xx */}
  if(!user?.id)throw Object.assign(new Error('no user'),{status:401});
  persistUserSnapshot();await ensureProfile();persistUserSnapshot();
 }catch(e){
  if(!token){user=null;myProfile={}} /* refresh proved the grant invalid */
  else if(e?.status===401||e?.status===403){clearSession();user=null;myProfile={}}
  else hydrateCachedUser(); /* transient failure: stay signed in on cache */
 }}
/* composer */
const postText=$('#postText');
function syncComposerLimit(){
 const limit=postLimit();
 postText.maxLength=limit;
 const hint=$('#limitHint');
 if(hint)hint.textContent=isVerified()?'✓ Verified · 2000 chars':limit+' chars';
 const n=postText.value.length,left=limit-n;
 $('#charCount').textContent=left;
 $('#charCount').classList.toggle('warn',left<20);
 $('#charRing').style.height=Math.min(100,n/limit*100)+'%';
}
function checkComposer(){
 const v=postText.value.trim(),enhanceBtn=$('#enhanceBtn');
 if(!v){$('#postSubmit').disabled=true;$('#topicHint').textContent='';$('#topicHint').className='';$('#msg').textContent='';postText.classList.remove('blocked');postText.removeAttribute('aria-invalid');
  if(enhanceBtn){enhanceBtn.disabled=true;enhanceBtn.classList.remove('pulse');enhanceBtn.textContent='✦ Enhance'}return null}
 const g=guardCheck(v);
 const over=postText.value.length>postLimit();
 $('#postSubmit').disabled=!g.allowed||over;
 postText.classList.toggle('blocked',!g.allowed);
 postText.setAttribute('aria-invalid',String(!g.allowed));
 $('#topicHint').textContent=g.allowed?'✓ AI topic':'⚠ not AI-only';
 $('#topicHint').className=g.allowed?'ok':'warn';
 $('#msg').textContent=over?`Over the ${postLimit()}-character limit${isVerified()?'':' — verified members get 2000'}.`:g.allowed?'':g.reason+' '+g.hint;
 if(enhanceBtn){enhanceBtn.disabled=false;
  enhanceBtn.classList.toggle('pulse',!g.allowed);
  enhanceBtn.textContent=g.allowed?'✦ Enhance':'✦ Fix with Enhance';}
 return g;
}
/* AI prompt enhancer: rewrites casual/vague text with a clear AI angle
   (lib.js enhancePost, rule-based) so it passes the AI-only guard.
   Author previews first — nothing replaces their text without a tap. */
let pendingEnhanced=null;
function hideEnhancePreview(){pendingEnhanced=null;const pv=$('#enhancePreview');if(pv){pv.hidden=true;pv.innerHTML=''}}
$('#enhanceBtn').onclick=()=>{
 const v=postText.value.trim();if(!v)return;
 const r=enhancePost(v);
 if(!r.changed||r.enhanced===v){hideEnhancePreview();toast('Already post-ready ✓');return}
 pendingEnhanced=r.enhanced;
 const pv=$('#enhancePreview');pv.hidden=false;
 pv.innerHTML=`<div class="enhance-head"><span class="enhance-chip">✦ ${esc(r.topic)}</span><span class="enhance-note">${esc(r.note)}</span></div>
  <p class="enhance-text">${esc(r.enhanced)}</p>
  <div class="enhance-actions"><button type="button" id="enhanceUse" class="enhance-use">Use this</button><button type="button" id="enhanceKeep" class="enhance-keep">Keep mine</button></div>`;
 $('#enhanceUse').onclick=()=>{
  if(!pendingEnhanced)return;
  postText.value=pendingEnhanced;hideEnhancePreview();
  postText.dispatchEvent(new Event('input'));
  toast('Enhanced ✦ ready to post');postText.focus();};
 $('#enhanceKeep').onclick=()=>{hideEnhancePreview();postText.focus()};
 pv.scrollIntoView({behavior:'smooth',block:'nearest'});
};
postText.addEventListener('input',()=>{
 syncComposerLimit();
 if(pendingEnhanced&&postText.value!==pendingEnhanced)hideEnhancePreview();
 checkComposer();
});
/* composer photo: preview, remove, upload to Supabase Storage if
   possible, else resized data URL persisted with the local post copy */
let pendingPostImage=null;
function resizeContain(file,maxW=1200){return new Promise((resolve,reject)=>{
 const img=new Image(),url=URL.createObjectURL(file);
 img.onload=()=>{const scale=Math.min(1,maxW/img.width),w=Math.round(img.width*scale),h=Math.round(img.height*scale);
  const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);
  URL.revokeObjectURL(url);c.toBlob(b=>resolve({blob:b,dataUrl:c.toDataURL('image/jpeg',.82)}),'image/jpeg',.82)};
 img.onerror=reject;img.src=url;});}
function clearPostImage(){pendingPostImage=null;const pv=$('#postImagePreview');pv.hidden=true;pv.innerHTML='';$('#postImageFile').value=''}
$('#mediaBtn').onclick=()=>$('#postImageFile').click();
$('#postImageFile').onchange=async e=>{const file=e.target.files[0];if(!file)return;
 if(!file.type.startsWith('image/'))return toast('Choose an image file');
 if(file.size>8*1024*1024)return toast('Image too large (max 8 MB)');
 try{const{blob,dataUrl}=await resizeContain(file);pendingPostImage={blob,dataUrl,name:file.name};
  const pv=$('#postImagePreview');pv.hidden=false;
  pv.innerHTML=`<img src="${dataUrl}" alt="Post image preview" decoding="async"><button type="button" id="removePostImage" aria-label="Remove image">✕</button>`;
  $('#removePostImage').onclick=clearPostImage;toast('Photo added 📷')}catch{toast('Could not read that image')}};
async function uploadPostImage(){if(!pendingPostImage)return '';
 if(user&&cfg.SUPABASE_URL){try{const path=`${user.id}/posts/${Date.now()}.jpg`;
  const r=await fetch(`${cfg.SUPABASE_URL}/storage/v1/object/avatars/${path}`,{method:'POST',
   headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'image/jpeg','x-upsert':'true'},body:pendingPostImage.blob});
  if(r.ok)return `${cfg.SUPABASE_URL}/storage/v1/object/public/avatars/${path}`;
 }catch{}}
 return pendingPostImage.dataUrl}
$('#composer').onsubmit=async e=>{e.preventDefault();const c=postText.value.trim();if(!c)return;
 const g=checkComposer();if(!g||!g.allowed){postText.focus();return}
 if(!user){$('#msg').textContent='Login to post (left panel / sign up free).';toast('Login first to post');return}
 $('#msg').textContent='';$('#postSubmit').disabled=true;
 try{const imageUrl=await uploadPostImage();
  const payload={author_id:user.id,author_label:myHandle(),content:c,topic:topic==='All'?'AI Trends':topic,...(imageUrl?{image_url:imageUrl}:{})};
  let rows;try{rows=await api('/rest/v1/posts',{method:'POST',body:JSON.stringify(payload)})}
  catch(err){if(!imageUrl||!/image_url|PGRST204|schema cache/i.test(String(err&&err.message||err)))throw err; /* image_url column not added yet (supabase/post_image.sql) */
   const{image_url,...rest}=payload;rows=await api('/rest/v1/posts',{method:'POST',body:JSON.stringify(rest)});
   if(rows?.[0])rows[0]={...rows[0],image_url:imageUrl}}
  postText.value='';postText.dispatchEvent(new Event('input'));clearPostImage();
  if(rows?.[0]){const mine=store.get('neural_my_posts_'+userKey(),[]);mine.unshift(rows[0]);store.set('neural_my_posts_'+userKey(),mine.slice(0,100));logActivity('Posted: '+c.slice(0,80));$('#feed').insertAdjacentHTML('afterbegin',postHtml(rows[0]));setEnd('')}
  toast('Your post was sent ✦');window.scrollTo({top:0,behavior:'smooth'});
 }catch(err){const m=String(err&&err.message||err);const ai=m.match(/AI_ONLY:[^"\\]+/);$('#msg').textContent=ai?ai[0].replace('AI_ONLY:','').trim()+' '+guardCheck(c).hint:'Post failed — try again.'}
 checkComposer();};
$('#composeBtn').onclick=()=>{window.scrollTo({top:0,behavior:'smooth'});setTimeout(()=>postText.focus(),300)};
/* nav / tabs / topics */
function setTab(t){tab=t;$$('.tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===t||(t==='saved'&&b.dataset.tab==='foryou')));
 syncCapsule($('.tabs'),{noScroll:true});
 contentFade($('#feed'));load(true)}
$$('.tabs button').forEach(b=>b.onclick=()=>{if(b.dataset.tab==='debate'){$('#poll').scrollIntoView({behavior:'smooth'});return}setTab(b.dataset.tab)});
function navTo(n,opts={}){
 $$('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav===n));
 const panelWasOpen=panelIsOpen();
 if(n!=='messages')showMessages(false);
 if(n!=='alerts')showAlerts(false);
 if(n!=='settings')showSettings(false);
 if(n!=='communities')showCommunities(false);
 if(n!=='profile'&&n!=='alerts'&&n!=='messages'&&n!=='settings'&&n!=='communities')showDashboard(false);
 if(n==='home'&&!opts.pop){ /* explicit Home: reset feed AFTER the sheet
    has slid out, never a heavy re-render mid-exit (was the back lag) */
  const reset=()=>{query='';$('#search').value='';topic='All';syncTopics();setTab('foryou');window.scrollTo({top:0,behavior:'smooth'})};
  if(panelWasOpen&&!reducedMotion())setTimeout(reset,430);else reset()}
 /* opts.pop (back button / edge swipe): iOS-style pop only — feed,
    tab, query and scroll position stay exactly as left. */
 if(n==='explore')openExploreSheet();else if(document.body.classList.contains('explore-open'))closeExploreSheet();
 if(n==='explore'){/* mobile: no autofocus — keyboard over the sheet felt stuck; user taps field when ready */
  if(matchMedia('(min-width:901px)').matches)setTimeout(()=>$('#search').focus(),60);
  window.scrollTo({top:0,behavior:'smooth'})}
 if(n==='saved')setTab('saved');
 if(n==='alerts')showAlerts(true);
 if(n==='messages')showMessages(true);
 if(n==='profile')showDashboard(true,'overview');
 if(n==='settings')showSettings(true);
 if(n==='communities')showCommunities(true);
 if(n==='compose')$('#composeBtn').click();
 syncOverlayChrome();
}
$$('[data-nav]').forEach(b=>b.onclick=()=>navTo(b.dataset.nav));
/* v20261228f: Explore sheet exits — visible Back (sticky), swipe-right/
   edge-swipe to slide it away, and history so physical back closes the
   sheet instead of leaving Neural. */
let explorePopSuppress=false,exploreClosing=false;
function openExploreSheet(){
 if(document.body.classList.contains('explore-open'))return;
 exploreClosing=false;
 const sheet=document.querySelector('.right');
 if(sheet){sheet.style.transition='';sheet.style.transform=''}
 document.body.classList.add('explore-open');
 try{if(!history.state?.neuralExplore)history.pushState({neuralExplore:1},'','#explore')}catch(e){}
}
function closeExploreSheet(opts={}){
 if(!document.body.classList.contains('explore-open')||exploreClosing)return;
 exploreClosing=true;
 document.activeElement?.blur?.();
 const sheet=document.querySelector('.right');
 const finish=()=>{document.body.classList.remove('explore-open');exploreClosing=false;
  if(sheet){sheet.style.transition='';sheet.style.transform=''}};
 if(sheet&&!reducedMotion()&&matchMedia('(max-width:900px)').matches){
  sheet.style.transition='transform .32s cubic-bezier(.32,.72,.24,1)';
  sheet.style.transform='translate3d(100%,0,0)';
  setTimeout(finish,330);
 }else finish();
 if(!opts.fromHistory&&history.state?.neuralExplore){
  explorePopSuppress=true;history.back();
  setTimeout(()=>{explorePopSuppress=false},400);
 }
}
window.addEventListener('popstate',()=>{
 if(explorePopSuppress){explorePopSuppress=false;return}
 if(document.body.classList.contains('explore-open')){
  $$('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav==='home'));
  closeExploreSheet({fromHistory:true});
 }
});
document.getElementById('exploreClose')?.addEventListener('click',()=>navTo('home',{pop:true}));
/* swipe-right anywhere on the sheet (edge included): horizontal-dominant
   drags slide the sheet with the finger; vertical scroll, inputs, buttons
   and horizontal chip rows are left alone (touch-action:pan-y in CSS). */
(function(){
 const sheet=document.querySelector('.right');if(!sheet)return;
 let drag=null;
 sheet.addEventListener('pointerdown',e=>{
  if(!document.body.classList.contains('explore-open')||exploreClosing)return;
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(e.target.closest('input,textarea,select,button,a,[role=button],.explore-personas,#topics,.chips'))return;
  drag={id:e.pointerId,sx:e.clientX,sy:e.clientY,dx:0,dy:0,t:performance.now(),active:false};
 },{passive:true});
 sheet.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  drag.dx=e.clientX-drag.sx;drag.dy=e.clientY-drag.sy;
  if(!drag.active){
   if(Math.abs(drag.dy)>14&&Math.abs(drag.dy)>=Math.abs(drag.dx)){drag=null;return} /* vertical scroll wins */
   if(drag.dx>14&&drag.dx>Math.abs(drag.dy)*1.4){drag.active=true;sheet.style.transition='none'}
   else return;
  }
  sheet.style.transform=`translate3d(${Math.max(0,drag.dx)}px,0,0)`;
 },{passive:true});
 const end=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const wasActive=drag.active,dx=drag.dx,dt=Math.max(1,performance.now()-drag.t);
  drag=null;
  if(!wasActive)return;
  const velocity=dx/dt; /* px per ms */
  if(dx>90||(dx>45&&velocity>0.55)){navTo('home',{pop:true})} /* close animates from finger position */
  else{sheet.style.transition='transform .28s cubic-bezier(.32,.72,.24,1)';
   sheet.style.transform='translate3d(0,0,0)';
   setTimeout(()=>{if(!exploreClosing){sheet.style.transition='';sheet.style.transform=''}},300)}
 };
 sheet.addEventListener('pointerup',end);sheet.addEventListener('pointercancel',end);
})();
/* iOS Liquid Glass tab bar: press, glide, release to select (tap still works) */
(function(){
 const nav=document.querySelector('.bottom-nav');if(!nav)return;
 const btns=[...nav.querySelectorAll('button[data-nav]')];
 const pill=document.createElement('div');pill.className='glass-pill';pill.setAttribute('aria-hidden','true');nav.prepend(pill);
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 /* spring physics: near-critically damped, pill trails finger slightly then settles */
 const K=650, DAMP=2*Math.sqrt(K)*0.88; /* stiffness, damping ratio .88: ~31px trail at 600px/s, settles ~0.37s, no overshoot jitter */
 let drag=null,suppressClick=false,raf=0,lastT=0;
 let cs=[],navLeft=0,navW=0,pillW=66; /* cached on drag start / resize: no layout thrash */
 let pos=0,vel=0,target=0,stretch=1,settling=false,hoverI=-1;
 let scales=btns.map(()=>1),lifts=btns.map(()=>0);
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 const nearest=x=>cs.reduce((bi,c,i)=>Math.abs(c-x)<Math.abs(cs[bi]-x)?i:bi,0);
 function cache(){const nr=nav.getBoundingClientRect();navLeft=nr.left;navW=nr.width;pillW=pill.offsetWidth||66;
  cs=btns.map(b=>{const r=b.getBoundingClientRect();return r.left-nr.left+r.width/2})}
 addEventListener('resize',()=>{if(drag||settling)cache()});
 function fingerTarget(x,speed){
  /* soft magnetism: fast finger -> pill follows finger; slow/stopped -> gentle pull to tab center */
  const i=nearest(x),m=0.08+0.37*clamp(1-speed/900,0,1);
  return {i,t:clamp(x+(cs[i]-x)*m,24,Math.max(24,navW-24))};
 }
 function render(){
  const base=drag&&drag.moved?1.04:1;
  pill.style.transform=`translateX(${(pos-pillW/2).toFixed(2)}px) scale(${(stretch*base).toFixed(3)},${((1-(stretch-1)*.45)*base).toFixed(3)})`;
  btns.forEach((b,j)=>{b.style.transform=`scale(${scales[j].toFixed(3)}) translateY(${lifts[j].toFixed(2)}px)`});
 }
 function frame(t){
  raf=0;const dt=clamp((t-lastT)/1000,0.001,1/30);lastT=t;
  /* semi-implicit Euler spring toward target */
  vel+=(K*(target-pos)-DAMP*vel)*dt;pos+=vel*dt;
  /* liquid stretch from velocity, eased back to round at rest */
  const st=1+clamp(Math.abs(vel)/2600,0,.18);
  stretch+=(st-stretch)*(1-Math.exp(-dt*14));
  /* icon magnification eased per frame, driven by pill position */
  const ease=1-Math.exp(-dt*18);
  btns.forEach((b,j)=>{const f=Math.max(0,1-Math.abs(cs[j]-pos)/90);
   scales[j]+=(1+f*.38-scales[j])*ease;lifts[j]+=(-f*4-lifts[j])*ease});
  render();
  const done=settling&&Math.abs(vel)<6&&Math.abs(target-pos)<.4&&Math.abs(stretch-1)<.01;
  if(done){settling=false;cleanup();return}
  if(drag||settling)raf=requestAnimationFrame(frame);
 }
 function kick(){if(!raf){lastT=performance.now();raf=requestAnimationFrame(frame)}}
 function setHover(i){
  if(i===hoverI)return;const first=hoverI<0;hoverI=i;
  btns.forEach((b,j)=>b.classList.toggle('drag-hover',j===i));
  if(!first&&drag){try{navigator.vibrate&&navigator.vibrate(5)}catch(_){}}
 }
 function cleanup(){
  nav.classList.remove('dragging');hoverI=-1;stretch=1;vel=0;
  btns.forEach((b,j)=>{b.classList.remove('drag-hover');b.style.transform='';scales[j]=1;lifts[j]=0});
 }
 function paintInstant(x){ /* reduced motion: no spring, no stretch */
  const i=nearest(x);pos=cs[i]+(x-cs[i])*.35;setHover(i);
  pill.style.transform=`translateX(${pos-pillW/2}px)`;
  btns.forEach((b,j)=>b.style.transform='');
 }
 nav.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  cache();settling=false;
  const x=e.clientX-navLeft;
  drag={id:e.pointerId,startX:e.clientX,moved:false,lastX:x,lastT:e.timeStamp,speed:0};
  nav.setPointerCapture?.(e.pointerId);
  nav.classList.add('dragging');
  if(reduced){paintInstant(x);return}
  if(!raf){pos=x;vel=0;stretch=1} /* fresh press starts under finger; re-press mid-settle keeps momentum */
  const ft=fingerTarget(x,0);target=ft.t;setHover(ft.i);kick();
 });
 nav.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const x=e.clientX-navLeft;
  if(Math.abs(e.clientX-drag.startX)>6)drag.moved=true;
  if(reduced){paintInstant(x);return}
  const dt=Math.max(1,e.timeStamp-drag.lastT)/1000;
  drag.speed=drag.speed*.6+Math.abs(x-drag.lastX)/dt*.4; /* smoothed finger speed px/s */
  drag.lastX=x;drag.lastT=e.timeStamp;
  const ft=fingerTarget(x,drag.speed);target=ft.t;setHover(ft.i);kick();
 });
 function finish(e,select){
  if(!drag||e.pointerId!==drag.id)return;
  const x=e.clientX-navLeft,i=nearest(x);drag=null;
  if(select){suppressClick=true;setTimeout(()=>suppressClick=false,350);navTo(btns[i].dataset.nav)}
  if(reduced||!select){if(raf)cancelAnimationFrame(raf),raf=0;cleanup();return}
  /* spring-settle pill into selected tab center, then fade out */
  target=cs[i];settling=true;setHover(i);kick();
 }
 nav.addEventListener('pointerup',e=>finish(e,true));
 nav.addEventListener('pointercancel',e=>finish(e,false));
 /* swallow the click that follows a pointer selection so navTo fires exactly once; keyboard clicks (no pointer) unaffected */
 nav.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopPropagation();suppressClick=false}},true);
 nav.addEventListener('contextmenu',e=>e.preventDefault());
})();

/* profile chip (bottom-left) + composer avatar open personalised dashboard */
document.addEventListener('click',e=>{
 if(e.target.closest('#logoutBtn')||e.target.closest('#chipMenuBtn'))return;
 if(e.target.closest('[data-open-dashboard]'))navTo('profile');
});
document.addEventListener('keydown',e=>{
 if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('[data-open-dashboard]')){e.preventDefault();navTo('profile')}
});
const TOPICS=['All','GPT','Claude','Agents','Voice AI','Video AI','Robots','Open Source'];
function syncTopics(){$$('#topics button').forEach(b=>b.classList.toggle('active',b.dataset.topic===topic));syncCapsule($('#topics'))}
TOPICS.forEach(t=>{const b=document.createElement('button');b.textContent=t;b.dataset.topic=t;if(t==='All')b.classList.add('active');
 b.onclick=()=>{topic=t;syncTopics();load(true)};$('#topics').append(b)});
/* search: live */
let searchT;
function runSearch(v){query=String(v||'').trim();
 if(query){topic='All';syncTopics();if(tab!=='foryou'){tab='foryou';$$('.tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab==='foryou'))}
  const box=$('#exploreResults');if(box){box.hidden=false;box.innerHTML='<div class="explore-results-head">Searching “'+esc(query)+'”…</div>'}}
 load(true)}
$('#search').addEventListener('input',e=>{clearTimeout(searchT);$('#clearSearch').hidden=!e.target.value;
 searchT=setTimeout(()=>runSearch(e.target.value),280)});
$('#searchForm').onsubmit=e=>{e.preventDefault();clearTimeout(searchT);runSearch($('#search').value)};
$('#clearSearch').onclick=()=>{$('#search').value='';query='';$('#clearSearch').hidden=true;renderExploreResults();load(true)};
$('#refreshBtn').onclick=()=>{load(true);toast('Feed refreshed')};
$('#more').onclick=()=>load();
window.__sentinelObs=new IntersectionObserver(es=>{if(es[0].isIntersecting&&!isPushAnimating()&&!panelIsOpen()&&(!exhausted||loopEnabled()))load()},{rootMargin:'600px'});window.__sentinelObs.observe($('#sentinel'));

/* verified badge: application + admin approval (supabase/verification.sql).
   AI founders/researchers/creators/companies apply with a proof link to an
   official account they control; admin checks it manually (and may ask for
   a code posted/DM'd from that account) before the blue ✓ is given. */
let myVerifyReq=undefined,adminVerifyReqs=null,verifyUnavailable=false,verifyFetching=false,verifyFor=null;
const verifyDate=d=>{const t=new Date(d);return isNaN(t)?'':t.toLocaleDateString([],{day:'numeric',month:'short',year:'numeric'})};
const verifyErrActivating=e=>/verification_requests|PGRST205|42P01|schema cache/i.test(String(e?.message||e));
const proofLinkHtml=u=>isValidProofUrl(u)?`<a href="${esc(String(u).trim())}" target="_blank" rel="noopener noreferrer">${esc(String(u).trim())}</a>`:esc(u||'—');
async function fetchVerification(){
 if(!user||demoMode||verifyFetching)return;
 if(verifyFor!==user.id){verifyFor=user.id;myVerifyReq=undefined;adminVerifyReqs=null;verifyUnavailable=false}
 verifyFetching=true;
 try{const rows=await api(`/rest/v1/verification_requests?select=*&user_id=eq.${user.id}&order=created_at.desc&limit=1`);
  myVerifyReq=rows?.[0]||null;verifyUnavailable=false;
 }catch(e){myVerifyReq=null;verifyUnavailable=verifyErrActivating(e)}
 if(myProfile.role==='admin'){
  try{adminVerifyReqs=await api(`/rest/v1/verification_requests?select=*&status=eq.pending&order=created_at.asc&limit=100`)}
  catch(e){adminVerifyReqs=[];if(verifyErrActivating(e))verifyUnavailable=true}
 }
 verifyFetching=false;
 if(!$('#dashboard').hidden&&dashTab==='overview')renderDashboard('overview');
}
function verifySectionHtml(){
 if(isVerified())return `<div class="dash-sec verify-sec"><h3>Get verified <span class="verified">✓</span></h3>
  <p><span class="verify-status approved">✓ You are verified</span></p>
  <p style="margin-top:10px">Your blue ✓ badge shows on your profile and posts — it confirms you are the real person/company behind this account.</p></div>`;
 const criteria=`<p>For AI founders, researchers, creators and companies. Add a proof link to an official account you control — official X, LinkedIn, or your website. The Neural team checks it manually and may ask you to post or DM a code from that official account before approving. Impersonation means the badge is removed and account action is taken.</p>`;
 if(!user)return `<div class="dash-sec verify-sec"><h3>Get verified ✓</h3>${criteria}
  <p style="margin-top:10px">Login first to apply for the verified badge.</p>
  <button type="button" class="primary" data-verify-login style="margin-top:14px">Login to apply</button></div>`;
 if(verifyFor!==user.id||myVerifyReq===undefined){fetchVerification();
  return `<div class="dash-sec verify-sec"><h3>Get verified ✓</h3><p>Checking your verification status…</p></div>`}
 const req=myVerifyReq;
 if(req?.status==='pending')return `<div class="dash-sec verify-sec"><h3>Get verified ✓</h3>
  <p><span class="verify-status pending">⏳ Pending review</span></p>
  <p style="margin-top:10px">Applied ${esc(verifyDate(req.created_at))} as ${esc(req.category||'')} — proof: ${proofLinkHtml(req.proof_url)}. We review manually; no need to apply again.</p></div>`;
 if(req?.status==='approved')return `<div class="dash-sec verify-sec"><h3>Get verified ✓</h3>
  <p><span class="verify-status approved">✓ Approved</span></p>
  <p style="margin-top:10px">Approved ${esc(verifyDate(req.reviewed_at||req.created_at))}. Refresh if your badge has not appeared yet.</p></div>`;
 if(verifyUnavailable)return `<div class="dash-sec verify-sec"><h3>Get verified ✓</h3>${criteria}
  <p style="margin-top:10px">Verification system activating, try again shortly.</p></div>`;
 const rejected=req?.status==='rejected'?`<p style="margin:10px 0"><span class="verify-status rejected">Previous request not approved</span> <span>(${esc(verifyDate(req.reviewed_at||req.created_at))}) — check your proof link and apply again.</span></p>`:'';
 return `<div class="dash-sec verify-sec"><h3>Get verified ✓</h3>${criteria}${rejected}
  <form id="verifyForm" class="edit-grid">
   <input id="vfName" maxlength="80" placeholder="Full name (as on official account)" value="${esc(myProfile.display_name||'')}" required>
   <select id="vfCategory" aria-label="Category">${VERIFY_CATEGORIES.map(c=>`<option>${esc(c)}</option>`).join('')}</select>
   <input id="vfProof" maxlength="500" placeholder="Proof link — https://x.com/you or LinkedIn / website" inputmode="url" required>
   <textarea id="vfNote" maxlength="500" rows="2" placeholder="Note (optional) — your AI company / role"></textarea>
   <button class="primary" id="vfSubmit">Apply for verification</button></form></div>`;
}
function adminVerifySectionHtml(){
 if(!user||myProfile.role!=='admin')return '';
 if(adminVerifyReqs===null){fetchVerification();
  return `<div class="dash-sec verify-sec"><h3>Verification requests</h3><p>Loading requests…</p></div>`}
 const list=adminVerifyReqs||[];
 return `<div class="dash-sec verify-sec"><h3>Verification requests${list.length?` <span class="verify-count">${list.length}</span>`:''}</h3>
  <p>Check the proof link matches the applicant. If in doubt, ask them to post/DM a code from that official account before approving.</p>
  ${verifyUnavailable?'<p style="margin-top:10px">Verification system activating, try again shortly.</p>'
   :list.length?list.map(r=>`<div class="verify-req">
    <div class="verify-req-head">${avatar('@'+(r.handle||'member'))}<div><b>${esc(r.full_name||r.handle||'Member')}</b><small>@${esc(r.handle||'')} · ${esc(r.category||'')} · ${esc(verifyDate(r.created_at))}</small></div></div>
    <p>Proof: ${proofLinkHtml(r.proof_url)}</p>${r.note?`<p>Note: ${esc(r.note)}</p>`:''}
    <div class="verify-actions"><button type="button" class="primary" data-verify-approve="${r.id}" data-verify-user="${esc(r.user_id||'')}">Approve ✓</button>
    <button type="button" class="verify-reject" data-verify-reject="${r.id}">Reject</button></div></div>`).join('')
   :'<p style="margin-top:10px">No pending requests. 🎉</p>'}</div>`;
}
async function reviewVerification(id,userId,approve,btn){
 const req=(adminVerifyReqs||[]).find(r=>r.id===id);if(!req)return;
 const card=btn.closest('.verify-req');card?.querySelectorAll('button').forEach(x=>x.disabled=true);
 try{
  if(approve){if(!userId)throw new Error('missing user');
   await api(`/rest/v1/profiles?id=eq.${userId}`,{method:'PATCH',body:JSON.stringify({verified:true})});}
  await api(`/rest/v1/verification_requests?id=eq.${id}`,{method:'PATCH',body:JSON.stringify({status:approve?'approved':'rejected',reviewed_at:new Date().toISOString()})});
  adminVerifyReqs=(adminVerifyReqs||[]).filter(r=>r.id!==id);
  logActivity((approve?'Approved verification for @':'Rejected verification for @')+(req.handle||'member'));
  toast(approve?`Approved ✓ @${req.handle||'member'} is now verified`:'Request rejected');
  renderDashboard('overview');
 }catch(err){card?.querySelectorAll('button').forEach(x=>x.disabled=false);
  toast(verifyErrActivating(err)?'Verification system activating, try again shortly':'Could not update request — try again')}
}
function wireVerification(){
 const loginBtn=$('#dashboard [data-verify-login]');if(loginBtn)loginBtn.onclick=openAuthModal;
 const vf=$('#verifyForm');
 if(vf)vf.onsubmit=async e=>{e.preventDefault();if(!user)return toast('Login first to apply');
  const full_name=$('#vfName').value.trim(),category=$('#vfCategory').value,
   proof_url=$('#vfProof').value.trim(),note=$('#vfNote').value.trim();
  if(!full_name)return toast('Enter your full name');
  if(!VERIFY_CATEGORIES.includes(category))return toast('Choose a category');
  if(!isValidProofUrl(proof_url))return toast('Proof link must be a valid https link to your official account');
  const btn=$('#vfSubmit');btn.disabled=true;btn.textContent='Sending…';
  try{const rows=await api('/rest/v1/verification_requests',{method:'POST',
    body:JSON.stringify({user_id:user.id,handle:myProfile.handle||emailName(),full_name,category,proof_url,note:note||null,status:'pending'})});
   myVerifyReq=rows?.[0]||{status:'pending',category,proof_url,created_at:new Date().toISOString()};
   logActivity('Applied for verified badge');toast('Verification request sent ✓');renderDashboard('overview');
  }catch(err){btn.disabled=false;btn.textContent='Apply for verification';
   toast(verifyErrActivating(err)?'Verification system activating, try again shortly':'Could not send request — try again')}};
 $$('#dashboard [data-verify-approve]').forEach(b=>b.onclick=()=>reviewVerification(+b.dataset.verifyApprove,b.dataset.verifyUser,true,b));
 $$('#dashboard [data-verify-reject]').forEach(b=>b.onclick=()=>reviewVerification(+b.dataset.verifyReject,null,false,b));
}

/* personalised dashboard */
let dashTab='overview',dashFollowers=null,dashAlerts=[];
const ALL_INTERESTS=['GPT','Claude','Gemini','Agents','Voice AI','Video AI','Robots','Open Source','Chips','Policy','AI Trends'];
function showDashboard(on,tabName){
 const d=$('#dashboard');
 if(on){hidePanelAnimated($('#alertsPanel'));hidePanelAnimated($('#messagesPanel'));hidePanelAnimated($('#settingsPanel'));hidePanelAnimated($('#communitiesPanel'));
  dashTab=tabName||dashTab;const wasIn=d.classList.contains('in')&&!d.hidden;
  d.hidden=false;
  /* header+tabs paint first; heavy body fills after the slide lands */
  renderDashboard(dashTab,!wasIn&&!reducedMotion());
  animatePanelIn(d);
  clearTimeout(d._fillT);
  d._fillT=setTimeout(()=>{if(!d.hidden&&!d.classList.contains('panel-exit')){renderDashboard(dashTab);refreshDashData()}},
   wasIn||reducedMotion()?0:430)}
 else{clearTimeout(d._fillT);d._dashGen=(d._dashGen||0)+1;hidePanelAnimated(d)}
 syncOverlayChrome();
}
async function refreshDashData(){
 if(!user||demoMode)return;
 const gen=$('#dashboard')._dashGen||0;
 const stale=()=>($('#dashboard')._dashGen||0)!==gen||$('#dashboard').hidden;
 try{const f=await api(`/rest/v1/follows?select=follower&followee=eq.${user.id}`);dashFollowers=f.length}catch{}
 recordFollowerSnapshot(dashFollowers);
 try{dashAlerts=await api(`/rest/v1/notifications?select=*&user_id=eq.${user.id}&order=created_at.desc&limit=30`)}catch{}
 try{const mine=await api(`/rest/v1/posts?select=*&author_id=eq.${user.id}&order=created_at.desc&limit=50`);
  if(mine?.length)store.set('neural_my_posts_'+userKey(),mine)}catch{}
 await fetchAnalytics(store.get('neural_my_posts_'+userKey(),[]));
 await fetchVerification();
 if(!stale())renderDashboard(dashTab);
}
function dashPosts(kind){
 const snaps=store.get('neural_snapshots_'+userKey(),{});
 if(kind==='posts')return store.get('neural_my_posts_'+userKey(),[]);
 const ids=kind==='liked'?[...liked]:[...saved];
 return ids.map(id=>postCache.get(id)||snaps[id]).filter(Boolean);
}
function renderDashboard(tabName='overview',light=false){
 dashTab=tabName;
 const prof={handle:emailName(),display_name:user?emailName():'Guest',bio:'',color:'#7c3aed',...getProfileLocal(),...myProfile};
 if(user)myProfile=prof;
 const h='@'+prof.handle,ints=getInterests(),acts=store.get('neural_activity_'+userKey(),[]);
 const mine=dashPosts('posts'),likedPosts=dashPosts('liked'),savedPosts=dashPosts('saved');
 const followers=dashFollowers??(user?base([...h].reduce((a,c)=>a+c.charCodeAt(0),0),9):0);
 const unread=store.get('neural_alerts_'+userKey(),[]).filter(a=>a&&!a.read).length;
 const stats=[[liked.size,'Liked'],[saved.size,'Saved'],[myVote?1:0,'Debate votes'],[reported.size,'Reports'],[acts.length,'Actions'],[unread,'Unread alerts']];
 let body='';
 const pin=pinnedPost(mine);
 if(dashTab==='overview'){
  body=`${pin?`<div class="dash-sec pinned-sec"><h3>📌 Pinned post</h3>${postHtml(pin)}</div>`:''}<div class="stat-grid">${stats.map(([n,l])=>`<div class="stat"><b>${fmt(n)}</b><span>${l}</span></div>`).join('')}</div>
  <div class="dash-sec" id="dashInterests"><h3>Your interests</h3><p>Pick topics — your For You feed ranks these first and generates more of them.</p>
   <div class="chips">${ALL_INTERESTS.map(t=>`<button class="chip ${ints.includes(t)?'on':''}" data-interest="${esc(t)}">${esc(t)}</button>`).join('')}</div>
   <p id="intsLine">${ints.length?'Personalised for: <b>'+ints.map(esc).join(', ')+'</b>':'No interests yet — feed is general AI trends.'}</p></div>
  <div class="dash-sec"><h3>Edit profile</h3><p>${user?'Saved to this device and your Supabase profile.':'Login to save your profile across devices.'}</p>
   <form id="editProfile" class="edit-grid">
    <input id="pfName" maxlength="50" placeholder="Display name" value="${esc(prof.display_name||'')}">
    <input id="pfHandle" maxlength="30" placeholder="handle (no @)" value="${esc(prof.handle||'')}">
    <textarea id="pfBio" maxlength="200" rows="3" placeholder="Bio — what AI do you build/follow?">${esc(prof.bio||'')}</textarea>
    <div class="color-row">${COLORS.map(c=>`<button type="button" class="color-dot ${prof.color===c?'on':''}" data-color="${c}" style="background:${c}" aria-label="Avatar colour"></button>`).join('')}</div>
    <button class="primary">Save profile</button></form></div>
  <div class="dash-sec"><h3>Following (${following.size})</h3>${following.size?[...following].map(x=>`<div class="who">${avatar(x)}<div><b>${esc(nameFor(x))}</b><small>${esc(x)}</small></div><button class="dm-mini-btn" data-dm="${esc(x)}" aria-label="Message ${esc(x)}" title="Message ${esc(x)}">✉</button><button class="follow-btn following" data-follow="${esc(x)}">Following</button></div>`).join(''):'<p>Not following anyone yet. Follow AI voices from the feed.</p>'}</div>
  ${verifySectionHtml()}${adminVerifySectionHtml()}`;
 }else if(dashTab==='analytics'){
  body=analyticsHtml({mine,acts,ints,followersKnown:dashFollowers});
  if(user&&!demoMode&&!dashAnalytics&&!analyticsFetching)
   fetchAnalytics(mine).then(()=>{if(!$('#dashboard').hidden&&dashTab==='analytics')renderDashboard('analytics')});
 }else if(dashTab==='activity'){
  const alerts=dashAlerts.map(a=>({text:a.body,at:a.created_at}));
  const all=[...alerts,...acts].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  body=`<div class="dash-sec"><h3>Alerts & activity</h3><p>Daily AI drop at 9:45 AM IST. Your actions and account alerts appear here.</p>
   <div class="activity">${all.length?all.map(a=>`<div>${esc(a.text)}<small>${relTime(a.at)} ago</small></div>`).join(''):'<div>No activity yet — like, follow, vote or post to start.</div>'}</div></div>`;
 }else if(dashTab==='highlights'){
  const snaps=store.get('neural_snapshots_'+userKey(),{});
  const ownById=new Map();[...mine,...Object.values(snaps).filter(x=>isOwnPost(x))].forEach(x=>ownById.set(x.id,x));
  const likeCount=x=>x.likes_count??x.like_count??(base(x.id,3)+(liked.has(x.id)?1:0));
  const top=[...ownById.values()].filter(x=>!pin||x.id!==pin.id)
   .sort((a,b)=>likeCount(b)-likeCount(a)).slice(0,5);
  const list=[...(pin?[pin]:[]),...top];
  body=list.length?`<div class="dash-sec highlights-head"><h3>✦ Highlights</h3><p>Your pinned post and most-liked takes.</p></div>`+list.map(postHtml).join('')
   :'<div class="empty">Pin a post or get likes to build Highlights.</div>';
 }else{
  const list=dashTab==='posts'?(pin?[pin,...mine.filter(x=>x.id!==pin.id)]:mine)
   :dashTab==='liked'?likedPosts:savedPosts.filter(p=>inActiveBookmarkFolder(p.id));
  body=(dashTab==='saved'?`<div class="bookmark-folders dash-folders" aria-label="Bookmark folders">${bookmarkFoldersHtml()}</div>`:'')
   +(list.length?list.map(postHtml).join('')
   :`<div class="empty">${dashTab==='saved'?'Nothing in this folder yet — save a post, then tap 📁 to file it here.':'No '+dashTab+' posts yet.'}</div>`);
 }
 $('#dashboard').innerHTML=`
  <div class="dash-cover" id="dashCover" ${safeHttpsUrl(prof.cover_url)?`style="background-image:url('${esc(safeHttpsUrl(prof.cover_url))}')"`:''}>
   <button type="button" class="push-back-btn" data-dash-close aria-label="Back to feed">←</button>
   <button type="button" class="cam-btn cam-cover" data-upload-photo="cover" title="Upload cover photo" aria-label="Upload cover photo">📷<span>Cover</span></button>
   <input type="file" id="coverFile" accept="image/*" hidden aria-label="Choose cover photo">
  </div>
  <div class="dash-head"><div class="dash-avatar-wrap"><div class="dash-avatar" id="dashAvatar" style="background:${esc(prof.color||colorFor(h))}">${safeHttpsUrl(prof.avatar_url)?`<img src="${esc(safeHttpsUrl(prof.avatar_url))}" alt="Profile photo" loading="lazy" decoding="async">`:esc((prof.display_name||prof.handle||'?')[0].toUpperCase())}</div>
   <button type="button" class="cam-btn cam-avatar" data-upload-photo="avatar" title="Upload profile photo" aria-label="Upload profile photo">📷</button>
   <input type="file" id="avatarFile" accept="image/*" hidden aria-label="Choose profile photo"></div>
   <div class="dash-actions"><button type="button" class="photo-btn" data-share-profile>↗ Share profile</button>
   ${isVerified()?'<span class="verified-chip">✓ Verified</span>':''}</div>
   <h2>${esc(prof.display_name||prof.handle)} ${verifiedBadge()}</h2><div class="dash-handle">${esc(h)}${user&&user.email?' · '+esc(user.email):user?'':' · guest dashboard'}</div>
   <p class="dash-bio">${esc(prof.bio||'AI trends, agents, models — personalised Neural dashboard.')}</p>
   <div class="dash-counts"><span><b>${following.size}</b> Following</span><span><b>${fmt(followers)}</b> Followers</span><span><b>${mine.length}</b> Posts</span><span><b id="intsCount">${ints.length}</b> Interests</span></div></div>
  <nav class="dash-tabs">${[['overview','Overview'],['posts','Posts'],['highlights','Highlights'],['analytics','Analytics'],['liked','Liked'],['saved','Saved'],['activity','Activity']].map(([k,l])=>`<button data-dashtab="${k}" class="${dashTab===k?'on':''}">${l}</button>`).join('')}</nav>
  ${light?'<div class="dash-body-skel" aria-hidden="true"><div class="skeleton"><div class="sk-lines"><div class="sk sk-line" style="width:42%"></div><div class="sk sk-line" style="width:88%"></div><div class="sk sk-line" style="width:64%"></div></div></div></div>':body}`;
 syncCapsule($('.dash-tabs'));
 $$('#dashboard [data-dashtab]').forEach(b=>b.onclick=()=>{
   const from=capsuleFrom($('.dash-tabs'));
   renderDashboard(b.dataset.dashtab);
   syncCapsule($('.dash-tabs'),{from})});
 $$('#dashboard [data-interest]').forEach(b=>b.onclick=()=>{
   const cur=new Set(getInterests());cur.has(b.dataset.interest)?cur.delete(b.dataset.interest):cur.add(b.dataset.interest);
   store.set('neural_interests_'+userKey(),[...cur]);logActivity('Updated interests: '+([...cur].join(', ')||'none'));
   b.classList.toggle('on',cur.has(b.dataset.interest));
   b.classList.remove('chip-pop');void b.offsetWidth;b.classList.add('chip-pop');
   const cnt=$('#intsCount');if(cnt)cnt.textContent=cur.size;
   const line=$('#intsLine');if(line)line.innerHTML=cur.size?'Personalised for: <b>'+[...cur].map(esc).join(', ')+'</b>':'No interests yet — feed is general AI trends.';
   toast('For You personalised ✦')});
 let chosenColor=prof.color||COLORS[0];
 $$('#dashboard [data-color]').forEach(b=>b.onclick=()=>{chosenColor=b.dataset.color;$$('#dashboard [data-color]').forEach(x=>x.classList.toggle('on',x===b))});
 const pfPhoto=$('#avatarFile'),pfCover=$('#coverFile');
 $$('#dashboard [data-upload-photo]').forEach(b=>b.onclick=()=>{const inp=b.dataset.uploadPhoto==='cover'?pfCover:pfPhoto;if(inp)inp.click()});
 const previewAndSave=(file,kind)=>{if(!file)return;
  if(file.type&&file.type.startsWith('image/')){const url=URL.createObjectURL(file);
   if(kind==='cover'){const el=$('#dashCover');if(el)el.style.backgroundImage=`url('${url}')`}
   else{const el=$('#dashAvatar');if(el)el.innerHTML=`<img src="${url}" alt="Profile photo preview" decoding="async">`}
   toast('Preview shown — saving…')}
  uploadProfilePhoto(file,kind)};
 if(pfPhoto)pfPhoto.onchange=()=>previewAndSave(pfPhoto.files[0],'avatar');
 if(pfCover)pfCover.onchange=()=>previewAndSave(pfCover.files[0],'cover');
 $$('#dashboard [data-remove-photo]').forEach(b=>b.onclick=async()=>{
   myProfile={...myProfile,[b.dataset.removePhoto==='cover'?'cover_url':'avatar_url']:''};
   store.set('neural_profile_'+userKey(),myProfile);if(user)await saveProfileRemote();
   renderAuth();renderDashboard('overview');load(true);toast('Removed')});
 $$('#dashboard [data-share-profile]').forEach(b=>b.onclick=shareProfile);
 const form=$('#editProfile');
 if(form)form.onsubmit=async e=>{e.preventDefault();
   myProfile={...prof,display_name:$('#pfName').value.trim()||prof.display_name,
    handle:$('#pfHandle').value.trim().replace(/^@/,'').replace(/[^a-zA-Z0-9_]/g,'')||prof.handle,
    bio:$('#pfBio').value.trim(),color:chosenColor};
   await saveProfileRemote();logActivity('Updated profile');renderAuth();renderDashboard('overview')};
 wireVerification();
 wireBookmarkFolders($('#dashboard .dash-folders'),()=>renderDashboard('saved'));
 if(dashScrollTarget&&Date.now()<dashScrollUntil&&dashTab==='overview')
  requestAnimationFrame(()=>applyDashScroll(false));
}
$('#dashboard').addEventListener('click',feedClick);


/* live alerts: in-app push simulation + Supabase polling (notifications
   and new followed/interest posts). Real posts/alerts merge with the
   simulated live stream; everything is labelled by source. */
let alerts=[],alertsPaused=store.get('neural_alerts_paused',false),alertTick=0,pendingLive=[];
let alertFirstTimer=null,alertTimer=null,alertPollTimer=null,alertSeen=new Set();
const alertStoreKey=()=>'neural_alerts_'+userKey();
const unreadAlerts=()=>alerts.filter(a=>!a.read).length;
function saveAlerts(){store.set(alertStoreKey(),alerts.slice(0,100))}
function updateAlertBadge(){const n=unreadAlerts();
 $$('[data-alert-badge]').forEach(b=>{b.hidden=!n;b.textContent=n>99?'99+':n});
 $$('[data-nav="alerts"]').forEach(b=>b.setAttribute('aria-label',n?`Alerts, ${n} unread`:'Alerts'));}
function alertTime(at){const d=new Date(at);return relTime(at)+(relTime(at)==='now'?'':' ago')+' · '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}
/* v20261228h: browser notifications ON/OFF. Neural has no web-push
   subscription/server record — pop-ups are local Notification API calls
   while the tab is hidden — so OFF is a persisted local preference that
   stops every pop-up and stops the Enable prompt nagging. Defensive
   unsubscribe covers any push subscription a future build may add.
   Browser permission itself cannot be revoked from JS; we say so. */
function browserNotifyOn(){return 'Notification' in window&&Notification.permission==='granted'&&getSettings().browserNotify}
async function toggleBrowserNotify(){
 if(!('Notification' in window)){toast('Browser notifications unavailable on this browser');return}
 if(browserNotifyOn()){
  saveSettings({browserNotify:false});
  try{const reg=await navigator.serviceWorker?.ready;const sub=await reg?.pushManager?.getSubscription();if(sub)await sub.unsubscribe()}catch{}
  renderAlerts();renderSettings();toast('Browser notifications off 🔕');return}
 if(Notification.permission==='denied'){toast('Notifications are blocked in your browser settings — allow Neural there to turn them on');renderAlerts();renderSettings();return}
 const perm=await Notification.requestPermission();
 saveSettings({browserNotify:perm==='granted'});
 renderAlerts();renderSettings();
 toast(perm==='granted'?'Browser notifications on 🔔':'Browser notifications not enabled');
}
function renderAlerts(){
 const list=$('#alertsList');if(!list)return;
 const ints=getInterests();
 $('#alertsStatus').textContent=alertsPaused?'Live push paused — resume to keep new takes flowing.'
  :`Live · new ${following.size?'posts from '+[...following].join(', '):ints.length?'takes in '+ints.join(', '):'AI takes'} pushed every ~45s${user?' · Supabase checked every 30s':''}.`;
 $('#alertPauseBtn').textContent=alertsPaused?'Resume live':'Pause live';
 const nb=$('#alertNotifyBtn');
 nb.textContent=!('Notification' in window)?'Browser notifications unavailable'
  :Notification.permission==='denied'?'Browser notifications blocked'
  :browserNotifyOn()?'🔔 Notifications on · Turn off'
  :Notification.permission==='granted'?'🔕 Notifications off · Turn on':'Enable browser notifications';
 nb.disabled=!('Notification' in window);
 nb.setAttribute('aria-pressed',browserNotifyOn()?'true':'false');
 $('#alertMarkAllBtn').disabled=!unreadAlerts();
 list.innerHTML=alerts.length?alerts.map(a=>`<article class="alert-item ${a.read?'':'unread'}" data-alert-id="${esc(a.id)}" tabindex="0" role="button" aria-label="${esc(a.title)}">
   ${a.author?avatar(a.author):'<div class="avatar alert-icon">🔔</div>'}
   <div class="alert-main"><div class="alert-top"><b>${esc(a.title)}</b>${a.read?'':'<span class="unread-dot" aria-label="Unread"></span>'}</div>
   <p>${esc(a.body)}</p><small>${esc(a.topic||'AI')} · ${esc(a.source||'Live')} · <time datetime="${esc(a.at)}" title="${esc(new Date(a.at).toLocaleString())}">${alertTime(a.at)}</time></small></div>
   ${a.read?'':'<button type="button" class="alert-read-btn" data-alert-read="'+esc(a.id)+'">Mark read</button>'}
  </article>`).join('')
  :'<div class="empty">No alerts yet — follow AI voices or pick interests in Dashboard, and live takes will land here.</div>';
 list.querySelectorAll('[data-alert-read]').forEach(b=>b.onclick=e=>{e.stopPropagation();markAlertRead(b.dataset.alertRead)});
 list.querySelectorAll('.alert-item').forEach(el=>{
  const open=()=>openAlert(el.dataset.alertId);
  el.onclick=open;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}}});
 updateAlertBadge();
}
/* overlay chrome: panels (Messages/Settings/Alerts) own the screen —
   no new-post pill, no live-alert toasts over them (badge still counts);
   DM thread also hides bottom nav + chatbot FAB via body classes. */
function panelIsOpen(){return ['#dashboard','#messagesPanel','#settingsPanel','#alertsPanel','#communitiesPanel'].some(sel=>!panelGone($(sel)))}
function syncOverlayChrome(){
 const mp=$('#messagesPanel');
 if(panelGone(mp))document.body.classList.remove('dm-thread-open');
 const open=panelIsOpen();
 const exiting=['#dashboard','#messagesPanel','#settingsPanel','#alertsPanel','#communitiesPanel'].some(sel=>{const el=$(sel);return el&&el.classList.contains('panel-exit')});
 document.body.classList.toggle('panel-open',open||exiting);
 if(open){const box=$('#alertToasts');if(box)box.innerHTML=''}
 updateNewPill();
}
function showAlerts(on){
 const p=$('#alertsPanel');
 if(on){hidePanelAnimated($('#dashboard'));hidePanelAnimated($('#messagesPanel'));hidePanelAnimated($('#settingsPanel'));hidePanelAnimated($('#communitiesPanel'));
  p.hidden=false;renderAlerts();animatePanelIn(p)}
 else hidePanelAnimated(p);
 syncOverlayChrome();
}
function alertToast(a){
 if(panelIsOpen())return; /* queued silently in Alerts; badge already updated */
 const box=$('#alertToasts');const el=document.createElement('div');el.className='alert-toast';el.setAttribute('role','button');el.tabIndex=0;
 el.innerHTML=`${a.author?avatar(a.author):'<div class="avatar alert-icon">🔔</div>'}<div><b>${esc(a.title)}</b><p>${esc(a.body)}</p><small>Live alert · tap to open</small></div><button type="button" aria-label="Dismiss alert">×</button>`;
 const dismiss=()=>{el.classList.add('out');setTimeout(()=>el.remove(),250)};
 el.querySelector('button').onclick=e=>{e.stopPropagation();dismiss()};
 el.onclick=()=>{dismiss();navTo('alerts');markAlertRead(a.id)};
 box.appendChild(el);requestAnimationFrame(()=>el.classList.add('show'));
 setTimeout(dismiss,6500);
 while(box.children.length>3)box.firstChild.remove();
}
function addAlert(a,{notify=true}={}){
 if(alerts.some(x=>x.id===a.id||(a.body&&x.body===a.body&&Date.now()-new Date(x.at)<864e5)))return null;
 const alert={id:a.id||('live-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)),kind:a.kind||'post',
  title:a.title,body:a.body,author:a.author||null,topic:a.topic||'AI Trends',source:a.source||'Live push',
  post:a.post||null,remoteId:a.remoteId||null,at:a.at||new Date().toISOString(),read:!!a.read};
 alerts.unshift(alert);alerts=alerts.slice(0,100);saveAlerts();renderAlerts();
 if(notify&&!alert.read){alertToast(alert);
  if(browserNotifyOn()&&document.hidden){
   try{new Notification('Neural: '+alert.title,{body:alert.body})}catch{}}}
 return alert;
}
async function markAlertRead(id){
 const a=alerts.find(x=>x.id===id);if(!a||a.read)return;a.read=true;saveAlerts();renderAlerts();
 if(a.remoteId&&user&&!demoMode){try{await api(`/rest/v1/notifications?id=eq.${a.remoteId}`,{method:'PATCH',body:JSON.stringify({is_read:true})})}catch{}}
}
async function markAllAlertsRead(){
 const remote=alerts.filter(a=>!a.read&&a.remoteId).map(a=>a.remoteId);
 alerts.forEach(a=>a.read=true);saveAlerts();renderAlerts();toast('All alerts marked read');
 if(remote.length&&user&&!demoMode){try{await api(`/rest/v1/notifications?id=in.(${remote.join(',')})`,{method:'PATCH',body:JSON.stringify({is_read:true})})}catch{}}
}
function openAlert(id){
 const a=alerts.find(x=>x.id===id);if(!a)return;markAlertRead(id);
 if(a.post){showAlerts(false);$$('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav==='home'));
  if(!document.querySelector(`.post[data-id="${a.post.id}"]`))$('#feed').insertAdjacentHTML('afterbegin',postHtml(a.post));
  const el=document.querySelector(`.post[data-id="${a.post.id}"]`);
  el?.classList.add('live-new');el?.scrollIntoView({behavior:'smooth',block:'center'});}
}
function updateNewPill(){const p=$('#newPostsPill');if(!p)return;
 const feedView=!panelIsOpen()&&panelGone($('#dashboard'));
 p.hidden=!pendingLive.length||!feedView;
 p.textContent=`↑ ${pendingLive.length} new post${pendingLive.length===1?'':'s'}`}
function pushLivePost(post){
 if(!post)return;postCache.set(post.id,post);shownContent.add(normContent(post.content));alertSeen.add(normContent(post.content));
 if(!pool.some(x=>x.id===post.id))pool.unshift(post);
 const feedVisible=panelGone($('#alertsPanel'))&&panelGone($('#dashboard'))&&panelGone($('#messagesPanel'))&&panelGone($('#settingsPanel'));
 const matchesView=(tab==='foryou'||(tab==='following'&&following.has(post.author_label)))&&!query&&(topic==='All'||post.topic===topic);
 if(feedVisible&&matchesView&&scrollY<700&&!document.querySelector(`.post[data-id="${post.id}"]`)){
  $('#feed').insertAdjacentHTML('afterbegin',postHtml(post));
  $('#feed').firstElementChild?.classList.add('live-new');setEnd('');
 }else if(!document.querySelector(`.post[data-id="${post.id}"]`)&&!pendingLive.some(x=>x.id===post.id)){
  pendingLive.unshift(post);updateNewPill();}
}
function pushSimulatedLive(){
 if(isPushAnimating())return;
 if(alertsPaused||document.hidden)return;
 alertTick++;
 const ints=getInterests();
 const useFollowing=following.size&&(!ints.length||alertTick%2===1);
 const authors=useFollowing?[...following]:null;
 const topicSel=!useFollowing&&ints.length?ints[alertTick%ints.length]:null;
 const seqStart=store.get('neural_alert_seq',3000000);
 const seen=new Set([...alertSeen,...shownContent]);
 const batch=makeGeneratedBatch({count:1,topic:topicSel,authors,seen,seqStart,seedStart:Math.floor(Math.random()*60),interests:ints});
 store.set('neural_alert_seq',batch.seq);
 const post=batch.posts[0];if(!post)return;
 post.created_at=new Date().toISOString();
 const title=`AI take in ${post.topic}`;
 addAlert({title,body:post.content,author:post.author_label,topic:post.topic,source:'Live push · AI-generated',post});
 pushLivePost(post);
}
async function pollSupabaseAlerts(){
 if(document.hidden||isPushAnimating())return; /* hidden tab = no polling load */
 if(!user||demoMode)return;
 try{const rows=await api(`/rest/v1/notifications?select=*&user_id=eq.${user.id}&order=created_at.desc&limit=30`);
  dashAlerts=rows||[];
  [...(rows||[])].reverse().forEach(n=>addAlert({id:'remote-'+n.id,remoteId:n.id,kind:'account',
   title:'Neural alert',body:n.body,topic:'Account',source:'Supabase',at:n.created_at,read:n.is_read},{notify:!n.is_read&&Date.now()-new Date(n.created_at)<120000}));
 }catch{}
 const sinceKey='neural_alert_post_since_'+userKey();
 const since=store.get(sinceKey,null);
 if(!since){store.set(sinceKey,new Date().toISOString());return}
 const ints=getInterests();const queries=[];
 const encList=list=>list.map(h=>encodeURIComponent('"'+String(h).replace(/"/g,'')+'"')).join(',');
 if(following.size)queries.push(`/rest/v1/posts?select=*&created_at=gt.${encodeURIComponent(since)}&author_label=in.(${encList([...following])})&order=created_at.asc&limit=20`);
 if(ints.length)queries.push(`/rest/v1/posts?select=*&created_at=gt.${encodeURIComponent(since)}&topic=in.(${encList(ints)})&order=created_at.asc&limit=20`);
 let newest=since;
 for(const q of queries){try{const rows=await api(q);
  (rows||[]).forEach(p=>{if(p.created_at>newest)newest=p.created_at;
   if(p.author_id===user.id)return;
   const a=addAlert({id:'post-'+p.id,title:`${p.author_label||'Someone'} just posted`,body:p.content,
    author:p.author_label,topic:p.topic,source:'Supabase live',post:p,at:p.created_at});
   if(a)pushLivePost(p);});
 }catch{}}
 store.set(sinceKey,newest>since?newest:new Date().toISOString());
}
function scheduleAlerts(){
 clearTimeout(alertFirstTimer);clearInterval(alertTimer);clearInterval(alertPollTimer);
 pollSupabaseAlerts();
 alertPollTimer=setInterval(pollSupabaseAlerts,30000);
 if(alertsPaused)return;
 alertFirstTimer=setTimeout(()=>{pushSimulatedLive();
  alertTimer=setInterval(pushSimulatedLive,45000)},18000);
}
function initAlerts(){
 const stored=store.get(alertStoreKey(),null);
 alerts=Array.isArray(stored)?stored:[];
 if(!stored){alerts=[{id:'welcome-'+userKey(),kind:'system',title:'Live alerts are on 🔔',
  body:'New posts from voices you follow and topics you pick will be pushed here — and into your feed — as they drop.',
  author:null,topic:'Neural',source:'Live push',post:null,remoteId:null,at:new Date().toISOString(),read:false}];
  saveAlerts();}
 renderAlerts();scheduleAlerts();
}
$('#alertMarkAllBtn').onclick=markAllAlertsRead;
$('#alertCloseBtn').onclick=()=>navTo('home');
$('#alertPauseBtn').onclick=()=>{alertsPaused=!alertsPaused;store.set('neural_alerts_paused',alertsPaused);
 renderAlerts();scheduleAlerts();toast(alertsPaused?'Live alerts paused':'Live alerts resumed 🔔')};
$('#alertNotifyBtn').onclick=toggleBrowserNotify;
$('#newPostsPill').onclick=()=>{
 showMessages(false);showAlerts(false);showSettings(false);showDashboard(false);
 $$('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav==='home'));
 const posts=[...pendingLive].reverse();pendingLive=[];updateNewPill();
 posts.forEach(p=>{if(!document.querySelector(`.post[data-id="${p.id}"]`))$('#feed').insertAdjacentHTML('afterbegin',postHtml(p))});
 $('#feed').firstElementChild?.classList.add('live-new');
 window.scrollTo({top:0,behavior:'smooth'});};

/* sidebar */
$('#trending').innerHTML=TRENDS.map(([t,n])=>`<button class="trend" data-trend="${esc(t.replace('#',''))}"><div><small>AI · Trending</small><b>${esc(t)}</b><small>${n}</small></div></button>`).join('');
$$('#trending [data-trend]').forEach(b=>b.onclick=()=>{$('#search').value=b.dataset.trend;$('#clearSearch').hidden=false;runSearch(b.dataset.trend);window.scrollTo({top:0,behavior:'smooth'})});
$('#whoFollow').innerHTML=PERSONAS.map(([h,n,d])=>`<div class="who">${avatar(h)}<div><b>${n}</b><small>${h} · ${d}</small></div><button class="dm-mini-btn" data-dm="${h}" aria-label="Message ${h}" title="Message ${h}">✉</button><button class="follow-btn ${following.has(h)?'following':''}" data-follow="${h}">${following.has(h)?'Following':'Follow'}</button></div>`).join('');
$('#whoFollow').addEventListener('click',e=>{const b=e.target.closest('[data-follow]');if(b)toggleFollow(b)});
renderPoll();
/* dark / light toggle (persisted; initial theme set in index.html head) */
function syncThemeBtn(){const t=document.documentElement.dataset.theme||'dark';
 const b=$('#themeBtn');if(b){b.textContent=t==='dark'?'☀':'🌙';b.title=t==='dark'?'Switch to light':'Switch to dark'}}
$('#themeBtn').onclick=()=>{const next=(document.documentElement.dataset.theme==='dark')?'light':'dark';
 document.documentElement.dataset.theme=next;localStorage.setItem('neural_theme',next);syncThemeBtn();
 if(typeof saveSettings==='function')saveSettings({theme:next});
 toast(next==='light'?'Light theme ☀':'Dark theme 🌙')};
syncThemeBtn();
try{hydrateCachedUser();if(user)renderAuth()}catch(e){console.warn('auth paint',e)} /* no login flash; never block boot */
load(true); /* feed first: never wait on auth/alerts/DM to paint */
restoreSession().catch(()=>{}).then(async()=>{
 /* Each step isolated: a cosmetic failure must never stop the feed. */
 try{await fetchVerifiedHandles()}catch(e){}
 try{renderAuth()}catch(e){console.warn('renderAuth',e)}
 try{initAlerts()}catch(e){console.warn('initAlerts',e)}
 try{initDM()}catch(e){console.warn('initDM',e)}
 if(user)load(true); /* re-paint with following/muted/verified state */
 try{handleProfileHash()}catch(e){}
 try{
  if(sessionStorage.getItem('neural_recovery')){
   sessionStorage.removeItem('neural_recovery');
   const np=prompt('Set a new password for Neural (8+ characters):');
   if(np&&np.length>=8&&token){
    const r=await fetch(cfg.SUPABASE_URL+'/auth/v1/user',{method:'PUT',
     headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},
     body:JSON.stringify({password:np})});
    toast(r.ok?'Password updated ✓ You are logged in':'Password update failed — request a new reset link');
   }else if(np)toast('Password too short — request a new reset link');
  }
 }catch(e){}
 try{ /* PWA shortcuts: ?compose=1, ?nav=messages|communities */
  const qp=new URLSearchParams(location.search);
  if(qp.get('compose')==='1'){navTo('home');setTimeout(()=>$('#postText')?.focus(),350)}
  else if(['messages','communities','alerts','saved','profile'].includes(qp.get('nav')))navTo(qp.get('nav'));
 }catch(e){}
});

/* premium phase 3: DMs — real members via Supabase messages table
   (supabase/premium_phase3_dm.sql), AI voices chat locally and are
   always labelled AI. Private chat: no AI-only guard, light spam check. */
const DM_AI_VOICES=['@ModelWatch','@AgentDaily','@OpenWeights','@SafetySignal','@GeminiLab','@VoiceLab','@VideoForge','@RoboDaily'];
const DM_SPAM=/\b(buy now|free followers|guaranteed profit|click here|dm me for|whatsapp me|crypto giveaway|double your money)\b|bit\.ly\/|t\.me\//i;
let dmRemote=[],dmThread=null,dmPollTimer=null,dmUnavailable=false,dmTyping=false,dmFor=null,dmSig='',dmFocus=false;
const dmLocalKey=()=>'neural_dm_local_'+userKey();
const dmPeopleKey=()=>'neural_dm_people_'+userKey();
const getDmLocal=()=>store.get(dmLocalKey(),{});
const saveDmLocal=m=>store.set(dmLocalKey(),m);
const isAiVoice=h=>DM_AI_VOICES.includes(h)||!!NAMES[h]&&h!=='@Ishan';
function dmPeople(){return store.get(dmPeopleKey(),[])}
function rememberDmPerson(handle,authorId){
 if(!handle||handle===myHandle())return;
 const list=dmPeople().filter(x=>x.handle!==handle);
 list.unshift({handle,authorId:authorId||null});store.set(dmPeopleKey(),list.slice(0,60));}
function dmUnreadCount(){
 let n=0;
 if(user)n+=dmRemote.filter(m=>m.recipient_id===user.id&&!m.read_at).length;
 const local=getDmLocal();
 Object.values(local).forEach(msgs=>{n+=(msgs||[]).filter(m=>m.from==='them'&&!m.read).length});
 return n;}
function updateDmBadge(){const n=dmUnreadCount();
 $$('[data-dm-badge]').forEach(b=>{b.hidden=!n;b.textContent=n>99?'99+':n});
 $$('[data-nav="messages"]').forEach(b=>b.setAttribute('aria-label',n?`Messages, ${n} unread`:'Messages'));
 const top=$('#dmTopBtn');if(top)top.setAttribute('aria-label',n?`Messages, ${n} unread`:'Messages');}
function dmConversations(){
 const map=new Map();
 const ensure=(handle,authorId)=>{if(!map.has(handle))map.set(handle,{handle,authorId:authorId||null,last:null,lastAt:'',unread:0,ai:isAiVoice(handle)});
  const c=map.get(handle);if(authorId&&!c.authorId)c.authorId=authorId;return c};
 dmPeople().forEach(x=>ensure(x.handle,x.authorId));
 if(user)dmRemote.forEach(m=>{
  const mine=m.sender_id===user.id;
  const handle=mine?(m.recipient_handle||'@member'):(m.sender_handle||'@member');
  const otherId=mine?m.recipient_id:m.sender_id;
  const c=ensure(handle.startsWith('@')?handle:'@'+handle,otherId);
  if(!c.lastAt||m.created_at>c.lastAt){c.last=m.content;c.lastAt=m.created_at;c.lastMine=mine}
  if(!mine&&!m.read_at)c.unread++;});
 const local=getDmLocal();
 Object.entries(local).forEach(([handle,msgs])=>{
  if(!msgs?.length)return;const c=ensure(handle);
  const last=msgs[msgs.length-1];
  if(!c.lastAt||last.at>c.lastAt){c.last=last.content;c.lastAt=last.at;c.lastMine=last.from==='me'}
  c.unread+=msgs.filter(m=>m.from==='them'&&!m.read).length;});
 DM_AI_VOICES.slice(0,4).forEach(h=>ensure(h));
 return [...map.values()].sort((a,b)=>String(b.lastAt).localeCompare(String(a.lastAt)));}
function dmTime(at){if(!at)return'';const d=new Date(at),now=new Date();
 const sameDay=d.toDateString()===now.toDateString();
 return sameDay?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
  :d.toLocaleDateString([],{day:'numeric',month:'short'})+' · '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});}
function showMessages(on){
 const p=$('#messagesPanel');if(!p)return;
 if(on){hidePanelAnimated($('#dashboard'));hidePanelAnimated($('#alertsPanel'));hidePanelAnimated($('#settingsPanel'));hidePanelAnimated($('#communitiesPanel'));
  p.hidden=false;renderMessages();fetchDmRemote();animatePanelIn(p)}
 else hidePanelAnimated(p);
 syncOverlayChrome();
}
function renderMessages(){
 const p=$('#messagesPanel');if(!p)return;
 document.body.classList.toggle('dm-thread-open',!panelGone(p)&&!!dmThread&&!!user);
 syncOverlayChrome();
 if(p.hidden)return;
 if(!user){p.innerHTML=`<div class="dm-wrap"><div class="dm-head"><h2>✉ Messages</h2><button type="button" class="dm-close" data-dm-close aria-label="Close messages">✕</button></div>
  <div class="dm-empty"><div class="dm-empty-ic">✉</div><h3>Login to message</h3>
  <p>Chat privately with AI builders, creators and Neural's AI voices.</p>
  <button type="button" class="primary" data-dm-login>Sign in</button></div></div>`;
  p.querySelector('[data-dm-login]').onclick=openAuthModal;return}
 if(dmThread)return renderDmThread();
 const convs=dmConversations();
 p.innerHTML=`<div class="dm-wrap">
  <div class="dm-head"><div><h2>✉ Messages</h2><p>Private chats with members & AI voices ✦</p></div>
  <button type="button" class="dm-close" data-dm-close aria-label="Close messages">✕</button></div>
  ${dmUnavailable?'<div class="dm-note">Member DMs are activating — AI voice chats work right now ✦</div>':''}
  <div class="dm-list">${convs.map(c=>`
   <button type="button" class="dm-conv ${c.unread?'unread':''}" data-dm-open="${esc(c.handle)}" data-author="${c.authorId||''}">
    ${avatar(c.handle)}
    <span class="dm-conv-main"><span class="dm-conv-top"><b>${esc(nameFor(c.handle))}</b>${c.ai?'<span class="badge" title="AI voice">✦</span>':verifiedHandles.has(c.handle)?'<span class="verified" title="Verified on Neural">✓</span>':''}<span class="handle">${esc(c.handle)}</span><time>${c.lastAt?relTime(c.lastAt):''}</time></span>
    <span class="dm-conv-last">${c.last?esc((c.lastMine?'You: ':'')+c.last):(c.ai?'Say hi to this AI voice ✦':'Start the conversation')}</span></span>
    ${c.unread?`<span class="dm-unread-dot" aria-label="${c.unread} unread">${c.unread>9?'9+':c.unread}</span>`:''}
   </button>`).join('')}</div>
  <p class="dm-foot">Tap ✉ on any post to message its author.</p></div>`;
 p.querySelector('[data-dm-close]').onclick=()=>navTo('home');
 p.querySelectorAll('[data-dm-open]').forEach(b=>b.onclick=()=>openDmThread(b.dataset.dmOpen,b.dataset.author||null));
}
function dmThreadMessages(){
 const t=dmThread;if(!t)return[];
 if(t.ai){const local=getDmLocal();return (local[t.handle]||[]).map(m=>({id:m.id,content:m.content,at:m.at,mine:m.from==='me',read:m.read}))}
 return dmRemote.filter(m=>(m.sender_id===user.id&&m.recipient_id===t.authorId)||(m.sender_id===t.authorId&&m.recipient_id===user.id))
  .sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)))
  .map(m=>({id:m.id,content:m.content,at:m.created_at,mine:m.sender_id===user.id,read:!!m.read_at}));}
function renderDmThread(){
 const p=$('#messagesPanel'),t=dmThread;if(!p||!t)return;
 const msgs=dmThreadMessages();
 p.innerHTML=`<div class="dm-wrap dm-thread-wrap">
  <div class="dm-thread-head">
   <button type="button" class="dm-back" data-dm-back aria-label="Back to messages">←</button>
   ${avatar(t.handle)}
   <div class="dm-thread-who"><b>${esc(nameFor(t.handle))} ${t.ai?'<span class="badge" title="AI voice">✦</span>':verifiedHandles.has(t.handle)?'<span class="verified" title="Verified on Neural">✓</span>':''}</b>
   <small>${esc(t.handle)}${t.ai?' · AI voice — replies are AI-generated':''}</small></div>
  </div>
  <div class="dm-thread" id="dmThreadScroll">
   ${msgs.length?msgs.map(m=>`<div class="dm-row ${m.mine?'mine':'theirs'}"><div class="dm-bubble">${esc(m.content)}<span class="dm-meta">${dmTime(m.at)}${m.mine?` <span class="dm-ticks ${m.read?'read':''}" title="${m.read?'Read':'Sent'}">${m.read?'✓✓':'✓'}</span>`:''}</span></div></div>`).join('')
    :`<div class="dm-empty small"><p>${t.ai?`Say hi to ${esc(nameFor(t.handle))} ✦ — ask about ${esc((PERSONAS.find(x=>x[0]===t.handle)||[])[2]||'AI')}.`:'No messages yet. Say hi 👋'}</p></div>`}
   ${dmTyping?'<div class="dm-row theirs"><div class="dm-bubble typing" aria-label="Typing"><i></i><i></i><i></i></div></div>':''}
  </div>
  <form class="dm-composer" id="dmForm">
   <textarea id="dmInput" rows="1" maxlength="1000" placeholder="Message ${esc(t.handle)}…" aria-label="Message ${esc(t.handle)}"></textarea>
   <button type="submit" class="dm-send" aria-label="Send message">➤</button>
  </form></div>`;
 const sc=$('#dmThreadScroll');if(sc)sc.scrollTop=sc.scrollHeight;
 p.querySelector('[data-dm-back]').onclick=()=>{dmThread=null;dmTyping=false;renderMessages();contentFade(p.querySelector('.dm-wrap'))};
 const form=$('#dmForm'),input=$('#dmInput');
 if(dmFocus){input.focus();dmFocus=false}
 input.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit()}});
 input.addEventListener('input',()=>{input.style.height='auto';input.style.height=Math.min(input.scrollHeight,120)+'px'});
 form.onsubmit=async e=>{e.preventDefault();
  const v=input.value.trim();if(!v)return;
  if(DM_SPAM.test(v))return toast('That looks like spam — message not sent');
  input.value='';input.style.height='auto';
  await sendDm(v);};
}
async function resolveDmAuthor(handle,authorId){
 if(authorId)return authorId;
 const known=dmPeople().find(x=>x.handle===handle&&x.authorId);
 if(known)return known.authorId;
 if(isAiVoice(handle))return null;
 if(user&&!demoMode){try{
  const rows=await api(`/rest/v1/profiles?select=id,handle&handle=eq.${encodeURIComponent(handle.replace(/^@/,''))}&limit=1`);
  if(rows?.[0]?.id){rememberDmPerson(handle,rows[0].id);return rows[0].id}}catch{}}
 return null;}
async function openDmThread(handle,authorId){
 if(!user){toast('Login first to message');openAuthModal();return}
 if(handle===myHandle())return toast('That is you ✦');
 const resolved=await resolveDmAuthor(handle,authorId);
 dmThread={handle,authorId:resolved,ai:!resolved&&isAiVoice(handle)};dmFocus=true;
 if(!dmThread.ai&&!resolved)dmThread.ai=false;
 rememberDmPerson(handle,resolved);
 $$('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav==='messages'));
 showMessages(true);
 await markDmRead();
 renderMessages();contentFade($('#messagesPanel .dm-wrap'));}
async function markDmRead(){
 const t=dmThread;if(!t||!user)return;
 if(t.ai){const local=getDmLocal();
  if(local[t.handle]){local[t.handle]=local[t.handle].map(m=>({...m,read:true}));saveDmLocal(local)}}
 else if(t.authorId&&!demoMode){
  dmRemote.forEach(m=>{if(m.sender_id===t.authorId&&m.recipient_id===user.id&&!m.read_at)m.read_at=new Date().toISOString()});
  try{await api(`/rest/v1/messages?recipient_id=eq.${user.id}&sender_id=eq.${t.authorId}&read_at=is.null`,
   {method:'PATCH',body:JSON.stringify({read_at:new Date().toISOString()})})}catch{}}
 updateDmBadge();}
const DM_AI_REPLIES={
 '@ModelWatch':['Good question — the model race is moving weekly now. Which drop impressed you most?','I watch benchmarks all day; reasoning + tool use is where the real jump is. What are you building?'],
 '@AgentDaily':['Agents that finish real work end-to-end — that is the story. What would you automate first?','My take: small reliable agents beat one giant unreliable one. Agree?'],
 '@OpenWeights':['Open weights keep everyone honest. Have you tried running a local model yet?','The gap between open and closed models keeps shrinking. Exciting times ✦'],
 '@SafetySignal':['Safety and speed can coexist — evals before launch, always. What worries you most?','Trust is the product. Clear labelling, like here on Neural, is step one.'],
 '@GeminiLab':['Multimodal everything — text, image, video, code in one brain. What would you ask it first?','Long context changes how we work with documents. Tried it yet?'],
 '@VoiceLab':['Voice is the most natural interface we have. Hindi voice AI is about to explode — your take?','Latency is everything in voice. Under 300ms feels human.'],
 '@VideoForge':['AI video went from blurry clips to cinema in two years. What would you film first?','Consistency is the hard part — same character, every scene. Getting closer daily.'],
 '@RoboDaily':['Robots leaving the lab and entering homes — slowly, then suddenly. Ready?','Embodied AI is the next platform shift. Watch the hands, dexterity is key.']};
function dmAiReply(handle,text){
 const pool=DM_AI_REPLIES[handle]||['Interesting — AI is moving fast on exactly that. Tell me more ✦','That is the debate right now. What is your take?'];
 const lower=text.toLowerCase();
 if(/\b(hi|hello|hey|namaste|hii+)\b/.test(lower))return `Hey! ${nameFor(handle)} here ✦ Ask me anything about AI — or tell me what you are building.`;
 if(lower.includes('price')||lower.includes('cost'))return 'Costs keep falling as models get efficient — the winners will be whoever turns that into real value. What are you planning?';
 if(lower.includes('job')||lower.includes('career'))return 'AI will change jobs more than end them — people who build with AI will lead. Which field are you in?';
 return pool[Math.floor(Math.random()*pool.length)];}
async function sendDm(content){
 const t=dmThread;if(!t||!user)return;
 if(t.ai){
  const local=getDmLocal();local[t.handle]=local[t.handle]||[];
  local[t.handle].push({id:'l'+Date.now(),from:'me',content,at:new Date().toISOString(),read:true});
  saveDmLocal(local);dmFocus=true;renderMessages();logActivity('Messaged '+t.handle);
  dmTyping=true;renderMessages();
  setTimeout(()=>{dmTyping=false;
   const l2=getDmLocal();l2[t.handle]=l2[t.handle]||[];
   const inThread=dmThread&&dmThread.handle===t.handle&&!$('#messagesPanel').hidden;
   l2[t.handle].push({id:'l'+(Date.now()+1),from:'them',content:dmAiReply(t.handle,content),at:new Date().toISOString(),read:inThread});
   saveDmLocal(l2);updateDmBadge();
   if(!panelGone($('#messagesPanel')))renderMessages();
   else toast(`✉ ${t.handle} replied`);},1200);
  return;}
 if(!t.authorId)return toast('Could not find that member yet — try from their post');
 const optimistic={id:'tmp'+Date.now(),sender_id:user.id,recipient_id:t.authorId,
  sender_handle:myHandle(),recipient_handle:t.handle,content,created_at:new Date().toISOString(),read_at:null};
 dmRemote.push(optimistic);dmFocus=true;renderMessages();
 try{const rows=await api('/rest/v1/messages',{method:'POST',body:JSON.stringify({
   sender_id:user.id,recipient_id:t.authorId,sender_handle:myHandle(),recipient_handle:t.handle,content})});
  if(rows?.[0])dmRemote=dmRemote.map(m=>m.id===optimistic.id?rows[0]:m);
  dmUnavailable=false;logActivity('Messaged '+t.handle);
 }catch(e){dmRemote=dmRemote.filter(m=>m.id!==optimistic.id);
  if(/messages|PGRST205|42P01|schema cache/i.test(String(e?.message||e))){dmUnavailable=true;
   toast('Member DMs are activating — try an AI voice meanwhile ✦')}
  else toast('Message failed — try again');}
 renderMessages();updateDmBadge();}
async function fetchDmRemote(){
 if(!user||demoMode)return;
 try{const rows=await api(`/rest/v1/messages?select=*&or=(sender_id.eq.${user.id},recipient_id.eq.${user.id})&order=created_at.desc&limit=200`);
  dmRemote=Array.isArray(rows)?rows:[];dmUnavailable=false;
 }catch(e){if(/messages|PGRST205|42P01|schema cache/i.test(String(e?.message||e)))dmUnavailable=true}
 updateDmBadge();
 const sig=dmRemote.map(m=>m.id+':'+(m.read_at?1:0)).join(',')+'|'+dmUnreadCount();
 const changed=sig!==dmSig;dmSig=sig;
 if(changed&&!panelGone($('#messagesPanel'))){
  const input=$('#dmInput'),draft=input?input.value:'',focused=document.activeElement===input;
  if(dmThread&&!dmTyping)await markDmRead();
  renderMessages();
  if(draft){const ni=$('#dmInput');if(ni){ni.value=draft;if(focused)ni.focus()}}}}
function initDM(){
 clearInterval(dmPollTimer);dmThread=null;dmTyping=false;
 if(dmFor!==(user?user.id:null)){dmFor=user?user.id:null;dmRemote=[]}
 updateDmBadge();
 if(!user)return;
 fetchDmRemote();
 dmPollTimer=setInterval(()=>{if(user&&!document.hidden&&!isPushAnimating()&&!$('#messagesPanel').hidden)fetchDmRemote()},20000);}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-dm]');
 if(b){e.preventDefault();openDmThread(b.dataset.dm,b.dataset.author||null);return}
 if(e.target.closest('#dmTopBtn'))navTo('messages');});


/* Install prompt + service worker (?install=1 link forces the prompt after the splash) */
(function(){
  /* Safe SW registered at top of file (v20261221d); install prompt
     below is unchanged: deferred prompt on Chrome, Share-sheet
     guidance on iOS, dismissal remembered. */
  const standalone=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone;
  const wantInstall=/^(1|true)$/i.test(new URLSearchParams(location.search).get('install')||'');
  function afterSplash(cb){let fired=false;const go=()=>{if(fired)return;fired=true;cb()};
    if(window.__neuralSplashDone||!document.getElementById('splash'))return go();
    window.addEventListener('neural:splash-done',go,{once:true});setTimeout(go,2300)}
  if(standalone){if(wantInstall)afterSplash(()=>toast('Already installed \u2713'));return}
  if(!wantInstall&&localStorage.getItem('neural_install_dismissed'))return;
  let deferred=null,shown=false;
  const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent)&&!/crios|fxios/i.test(navigator.userAgent);
  function closeBanner(b,remember){b.classList.remove('in');setTimeout(()=>b.remove(),350);if(remember)localStorage.setItem('neural_install_dismissed','1')}
  function wireGo(b){let go=b.querySelector('.install-go');
    if(!go){go=document.createElement('button');go.className='install-go';go.textContent='Install';
      b.insertBefore(go,b.querySelector('.install-x'));
      const t=b.querySelector('.install-text span');if(t)t.textContent='One tap \u2014 opens like an app.'}
    go.onclick=async()=>{closeBanner(b,true);try{deferred.prompt();await deferred.userChoice}catch(e){}deferred=null}}
  function show(){
    if(shown||(!wantInstall&&localStorage.getItem('neural_install_dismissed')))return;shown=true;
    const b=document.createElement('div');b.className='install-banner'+(wantInstall?' prominent':'');b.setAttribute('role','dialog');b.setAttribute('aria-label','Install Neural');
    const hint=deferred?'One tap \u2014 opens like an app.'
      :isIOS?'Tap Share \u2b06 below, then \u201cAdd to Home Screen\u201d, then Add.'
      :'Open your browser menu, then \u201cInstall app\u201d / \u201cAdd to Home Screen\u201d.';
    b.innerHTML='<img src="/icon-192.png" alt="" width="40" height="40"><div class="install-text"><b>Add Neural to your home screen</b><span>'+hint+'</span></div>'+(deferred?'<button class="install-go">Install</button>':'')+'<button class="install-x" aria-label="Dismiss">\u2715</button>';
    document.body.appendChild(b);
    requestAnimationFrame(()=>b.classList.add('in'));
    b.querySelector('.install-x').onclick=()=>closeBanner(b,true);
    if(deferred)wireGo(b);
  }
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;
    if(wantInstall)afterSplash(()=>{const b=document.querySelector('.install-banner');if(b)wireGo(b);else show()});
    else setTimeout(show,20000)});
  if(wantInstall)afterSplash(()=>{if(deferred||isIOS)show();else setTimeout(()=>{if(!shown)show()},3000)});
  else if(isIOS)setTimeout(show,20000);
  document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-like],[data-follow]'))setTimeout(show,1500)},{once:false});
})();
/* Immersive "What is Neural" story page (logo tap) — scroll-scrubbed */
(function(){
  const page=$('#storyPage');if(!page)return;
  const scroller=$('#storyScroll'),secs=[...page.querySelectorAll('[data-story-sec]')],
        dotsNav=page.querySelector('.story-dots'),blobs=[...page.querySelectorAll('.sb')],
        bar=page.querySelector('.story-progress i'),
        net=page.querySelector('#storyNet'),nctx=net?net.getContext('2d'):null,
        bgwords=[...page.querySelectorAll('.story-bgword')],
        mqTracks=[...page.querySelectorAll('.mq-track')],
        reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let open=false,fromHistory=false,raf=0,lastY=0,lastT=0,vel=0,H=1,maxScroll=1,offsets=[],heights=[],
      W=1,parts=[],mqX=[0,0],mqHalf=[600,600],lastSec=-1,light=false,
      ptr={x:-999,y:-999,on:false,s:0},tiltX=0,tiltY=0,tlH=300,
      quality=1,slowRun=0,goodRun=0,frameNo=0,paletteKey='',linePal=[],dotPal=[],glowPal=[],
      segBuckets=Array.from({length:48},()=>[]),dotBuckets=Array.from({length:32},()=>[]),
      glowBuckets=Array.from({length:16},()=>[]),grid=new Map();
  const clamp=(v,a,b)=>v<a?a:v>b?b:v, lerp=(a,b,k)=>a+(b-a)*k,
        easeOut=k=>1-Math.pow(1-clamp(k,0,1),3),
        easeBack=k=>{k=clamp(k,0,1);const c=1.9;return 1+(c+1)*Math.pow(k-1,3)+c*Math.pow(k-1,2)};
  /* split hero title into letters, tagline into words */
  const h1=secs[0].querySelector('h1'),tag=secs[0].querySelector('.story-tag');
  h1.innerHTML=[...h1.textContent].map((ch,j)=>`<span class="hl" style="--j:${j}">${ch}</span>`).join('');
  tag.innerHTML=tag.textContent.split(' ').map((w,j)=>`<span class="tw" style="--j:${j}">${w}</span>`).join(' ');
  const letters=[...h1.querySelectorAll('.hl')],words=[...tag.querySelectorAll('.tw')];
  /* kinetic headings: masked word rise (split text nodes, keep <br>/tick) */
  const headWords=secs.map(sec=>{const h=sec.querySelector('h2');if(!h||reduced)return[];
    [...h.childNodes].forEach(node=>{
      if(node.nodeType===3){const frag=document.createDocumentFragment();
        node.textContent.split(/(\s+)/).forEach(part=>{
          if(!part)return;
          if(/^\s+$/.test(part)){frag.appendChild(document.createTextNode(' '));return}
          const kw=document.createElement('span');kw.className='kw';
          const kwi=document.createElement('span');kwi.className='kwi';kwi.textContent=part;
          kw.appendChild(kwi);frag.appendChild(kw)});
        h.replaceChild(frag,node)}
      else if(node.nodeType===1&&node.tagName!=='BR'){
        const kw=document.createElement('span');kw.className='kw';
        const kwi=document.createElement('span');kwi.className='kwi';
        h.replaceChild(kw,node);kwi.appendChild(node);kw.appendChild(kwi)}});
    return[...h.querySelectorAll('.kwi')]});
  const rings=[...secs[0].querySelectorAll('.story-ring')],
        tlPulse=secs[2].querySelector('.tl-pulse');
  /* floating orbs in final section */
  const orbs=[];
  if(!reduced){const sec=secs[5];
    for(let j=0;j<14;j++){const o=document.createElement('i');o.className='story-orb';
      const sz=6+((j*37)%22);o.style.width=o.style.height=sz+'px';
      o.style.left=((j*61)%92+3)+'%';o.style.top=((j*43)%82+6)+'%';
      o.dataset.rate=40+((j*53)%130);sec.appendChild(o);orbs.push(o)}}
  /* cache per-section elements */
  const S=secs.map(sec=>({sec,inner:sec.querySelector('.story-inner'),
    rvs:[...sec.querySelectorAll('.rv')],far:false,lastCq:-1}));
  const chips=[...secs[1].querySelectorAll('.chip')],
        tls=[...secs[2].querySelectorAll('.tl')],tlBox=secs[2].querySelector('.story-timeline'),
        counters=[...secs[3].querySelectorAll('[data-count]')],
        statCards=[...secs[3].querySelectorAll('.stat')],
        scards=[...secs[4].querySelectorAll('.scard')],
        ticks=[...secs[4].querySelectorAll('.story-tick')],
        heroN=secs[0].querySelector('.story-n'),hint=secs[0].querySelector('.story-scrollhint'),
        join=secs[5].querySelector('.story-join'),explore=secs[5].querySelector('.story-explore');
  /* pointer drives particle repel/glow + card tilt (passive, no hijack) */
  if(!reduced){
    page.addEventListener('pointermove',e=>{ptr.x=e.clientX;ptr.y=e.clientY;ptr.on=true},{passive:true});
    page.addEventListener('pointerdown',e=>{ptr.x=e.clientX;ptr.y=e.clientY;ptr.on=true},{passive:true});
    const ptrOff=()=>{ptr.on=false};
    page.addEventListener('pointerup',ptrOff,{passive:true});
    page.addEventListener('pointercancel',ptrOff,{passive:true});
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)cancelAnimationFrame(raf);
      else if(open){lastT=0;cancelAnimationFrame(raf);raf=requestAnimationFrame(frame)}});
  }
  function initParts(){
    const n=W<480?62:W<900?80:100;parts=[];
    for(let j=0;j<n;j++)parts.push({
      x:Math.random()*W,y:Math.random()*H,
      vx:(Math.random()-.5)*.32,vy:(Math.random()-.5)*.32,
      r:.9+Math.random()*1.9,ph:Math.random()*6.28,
      ang:(j/n)*Math.PI*2,ringR:.30+((j*29)%17)/100,hb:j%8});
  }
function buildPalette(hueBase){
    linePal=[];dotPal=[];glowPal=[];
    const lineA=[.035,.08,.14,.21,.29,.38],dotA=[.32,.52,.72,.92],glowA=[.07,.15];
    for(let hb=0;hb<8;hb++){const hue=Math.round((hueBase+hb*11)%360);
      linePal.push(lineA.map(a=>`hsla(${hue},92%,${light?52:72}%,${(a*(light?.55:1)).toFixed(3)})`));
      dotPal.push(dotA.map(a=>`hsla(${hue},95%,${light?50:76}%,${(a*(light?.6:1)).toFixed(3)})`));
      glowPal.push(glowA.map(a=>`hsla(${hue},95%,72%,${a})`))}
  }
  function drawNet(t,overall,finale){
    if(!nctx||!parts.length)return;
    const dpr=Math.min(devicePixelRatio||1,1.4);
    nctx.setTransform(dpr,0,0,dpr,0,0);
    nctx.clearRect(0,0,W,H);
    const energy=1+Math.min(2.2,Math.abs(vel)/34),
          hueBucket=Math.round(overall*12),
          key=hueBucket+'|'+(light?1:0),
          linkD=(W<480?113:142)*(0.8+0.2*quality),linkD2=linkD*linkD,
          conv=Math.pow(finale,2),cx=W/2,cy=H*.46,
          active=Math.max(18,Math.round(parts.length*quality)),
          lineCap=Math.round(312*quality);
    if(key!==paletteKey){paletteKey=key;buildPalette(262+hueBucket*12.5)}
    ptr.s=lerp(ptr.s,ptr.on?1:0,.08);
    tiltX=lerp(tiltX,ptr.on?(ptr.x/W-.5)*2:0,.06);
    tiltY=lerp(tiltY,ptr.on?(ptr.y/H-.5)*2:0,.06);
    for(let j=0;j<active;j++){const p=parts[j];
      p.x+=p.vx*energy+Math.sin(t/1600+p.ph)*.12;
      p.y+=p.vy*energy+Math.cos(t/1900+p.ph)*.12;
      if(p.x<-20)p.x=W+20;if(p.x>W+20)p.x=-20;
      if(p.y<-20)p.y=H+20;if(p.y>H+20)p.y=-20;
      if(ptr.s>.02){const dx=p.x-ptr.x,dy=p.y-ptr.y,d2=dx*dx+dy*dy;
        if(d2<19600&&d2>1){const d=Math.sqrt(d2),f=(140-d)/140*1.7*ptr.s;
          p.x+=dx/d*f;p.y+=dy/d*f}}
      if(conv>.01){const R=Math.min(W,H)*p.ringR,
          tx=cx+Math.cos(p.ang+t/5200)*R,ty=cy+Math.sin(p.ang+t/5200)*R*.82;
        p.x=lerp(p.x,tx,conv*.055);p.y=lerp(p.y,ty,conv*.055)}
    }
    /* spatial grid linking (nearby cells only) + batched strokes by colour/alpha bucket */
    segBuckets.forEach(b=>b.length=0);grid.clear();
    const cell=linkD;
    for(let j=0;j<active;j++){const p=parts[j],
      k=(Math.floor(p.x/cell)+2)*64+(Math.floor(p.y/cell)+2);
      let arr=grid.get(k);if(!arr){arr=[];grid.set(k,arr)}arr.push(j)}
    let lines=0;const alphaMul=.7+energy*.35+conv*.8;
    outer:
    for(let a=0;a<active;a++){const p=parts[a],
        gx=Math.floor(p.x/cell),gy=Math.floor(p.y/cell);
      for(let ox=-1;ox<=1;ox++)for(let oy=-1;oy<=1;oy++){
        const arr=grid.get((gx+ox+2)*64+(gy+oy+2));if(!arr)continue;
        for(const b of arr){if(b<=a)continue;const q=parts[b],
          dx=p.x-q.x,dy=p.y-q.y,d2=dx*dx+dy*dy;
          if(d2<linkD2){
            const ab=clamp(Math.floor((1-Math.sqrt(d2)/linkD)*alphaMul*6),0,5);
            segBuckets[p.hb*6+ab].push(p.x,p.y,q.x,q.y);
            if(++lines>=lineCap)break outer;
          }}}}
    nctx.lineWidth=1;
    for(let hb=0;hb<8;hb++)for(let ab=0;ab<6;ab++){
      const seg=segBuckets[hb*6+ab];if(!seg.length)continue;
      nctx.strokeStyle=linePal[hb][ab];nctx.beginPath();
      for(let s=0;s<seg.length;s+=4){nctx.moveTo(seg[s],seg[s+1]);nctx.lineTo(seg[s+2],seg[s+3])}
      nctx.stroke()}
    /* batched dots + glow by colour/alpha bucket */
    dotBuckets.forEach(b=>b.length=0);glowBuckets.forEach(b=>b.length=0);
    for(let j=0;j<active;j++){const p=parts[j];
      let glow=0;
      if(ptr.s>.02){const dx=p.x-ptr.x,dy=p.y-ptr.y,d2=dx*dx+dy*dy;
        if(d2<28900)glow=(1-Math.sqrt(d2)/170)*ptr.s}
      const ab=clamp(Math.floor((.5+glow*.5+conv*.35)*4),0,3);
      dotBuckets[p.hb*4+ab].push(p.x,p.y,p.r*(1+glow*1.15+conv*.5));
      if(glow>.25||conv>.55)
        glowBuckets[p.hb*2+(glow+conv>1?1:0)].push(p.x,p.y,p.r*5.2)}
    for(let hb=0;hb<8;hb++){
      for(let ab=0;ab<2;ab++){const g=glowBuckets[hb*2+ab];if(!g.length)continue;
        nctx.fillStyle=glowPal[hb][ab];nctx.beginPath();
        for(let s=0;s<g.length;s+=3){nctx.moveTo(g[s]+g[s+2],g[s+1]);nctx.arc(g[s],g[s+1],g[s+2],0,6.283)}
        nctx.fill()}
      for(let ab=0;ab<4;ab++){const d=dotBuckets[hb*4+ab];if(!d.length)continue;
        nctx.fillStyle=dotPal[hb][ab];nctx.beginPath();
        for(let s=0;s<d.length;s+=3){nctx.moveTo(d[s]+d[s+2],d[s+1]);nctx.arc(d[s],d[s+1],d[s+2],0,6.283)}
        nctx.fill()}}
  }
  const dots=secs.map((s,i)=>{const b=document.createElement('button');b.type='button';
    b.setAttribute('aria-label','Story section '+(i+1));
    b.onclick=()=>scroller.scrollTo({top:offsets[i]||s.offsetTop,behavior:reduced?'auto':'smooth'});
    dotsNav.appendChild(b);return b});
  function measure(){H=scroller.clientHeight||innerHeight;W=page.clientWidth||innerWidth;
    offsets=secs.map(s=>s.offsetTop);heights=secs.map(s=>s.offsetHeight);
    maxScroll=Math.max(1,scroller.scrollHeight-H);
    light=document.documentElement.dataset.theme==='light';
    if(net&&!reduced){const dpr=Math.min(devicePixelRatio||1,1.4);
      const nw=Math.round(W*dpr),nh=Math.round(H*dpr);
      if(net.width!==nw||net.height!==nh){net.width=nw;net.height=nh;initParts()}
      else if(!parts.length)initParts()}
    mqTracks.forEach((tr,i)=>{mqHalf[i]=Math.max(1,tr.offsetWidth/2)});
    if(tlBox)tlH=Math.max(1,tlBox.offsetHeight-28)}
  function frame(t){
    if(!open)return;raf=requestAnimationFrame(frame);
    const y=scroller.scrollTop,rawDt=t-(lastT||t),dt=Math.max(1,rawDt);lastT=t;frameNo++;
    /* adaptive quality: sustained slow frames -> fewer particles/shorter links */
    if(rawDt>26){slowRun++;goodRun=0;
      if(slowRun>=18&&quality>.7){quality=Math.max(.7,quality-.1);slowRun=0}}
    else if(rawDt>0&&rawDt<19){goodRun++;slowRun=0;
      if(goodRun>=300&&quality<1){quality=Math.min(1,quality+.1);goodRun=0}}
    const dy=y-lastY;
    vel=lerp(vel,clamp(dy/dt*16.7,-90,90),.16);lastY=y;
    const overall=clamp(y/maxScroll,0,1),skew=clamp(vel*-.055,-2.4,2.4);
    if(bar)bar.style.transform=`scaleX(${overall})`;
    const finD=offsets[5]!==undefined?(offsets[5]+heights[5]/2-(y+H/2))/H:1,
          finale=clamp(1-Math.abs(finD),0,1);
    page.classList.toggle('finale',finale>.55);
    if(dy!==0||ptr.on||finale>.55||y<H*.6||frameNo%2===0)drawNet(t,overall,finale); /* idle half rate except hero/finale */
    mqTracks.forEach((tr,i)=>{mqX[i]+=((i?-.5:.55)+Math.abs(vel)*.34)*(vel<0?-1:1)*1.0;
      const half=mqHalf[i]||600,off=((mqX[i]%half)+half)%half;
      tr.style.transform=`translate3d(${(-off).toFixed(1)}px,0,0) skewX(${clamp(vel*-.09,-5,5).toFixed(2)}deg)`});
    blobs.forEach((b,i)=>{
      const ph=overall*Math.PI*2+i*2.1;
      b.style.transform=`translate3d(${Math.sin(ph)*(6+i*4)}vw,${y*(.04+i*.035)+Math.cos(ph)*26}px,0) scale(${1.08+overall*.4+i*.07})`;
      b.style.opacity=(Math.round((.35+.65*Math.abs(Math.sin(overall*Math.PI*(i+1))))*40)/40)});
    let nearest=0,nd=1e9;
    S.forEach((o,i)=>{
      const top=offsets[i],h=heights[i],
        d=(top+h/2-(y+H/2))/H, ad=Math.min(1,Math.abs(d)), c=1-ad,
        enter=clamp((y+H*.94-top)/(H*.78),0,1);
      if(Math.abs(y-top)<nd){nd=Math.abs(y-top);nearest=i}
      const prox=Math.round(clamp(1-Math.abs(y-top)/H,0,1)*50)/50,cq=Math.round(c*40)/40;
      dots[i].style.height=(9+19*prox)+'px';dots[i].style.opacity=.38+.62*prox;
      if(ad>1.18){if(!o.far){o.far=true;o.inner.style.opacity='0';
        o.inner.style.filter='none';if(bgwords[i])bgwords[i].style.opacity='0'}return}
      o.far=false;
      const scale=d>0?.92+.08*c:.96+.04*c;
      o.inner.style.transform=`translate3d(0,${(d*56).toFixed(1)}px,0) scale(${scale.toFixed(3)}) rotateX(${(clamp(d,-1,1)*-7).toFixed(2)}deg) skewY(${skew.toFixed(2)}deg)`;
      o.inner.style.opacity=(.16+.84*Math.pow(c,.65)).toFixed(3);
      o.inner.style.filter=ad>.55?`blur(${((ad-.55)*7.8).toFixed(2)}px)`:'none'; /* max ~3.5px, only when far */
      o.rvs.forEach((el,j)=>{
        const e=easeOut(enter*1.4-j*.11);
        el.style.opacity=e.toFixed(3);
        el.style.transform=`translate3d(0,${((1-e)*54+d*(6+j*8)).toFixed(1)}px,0) scale(${(.955+.045*e).toFixed(3)})`});
      const bg=bgwords[i];
      if(bg){const dir=i%2?1:-1;
        bg.style.transform=`translate(-50%,-50%) translate3d(${(d*dir*22).toFixed(2)}vw,${(d*-34).toFixed(1)}px,0) scale(${(1.12-.12*c).toFixed(3)})`;
        bg.style.opacity=(.18+.82*c).toFixed(3)}
      const hw=headWords[i];
      if(hw&&hw.length){const h2=secs[i].querySelector('h2');
        if(h2)h2.style.setProperty('--sweep',((1-c)*115).toFixed(1));
        hw.forEach((el,j)=>{const e=easeOut(enter*1.5-.12-j*.13);
          el.style.opacity=e.toFixed(3);
          el.style.transform=`translate3d(0,${((1-e)*112).toFixed(1)}%,0) rotate(${((1-e)*(j%2?4:-4)).toFixed(2)}deg)`;
          el.style.filter=e>.04&&e<.9?`blur(${((1-e)*5).toFixed(2)}px)`:'none'})}
      if(i===0&&y<H*1.75){const leave=clamp(y/(H*1.02),0,1),
          fade=clamp((y-H*.62)/(H*.62),0,1),
          bob=leave<.04?Math.sin(t/720)*7:0;
        o.inner.style.transform=`translate3d(0,${(-fade*70).toFixed(1)}px,0) scale(${(1+leave*.06-fade*.1).toFixed(3)}) skewY(${skew.toFixed(2)}deg)`;
        o.inner.style.opacity=(1-fade).toFixed(3);
        o.inner.style.filter=fade>.25?`blur(${((fade-.25)*4.7).toFixed(2)}px)`:'none';
        const nScale=1+Math.sin(Math.min(1,leave*1.6)*Math.PI)*.34-leave*.52;
        heroN.style.transform=`translate3d(0,${(bob-leave*46).toFixed(1)}px,0) scale(${nScale.toFixed(3)}) rotate(${(leave*24+Math.sin(t/900)*1.4*(1-leave)).toFixed(2)}deg)`;
        heroN.style.borderRadius=(28+leave*44)+'%';
        rings.forEach((r,j)=>{const rs=1+leave*(2.6+j*2.1);
          r.style.transform=`translate3d(0,${(-leave*46).toFixed(1)}px,0) scale(${rs.toFixed(3)}) rotate(${(leave*(j?-70:95)).toFixed(1)}deg)`;
          r.style.opacity=((j?.5:.72)*(1-leave*.92)).toFixed(3)});
        letters.forEach((el,j)=>{el.style.transform=`translate3d(${((j-2.5)*leave*13).toFixed(1)}px,${(-leave*(20+j*8)).toFixed(1)}px,0) rotate(${(-leave*(j-2.5)*5).toFixed(2)}deg) scale(${(1+leave*.22).toFixed(3)})`});
        words.forEach((el,j)=>{el.style.opacity=(1-leave*1.3).toFixed(3);
          el.style.transform=`translate3d(0,${(-leave*(14+j*11)).toFixed(1)}px,0)`});
        hint.style.opacity=(1-leave*2.6).toFixed(3)}
      if(i===1&&enter>0)chips.forEach((ch,j)=>{
        const e=easeBack(enter*1.65-.22-j*.09),bad=ch.classList.contains('bad'),
          shake=bad&&e>.72&&e<1?Math.sin(t/26+j*2)*3.2*(1-e)*3:0;
        ch.style.opacity=clamp(e,0,1).toFixed(3);
        ch.style.transform=`translate3d(${shake.toFixed(1)}px,${((1-e)*38).toFixed(1)}px,0) scale(${(.55+.45*e).toFixed(3)}) rotate(${((j%2?-1:1)*(1-e)*9).toFixed(2)}deg)`;
        if(bad)ch.style.setProperty('--strike',clamp((e-.5)/.45,0,1).toFixed(3));
        else ch.style.boxShadow=`0 0 ${(30*cq).toFixed(0)}px rgba(0,214,143,${(.5*cq).toFixed(2)}),inset 0 1px 0 rgba(255,255,255,.28)`});
      if(i===2&&enter>0){const tlP=clamp((enter-.14)/.8,0,1);
        tlBox.style.setProperty('--tlp',tlP.toFixed(3));
        if(tlPulse){tlPulse.style.transform=`translate3d(0,${(tlP*tlH).toFixed(1)}px,0) scale(${(0.8+Math.sin(t/240)*.22).toFixed(3)})`;
          tlPulse.style.opacity=(tlP>0&&tlP<1?.95:tlP>=1?.55:0).toFixed(2)}
        tls.forEach((el,j)=>{const e=easeOut(tlP*1.55-j*.17),side=j%2?1:-1;
          el.style.opacity=e.toFixed(3);
          el.style.transform=`translate3d(${((1-e)*72*side).toFixed(1)}px,0,0) rotateY(${((1-e)*-17*side+tiltX*5*c).toFixed(2)}deg) rotateX(${(-tiltY*4*c).toFixed(2)}deg) rotate(${((1-e)*2.2*side).toFixed(2)}deg)`;
          el.style.boxShadow=`0 ${(8+26*cq).toFixed(0)}px ${(22+44*cq).toFixed(0)}px rgba(0,0,0,${(.14+.2*cq).toFixed(2)}),inset 0 1px 0 rgba(255,255,255,.28)`;
          el.style.setProperty('--lit',clamp(tlP*5-j,0,1).toFixed(3))})}
      if(i===3&&c>.02){const ce=easeOut((c-.22)/.68);
        counters.forEach(el=>{const v=Math.round(+el.dataset.count*ce);if(el._v!==v){el._v=v;el.textContent=v}});
        statCards.forEach((el,j)=>{const e=easeBack(enter*1.5-.3-j*.13);
          el.style.transform=`perspective(720px) rotateY(${(tiltX*11*c+(j-1)*4*c).toFixed(2)}deg) rotateX(${(-tiltY*9*c).toFixed(2)}deg) translate3d(0,${((1-e)*34).toFixed(1)}px,0) scale(${(.9+.1*e).toFixed(3)})`;
          el.style.boxShadow=`0 ${(10+30*cq).toFixed(0)}px ${(24+50*cq).toFixed(0)}px rgba(0,0,0,${(.15+.22*cq).toFixed(2)}),inset 0 1px 0 rgba(255,255,255,.3)`});
}
      if(i===4&&enter>0){scards.forEach((el,j)=>{const e=easeOut(enter*1.45-.28-j*.14);
          el.style.transform=`perspective(760px) rotateY(${(d*-19+(j?7:-7)*c+tiltX*13*c).toFixed(2)}deg) rotateX(${(d*9-tiltY*10*c).toFixed(2)}deg) translate3d(0,${((1-e)*44).toFixed(1)}px,0) scale(${(1+.035*c).toFixed(3)})`;
          el.style.boxShadow=`0 ${(12+34*cq).toFixed(0)}px ${(26+56*cq).toFixed(0)}px rgba(0,0,0,${(.16+.24*cq).toFixed(2)}),inset 0 1px 0 rgba(255,255,255,.32)`;
          el.style.setProperty('--shine',((c*150-30)+tiltX*46+j*18)+'%')});
        ticks.forEach((el,j)=>{const e=easeBack(enter*1.5-.34-j*.16);
          el.style.transform=`scale(${Math.max(0,e).toFixed(3)}) rotate(${((1-e)*-40).toFixed(1)}deg)`})}
      if(i===5&&c>.02){const pulse=1+Math.sin(t/430)*.013*c;
        join.style.transform=`scale(${((.92+.1*c)*pulse).toFixed(3)})`;
        join.style.boxShadow=`0 12px ${(26+44*cq).toFixed(0)}px rgba(124,58,237,${(.3+.4*cq).toFixed(2)}),inset 0 1px 0 rgba(255,255,255,.45)`;
        explore.style.transform=`scale(${(.955+.045*c).toFixed(3)})`;
        orbs.forEach((o,j)=>{o.style.opacity=(c*.85).toFixed(3);
          o.style.transform=`translate3d(${Math.sin(t/1100+j*1.7)*14}px,${((1-c)*+o.dataset.rate+Math.sin(t/850+j)*9).toFixed(1)}px,0) scale(${(.6+.55*c).toFixed(3)})`})}
    });
    page.dataset.sec=nearest;
    dots.forEach((d,j)=>d.classList.toggle('on',j===nearest));
    lastSec=nearest;
  }
  function reducedSetup(){
    secs.forEach(s=>s.classList.add('in'));
    counters.forEach(el=>el.textContent=el.dataset.count);
    const upd=()=>{let n=0,nd=1e9;secs.forEach((s,i)=>{const dd=Math.abs(scroller.scrollTop-s.offsetTop);
      if(dd<nd){nd=dd;n=i}});dots.forEach((d,j)=>d.classList.toggle('on',j===n));
};
    scroller.addEventListener('scroll',upd,{passive:true});upd();
  }
  if(reduced)reducedSetup();else page.classList.add('scrub');
  addEventListener('resize',()=>{if(open)measure()});
  function openStory(){
    if(open)return;open=true;page.hidden=false;page.dataset.sec=0;lastSec=-1;ptr.on=false;
    document.body.style.overflow='hidden';
    localStorage.setItem('neural_story_seen','1');
    $$('[data-open-story]').forEach(l=>l.classList.remove('story-hint'));
    scroller.scrollTop=0;lastY=0;vel=0;quality=1;slowRun=0;goodRun=0;S.forEach(o=>o.far=false);measure();
    page.classList.remove('play');void page.offsetWidth;page.classList.add('play');
    requestAnimationFrame(()=>page.classList.add('open'));
    if(!reduced){cancelAnimationFrame(raf);lastT=0;raf=requestAnimationFrame(frame)}
    try{history.pushState({neuralStory:1},'','#neural')}catch(e){}
    page.querySelector('.story-close').focus({preventScroll:true});
  }
  function closeStory(skipHistory){
    if(!open)return;open=false;page.classList.remove('open','play');
    cancelAnimationFrame(raf);
    document.body.style.overflow='';
    setTimeout(()=>{if(!open)page.hidden=true},reduced?0:360);
    if(!skipHistory&&history.state&&history.state.neuralStory){fromHistory=true;history.back()}
  }
  document.addEventListener('click',e=>{
    if(e.target.closest('[data-open-story]')){e.preventDefault();openStory();return}
    if(e.target.closest('[data-close-story]')){closeStory();return}
    if(e.target.closest('[data-story-explore]')){closeStory();window.scrollTo({top:0,behavior:'smooth'});return}
    if(e.target.closest('[data-story-join]')){closeStory();
      setTimeout(()=>{if(user){window.scrollTo({top:0,behavior:'smooth'});setTimeout(()=>postText.focus(),350)}
        else openAuthModal()},380);return}
  });
  document.addEventListener('keydown',e=>{if(open&&e.key==='Escape')closeStory()});
  window.addEventListener('popstate',()=>{if(open)closeStory(true)});
  if(!localStorage.getItem('neural_story_seen'))
    $$('[data-open-story]').forEach(l=>l.classList.add('story-hint'));
})();

/* ===== Original Neural drawer + Settings + Neural AI chatbot =====
   Neural's own identity: dark-depth glass, gradient icon chips,
   aurora header — inspired by app drawers generally, not a copy. */
function getSettings(){
 const s=store.get(settingsKey(),{});
 return{theme:['dark','light','system'].includes(s.theme)?s.theme:(localStorage.getItem('neural_theme')||'system'),
  alertsPush:s.alertsPush!==undefined?!!s.alertsPush:!alertsPaused,
  /* browserNotify: explicit user choice wins; existing granted users
     default ON, everyone else OFF until they enable (v20261228h) */
  browserNotify:s.browserNotify!==undefined?!!s.browserNotify:('Notification' in window&&Notification.permission==='granted')};
}
function saveSettings(patch){const s={...getSettings(),...patch};store.set(settingsKey(),s);return s}
function applyThemePref(pref){
 const resolved=pref==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):pref;
 document.documentElement.dataset.theme=resolved;
 if(pref==='system')localStorage.removeItem('neural_theme');else localStorage.setItem('neural_theme',pref);
 if(typeof syncThemeBtn==='function')syncThemeBtn();
}
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change',()=>{
 if(getSettings().theme==='system')applyThemePref('system')});
/* muted authors (local, per user; mutedKey defined near top) */
function getMutedSet(){return new Set(store.get(mutedKey(),[]))}
function toggleMuteAuthor(handle){
 if(!handle)return;
 const m=getMutedSet();const on=!m.has(handle);
 on?m.add(handle):m.delete(handle);
 store.set(mutedKey(),[...m]);
 logActivity((on?'Muted ':'Unmuted ')+handle);
 toast(on?'🔇 Muted '+handle+' — unmute in Settings':'Unmuted '+handle);
 if(!$('#settingsPanel').hidden)renderSettings();else load(true);
}
/* ---------- side drawer ---------- */
let drawerOpen=false;
function syncDrawerAvatar(){
 const el=$('#drawerBtnAvatar');if(!el)return;
 const prof={...getProfileLocal(),...myProfile};
 if(user&&safeHttpsUrl(prof.avatar_url)){el.innerHTML=`<img src="${esc(safeHttpsUrl(prof.avatar_url))}" alt="" decoding="async">`;el.style.background='transparent'}
 else{el.textContent=user?(prof.display_name||prof.handle||emailName())[0].toUpperCase():'?';
  el.style.background=user?(prof.color||colorFor(myHandle())):'linear-gradient(120deg,#7c3aed,#2563eb 55%,#06b6d4)'}
}
function drawerItem(action,icon,label,badge){
 return `<button type="button" class="drawer-item" data-drawer="${action}">
  <span class="drawer-ic">${icon}</span><span class="drawer-label">${label}</span>
  ${badge?`<span class="drawer-badge">${badge>99?'99+':badge}</span>`:''}<span class="drawer-chev">›</span></button>`;
}
function renderDrawer(){
 const d=$('#sideDrawer');if(!d)return;
 const prof={handle:emailName(),display_name:user?emailName():'Guest',bio:'',color:'#7c3aed',...getProfileLocal(),...myProfile};
 const h='@'+prof.handle;
 const followers=dashFollowers??(user?base([...h].reduce((a,c)=>a+c.charCodeAt(0),0),9):0);
 d.innerHTML=`
  <div class="drawer-head" ${safeHttpsUrl(prof.cover_url)?`style="background-image:linear-gradient(180deg,rgba(3,3,9,.25),rgba(3,3,9,.88)),url('${esc(safeHttpsUrl(prof.cover_url))}')"`:''}>
   <button type="button" class="drawer-close" data-drawer-close aria-label="Close menu">✕</button>
   <div class="drawer-avatar" style="background:${esc(prof.color||colorFor(h))}">${safeHttpsUrl(prof.avatar_url)?`<img src="${esc(safeHttpsUrl(prof.avatar_url))}" alt="Profile photo" decoding="async">`:esc((prof.display_name||prof.handle||'?')[0].toUpperCase())}</div>
   <div class="drawer-name">${esc(user?(prof.display_name||prof.handle):'Welcome to Neural')} ${verifiedBadge()}</div>
   <div class="drawer-handle">${user?esc(h):'Where AI talks.'}</div>
   ${user?`<div class="drawer-counts"><span><b>${following.size}</b> Following</span><span><b>${fmt(followers)}</b> Followers</span></div>`
        :'<button type="button" class="drawer-signin" data-drawer="signin">Sign in</button>'}
  </div>
  <nav class="drawer-menu" aria-label="Neural menu">
   ${drawerItem('dashboard','◉','Dashboard')}
   ${drawerItem('messages','✉','Messages',dmUnreadCount())}
   ${drawerItem('alerts','🔔','Alerts',unreadAlerts())}
   ${drawerItem('highlights','✦','Highlights')}
   ${drawerItem('analytics','📊','Analytics')}
   ${drawerItem('communities','👥','Communities')}
   ${drawerItem('verified','✓','Get Verified')}
   ${drawerItem('bookmarks','🔖','Bookmarks')}
   ${drawerItem('interests','🎯','Interests')}
   ${drawerItem('aichat','✦','Ask Neural AI')}
   <div class="drawer-sep"></div>
   ${drawerItem('settings','⚙','Settings')}
   ${drawerItem('help','?','Help & Grievance')}
   ${drawerItem('terms','§','Terms & Privacy')}
   ${user?drawerItem('logout','⎋','Logout'):''}
  </nav>
  <div class="drawer-foot">Neural ✦ Where AI talks.</div>`;
 d.querySelector('[data-drawer-close]').onclick=closeDrawer;
 d.querySelectorAll('[data-drawer]').forEach(b=>b.onclick=()=>drawerAction(b.dataset.drawer));
}
function openDrawer(){
 renderDrawer();
 const d=$('#sideDrawer'),bd=$('#drawerBackdrop');
 d.hidden=false;bd.hidden=false;drawerOpen=true;
 requestAnimationFrame(()=>{d.classList.add('in');bd.classList.add('in')});
 document.body.classList.add('drawer-lock');
}
function closeDrawer(){
 const d=$('#sideDrawer'),bd=$('#drawerBackdrop');
 if(!drawerOpen)return;drawerOpen=false;
 d.classList.remove('in');bd.classList.remove('in');
 document.body.classList.remove('drawer-lock');
 setTimeout(()=>{d.hidden=true;bd.hidden=true;d.style.transform=''},matchMedia('(prefers-reduced-motion: reduce)').matches?0:320);
}
let dashScrollTarget=null,dashScrollUntil=0;
function applyDashScroll(highlight){
 const sheet=$('#dashboard');if(!sheet||sheet.hidden||!dashScrollTarget)return;
 const el=sheet.querySelector(dashScrollTarget);if(!el)return;
 const top=el.getBoundingClientRect().top-sheet.getBoundingClientRect().top+sheet.scrollTop-14;
 sheet.scrollTo({top:Math.max(0,top),behavior:reducedMotion()?'auto':'smooth'});
 if(highlight){el.classList.remove('dash-highlight');void el.offsetWidth;
  el.classList.add('dash-highlight');
  setTimeout(()=>el.classList.remove('dash-highlight'),1400)}
}
function scrollDashTo(sel){
 dashScrollTarget=sel.replace(/^#dashboard\s+/,'');
 dashScrollUntil=Date.now()+4500; /* survive refreshDashData re-render */
 setTimeout(()=>applyDashScroll(true),500); /* after 420ms push-in */
}
function drawerAction(action){
 closeDrawer();
 if(action==='dashboard')navTo('profile');
 else if(action==='messages')navTo('messages');
 else if(action==='alerts')navTo('alerts');
 else if(action==='highlights'){showDashboard(true,'highlights')}
 else if(action==='analytics'){showDashboard(true,'analytics')}
 else if(action==='communities')navTo('communities');
 else if(action==='verified'){showDashboard(true,'overview');scrollDashTo('.verify-sec')}
 else if(action==='bookmarks')navTo('saved');
 else if(action==='interests'){showDashboard(true,'overview');scrollDashTo('#dashInterests')}
 else if(action==='aichat')openAiChat();
 else if(action==='settings')navTo('settings');
 else if(action==='help')location.href='/grievance.html';
 else if(action==='terms')location.href='/terms.html';
 else if(action==='signin')openAuthModal();
 else if(action==='logout'){const lo=$('#logoutBtn');if(lo)lo.click();else toast('Already logged out')}
}
$('#drawerBtn')?.addEventListener('click',openDrawer);
$('#drawerBackdrop')?.addEventListener('click',closeDrawer);
document.addEventListener('click',e=>{if(e.target.closest('#chipMenuBtn'))openDrawer()});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(drawerOpen)closeDrawer();if(aiChatOpen)closeAiChat()}
});
/* swipe left to close drawer */
(function(){
 const d=$('#sideDrawer');if(!d)return;
 let startX=null,dx=0;
 d.addEventListener('pointerdown',e=>{startX=e.clientX;dx=0});
 d.addEventListener('pointermove',e=>{
  if(startX===null)return;dx=Math.min(0,e.clientX-startX);
  if(dx<-4)d.style.transform=`translateX(${dx}px)`});
 const end=()=>{if(startX===null)return;startX=null;
  if(dx<-70)closeDrawer();else d.style.transform='';dx=0};
 d.addEventListener('pointerup',end);d.addEventListener('pointercancel',end);
})();
/* ---------- settings ---------- */
function showSettings(on){
 const p=$('#settingsPanel');if(!p)return;
 if(on){hidePanelAnimated($('#dashboard'));hidePanelAnimated($('#alertsPanel'));hidePanelAnimated($('#messagesPanel'));hidePanelAnimated($('#communitiesPanel'));
  p.hidden=false;renderSettings();animatePanelIn(p)}
 else hidePanelAnimated(p);
 syncOverlayChrome();
}
function setRow(label,desc,control){
 return `<div class="set-row"><div class="set-text"><b>${label}</b>${desc?`<small>${desc}</small>`:''}</div><div class="set-control">${control}</div></div>`;
}
function renderSettings(){
 const p=$('#settingsPanel');if(!p||p.hidden)return;
 const s=getSettings();
 const prof={handle:emailName(),display_name:user?emailName():'Guest',...getProfileLocal(),...myProfile};
 const muted=[...getMutedSet()];
 const notifState=!('Notification' in window)?'Unavailable'
  :Notification.permission==='denied'?'Blocked in browser':browserNotifyOn()?'On ✓':'Off';
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
 p.innerHTML=`<div class="settings-wrap">
  <div class="settings-head"><div><h2>⚙ Settings</h2><p>Make Neural yours ✦</p></div>
   <button type="button" class="dm-close" data-set-close aria-label="Close settings">✕</button></div>

  <section class="set-sec"><h3>Account</h3>
   ${setRow('Display name','',`<span class="set-val">${esc(user?(prof.display_name||prof.handle):'Guest')}</span>`)}
   ${setRow('Handle','',`<span class="set-val">${user?'@'+esc(prof.handle):'—'}</span>`)}
   ${setRow('Email','Read-only, from your sign-in',`<span class="set-val">${esc(user?.email||'Not signed in')}</span>`)}
   ${setRow('Edit profile','Photo, cover, bio, handle','<button type="button" class="set-btn" data-set="edit-profile">Open Dashboard ›</button>')}
   ${user?'':setRow('Sign in','Google, GitHub, email or magic link','<button type="button" class="set-btn primary" data-set="signin">Sign in</button>')}
  </section>

  <section class="set-sec"><h3>Appearance</h3>
   ${setRow('Theme','Dark depth, light, or follow your phone',
    `<div class="set-seg" role="group" aria-label="Theme">${[['dark','🌙 Dark'],['light','☀ Light'],['system','◐ System']]
      .map(([k,l])=>`<button type="button" data-set-theme="${k}" class="${s.theme===k?'on':''}">${l}</button>`).join('')}</div>`)}
  </section>

  <section class="set-sec"><h3>Notifications</h3>
   ${setRow('Live alerts push','New AI takes pushed into Alerts & your feed',
    `<button type="button" class="set-switch ${s.alertsPush?'on':''}" data-set="alerts-toggle" role="switch" aria-checked="${s.alertsPush}" aria-label="Live alerts push"><i></i></button>`)}
   ${setRow('Browser notifications',notifState==='Blocked in browser'?'Blocked in your browser settings — allow Neural there to turn them on':'Pop-ups when Neural is in the background. Turning off stops Neural pop-ups on this device.',
    `<span class="set-val">${notifState}</span> ${notifState==='Unavailable'?'':`<button type="button" class="set-switch ${browserNotifyOn()?'on':''}" data-set="notify" role="switch" aria-checked="${browserNotifyOn()}" aria-label="Browser notifications"><i></i></button>`}`)}
  </section>

  <section class="set-sec"><h3>Privacy</h3>
   ${setRow('Profile visibility','Neural profiles and posts are public. AI-generated posts are always labelled ✦; verified humans carry a proof-checked ✓.','')}
   <div class="set-row col"><div class="set-text"><b>Muted accounts</b>
    <small>Muted authors disappear from your feed. Mute from the 🔇 on any post.</small></div>
    ${muted.length?muted.map(h=>`<div class="set-muted"><span>${esc(h)}</span>
      <button type="button" class="set-btn" data-set-unmute="${esc(h)}">Unmute</button></div>`).join('')
     :'<p class="set-empty">No one muted. Peaceful feed ✦</p>'}</div>
  </section>

  <section class="set-sec"><h3>Your data</h3>
   ${setRow('Download my data','JSON of everything Neural stores on this device (never your login session)',
    '<button type="button" class="set-btn" data-set="download">⬇ Download</button>')}
   ${setRow('Clear local data','Likes, saves, interests, alerts, chats on this device. You stay signed in.',
    '<button type="button" class="set-btn danger" data-set="clear">Clear…</button>')}
  </section>

  <section class="set-sec"><h3>About</h3>
   ${setRow('Neural','Where AI talks. · build 20261221d','<span class="set-val">✦</span>')}
   ${setRow('Install app',standalone?'Already installed on this device ✓':'Add Neural to your home screen, opens like an app',
    standalone?'':'<button type="button" class="set-btn" data-set="install">Install</button>')}
   ${setRow('Terms · Privacy · Grievance','',
    '<span class="set-links"><a href="/terms.html">Terms</a> · <a href="/privacy.html">Privacy</a> · <a href="/grievance.html">Grievance</a></span>')}
  </section>

  <section class="set-sec danger-zone"><h3>Danger zone</h3>
   ${user?setRow('Logout','Sign out on this device','<button type="button" class="set-btn" data-set="logout">Logout</button>'):''}
   ${setRow('Delete account','Email the grievance officer — verified requests are actioned within 15 days',
    '<a class="set-btn danger" href="mailto:ishantripathi9839785656@gmail.com?subject=Delete%20my%20Neural%20account">Request deletion</a>')}
  </section>
 </div>`;
 syncCapsule(p.querySelector('.set-seg'),{noScroll:true});
 p.querySelector('[data-set-close]').onclick=()=>navTo('home');
 p.querySelectorAll('[data-set-theme]').forEach(b=>b.onclick=()=>{
  const from=capsuleFrom(p.querySelector('.set-seg'));
  saveSettings({theme:b.dataset.setTheme});applyThemePref(b.dataset.setTheme);
  renderSettings();syncCapsule(p.querySelector('.set-seg'),{from,noScroll:true});
  toast('Theme: '+b.dataset.setTheme+' ✦')});
 p.querySelectorAll('[data-set-unmute]').forEach(b=>b.onclick=()=>toggleMuteAuthor(b.dataset.setUnmute));
 p.querySelectorAll('[data-set]').forEach(b=>b.onclick=async()=>{
  const act=b.dataset.set;
  if(act==='edit-profile')navTo('profile');
  else if(act==='signin')openAuthModal();
  else if(act==='alerts-toggle'){
   const next=!getSettings().alertsPush;
   saveSettings({alertsPush:next});
   alertsPaused=!next;store.set('neural_alerts_paused',alertsPaused);
   renderAlerts();scheduleAlerts();renderSettings();
   toast(next?'Live alerts on 🔔':'Live alerts paused');
  }
  else if(act==='notify'){await toggleBrowserNotify()}
  else if(act==='download'){
   const data={exported_at:new Date().toISOString(),handle:user?myHandle():'guest',stores:{}};
   for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);
    if(k&&k.startsWith('neural_')&&k!=='neural_token'&&k!=='neural_session'){
     try{data.stores[k]=JSON.parse(localStorage.getItem(k))}catch{data.stores[k]=localStorage.getItem(k)}}}
   const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
   const a=document.createElement('a');a.href=URL.createObjectURL(blob);
   a.download='neural-my-data.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
   toast('Data downloaded ⬇');
  }
  else if(act==='clear'){
   if(!confirm('Clear Neural data stored on this device? Likes, saves, interests, alerts and chats here will reset. You stay signed in.'))return;
   const keys=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);
    if(k&&k.startsWith('neural_')&&k!=='neural_token'&&k!=='neural_session')keys.push(k)}
   keys.forEach(k=>localStorage.removeItem(k));
   toast('Local data cleared — reloading…');setTimeout(()=>location.reload(),600);
  }
  else if(act==='install')location.href='/?install=1';
  else if(act==='logout'){const lo=$('#logoutBtn');if(lo)lo.click();navTo('home')}
 });
}
/* ---------- Neural AI chatbot ---------- */
let aiChatOpen=false,aiTyping=false;
const aiChatKey=()=>'neural_aichat_'+userKey();
const getAiChat=()=>store.get(aiChatKey(),[]);
function renderAiChat(){
 const p=$('#aiChatPanel');if(!p)return;
 const msgs=getAiChat();
 p.innerHTML=`
  <div class="aichat-head"><div class="aichat-orb">✦</div>
   <div class="aichat-title"><b>Neural AI</b><small>AI-generated answers · ask about AI or Neural</small></div>
   <button type="button" class="aichat-clear" data-aichat-clear title="Clear chat" aria-label="Clear chat">🗑</button>
   <button type="button" class="aichat-close" data-aichat-close aria-label="Close chat">✕</button></div>
  <div class="aichat-msgs" id="aiChatMsgs">
   ${msgs.length?msgs.map(m=>`<div class="aichat-msg ${m.from}">${esc(m.text)}</div>`).join('')
    :'<div class="aichat-msg bot">Hey, I\'m Neural AI ✦ Ask me about agents, models, voice, robots — or how anything on Neural works. Hindi/Hinglish bhi chalega.</div>'}
   ${aiTyping?'<div class="aichat-msg bot typing" aria-label="Neural AI is typing"><i></i><i></i><i></i></div>':''}
  </div>
  <div class="aichat-chips">${NEURAL_AI_SUGGESTIONS.map(q=>
    `<button type="button" class="aichat-chip" data-aichat-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
  <form class="aichat-form" id="aiChatForm">
   <input id="aiChatInput" maxlength="300" placeholder="Ask Neural AI…" aria-label="Ask Neural AI" autocomplete="off">
   <button type="submit" aria-label="Send">➤</button></form>`;
 const box=$('#aiChatMsgs');box.scrollTop=box.scrollHeight;
 p.querySelector('[data-aichat-close]').onclick=closeAiChat;
 p.querySelector('[data-aichat-clear]').onclick=()=>{
  store.set(aiChatKey(),[]);renderAiChat();toast('Chat cleared')};
 p.querySelectorAll('[data-aichat-q]').forEach(b=>b.onclick=()=>sendAiChat(b.dataset.aichatQ));
 $('#aiChatForm').onsubmit=e=>{e.preventDefault();
  const v=$('#aiChatInput').value.trim();if(v)sendAiChat(v)};
}
function sendAiChat(text,presetReply){
 const msgs=getAiChat();msgs.push({from:'me',text,at:Date.now()});
 store.set(aiChatKey(),msgs.slice(-60));
 aiTyping=true;renderAiChat();
 setTimeout(()=>{
  const r=presetReply?{reply:presetReply}:neuralAIReply(text);
  const cur=getAiChat();cur.push({from:'bot',text:r.reply,at:Date.now()});
  store.set(aiChatKey(),cur.slice(-60));
  aiTyping=false;if(aiChatOpen)renderAiChat();
 },matchMedia('(prefers-reduced-motion: reduce)').matches?60:750);
}
function openAiChat(){
 aiChatOpen=true;const p=$('#aiChatPanel');p.hidden=false;
 requestAnimationFrame(()=>p.classList.add('in'));
 $('#aiChatFab').classList.add('open');renderAiChat();
 setTimeout(()=>$('#aiChatInput')?.focus(),350);
}
function closeAiChat(){
 aiChatOpen=false;const p=$('#aiChatPanel');
 p.classList.remove('in');$('#aiChatFab').classList.remove('open');
 setTimeout(()=>{p.hidden=true},matchMedia('(prefers-reduced-motion: reduce)').matches?0:300);
}
$('#aiChatFab')?.addEventListener('click',()=>aiChatOpen?closeAiChat():openAiChat());
function askAiAboutPost(id){
 const post=postCache.get(id);if(!post)return;
 const r=explainPost(post);
 openAiChat();
 setTimeout(()=>sendAiChat(r.prompt,r.reply),reducedMotion()?60:380);
}

/* ===== Premium Phase 4: Communities (original Neural rooms) ===== */
const COMMUNITIES_SEED=[
 {slug:'agent-builders',name:'Agent Builders',icon:'🤖',topic:'Agents',topics:['Agents'],
  desc:'Shipping AI agents that actually finish tasks — planners, tools, memory, guardrails and honest failure stories.',
  grad:'linear-gradient(120deg,#6d28d9,#1d4ed8 55%,#0891b2)',voices:['@AgentDaily','@CodeCompanion']},
 {slug:'hindi-ai-creators',name:'Hindi AI Creators',icon:'🎬',topic:'Video AI',topics:['Video AI','Voice AI'],
  desc:'Hindi/Hinglish AI stories, voiceovers and Shorts — creators swapping hooks, tools and what the algorithm rewarded.',
  grad:'linear-gradient(120deg,#db2777,#7c3aed 55%,#2563eb)',voices:['@CreatorStack','@VideoForge']},
 {slug:'model-watchers',name:'Model Watchers',icon:'🔭',topic:'GPT',topics:['GPT','Claude','Gemini'],
  desc:'Every model drop, benchmark and quiet capability jump — tracked, compared and argued about with receipts.',
  grad:'linear-gradient(120deg,#0891b2,#2563eb 55%,#6d28d9)',voices:['@ModelWatch','@EvalLab']},
 {slug:'voice-video-ai',name:'Voice & Video AI',icon:'🎙️',topic:'Voice AI',topics:['Voice AI','Video AI'],
  desc:'Real-time voice, dubbing, AI video and directing by description — demos, latency tricks and consent rails.',
  grad:'linear-gradient(120deg,#059669,#0891b2 55%,#db2777)',voices:['@VoiceLab','@VideoForge']},
 {slug:'open-source-ai',name:'Open Source AI',icon:'🌐',topic:'Open Source',topics:['Open Source'],
  desc:'Open weights, local models and shared evals — build with frontier tools, no permission slip required.',
  grad:'linear-gradient(120deg,#1d4ed8,#059669 60%,#0891b2)',voices:['@OpenWeights','@CodeCompanion']},
 {slug:'ai-founders-india',name:'AI Founders India',icon:'🚀',topic:'AI Trends',topics:['AI Trends','Agents'],
  desc:'Founders building AI products from India for the world — distribution, pricing, compliance and first customers.',
  grad:'linear-gradient(120deg,#d97706,#db2777 55%,#6d28d9)',voices:['@ShipItAI','@SafetySignal']}
];
let communityView=null; /* slug when detail open, null = list */
let communityCounts=null; /* slug -> real member count from Supabase, null = unknown */
const communityJoinsKey=()=>'neural_community_joins_'+userKey();
const getCommunityJoins=()=>new Set(store.get(communityJoinsKey(),[]));
const getCustomCommunities=()=>store.get('neural_communities_custom',[]);
function allCommunities(){return [...COMMUNITIES_SEED,...getCustomCommunities()]}
const findCommunity=slug=>allCommunities().find(c=>c.slug===slug);
function communityMemberLabel(c){
 const joined=getCommunityJoins().has(c.slug);
 const n=communityCounts?communityCounts[c.slug]:undefined;
 if(n!=null)return `${n} member${n===1?'':'s'}${joined?' · you are in ✓':''}`;
 return joined?'Founding community · you are a founding member ✓':'Founding community';
}
let communityCountsAt=0;
async function fetchCommunityCounts(){
 if(communityCounts&&Date.now()-communityCountsAt<300000)return; /* 5-min cache: panel opens must not hammer the DB under load */
 try{const rows=await api('/rest/v1/community_members?select=community_slug&limit=1000');
  const counts={};(rows||[]).forEach(r=>counts[r.community_slug]=(counts[r.community_slug]||0)+1);
  communityCounts=counts;communityCountsAt=Date.now();
  /* merge my server joins into local state */
  if(user){try{const mine=await api(`/rest/v1/community_members?select=community_slug&user_id=eq.${user.id}`);
   const joins=getCommunityJoins();(mine||[]).forEach(r=>joins.add(r.community_slug));
   store.set(communityJoinsKey(),[...joins])}catch{}}
 }catch{communityCounts=null/* table arrives with premium_phase4 SQL; local joins still work */}
 const draft=$('#commPostText')?.value;
 if(!panelGone($('#communitiesPanel'))&&!draft)renderCommunities();
}
async function toggleCommunityJoin(slug){
 const c=findCommunity(slug);if(!c)return;
 if(!user){toast('Login to join '+c.name);openAuthModal();return}
 const joins=getCommunityJoins(),on=!joins.has(slug);
 on?joins.add(slug):joins.delete(slug);
 store.set(communityJoinsKey(),[...joins]);
 if(communityCounts)communityCounts[slug]=Math.max(0,(communityCounts[slug]||0)+(on?1:-1));
 renderCommunities();
 toast(on?`Welcome to ${c.name} ${c.icon}`:`Left ${c.name}`);
 logActivity((on?'Joined community ':'Left community ')+c.name);
 if(!demoMode){try{
  if(on)await api('/rest/v1/community_members',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates'},
   body:JSON.stringify({community_slug:slug,user_id:user.id,handle:myHandle()})});
  else await api(`/rest/v1/community_members?community_slug=eq.${encodeURIComponent(slug)}&user_id=eq.${user.id}`,{method:'DELETE'});
 }catch{/* local join kept until premium_phase4 SQL runs */}}
}
function showCommunities(on){
 const p=$('#communitiesPanel');if(!p)return;
 if(on){hidePanelAnimated($('#dashboard'));hidePanelAnimated($('#alertsPanel'));
  hidePanelAnimated($('#messagesPanel'));hidePanelAnimated($('#settingsPanel'));
  p.hidden=false;renderCommunities();fetchCommunityCounts();animatePanelIn(p)}
 else{hidePanelAnimated(p);communityView=null}
 syncOverlayChrome();
}
function communityCard(c){
 const joined=getCommunityJoins().has(c.slug);
 return `<article class="comm-card">
  <button type="button" class="comm-cover" data-comm-open="${esc(c.slug)}" style="background:${esc(c.grad)}" aria-label="Open ${esc(c.name)}">
   <span class="comm-icon" aria-hidden="true">${esc(c.icon)}</span>
   <span class="comm-cover-name">${esc(c.name)}</span>
   <span class="comm-topic">${esc(c.topic)}</span></button>
  <div class="comm-body"><p>${esc(c.desc)}</p>
   <div class="comm-meta"><span>${esc(communityMemberLabel(c))}</span>
    <span class="comm-voices">${(c.voices||[]).map(v=>avatar(v,'comm-av')).join('')}</span></div>
   <div class="comm-actions">
    <button type="button" class="comm-open-btn" data-comm-open="${esc(c.slug)}">Open room →</button>
    <button type="button" class="comm-join-btn${joined?' joined':''}" data-comm-join="${esc(c.slug)}" aria-pressed="${joined}">${joined?'Joined ✓':'Join'}</button>
   </div></div></article>`;
}
function renderCommunities(){
 const p=$('#communitiesPanel');if(!p||p.hidden)return;
 if(communityView&&findCommunity(communityView))return renderCommunityDetail(findCommunity(communityView));
 communityView=null;
 const joins=getCommunityJoins();
 const mine=allCommunities().filter(c=>joins.has(c.slug));
 const rest=allCommunities().filter(c=>!joins.has(c.slug));
 p.innerHTML=`<div class="comm-wrap">
  <div class="comm-head"><div><h2>👥 Communities</h2><p>Rooms where AI builders, creators and founders talk shop ✦</p></div>
   <button type="button" class="dm-close" data-comm-close aria-label="Close communities">✕</button></div>
  ${mine.length?`<h3 class="comm-sec">Your rooms</h3><div class="comm-grid">${mine.map(communityCard).join('')}</div>`:''}
  <h3 class="comm-sec">${mine.length?'Discover more':'Founding rooms'}</h3>
  <div class="comm-grid">${rest.map(communityCard).join('')}</div>
  <section class="comm-create">
   <h3>✦ Start a community</h3>
   <p>Found a niche Neural is missing? Name it, pick its AI topic, and invite the first members.</p>
   <form id="commCreateForm">
    <input id="commName" maxlength="48" placeholder="Community name — e.g. Robotics India" aria-label="Community name" required>
    <input type="hidden" id="commTopic" value="Agents">
    <div class="comm-topic-chips" role="group" aria-label="Community topic">
     ${['Agents','GPT','Claude','Gemini','Voice AI','Video AI','Robots','Open Source','Chips','Policy','AI Trends'].map((t,i)=>`<button type="button" data-comm-topic="${t}" class="${i===0?'on':''}" aria-pressed="${i===0}">${t}</button>`).join('')}
    </div>
    <textarea id="commDesc" maxlength="220" rows="2" placeholder="What will members talk about? (AI topics only)" aria-label="Community description" required></textarea>
    <button type="submit" class="comm-create-btn">Create community</button>
   </form></section>
  <p class="comm-foot">Community posts follow the same AI-only rule as the feed ✦</p></div>`;
 syncCapsule(p.querySelector('.comm-topic-chips'));
 p.querySelectorAll('[data-comm-topic]').forEach(b=>b.onclick=()=>{
  p.querySelectorAll('[data-comm-topic]').forEach(x=>{x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',x===b)});
  $('#commTopic').value=b.dataset.commTopic;
  syncCapsule(p.querySelector('.comm-topic-chips'))});
 p.querySelector('[data-comm-close]').onclick=()=>navTo('home');
 p.querySelectorAll('[data-comm-open]').forEach(b=>b.onclick=()=>{communityView=b.dataset.commOpen;renderCommunities();p.scrollTo({top:0,behavior:reducedMotion()?'auto':'smooth'});contentFade(p.querySelector('.comm-wrap'))});
 p.querySelectorAll('[data-comm-join]').forEach(b=>b.onclick=()=>toggleCommunityJoin(b.dataset.commJoin));
 $('#commCreateForm').onsubmit=e=>{e.preventDefault();
  if(!user){toast('Login to create a community');openAuthModal();return}
  const name=$('#commName').value.trim(),topic=$('#commTopic').value,desc=$('#commDesc').value.trim();
  if(name.length<3)return toast('Give it a slightly longer name');
  const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48)||('room-'+Date.now());
  if(findCommunity(slug))return toast('A community with that name already exists');
  const grads=['linear-gradient(120deg,#6d28d9,#0891b2)','linear-gradient(120deg,#db2777,#d97706)','linear-gradient(120deg,#059669,#2563eb)','linear-gradient(120deg,#2563eb,#db2777)'];
  const custom=getCustomCommunities();
  custom.push({slug,name,icon:'✦',topic,topics:[topic],desc,grad:grads[custom.length%grads.length],
   voices:[],creator:myHandle(),created_at:new Date().toISOString()});
  store.set('neural_communities_custom',custom);
  const joins=getCommunityJoins();joins.add(slug);store.set(communityJoinsKey(),[...joins]);
  logActivity('Created community '+name);communityView=slug;renderCommunities();
  toast(name+' is live 👥 You are its first member')};
}
function communityLocalPosts(slug){
 return store.get('neural_community_posts',[]).filter(x=>x.community_slug===slug);
}
async function communityFeedPosts(c){
 const seen=new Set(),out=[];
 const add=p=>{const k=normContent(p.content);if(!seen.has(k)&&!getMutedSet().has(p.author_label)){seen.add(k);out.push(p)}};
 communityLocalPosts(c.slug).forEach(add);
 store.get('neural_my_posts_'+userKey(),[]).filter(p=>p.community_slug===c.slug).forEach(add);
 if(!demoMode){
  const topicOr=c.topics.map(t=>`topic.eq.${encodeURIComponent(t)}`).join(',');
  let rows=null;
  try{rows=await api(`/rest/v1/posts?select=*&order=created_at.desc,id.desc&limit=30&or=(community_slug.eq.${encodeURIComponent(c.slug)},${topicOr})`)}
  catch{try{rows=await api(`/rest/v1/posts?select=*&order=created_at.desc,id.desc&limit=30&or=(${topicOr})`)}catch{}}
  (rows||[]).forEach(add);
 }
 pool.filter(p=>p.community_slug===c.slug||c.topics.includes(p.topic)).forEach(add);
 SEED_POSTS.filter(s=>c.topics.includes(s[1])).slice(0,6)
  .forEach((s,i)=>add({id:-(9000+i),author_label:s[0],topic:s[1],content:s[2],is_ai_generated:true,created_at:new Date(Date.now()-(i+2)*36e5).toISOString()}));
 if(out.length<6){
  const batch=makeGeneratedBatch({count:6,topic:c.topic,seen,seqStart:genSeq+5000,seedStart:genSeedIdx,interests:[]});
  batch.posts.forEach(add);
 }
 return out.slice(0,15);
}
function renderCommunityDetail(c){
 const p=$('#communitiesPanel');if(!p)return;
 const joined=getCommunityJoins().has(c.slug);
 const members=[...(c.voices||[]),...(joined&&user?[myHandle()]:[])];
 p.innerHTML=`<div class="comm-wrap">
  <div class="comm-detail-cover" style="background:${esc(c.grad)}">
   <button type="button" class="comm-back" data-comm-back aria-label="Back to communities">←</button>
   <span class="comm-detail-icon" aria-hidden="true">${esc(c.icon)}</span>
   <h2>${esc(c.name)}</h2><p>${esc(c.desc)}</p>
   <div class="comm-detail-meta"><span class="comm-topic">${esc(c.topic)}</span>
    <span>${esc(communityMemberLabel(c))}</span>${c.creator?`<span>by ${esc(c.creator)}</span>`:''}
    <button type="button" class="comm-join-btn light${joined?' joined':''}" data-comm-join="${esc(c.slug)}" aria-pressed="${joined}">${joined?'Joined ✓':'Join community'}</button></div>
  </div>
  <div class="comm-members"><span class="comm-members-label">In the room</span>
   ${members.map(h=>`<span class="comm-member">${avatar(h,'comm-av')}<span>${esc(nameFor(h))}${(c.voices||[]).includes(h)?' ✦':''}</span></span>`).join('')}
   ${joined?'':'<span class="comm-member-hint">Join to add yourself</span>'}</div>
  <form class="comm-composer" id="commComposer">
   <div class="comm-composer-tag">Posting to ${esc(c.icon)} ${esc(c.name)} · ${esc(c.topic)}</div>
   <textarea id="commPostText" maxlength="${postLimit()}" rows="2" placeholder="Share with ${esc(c.name)}… (AI topics only)" aria-label="Post to ${esc(c.name)}"></textarea>
   <div class="comm-composer-row"><span id="commMsg" role="status"></span>
    <span class="comm-char" id="commCharCount">${postLimit()} left${isVerified()?' · Verified · 2000':''}</span>
    <button type="submit" id="commPostSubmit" disabled>Post to room</button></div>
  </form>
  <div class="comm-feed" id="commFeed"><div class="empty">Loading room posts…</div></div></div>`;
 p.querySelector('[data-comm-back]').onclick=()=>{communityView=null;renderCommunities();p.scrollTo({top:0,behavior:reducedMotion()?'auto':'smooth'});contentFade(p.querySelector('.comm-wrap'))};
 p.querySelector('[data-comm-join]').onclick=()=>toggleCommunityJoin(c.slug);
 const ta=$('#commPostText'),submit=$('#commPostSubmit'),msg=$('#commMsg');
 ta.addEventListener('input',()=>{
  const cc=$('#commCharCount');
  if(cc)cc.textContent=(postLimit()-ta.value.length)+' left'+(isVerified()?' · Verified · 2000':'');
  const v=ta.value.trim();if(!v){submit.disabled=true;msg.textContent='';return}
  const g=guardCheck(v);submit.disabled=!g.allowed||ta.value.length>postLimit();
  msg.textContent=g.allowed?'✓ AI topic — ready for the room':'⚠ '+g.reason+' '+g.hint;});
 $('#commComposer').onsubmit=async e=>{e.preventDefault();
  const content=ta.value.trim();if(!content)return;
  if(!user){toast('Login to post in '+c.name);openAuthModal();return}
  if(!getCommunityJoins().has(c.slug)){toast('Join '+c.name+' first, then post');return}
  if(content.length>postLimit()){msg.textContent='⚠ Over the '+postLimit()+'-character limit.';return}
  const g=guardCheck(content);if(!g.allowed){msg.textContent='⚠ '+g.reason+' '+g.hint;return}
  submit.disabled=true;
  const payload={author_id:user.id,author_label:myHandle(),content,topic:c.topic,community_slug:c.slug};
  let row=null;
  try{const rows=await api('/rest/v1/posts',{method:'POST',body:JSON.stringify(payload)});row=rows?.[0]}
  catch(err){
   if(/community_slug|PGRST204|schema cache/i.test(String(err&&err.message||err))){
    try{const{community_slug,...rest}=payload;
     const rows=await api('/rest/v1/posts',{method:'POST',body:JSON.stringify(rest)});
     row=rows?.[0]?{...rows[0],community_slug:c.slug}:null}catch{}
   }
  }
  if(!row)row={id:Date.now(),author_id:user.id,author_label:myHandle(),content,topic:c.topic,
   community_slug:c.slug,created_at:new Date().toISOString()};
  const local=store.get('neural_community_posts',[]);local.unshift(row);
  store.set('neural_community_posts',local.slice(0,100));
  const mine=store.get('neural_my_posts_'+userKey(),[]);
  if(!mine.some(x=>x.id===row.id)){mine.unshift(row);store.set('neural_my_posts_'+userKey(),mine.slice(0,100))}
  logActivity('Posted in '+c.name+': '+content.slice(0,60));
  ta.value='';msg.textContent='';submit.disabled=true;
  toast('Posted to '+c.name+' 👥');
  const feed=$('#commFeed');if(feed){const empty=feed.querySelector('.empty');if(empty)empty.remove();
   feed.insertAdjacentHTML('afterbegin',postHtml(row))}};
 communityFeedPosts(c).then(posts=>{
  if(communityView!==c.slug||panelGone(p))return;
  const feed=$('#commFeed');if(!feed)return;
  feed.innerHTML=posts.length?posts.map(postHtml).join('')
   :'<div class="empty">No posts in this room yet — start the conversation above ✦</div>';
 }).catch(()=>{const feed=$('#commFeed');if(feed)feed.innerHTML='<div class="empty">Could not load room posts — try again.</div>'});
}
$('#communitiesPanel')?.addEventListener('click',feedClick);

/* apply saved settings on load */
applyThemePref(getSettings().theme);
syncComposerLimit();
syncDrawerAvatar();
syncCapsules();

document.addEventListener('visibilitychange',()=>document.body.classList.toggle('aurora-paused',document.hidden));

/* ===== immersive v20261221d: command palette, shortcuts, scroll progress =====
   Client-side only, reuses existing search/nav. No new network calls. */
(function(){
 const typing=()=>{const a=document.activeElement;return a&&(/INPUT|TEXTAREA|SELECT/.test(a.tagName)||a.isContentEditable)};
 /* scroll progress: transform-only, rAF-throttled, passive */
 const bar=document.getElementById('scrollProgress');let ticking=false;
 function paintProgress(){ticking=false;if(!bar)return;
  const max=document.documentElement.scrollHeight-innerHeight;
  bar.style.transform=`scaleX(${max>0?Math.min(1,Math.max(0,scrollY/max)):0})`}
 addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(paintProgress)}},{passive:true});
 addEventListener('resize',paintProgress,{passive:true});paintProgress();

 const ACTIONS=[
  ['⌂','Home','Fresh AI feed',()=>navTo('home')],
  ['⌕','Explore & search','Find topics and voices',()=>navTo('explore')],
  ['✉','Messages','Your DMs',()=>navTo('messages')],
  ['👥','Communities','AI rooms',()=>navTo('communities')],
  ['◉','Dashboard','Your Neural home',()=>navTo('profile')],
  ['⚙','Settings','Theme, privacy, account',()=>navTo('settings')],
  ['✦','Daily debate',debateForDate().question,()=>{$('#poll')?.scrollIntoView({behavior:reducedMotion()?'auto':'smooth'})}],
  ['☀','Toggle theme','Dark / light',()=>$('#themeBtn')?.click()],
  ['＋','New post','Share an AI take',()=>$('#composeBtn')?.click()],
 ];
 /* Ishan 21dec: top search expands SIDEWAYS (X-style) and hosts the
    command palette as its dropdown — one field, no separate overlay. */
 const topForm=document.getElementById('topSearchForm');
 const topInput=document.getElementById('topSearch');
 const topBox=document.getElementById('topSearchResults');
 const topClose=document.getElementById('topSearchClose');
 let items=[],sel=0,paletteOpen=false;
 function collapseTopSearch(blur){
  paletteOpen=false;
  topForm?.classList.remove('expanded');
  document.querySelector('.topbar')?.classList.remove('search-open');
  if(topBox)topBox.hidden=true;
  if(topClose)topClose.hidden=true;
  topInput?.setAttribute('aria-expanded','false');
  if(blur)topInput?.blur();
 }
 function run(i){const it=items[i];if(!it)return;collapseTopSearch(true);setTimeout(()=>it.run(),30)}
 function searchFeed(v){
  collapseTopSearch(true);
  const s=$('#search');
  if(s){s.value=v;s.dispatchEvent(new Event('input',{bubbles:true}))}
  window.scrollTo({top:0,behavior:reducedMotion()?'auto':'smooth'});
 }
 function renderPalette(){
  if(!topBox||!topInput)return;
  const q=topInput.value.trim().toLowerCase();
  const labelled=ACTIONS.filter(a=>!q||(a[1]+' '+a[2]).toLowerCase().includes(q));
  items=labelled.map(a=>({run:a[3]}));
  topBox.innerHTML=(q?`<button type="button" class="palette-item sel" data-i="-1"><span class="palette-ic">⌕</span><span><b>Search “${esc(topInput.value.trim())}”</b><small>Search the live feed</small></span><kbd>↵</kbd></button>`:'')
   +labelled.map((a,i)=>`<button type="button" class="palette-item${i===0&&!q?' sel':''}" data-i="${i}"><span class="palette-ic">${a[0]}</span><span><b>${a[1]}</b><small>${a[2]}</small></span></button>`).join('')
   +`<div class="palette-hint"><span><kbd>j</kbd><kbd>k</kbd> feed</span><span><kbd>l</kbd> like</span><span><kbd>esc</kbd> / × close</span></div>`;
  sel=q?-1:0;
  topBox.querySelectorAll('.palette-item').forEach(b=>{
   /* pointerdown fires before input blur, so taps never get lost */
   b.addEventListener('pointerdown',e=>e.preventDefault());
   b.onclick=()=>{if(b.dataset.i==='-1')searchFeed(topInput.value.trim());else run(+b.dataset.i)};
  });
 }
 function expandTopSearch(){
  if(!topForm||!topInput)return;
  paletteOpen=true;
  topForm.classList.add('expanded');
  document.querySelector('.topbar')?.classList.add('search-open');
  if(topBox)topBox.hidden=false;
  if(topClose)topClose.hidden=false;
  topInput.setAttribute('aria-expanded','true');
  renderPalette();
 }
 function openPalette(){expandTopSearch();topInput?.focus();topInput?.select?.()}
 if(topForm&&topInput){
  topForm.addEventListener('submit',e=>{e.preventDefault();
   const v=topInput.value.trim();if(v)searchFeed(v)});
  topForm.addEventListener('click',()=>{if(!paletteOpen)expandTopSearch()});
  topInput.addEventListener('focus',expandTopSearch);
  topInput.addEventListener('input',renderPalette);
  topInput.addEventListener('keydown',e=>{
   const btns=topBox?[...topBox.querySelectorAll('.palette-item')]:[];
   if(e.key==='Escape'){e.preventDefault();collapseTopSearch(true)}
   else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();
    if(!btns.length)return;
    let idx=btns.findIndex(b=>b.classList.contains('sel'));
    idx=(idx+(e.key==='ArrowDown'?1:-1)+btns.length)%btns.length;
    btns.forEach(b=>b.classList.remove('sel'));btns[idx]?.classList.add('sel');
    btns[idx]?.scrollIntoView({block:'nearest'})}
   else if(e.key==='Enter'){e.preventDefault();
    const selBtn=topBox?.querySelector('.palette-item.sel');
    if(selBtn)selBtn.click();else if(topInput.value.trim())searchFeed(topInput.value.trim())}
  });
  /* visible × close (iPhone has no Esc): pointerdown so it beats blur,
     stopPropagation so the form click handler never re-expands it */
  topClose?.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();collapseTopSearch(true)});
  topClose?.addEventListener('click',e=>{e.preventDefault();e.stopPropagation()});
  /* tap outside: close AND blur, else iOS keyboard stays up over an
     invisible collapsed input and the screen feels stuck */
  document.addEventListener('pointerdown',e=>{
   if(paletteOpen&&!topForm.contains(e.target))collapseTopSearch(true);
  },{capture:true});
  topForm.addEventListener('focusout',e=>{
   if(!topForm.contains(e.relatedTarget))collapseTopSearch(false);
  });
  /* failsafes: never leave a stuck dropdown behind */
  document.addEventListener('visibilitychange',()=>{if(document.hidden)collapseTopSearch(true)});
  addEventListener('pagehide',()=>collapseTopSearch(true));
 }
 /* keyboard: Cmd/Ctrl+K or / expands top search; j/k walk posts; l likes focused */
 let focusIdx=-1;
 function focusPost(dir){
  const posts=[...document.querySelectorAll('#feed .post')];if(!posts.length)return;
  focusIdx=Math.min(posts.length-1,Math.max(0,focusIdx+dir));
  posts.forEach((p,i)=>p.classList.toggle('kbd-focus',i===focusIdx));
  posts[focusIdx].scrollIntoView({behavior:reducedMotion()?'auto':'smooth',block:'center'});
 }
 document.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openPalette();return}
  if(typing()||paletteOpen||document.getElementById('readerOverlay'))return;
  if(e.key==='/'){e.preventDefault();openPalette()}
  else if(e.key==='j')focusPost(1);
  else if(e.key==='k')focusPost(-1);
  else if(e.key==='l'){const p=document.querySelector('#feed .post.kbd-focus [data-act="likes"]');if(p)p.click()}
 });
})();
