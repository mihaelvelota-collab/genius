// Кнопка «Войти через Google». В программах Genius её нет: Google не пускает вход во встроенных окнах.
if(!/Electron|GeniusApp/.test(navigator.userAgent)){
  let ready,then;
  const load=()=>ready??=new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=()=>{
    google.accounts.id.initialize({client_id:'603437355429-0o7te969f1uq4hv5cgcmv5f7qaei3vj4.apps.googleusercontent.com',callback:r=>then?.(r.credential),ux_mode:'popup',auto_select:false});ok()};
    s.onerror=()=>{ready=undefined;no(new Error('Google не загрузился'))};document.head.append(s)});
  window.geniusGoogle=async(box,text,callback)=>{await load();then=callback;
    google.accounts.id.renderButton(box,{type:'standard',theme:'filled_black',size:'large',shape:'pill',text,locale:'ru',width:Math.max(200,Math.min(380,box.clientWidth||300))})};
}
