{
const $=i=>document.getElementById(i),root=document.body;
const log=$('log'),text=$('text'),go=$('go'),KEY='sqrt-chat',arrow=go.innerHTML;
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
let hist=[],ctl=null,files=[],apps=[],reading=0;
try{const h=JSON.parse(localStorage.getItem(KEY));if(Array.isArray(h))hist=h}catch{}
// содержимое файлов живёт только в памяти, в браузере сохраняются имена
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(hist.slice(-40).map(({files,...m})=>m)))}catch{}};
const down=()=>{log.scrollTop=log.scrollHeight};

async function api(path,opt={}){
  const r=await fetch(path,opt);
  if(r.status===401&&path!=='/api/login'){lock();throw new Error('Введите код доступа.')}
  if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||(r.status===429?'Слишком много запросов. Подождите минуту.':'Сервер сейчас не отвечает. Попробуйте ещё раз.'));
  return r;
}
const post=body=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const say=e=>e instanceof TypeError?'Связь прервалась. Попробуйте ещё раз.':e.message;

// внутри самих приложений ссылка на скачивание не нужна
const NATIVE=/Electron|; wv\)/.test(navigator.userAgent)||matchMedia('(display-mode:standalone)').matches;
if(NATIVE)document.querySelector('#lock .dl').remove();

/* вход */
function lock(){$('main').hidden=true;$('lock').hidden=false;$('view').hidden=true;$('code').focus()}
function enter(){$('lock').hidden=true;$('main').hidden=false;down();loadApps();hist.forEach(m=>m.job&&watch(m))}
$('lock').addEventListener('submit',async e=>{e.preventDefault();$('wrong').textContent='';
  try{await api('/api/login',post({code:$('code').value}));$('code').value='';enter()}catch(e){$('wrong').textContent=say(e)}});

/* сообщения */
function layout(){const on=log.children.length>0;$('new').hidden=!on;on?root.dataset.chat=1:delete root.dataset.chat;
  $('desk').hidden=!on;$('desk').textContent=root.classList.contains('desk')?'Чат':'Рабочий стол';dispatchEvent(new Event('resize'))}
function paint(m){
  const box=el('span'),near=log.scrollHeight-log.scrollTop-log.clientHeight<80;
  if(m.names?.length)box.append(el('span',{className:'names',textContent:m.names.join(', ')}));
  for(const t of m.thumbs||[])box.append(el('img',{className:'thumb',src:t,alt:'Ваше фото',onload:()=>near&&down()}));
  box.append(m.content);
  if(m.img){const i=el('img',{className:'pic',src:'/api/img/'+m.img,alt:'Картинка от Genius',onload:()=>near&&down()});i.onclick=()=>showImage(m.img);box.append(i)}
  if(m.app)box.append(el('button',{className:'open',type:'button',textContent:'Открыть',onclick:()=>showApp(m.app)}));
  const n=el('div',{className:'m '+(m.role==='user'?'user':'bot')+(m.wait||m.job?' wait':'')+(m.err?' err':'')},box);
  if(m.node?.isConnected)m.node.replaceWith(n);else log.append(n);
  Object.defineProperty(m,'node',{value:n,configurable:true,writable:true});
  if(near)down();
}
const add=m=>{hist.push(m);paint(m);layout();down();return m};
function state(b){window.busy=b;go.setAttribute('aria-label',b?'Остановить':'Отправить');go.innerHTML=b?'<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" fill="currentColor"/></svg>':arrow}
function fit(){text.style.height='44px';text.style.height=Math.min(text.scrollHeight,150)+'px'}

