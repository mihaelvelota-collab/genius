{
const API=/(^|\.)netlify\.app$|^localhost$/.test(location.hostname)?'':'https://genius-sqrt-chat.netlify.app';
const COLORS=['#ffffff','#ff7a6b','#ffb347','#f4e04d','#5fd38a','#58c7f3','#8f9bff','#f08bd6'];
const card=document.getElementById('card');
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
const ses=(k,v)=>{try{return v===undefined?sessionStorage.getItem(k):v===null?sessionStorage.removeItem(k):sessionStorage.setItem(k,v)}catch{return null}};
async function api(path,body){
  let r;try{r=await fetch(API+path,body&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})}catch{throw new Error('Нет связи. Попробуйте ещё раз.')}
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(new Error(j.error||(r.status===429?'Слишком много попыток. Подождите минуту.':'Сервер сейчас не отвечает. Попробуйте ещё раз.')),{status:r.status});
  return j;
}
const d={login:'',password:'',color:0,google:undefined,code:ses('genius-code')||''};
const paint=()=>document.documentElement.style.setProperty('--me',COLORS[d.color]);
const hint=()=>{const p=el('p',{className:'hint'});p.setAttribute('role','status');p.say=(t,c='')=>{p.textContent=t;p.className='hint '+c};return p};
function field(id,label,props,...more){return[el('label',{htmlFor:id,textContent:label}),el('div',{className:'f'},el('input',{id,required:true,...props}),...more)]}
const eye=id=>el('button',{type:'button',textContent:'Показать',onclick:e=>{const i=document.getElementById(id),on=i.type==='password';i.type=on?'text':'password';e.target.textContent=on?'Скрыть':'Показать'}});
const link=(textContent,onclick)=>el('button',{type:'button',textContent,onclick});
const $=i=>document.getElementById(i);

// step от 1 до 4 рисует полоску регистрации, 0 — экран без неё
function screen(step,title,sub,nodes,go,submit,foot=[]){
  const bar=el('div',{id:'steps'},...[1,2,3,4].map(n=>el('i',{className:n<=step?'on':''})));bar.setAttribute('role','img');bar.setAttribute('aria-label',`Шаг ${step} из 4`);
  const b=el('button',{className:'go',textContent:go}),f=el('form',{},...nodes,b);
  f.onsubmit=async e=>{e.preventDefault();if(b.disabled)return;b.disabled=true;b.textContent='Секунду…';try{await submit()}finally{b.disabled=false;b.textContent=go}};
  card.replaceChildren(el('div',{className:'step'},...(step?[bar]:[]),el('h1',{textContent:title}),el('p',{className:'sub',textContent:sub}),f,el('div',{className:'foot'},...foot)));
  document.title='Genius: '+title;f.querySelector('input:not([type=checkbox])')?.focus({preventScroll:true});
  return b;
}
function strength(p){
  if(p.length<8)return[0,'Нужно ещё '+(8-p.length)];
  const kinds=[/\p{Ll}/u,/\p{Lu}/u,/\d/,/[^\p{L}\d]/u].filter(r=>r.test(p)).length;
  if(/^(.)\1+$/.test(p)||/12345|qwerty|password|йцукен|пароль/i.test(p)||(d.login&&p.toLowerCase().includes(d.login.toLowerCase())))return[1,'Легко угадать'];
  const n=Math.min(4,1+(p.length>=11)+(p.length>=15)+(kinds>=3));return[n,['','Слабый, лучше длиннее','Нормальный','Хороший','Отличный'][n]];
}

// кнопка Google; внутри программ Google вход не разрешает, там остаются имя и пароль
function google(text,then){
  if(!window.geniusGoogle)return[];
  const box=el('div',{className:'gbox'}),h=hint(),or=el('div',{className:'or',textContent:'или'}),all=el('div',{className:'google'},or,box,h);
  geniusGoogle(box,text,async credential=>{h.say('Секунду…');try{await then(credential);h.say('')}catch(e){h.say(e.message,'no')}}).catch(()=>all.remove());
  return[all];
}
const withGoogle=async credential=>{const j=await api('/api/google',{google:credential});if(j.token)return done(j);d.google=credential;d.login=suggest(credential);name()};
// имя из Google подставляем только на этом устройстве, на сервере оно не сохраняется
function suggest(c){try{const b=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(c.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0))));return(b.given_name||'').replace(/[^\p{L}\p{N}_-]/gu,'').slice(0,24)}catch{return''}}

