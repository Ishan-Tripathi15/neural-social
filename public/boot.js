/* Neural boot (v20261225a): theme before paint + splash lifecycle.
   Extracted from inline scripts so CSP can enforce script-src 'self'. */
(function(){
  var t=null;
  try{var s=JSON.parse(localStorage.getItem('neural_settings_guest')||'{}');t=s.theme}catch(e){}
  if(t!=='dark'&&t!=='light'){try{t=localStorage.getItem('neural_theme')}catch(e){}}
  try{if(localStorage.getItem('neural_token'))document.documentElement.dataset.neuralSession='1'}catch(e){}
  document.documentElement.dataset.theme=(t==='dark'||t==='light')?t:(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
  function splash(){
    var s=document.getElementById('splash');window.__neuralSplashDone=false;
    function done(){if(window.__neuralSplashDone)return;window.__neuralSplashDone=true;
      if(s)s.remove();window.dispatchEvent(new Event('neural:splash-done'))}
    if(!s){done();return}
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){done();return}
    var timer=setTimeout(done,1000);
    s.addEventListener('pointerdown',function(){clearTimeout(timer);s.classList.add('skip');setTimeout(done,190)},{once:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',splash);else splash();
})();