function outgoing(){
  let keep=2,room=4.8e6; // файлы повторно отправляем только для двух последних сообщений с ними, в пределах размера запроса
  const l=hist.filter(m=>!m.err&&!m.wait&&m.content).slice(-19).reverse().map(m=>{
    if(m.role!=='user')return{role:'assistant',content:(m.content+(m.img?'\n[Картинка создана]':m.app?'\n[Приложение создано]':'')).slice(0,12000)};
    const size=m.files?.length?JSON.stringify(m.files).length:0,send=size&&keep-->0&&size<=room;if(send)room-=size;
    return{role:'user',content:m.content+(m.names?.length&&!send?`\n[Ранее прикреплено: ${m.names.join(', ')}]`:''),files:send?m.files:[]};
  }).reverse();
  while(l[0].role!=='user')l.shift();
  return l;
}
async function ask(q,sent){
  const mine=ctl=new AbortController();
  root.classList.remove('desk');
  const me=add({role:'user',content:q,names:sent.map(f=>f.name),thumbs:sent.map(f=>f.thumb).filter(Boolean),files:sent.flatMap(f=>f.parts)}),messages=outgoing();
  const bot=add({role:'assistant',content:'',wait:true});state(true);save();
  let fail='',tool=null;
  try{
    const r=await api('/api/chat',{...post({messages,power}),signal:mine.signal}),rd=r.body.getReader(),dec=new TextDecoder();
    let buf='';
    for(;;){const{done,value}=await rd.read();if(done)break;
      buf+=dec.decode(value,{stream:true});const rows=buf.split('\n');buf=rows.pop();
      for(const row of rows){const e=JSON.parse(row);
        if(e.text){bot.content+=e.text;bot.wait=false}else if(e.tool)tool=e;else if(e.error)fail=e.error}
      paint(bot)}
    if(!bot.content&&!tool&&!fail)fail='GPT прислал пустой ответ. Спросите ещё раз.';
  }catch(e){fail=e.name==='AbortError'?(bot.content?'':'Остановлено.'):say(e)}
  if(ctl!==mine)return;
  bot.wait=false;
  if(tool&&!fail)await start(bot,tool);
  else if(fail){
    if(bot.content)add({role:'assistant',content:fail,err:true});
    else{bot.content=fail;bot.err=true;me.err=true;if(!text.value&&!files.length){text.value=q;files=sent;fit();tray()}}
  }
  paint(bot);save();ctl=null;state(false);
}

/* картинки и приложения */
async function start(m,{tool,args}){
  const kind=tool==='create_app'?'app':'image';
  if(!m.content)m.content=kind==='app'?`Делаю «${args.name}».`:'Рисую картинку.';
  try{const r=await api('/api/job',post({kind,...args,power}));m.job={id:(await r.json()).id,kind,name:args.name};watch(m)}
  catch(e){m.content=say(e);m.err=true}
}
async function watch(m){
  const{id,kind}=m.job;if(m.watching)return;Object.defineProperty(m,'watching',{value:true,configurable:true});paint(m);
  for(let bad=0;hist.includes(m);){
    await new Promise(r=>setTimeout(r,3000));
    let j;try{j=await(await api('/api/job/'+id)).json();bad=0}catch(e){if(++bad<20)continue;j={status:'error',error:say(e)}}
    if(j.status==='work')continue;
    if(j.status==='done'){m[kind==='app'?'app':'img']=j.result;m.content=kind==='app'?`«${m.job.name}» готово и стоит на рабочем столе.`:'Готово.';if(kind==='app')loadApps()}
    else{m.content=j.error||'Не получилось создать.';m.err=true}
    break;
  }
  delete m.job;delete m.watching;if(hist.includes(m)){paint(m);save()}
}
async function loadApps(){
  try{apps=await(await api('/api/apps')).json()}catch{return}
  $('apps').replaceChildren(...apps.map(a=>{
    const i=el('i');if(a.icon)i.style.backgroundImage=`url("/api/img/${encodeURIComponent(a.icon)}")`;else i.textContent=(a.name||'?')[0];
    return el('button',{type:'button',onclick:()=>showApp(a.id)},i,el('span',{textContent:a.name}));
  }));
  if(!apps.length)$('apps').append(el('p',{textContent:'Здесь появятся ваши приложения. Напишите, например: «Сделай игру в шахматы».'}));
  if(!NATIVE)$('apps').append(el('a',{className:'dl',href:'/download',textContent:'Скачать для Mac, Windows и Android'}));
}