function signin(){
  const h=hint();
  screen(0,'С возвращением','Войдите, чтобы открыть свои чаты.',[...field('login','Имя',{value:d.login,autocomplete:'username',maxLength:24,autocapitalize:'none',spellcheck:false}),el('p',{className:'hint'}),
    ...field('password','Пароль',{type:'password',autocomplete:'current-password',minLength:8,maxLength:200},eye('password')),h],'Войти',async()=>{
      try{done(await api('/api/login',{login:$('login').value,password:$('password').value}))}catch(e){h.say(e.message,'no')}},
    [...google('signin_with',withGoogle),link('Создать аккаунт',()=>{d.login='';d.google=undefined;name()}),link('Забыли пароль?',()=>{d.login=$('login').value;recover()})]);
}
function name(){
  const h=hint();let t,last='';
  const check=async()=>{const v=$('login').value.trim();last=v;if(!v)return h.say('');if(!/^[\p{L}\p{N}_-]{2,24}$/u.test(v))return h.say('От 2 до 24 букв, цифр, «_» или «-»','no'),false;
    try{const j=await api('/api/name?login='+encodeURIComponent(v));if(last!==v)return false;j.free?h.say('Имя свободно','ok'):h.say('Это имя уже занято','no');return j.free}catch(e){h.say(e.message,'no');return false}};
  screen(1,'Как вас зовут?',d.google?'Google подключён. Имя и пароль пригодятся для входа в программах.':'Это имя вы будете вводить при входе.',[...field('login','Имя',{value:d.login,autocomplete:'username',maxLength:24,autocapitalize:'none',spellcheck:false,oninput:()=>{clearTimeout(t);h.say('');t=setTimeout(check,500)}}),h],'Дальше',
    async()=>{clearTimeout(t);if(await check()){d.login=$('login').value.trim();password()}},[...(d.google?[]:google('signup_with',withGoogle)),link('У меня уже есть аккаунт',()=>{d.google=undefined;signin()})]);
  if(d.login)check();
}
function meterField(label){
  const bars=[0,1,2,3].map(()=>el('i')),m=el('div',{id:'meter'},...bars),h=hint();
  const show=()=>{const v=$('password').value,[n,t]=strength(v);bars.forEach((b,i)=>b.style.background=i<n?['#ff7a6b','#ffb347','#9ad35f','#5fd38a'][n-1]:'');h.say(v?t:'Не короче 8 символов')};
  return{nodes:[...field('password',label,{type:'password',autocomplete:'new-password',minLength:8,maxLength:200,oninput:show},eye('password')),m,h],h,show};
}
function password(){
  const m=meterField('Пароль');
  screen(2,`Привет, ${d.login}!`,'Придумайте пароль.',m.nodes,'Дальше',async()=>{const v=$('password').value;if(strength(v)[1]==='Легко угадать')return m.h.say('Этот пароль легко угадать, придумайте другой','no');d.password=v;look()},[link('Назад',name)]);
  $('password').value=d.password;m.show();
}
function look(){
  const face=el('div',{id:'face',textContent:[...d.login][0].toUpperCase()});face.setAttribute('aria-hidden','true');
  const row=el('div',{id:'colors'});row.append(...COLORS.map((c,n)=>{const b=el('button',{type:'button',style:'background:'+c,ariaLabel:'Цвет '+(n+1),onclick:()=>{d.color=n;paint();for(const o of row.children)o.setAttribute('aria-pressed',o===b)}});b.setAttribute('aria-pressed',n===d.color);return b}));
  screen(3,'Ваш аватар','Выберите цвет, потом его можно поменять в настройках.',[face,row],'Дальше',async()=>code(),[link('Назад',password)]);
}
function code(){
  const h=hint();
  screen(4,'Код приглашения',d.code?'Код уже подставлен, осталось нажать кнопку.':'Genius пока работает по приглашениям. Код даёт его владелец.',[...field('code','Код',{value:d.code,autocomplete:'off',autocapitalize:'characters',spellcheck:false}),h],'Создать аккаунт',async()=>{
    d.code=$('code').value;
    try{const j=await api('/api/register',d);ses('genius-code',null);ses('genius-first','1');save(j);saved(j.recovery)}
    catch(e){if(e.status===400&&d.google){d.google=undefined;return h.say('Вход через Google устарел. Нажмите ещё раз, создадим без него, а Google привяжете в настройках','no')}if(e.status===409){name();card.querySelector('.hint').textContent=e.message;card.querySelector('.hint').className='hint no'}else h.say(e.message,'no')}},[link('Назад',look)]);
}
function recover(){
  const h=hint(),m=meterField('Новый пароль');
  screen(0,'Новый пароль','Нужен код восстановления, который вы сохранили при регистрации.',[...field('login','Имя',{value:d.login,autocomplete:'username',maxLength:24,autocapitalize:'none',spellcheck:false}),el('p',{className:'hint'}),
    ...field('rcode','Код восстановления',{autocomplete:'off',autocapitalize:'characters',spellcheck:false}),el('p',{className:'hint'}),...m.nodes,h],'Сменить пароль',async()=>{
      try{const j=await api('/api/recover',{login:$('login').value,recovery:$('rcode').value,password:$('password').value});save(j);saved(j.recovery,true)}catch(e){h.say(e.message,'no')}},[...google('continue_with',async c=>{const j=await api('/api/google',{google:c});if(!j.token)throw new Error('К этому Google не привязан аккаунт Genius');d.login=j.login;fresh(c)}),link('Назад',signin)]);
  m.show();
}
function fresh(credential){
  const h=hint(),m=meterField('Новый пароль');
  screen(0,'Новый пароль',`Аккаунт ${d.login}. Google подтвердил, что это вы.`,[...m.nodes,h],'Сменить пароль',async()=>{
    try{const j=await api('/api/recover',{google:credential,password:$('password').value});save(j);saved(j.recovery,true)}catch(e){h.say(e.message,'no')}},[link('Назад',signin)]);
  m.show();
}
function saved(recovery,again){
  const ok=el('input',{type:'checkbox',required:true}),out=el('output',{id:'rec',textContent:recovery});
  screen(0,again?'Пароль изменён':`Добро пожаловать, ${d.login}!`,(again?'Это новый код восстановления, старый больше не действует. ':'')+'Сохраните код: только он вернёт доступ, если забудете пароль. Больше мы его не покажем.',
    [out,el('label',{className:'check'},ok,'Я сохранил(а) код')],'Открыть Genius',async()=>{location.replace('./')},
    [link('Скопировать код',async e=>{try{await navigator.clipboard.writeText(recovery);e.target.textContent='Скопировано'}catch{e.target.textContent='Нажмите на код и скопируйте'}})]);
}
function save(j){try{localStorage.setItem('genius-token',j.token)}catch{}d.login=j.login;d.color=j.color;d.password='';paint()}
function done(j){save(j);location.replace('./')}
window.geniusBack=()=>{location.href='./';return true}; // кнопка «Назад» на Android
paint();location.hash==='#register'?name():signin();
}