/* просмотр */
let back=null;
function view(title,node,label,act){back=document.activeElement;$('title').textContent=title;$('body').replaceChildren(node);$('act').textContent=label;$('act').onclick=act;$('view').hidden=false;$('close').focus()}
function hide(){$('view').hidden=true;$('body').replaceChildren();back?.focus?.()}
$('close').addEventListener('click',hide);
addEventListener('keydown',e=>{if(e.key==='Escape')window.geniusBack()});
// кнопка «Назад» в приложении для Android: закрывает окно или меню и сообщает, было ли что закрывать
window.geniusBack=()=>{if(!$('view').hidden)return hide(),true;if($('modes')&&!$('modes').hidden)return $('modes').hidden=true;if(root.classList.contains('desk'))return $('desk').click(),true;return false};
function showImage(id){view('Картинка',el('img',{src:'/api/img/'+id,alt:'Картинка от Genius'}),'Сохранить',()=>el('a',{href:'/api/img/'+id,download:'genius.jpg'}).click())}
async function showApp(id){
  const a=apps.find(a=>a.id===id);let sure=false;
  view(a?.name||'Приложение',el('p',{textContent:'Открываю…',style:'margin:auto'}),'Удалить',async()=>{
    if(!sure){sure=true;$('act').textContent='Точно удалить?';return}
    try{await api('/api/app/'+id,{method:'DELETE'});hide();loadApps()}catch(e){$('act').textContent=say(e)}});
  try{
    const{html}=await(await api('/api/app/'+id)).json();
    // код приложения изолирован: без доступа к сети, cookie и переписке
    const csp=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:">`;
    const f=el('iframe',{title:a?.name||'Приложение',srcdoc:'<!DOCTYPE html>'+csp+html.replace(/^\s*<!doctype[^>]*>/i,'')});
    f.setAttribute('sandbox','allow-scripts allow-pointer-lock');
    if(!$('view').hidden)$('body').replaceChildren(f);
  }catch(e){$('body').replaceChildren(el('p',{textContent:say(e),style:'margin:auto;padding:16px'}))}
}

/* файлы */
const TEXT=/\.(txt|md|csv|tsv|json|xml|html?|css|js|mjs|ts|tsx|jsx|py|java|c|h|cpp|cs|go|rs|rb|php|swift|kt|sql|sh|yml|yaml|toml|ini|log|srt|svg)$/i;
const url=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(b)});
function shrink(src,w,h,side,q){const k=Math.min(1,side/Math.max(w,h)),c=el('canvas',{width:Math.round(w*k),height:Math.round(h*k)}),g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(src,0,0,c.width,c.height);return{type:'image',data:c.toDataURL('image/jpeg',q)}}
const soon=(p,ms)=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(new Error('timeout')),ms))]);
async function frames(f){
  const src=URL.createObjectURL(f),v=el('video',{muted:true,playsInline:true,preload:'auto',src});
  try{
    const on=n=>soon(new Promise((ok,no)=>{v.addEventListener(n,ok,{once:true});v.addEventListener('error',no,{once:true})}),15000);
    const ready=on('loadeddata');v.load();await ready;
    const N=6,D=Number.isFinite(v.duration)?v.duration:1,out=[{type:'text',name:f.name,text:`Видео длиной ${Math.round(D)} с. Дальше ${N} кадров по порядку, звука нет.`}];
    for(let i=0;i<N;i++){const s=on('seeked');v.currentTime=D*(i+.5)/N;await s;out.push(shrink(v,v.videoWidth,v.videoHeight,768,.7))}
    return out;
  }finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(src)}
}
async function read(f){
  if(f.type.startsWith('image/')&&f.type!=='image/svg+xml'){const b=await createImageBitmap(f);return[shrink(b,b.width,b.height,1600,.85)]}
  if(f.type.startsWith('video/'))return frames(f);
  if(f.type==='application/pdf'||/\.pdf$/i.test(f.name)){if(f.size>3e6)throw new Error('PDF больше 3 МБ, это слишком много');return[{type:'pdf',name:f.name.slice(0,200),data:(await url(f)).replace(/^data:[^;,]*/,'data:application/pdf')}]}
  if(f.type.startsWith('text/')||TEXT.test(f.name)){const t=await f.slice(0,240000).text();if(!t.trim())throw new Error('файл пустой');return[{type:'text',name:f.name.slice(0,200),text:t.length>60000?t.slice(0,59900)+'\n[дальше обрезано]':t}]}
  throw new Error('такой тип не поддерживается. Можно фото, видео, PDF и текст');
}
const weight=l=>l.reduce((n,f)=>n+JSON.stringify(f.parts).length,0);
function tray(msg=''){$('tray').replaceChildren(...files.map((f,i)=>el('button',{type:'button',textContent:f.name+'  ×',ariaLabel:'Убрать '+f.name,onclick:()=>{files.splice(i,1);tray()}})),...(msg?[el('p',{textContent:msg})]:[]))}
async function attach(list){
  let msg='';reading++;tray('Читаю файл…');
  for(const f of list){
    if(files.length>=4){msg='Можно до 4 файлов за раз.';break}
    try{const one={name:f.name||'Фото',parts:await read(f)};
      const pic=one.parts.find(p=>p.type==='image');if(pic){const i=await new Promise((ok,no)=>{const i=new Image;i.onload=()=>ok(i);i.onerror=no;i.src=pic.data});one.thumb=shrink(i,i.width,i.height,320,.7).data}

      if(weight([...files,one])>4.6e6)msg=`${one.name}: вместе файлы слишком большие.`;else files.push(one)}
    catch(e){msg=`${f.name}: ${/[а-я]/i.test(e.message)?e.message:'не удалось прочитать'}.`}
  }
  reading--;tray(msg);
}
$('clip').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async e=>{const l=[...e.target.files];e.target.value='';await attach(l)});
text.addEventListener('paste',e=>{const l=[...e.clipboardData.files];if(l.length){e.preventDefault();attach(l)}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();if(!$('main').hidden)attach([...e.dataTransfer.files])});

$('form').addEventListener('submit',e=>{e.preventDefault();if(window.busy)return ctl?.abort();if(reading)return;
  const q=text.value.trim()||(files.length?'Что здесь?':'');if(!q)return;const sent=files;files=[];tray();text.value='';fit();ask(q,sent)});
addEventListener('resize',down);
text.addEventListener('input',fit);
text.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!window.busy)$('form').requestSubmit()}});
$('new').addEventListener('click',()=>{const c=ctl;ctl=null;c?.abort();hist=[];save();log.textContent='';root.classList.remove('desk');state(false);layout();text.focus()});
$('desk').addEventListener('click',()=>{root.classList.toggle('desk');layout()});

/* режимы Chip, только на компьютере */
const chip=n=>{const p=[];for(let i=0;i<5;i++){const a=17.5+i*5.8;for(const[x,y,w,h]of[[a,2,3,8],[a,50,3,8],[2,a,8,3],[50,a,8,3]])p.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".6" fill="#f2f0ee"/>`)}
  return `<svg viewBox="0 0 60 60" aria-hidden="true">${p.join('')}<rect x="10.5" y="10.5" width="39" height="39" rx="4.5" fill="#444749" stroke="#6a6d70"/><rect x="14.5" y="14.5" width="31" height="31" rx="1.5" fill="#484b4e" stroke="#37393b"/><path d="M39 16h5v5z" fill="#a4d02a"/>${n?`<text x="30" y="37" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="${n>9?17:20}" fill="#dedbd8">${n}</text>`:''}</svg>`};
const PC=!/Android|iPhone|iPad|iPod/.test(navigator.userAgent)&&!(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
const MODES=[[1,'Быстрый','Простые ответы и картинки, почти не тратит кредиты'],[25,'Обычный','Хорошие ответы, картинки и приложения'],[50,'Максимум','Самые красивые картинки, игры и сайты']];
let power=25;
if(PC){
  try{const p=+localStorage.getItem('genius-power');if(MODES.some(m=>m[0]===p))power=p}catch{}
  const b=el('button',{id:'chip',type:'button',innerHTML:chip()+'<span>Chip</span>'}),menu=el('div',{id:'modes',hidden:true});
  b.setAttribute('aria-expanded','false');menu.setAttribute('role','group');menu.setAttribute('aria-label','Режим Chip');
  $('desk').before(b);$('main').append(menu);
  const left=el('p',{id:'left'});
  const draw=()=>{menu.replaceChildren(...MODES.map(([n,t,d])=>{const o=el('button',{type:'button',innerHTML:chip(n),onclick:()=>{power=n;try{localStorage.setItem('genius-power',n)}catch{}open(false)}},el('span',{},el('b',{textContent:t}),el('small',{textContent:d})));o.setAttribute('aria-pressed',n===power);return o}),left)};
  const open=async on=>{menu.hidden=!on;b.setAttribute('aria-expanded',on);if(!on)return b.focus();draw();left.textContent='Режим 50: считаю остаток…';
    try{const j=await(await api('/api/power')).json(),m=j.reset?Math.max(1,Math.ceil((j.reset-Date.now())/6e4)):0;
      const f=n=>n.toLocaleString('ru'),per=j.half/30;left.textContent=`Режим 50. На сообщения: ${f(j.chat)} из ${f(j.half)} токенов, хватит минимум на ${Math.floor(j.chat/Math.floor(per))}. На картинки и приложения: ${f(j.make)} из ${f(j.half)}`+(m?`. Обновится через ${m/60|0} ч ${m%60} мин`:'. Запас на 5 часов')}catch(e){left.textContent=say(e)}};
  b.addEventListener('click',()=>open(menu.hidden));
  addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!b.contains(e.target))menu.hidden=true});
}

hist=hist.filter(m=>m.content||m.job);
hist.forEach(m=>{delete m.wait;paint(m)});layout();
api('/api/login').then(r=>r.json()).then(r=>r.ok?enter():lock(),e=>{lock();$('wrong').textContent=say(e)});
}
