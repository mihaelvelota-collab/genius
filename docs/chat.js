{
const $=i=>document.getElementById(i),root=document.body;
const log=$('log'),text=$('text'),go=$('go'),arrow=go.innerHTML;
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids);return n};
let call=null,hist=[],ctl=null,files=[],apps=[],chats=[],chatId=null,me=null,reading=0;
const mem=(k,v)=>{try{return v===undefined?localStorage.getItem(k):v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{return null}};
// Страница может открываться и с GitHub Pages, а функции всегда на Netlify.
const hosted=/(^|\.)netlify\.app$/.test(location.hostname),API=hosted||location.hostname==='localhost'?'':'https://genius-sqrt-chat.netlify.app';
if(hosted)root.classList.add('hosted');
let token=mem('genius-token');
const ANDROID=/GeniusApp\/\d/.test(navigator.userAgent),DEVICE=window.geniusDevice?.platform||(ANDROID?'android':'web');
const down=()=>{log.scrollTop=log.scrollHeight};

// хостинг остановил сайт: кончился месячный запас
const paused=j=>j.error==='usage_exceeded'?'Genius отдыхает: месячный запас сервера закончился. Он вернётся, когда запас обновится.':j.error;
async function api(path,opt={}){
  const used=token,r=await fetch(API+path,{...opt,headers:{...opt.headers,...(used?{authorization:'Bearer '+used}:{})}});
  if(r.status===401&&!/login|register|creator/.test(path)){if(used===token&&used)leave();login();throw new Error('Войдите в аккаунт.')}
  if(!r.ok)throw new Error(paused(await r.json().catch(()=>({})))||(r.status===429?'Слишком много запросов. Подождите минуту.':'Сервер сейчас не отвечает. Попробуйте ещё раз.'));
  return r;
}
const pics={}; // картинки закрыты входом, поэтому загружаются с токеном
const pic=id=>pics[id]??=api('/api/img/'+encodeURIComponent(id)).then(r=>r.blob()).then(b=>URL.createObjectURL(b)).catch(e=>{delete pics[id];throw e});
const post=(body,method='POST')=>({method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const say=e=>e instanceof TypeError?'Связь прервалась. Попробуйте ещё раз.':e.message;

/* окна */
const box=$('box');
function dialog(title,...kids){box.replaceChildren(el('h2',{id:'boxt',textContent:title}),...kids);if(!box.open)box.showModal()}
box.addEventListener('pointerdown',e=>{if(e.target===box)box.close()});
const button=(textContent,onclick,className='link')=>el('button',{type:'button',className,textContent,onclick});
// опасные кнопки срабатывают со второго нажатия
const twice=(label,ask,act)=>{let sure=false;const b=button(label,async()=>{if(!sure){sure=true;b.textContent=ask;return}b.disabled=true;try{await act()}catch(e){b.textContent=say(e);b.disabled=sure=false}},'link red');return b};

/* аккаунт */
// вход и регистрация живут на отдельной странице; набранный текст дождётся возвращения
function login(){try{sessionStorage.setItem('genius-draft',text.value)}catch{}location.href='auth.html'}
const COLORS=['#ffffff','#ff7a6b','#ffb347','#f4e04d','#5fd38a','#58c7f3','#8f9bff','#f08bd6'];
function who(){pickers();$('user').firstChild.style.background=COLORS[me?.color]||'#fff';$('user').firstChild.textContent=me?[...me.login][0].toUpperCase():'?';$('user').lastChild.textContent=me?me.login:'Войти';$('hello').textContent=me?`Привет, ${me.login}! Чем помочь?`:'Привет! Чем помочь?'}
function leave(){call?.end();token=null;mem('genius-token',null);me=null;chats=[];apps=[];for(const k in pics){pics[k].then(URL.revokeObjectURL,()=>{});delete pics[k]}fresh();who();listChats();drawApps()}
async function enter(profile,first){
  me=profile;
  let key;try{key=sessionStorage.getItem('genius-key');sessionStorage.removeItem('genius-key')}catch{} // название введено до входа
  if(key)try{me=await(await api('/api/creator',post({name:key}))).json()}catch{}
  who();
  if(first)try{ // переписка, которая хранилась только на этом устройстве
    const old=JSON.parse(mem('sqrt-chat')||'[]').filter(m=>m&&typeof m.content==='string'&&m.content).map(({job,wait,...m})=>m);
    if(old.length&&!hist.length){await api('/api/chat/'+crypto.randomUUID(),post({title:title(old),messages:old},'PUT'));mem('sqrt-chat',null)}
  }catch{}
  await Promise.all([loadChats(),loadApps()]);
}

const pickers=()=>queueMicrotask(()=>{if(chipPick)chipPick.show();photoPick.show();coins();modes()});
/* чаты */
const title=l=>(l.find(m=>m.role==='user')?.content||'Новый чат').replace(/\s+/g,' ').slice(0,60);
// содержимое файлов не сохраняется, только имена и маленькие превью последних фото
let saving=Promise.resolve();
function save(){
  if(!me||!chatId||!hist.length)return;
  const id=chatId,t=title(hist),l=hist.slice(-200),messages=l.map(({files,wait,...m},i)=>i<l.length-40?{...m,thumbs:undefined}:m),opt=post({title:t,messages},'PUT');
  chats=[{id,title:t},...chats.filter(c=>c.id!==id)];listChats();
  saving=saving.then(()=>api('/api/chat/'+id,opt)).catch(e=>console.warn('chat not saved',e));
}
async function loadChats(){try{chats=await(await api('/api/chats')).json()}catch{return}listChats()}
function listChats(){
  $('chats').replaceChildren(...chats.map(c=>{
    let sure=false;const x=el('button',{type:'button',textContent:'×',ariaLabel:'Удалить чат «'+c.title+'»',onclick:async()=>{
      if(!sure){sure=true;x.textContent='Удалить?';return}
      if(c.id===chatId)fresh();
      try{await saving;await api('/api/chat/'+c.id,{method:'DELETE'});chats=chats.filter(o=>o.id!==c.id);listChats()}catch(e){x.textContent=say(e)}}});
    const d=el('div',{},el('button',{type:'button',textContent:c.title,onclick:()=>openChat(c.id)}),x);if(c.id===chatId)d.setAttribute('aria-current','true');return d}));
  if(!chats.length)$('chats').append(el('p',{textContent:me?'Здесь появятся ваши чаты.':'Войдите, чтобы видеть свои чаты.'}));
}
function fresh(){const c=ctl;ctl=null;c?.abort();hist=[];chatId=null;log.textContent='';root.classList.remove('desk','menu');state(false);layout();listChats()}
async function openChat(id){
  if(id===chatId){root.classList.remove('desk','menu');return layout()}
  fresh();chatId=id;listChats();
  try{await saving;const j=await(await api('/api/chat/'+id)).json();if(chatId!==id||hist.length)return;
    hist=j.messages.filter(m=>m&&(m.content||m.job));hist.forEach(m=>{paint(m);if(m.job)watch(m)});layout();down()}
  catch(e){if(chatId===id){fresh();add({role:'assistant',content:say(e),err:true})}}
}

/* настройки и плагины */
const profile=async p=>{me=await(await api('/api/me',post(p,'PUT'))).json();who()};
const row=(name,about,checked,change)=>{const i=el('input',{type:'checkbox',checked,ariaLabel:name});i.setAttribute('role','switch');i.onchange=()=>change(i);return el('div',{className:'row'},el('div',{},el('b',{textContent:name}),el('small',{textContent:about})),i)};
function swatches(now,pick){const box=el('div',{className:'colors'});box.append(...COLORS.map((c,n)=>{const b=el('button',{type:'button',style:'background:'+c,ariaLabel:'Цвет '+(n+1),onclick:()=>{for(const o of box.children)o.setAttribute('aria-pressed',o===b);pick(n)}});b.setAttribute('aria-pressed',n===now);return b}));return box}
function linkGoogle(){
  const wrap=el('div',{style:'padding:4px 0 14px'}),note=el('small');
  const draw=()=>{
    if(me.google)return wrap.replaceChildren(el('small',{textContent:'Google привязан: через него можно войти и сменить пароль.'}),button('Отвязать Google',async e=>{const b=e.target;try{me=await(await api('/api/google',{method:'DELETE'})).json();draw()}catch(x){b.textContent=say(x)}}));
    if(!window.geniusGoogle)return wrap.replaceChildren();
    const box=el('div',{style:'min-height:44px;color-scheme:light'});note.textContent='Привяжите Google, чтобы входить одной кнопкой.';wrap.replaceChildren(note,box);
    window.geniusGoogle(box,'continue_with',async google=>{try{me=await(await api('/api/google',post({google},'PUT'))).json();draw()}catch(x){note.textContent=say(x)}}).catch(()=>wrap.replaceChildren())};
  draw();return[wrap];
}
function settings(){
  if(!me)return login();
  const about=el('textarea',{id:'about',maxLength:1000,value:me.about,placeholder:'Например: отвечай коротко и по-украински'}),note=el('p',{className:'bad'});
  dialog('Настройки',el('label',{htmlFor:'about',textContent:'Что Genius должен учитывать'}),about,
    button('Сохранить',async e=>{const b=e.target;b.disabled=true;note.textContent='';try{await profile({about:about.value});b.textContent='Сохранено'}catch(e){note.textContent=say(e)}b.disabled=false},'main'),note,
    row('Живые формулы','Выключите, если устройство греется или быстро садится',mem('genius-anim')!=='0',i=>{mem('genius-anim',i.checked?null:'0');dispatchEvent(new Event('genius-anim'))}),
    el('label',{textContent:'Цвет аватара'}),swatches(me.color,n=>profile({color:n}).catch(e=>{note.textContent=say(e)})),
    ...linkGoogle(),
    el('div',{className:'foot'},button('Новый код восстановления',async e=>{const b=e.target;try{const{recovery}=await(await api('/api/recovery',post({}))).json();b.replaceWith(el('p',{style:'margin:0;width:100%;user-select:text',textContent:'Запишите, старый больше не действует: '+recovery}))}catch(x){b.textContent=say(x)}}),button('Выйти',()=>{box.close();leave()}),
      twice('Удалить все чаты','Точно удалить все чаты?',async()=>{fresh();await saving;for(const c of[...chats]){await api('/api/chat/'+c.id,{method:'DELETE'});chats=chats.filter(o=>o!==c)}listChats();box.close()}),
      twice('Удалить аккаунт','Точно? Чаты и приложения пропадут',async()=>{await saving;await api('/api/me',{method:'DELETE'});box.close();leave()}),button('Закрыть',()=>box.close())));
}
const PLUGINS=[['images','Картинки','Рисует по описанию, качество выбирает кнопка «Точность»'],['apps','Игры и приложения','Делает и ставит на рабочий стол Genius'],
  ['device','Управление устройством',{web:'Сейчас умеет открывать сайты. Чтобы запускать программы и менять громкость, поставьте Genius из раздела Downloads. На iPad и iPhone Apple это не разрешает',android:'Открывает приложения и сайты, ставит будильник и таймер, меняет громкость, включает фонарик'}[DEVICE]||'Открывает программы и сайты, меняет громкость, блокирует экран'],
  ['search','Поиск в интернете','Свежие новости, погода, цены. Тратит больше кредитов']];
function plugins(){
  if(!me)return login();
  const note=el('p',{className:'bad'});
  dialog('Плагины',...PLUGINS.map(([id,n,d])=>row(n,id==='search'&&!me.pro?FULL:d,me.plugins.includes(id)&&(id!=='search'||me.pro),async i=>{note.textContent='';if(id==='search'&&!me.pro){i.checked=false;return}i.disabled=true;
    try{await profile({plugins:i.checked?[...me.plugins,id]:me.plugins.filter(p=>p!==id)})}catch(e){note.textContent=say(e)}
    i.checked=!!me?.plugins.includes(id);i.disabled=false})),note,button('Готово',()=>box.close(),'main'));
}

/* сообщения */
function layout(){const on=log.children.length>0;on?root.dataset.chat=1:delete root.dataset.chat;
  $('desk').lastChild.textContent=root.classList.contains('desk')?'Вернуться в чат':'Рабочий стол';dispatchEvent(new Event('resize'))}
function paint(m){
  const box=el('span'),near=log.scrollHeight-log.scrollTop-log.clientHeight<80;
  if(m.names?.length)box.append(el('span',{className:'names',textContent:m.names.join(', ')}));
  for(const t of m.thumbs||[])box.append(el('img',{className:'thumb',src:t,alt:'Ваше фото',onload:()=>near&&down()}));
  box.append(m.content);
  if(m.img){const i=el('img',{className:'pic',alt:'Картинка от Genius',onload:()=>near&&down()});i.onclick=()=>showImage(m.img);pic(m.img).then(u=>i.src=u,()=>i.replaceWith('Картинка не загрузилась.'));box.append(i)}
  if(m.app)box.append(el('button',{className:'open',type:'button',textContent:'Открыть',onclick:()=>showApp(m.app)}));
  if(m.act){const b=el('button',{className:'open',type:'button',textContent:actName(m.act),onclick:()=>act(m,b)});box.append(b);if(m.act.done)box.append(el('span',{className:'names',textContent:m.act.done}))}
  if(m.job?.crew)box.append(team(m));
  const n=el('div',{className:'m '+(m.role==='user'?'user':'bot')+(m.wait||m.job?' wait':'')+(m.err?' err':'')+(m.job?.crew?' crew':'')},box);
  if(m.node?.isConnected)m.node.replaceWith(n);else log.append(n);
  Object.defineProperty(m,'node',{value:n,configurable:true,writable:true});
  if(near)down();
}
// кружки команды: кто ждёт, работает и закончил
const DOING={План:'придумываю план',Дизайнер:'рисую страницу',Программист:'пишу код',Дизайн:'дизайн',Тексты:'тексты',Графика:'графика',Логика:'логика',Анимация:'анимация',Звук:'звук',Телефон:'вид на телефоне',Сборка:'собираю всё вместе',Проверка:'проверяю и исправляю'};
function team(m){
  const s=m.steps||[],now=s.filter(x=>x.state==='work'),min=Math.floor((Date.now()-(m.job.at||Date.now()))/6e4);
  return el('span',{},el('span',{className:'names',textContent:(min?`Всё ещё работаю, уже ${min} мин: `:'Работаю: ')+(now.length?now.map(x=>DOING[x.name]||x.name).join(', '):s.length?'передаю дальше':'собираю команду')+'…'}),
    el('ul',{className:'team'},...s.map((x,i)=>el('li',{className:x.state,ariaLabel:`${x.name}: ${{wait:'ждёт',work:'работает',done:'готово',fail:'ошибка'}[x.state]}`},el('i',{textContent:x.state==='done'?'✓':x.state==='fail'?'!':i+1}),x.name))));
}
const add=m=>{hist.push(m);paint(m);layout();down();return m};
function state(b){window.busy=b;go.setAttribute('aria-label',b?'Остановить':'Отправить');go.innerHTML=b?'<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" fill="currentColor"/></svg>':arrow}
function fit(){text.style.height='44px';text.style.height=Math.min(text.scrollHeight,150)+'px'}

function outgoing(){
  let keep=2,room=4.8e6; // файлы повторно отправляем только для двух последних сообщений с ними, в пределах размера запроса
  const l=hist.filter(m=>!m.err&&!m.wait&&m.content).slice(-19).reverse().map(m=>{
    if(m.role!=='user')return{role:'assistant',content:(m.content+(m.img?'\n[Картинка создана]':m.app?'\n[Приложение создано]':m.act?`\n[Действие «${actName(m.act)}»: ${m.act.done||'пользователь ещё не нажал'}]`:'')).slice(0,12000)};
    const size=m.files?.length?JSON.stringify(m.files).length:0,send=size&&keep-->0&&size<=room;if(send)room-=size;
    return{role:'user',content:m.content+(m.names?.length&&!send?`\n[Ранее прикреплено: ${m.names.join(', ')}]`:''),files:send?m.files:[]};
  }).reverse();
  while(l[0].role!=='user')l.shift();
  return l;
}
async function ask(q,sent){
  chatId??=crypto.randomUUID();
  const mine=ctl=new AbortController();
  root.classList.remove('desk');
  const own=add({role:'user',content:q,names:sent.map(f=>f.name),thumbs:sent.map(f=>f.thumb).filter(Boolean),files:sent.flatMap(f=>f.parts)}),messages=outgoing();
  const bot=add({role:'assistant',content:'',wait:true});state(true);save();
  let fail='',tool=null;
  try{
    const r=await api('/api/chat',{...post({messages,power:strength('chat'),device:DEVICE,mode:mode(),voice:!!call}),signal:mine.signal}),rd=r.body.getReader(),dec=new TextDecoder();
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
    else{bot.content=fail;bot.err=true;own.err=true;if(!text.value&&!files.length){text.value=q;files=sent;fit();tray()}}
  }
  paint(bot);save();ctl=null;state(false);
}

/* картинки и приложения */
async function start(m,{tool,args}){
  if(tool==='device'){m.act={action:String(args.action),value:String(args.value??'')};m.content||='Нажмите, чтобы выполнить.';return}
  const kind=tool==='create_app'?'app':'image';
  const crew=kind==='app'&&mode()==='work'?crewSize():undefined;
  if(!m.content)m.content=kind==='app'?`Делаю «${args.name}».`:'Рисую картинку.';
  try{const r=await api('/api/job',post({kind,...args,crew,power:strength(kind)}));m.job={id:(await r.json()).id,kind,name:args.name,...(crew?{crew,at:Date.now()}:{})};if(!me.pro)refresh();watch(m)}
  catch(e){m.content=say(e);m.err=true}
}
async function watch(m){
  const{id,kind}=m.job;if(m.watching)return;Object.defineProperty(m,'watching',{value:true,configurable:true});paint(m);
  for(let bad=0;hist.includes(m);){
    await new Promise(r=>setTimeout(r,3000));
    let j;try{j=await(await api('/api/job/'+id)).json();bad=0}catch(e){if(++bad<20)continue;j={status:'error',error:say(e)}}
    if(j.status==='work'){
      if(m.job.crew){const now=JSON.stringify(j.steps||m.steps)+Math.floor((Date.now()-m.job.at)/6e4);
        if(now!==m.seen){for(const[k,value]of[['steps',j.steps||m.steps],['seen',now]])Object.defineProperty(m,k,{value,configurable:true,writable:true});paint(m)}}
      continue}
    if(j.status==='done'){m[kind==='app'?'app':'img']=j.result;m.content=kind==='app'?`«${m.job.name}» готово и стоит на рабочем столе.`:'Готово.';if(kind==='app')loadApps()}
    else{m.content=j.error||'Не получилось создать.';m.err=true}
    break;
  }
  delete m.job;delete m.watching;if(me&&!me.pro&&m.err)refresh();if(hist.includes(m)){paint(m);save()}
}
async function loadApps(){try{apps=await(await api('/api/apps')).json()}catch{return}drawApps()}
function drawApps(){
  $('apps').replaceChildren(...apps.map(a=>{
    const i=el('i',{textContent:(a.name||'?')[0]});if(a.icon)pic(a.icon).then(u=>{i.style.backgroundImage=`url("${u}")`;i.textContent=''},()=>{});
    return el('button',{type:'button',onclick:()=>showApp(a.id)},i,el('span',{textContent:a.name}));
  }));
  if(!apps.length)$('apps').append(el('p',{textContent:'Здесь появятся ваши приложения. Напишите, например: «Сделай игру в шахматы» в режиме «Праця».'}));
}

/* управление устройством: каждое действие запускает только нажатие кнопки */
const actName=({action:a,value:v})=>({open_url:`Открыть ${v}`,open_app:`Открыть «${v}»`,volume:`Громкость ${v}%`,flashlight:v==='off'?'Выключить фонарик':'Включить фонарик',alarm:`Будильник на ${v}`,timer:`Таймер на ${v} с`,settings:'Открыть настройки',lock:'Заблокировать экран'}[a]||'Неизвестное действие');
async function act(m,b){
  const{action,value}=m.act;b.disabled=true;let done;
  try{
    if(action==='open_url'&&!/^https:\/\//i.test(value))throw new Error('Можно открывать только https-адреса.');
    if(window.geniusDevice)done=await window.geniusDevice.run(action,value);
    else if(ANDROID)done=await new Promise((ok,no)=>{const t=setTimeout(()=>no(new Error('Устройство не ответило.')),8000);window.geniusDone=s=>{clearTimeout(t);ok(s)};location.href='genius://device?action='+encodeURIComponent(action)+'&value='+encodeURIComponent(value)});
    else if(action==='open_url'){window.open(value,'_blank','noopener');done='Открыто'}
    else done='Для этого нужно приложение Genius из раздела Downloads';
  }catch(e){done=say(e)}
  m.act.done=done;if(hist.includes(m)){paint(m);save()}
}

/* просмотр */
let back=null;
function view(title,node,label,act){back=document.activeElement;$('title').textContent=title;$('body').replaceChildren(node);$('act').textContent=label;$('act').onclick=act;$('view').hidden=false;$('close').focus()}
function hide(){$('view').hidden=true;$('body').replaceChildren();back?.focus?.()}
$('close').addEventListener('click',hide);
addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.open)window.geniusBack()});
// кнопка «Назад» в приложении для Android: закрывает окно или меню и сообщает, было ли что закрывать
window.geniusBack=()=>{if(box.open)return box.close(),true;if(!$('view').hidden)return hide(),true;if(root.classList.contains('menu'))return root.classList.remove('menu'),true;const m=document.querySelector('.modes:not([hidden])');if(m)return m.hidden=true;if(root.classList.contains('desk'))return $('desk').click(),true;return false};
async function showImage(id){
  let src;try{src=await pic(id)}catch{return}
  view('Картинка',el('img',{src,alt:'Картинка от Genius'}),'Сохранить',()=>{ANDROID?location.href='genius://save?id='+encodeURIComponent(id)+'&token='+encodeURIComponent(token):el('a',{href:src,download:'genius.jpg'}).click()})}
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
addEventListener('drop',e=>{e.preventDefault();if(!box.open)attach([...e.dataTransfer.files])});

$('form').addEventListener('submit',e=>{e.preventDefault();if(window.busy)return ctl?.abort();if(reading)return;if(!me)return login();
  const q=text.value.trim()||(files.length?'Что здесь?':'');if(!q)return;const sent=files;files=[];tray();text.value='';fit();ask(q,sent)});
addEventListener('resize',down);
text.addEventListener('input',fit);
text.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!window.busy)$('form').requestSubmit()}});
$('new').addEventListener('click',()=>{fresh();text.focus()});
$('desk').addEventListener('click',()=>{if(!me)return login();root.classList.remove('menu');root.classList.toggle('desk');layout()});
$('settings').addEventListener('click',()=>{root.classList.remove('menu');settings()});
$('plugins').addEventListener('click',()=>{root.classList.remove('menu');plugins()});
$('user').addEventListener('click',()=>{root.classList.remove('menu');me?settings():login()});
$('downloads').addEventListener('click',()=>{location.href='download.html'});
$('burger').addEventListener('click',()=>root.classList.add('menu'));$('shade').addEventListener('click',()=>root.classList.remove('menu'));

/* Chip (сила ответов, на компьютере) и точность фото (везде) */
const chip=n=>{const p=[];for(let i=0;i<5;i++){const a=17.5+i*5.8;for(const[x,y,w,h]of[[a,2,3,8],[a,50,3,8],[2,a,8,3],[50,a,8,3]])p.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".6" fill="#f2f0ee"/>`)}
  return `<svg viewBox="0 0 60 60" aria-hidden="true">${p.join('')}<rect x="10.5" y="10.5" width="39" height="39" rx="4.5" fill="#444749" stroke="#6a6d70"/><rect x="14.5" y="14.5" width="31" height="31" rx="1.5" fill="#484b4e" stroke="#37393b"/><path d="M39 16h5v5z" fill="#a4d02a"/>${n?`<text x="30" y="37" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="${n>9?17:20}" fill="#dedbd8">${n}</text>`:''}</svg>`};
const PC=!/Android|iPhone|iPad|iPod/.test(navigator.userAgent)&&!(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
const FULL='Закрыто. Подсказка, как открыть, спрятана на сайте.';
const f3=n=>n.toLocaleString('ru');
async function budgetText(){
  const j=await(await api('/api/power')).json(),m=j.reset?Math.max(1,Math.ceil((j.reset-Date.now())/6e4)):0;
  return`Запас максимума. На сообщения: ${f3(j.chat)} из ${f3(j.half)} токенов, хватит минимум на ${Math.floor(j.chat/Math.floor(j.half/30))}. На картинки и приложения: ${f3(j.make)} из ${f3(j.half)}`+(m?`. Обновится через ${m/60|0} ч ${m%60} мин`:'. Запас на 5 часов');
}
// Уровень доступа: полный 50, премиум на день 25, бесплатный 1. Фото выше уровня можно взять за поинты.
const PRICE={photo25:5,photo50:10,app:15,crew:40,day:30},level=()=>!me?1:me.pro?50:me.until>Date.now()?25:1;
function picker(id,label,face,key,start,levels,icon,price){
  const b=el('button',{id,type:'button',className:'pick'}),menu=el('div',{className:'modes',hidden:true}),left=el('p');
  b.setAttribute('aria-expanded','false');menu.setAttribute('role','group');menu.setAttribute('aria-label',label);left.setAttribute('role','status');
  const cost=n=>n<=level()?0:price?.[n]||0,shut=n=>n>level()&&(!price||(me?.points||0)<price[n]);
  const get=()=>{const p=+mem(key)||start;return levels.some(l=>l[0]===p)&&!shut(p)?p:price?1:Math.min(level(),p||1)};
  const show=()=>face(b,levels.find(l=>l[0]===get()),cost(get()));
  const open=async on=>{menu.hidden=!on;b.setAttribute('aria-expanded',on);if(!on)return b.focus();
    menu.replaceChildren(...levels.map(([n,t,d])=>{const no=shut(n),c=cost(n),o=el('button',{type:'button',innerHTML:icon?icon(n):'',onclick:()=>{if(no)return left.textContent=price?`Нужно ${price[n]} поинтов, у вас ${me.points}. ${FULL}`:FULL;mem(key,n);show();open(false)}},el('span',{},el('b',{textContent:t+(c?` · ${c} поинтов`:no?' · закрыто':'')}),el('small',{textContent:d})));if(no)o.className='shut';o.setAttribute('aria-pressed',n===get());return o}),left);
    left.textContent=me.pro?'Считаю остаток…':price?`У вас ${me.points} поинтов. Они списываются за каждую картинку, при ошибке возвращаются.`:'';if(me.pro)try{left.textContent=await budgetText()}catch(e){left.textContent=say(e)}};
  b.addEventListener('click',()=>me?open(menu.hidden):login());
  addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!b.contains(e.target))menu.hidden=true});
  document.querySelector('header').append(b);$('main').append(menu);show();
  return{get,show};
}
const chipPick=PC&&picker('chip','Режим Chip',b=>{b.innerHTML=chip()+'<span>Chip</span>'},'genius-power',25,[[1,'Быстрый','Простые ответы и игры'],[25,'Обычный','Хорошие ответы и приложения'],[50,'Максимум','Самые сильные ответы, красивые игры и сайты']],chip);
const photoPick=picker('exact','Точность фото',(b,l,c)=>{b.textContent='Точность: '+l[1].toLowerCase()+(c?` · ${c}`:'')},'genius-photo',1,[[1,'Низкая','Простые картинки, почти не тратят кредиты'],[25,'Высокая','Чёткие и подробные картинки'],[50,'Максимум','Самые красивые и большие картинки, тратят больше всего']],null,{25:PRICE.photo25,50:PRICE.photo50});
const better=()=>level()===1&&me?.points>=PRICE.app&&mem('genius-app')==='1';
const strength=kind=>kind==='image'?photoPick.get():kind==='app'&&better()?25:chipPick?chipPick.get():Math.min(25,level());

/* режимы: переписка или «Праця», где сайты и игры делает команда ИИ */
const mode=()=>mem('genius-mode')==='work'?'work':'chat';
const crewSize=()=>mem('genius-crew')==='10'&&(me?.pro||me?.points>=PRICE.crew)?10:4;
function modes(msg=''){
  const seg=(label,now,list)=>{const d=el('div',{},...list.map(([id,t,f])=>{const b=el('button',{type:'button',textContent:t,onclick:f});b.setAttribute('aria-pressed',id===now);return b}));d.setAttribute('role','group');d.setAttribute('aria-label',label);return d};
  const set=m=>()=>{mem('genius-mode',m);modes();text.focus()},work=mode()==='work';
  const ten=()=>{if(!me)return login();if(!me.pro&&me.points<PRICE.crew)return modes(`Команда из 10 стоит ${PRICE.crew} поинтов за задание, у вас ${me.points}.`);mem('genius-crew','10');modes()};
  $('modes').replaceChildren(seg('Режим',mode(),[['chat','Обычный',set('chat')],['work','Праця',set('work')]]),
    ...(work?[seg('Размер команды',crewSize(),[[4,'4 ИИ',()=>{mem('genius-crew',null);modes()}],[10,'10 ИИ'+(me&&!me.pro?` · ★ ${PRICE.crew}`:''),ten]])]:[]),el('p',{role:'status',textContent:msg}));
  text.placeholder=work?'Что сделать?':'Спросите Genius';
}

/* поинты */
const coin=el('button',{id:'coins',type:'button',onclick:()=>points()});document.querySelector('header').append(coin);
const word=n=>{const a=n%10,b=n%100;return a===1&&b!==11?'поинт':a>1&&a<5&&(b<12||b>14)?'поинта':'поинтов'};
function coins(){coin.hidden=!me||(me.pro&&!me.points);coin.textContent=me?`★ ${f3(me.points)}`:'';coin.setAttribute('aria-label',me?`${me.points} ${word(me.points)}`:'');$('admin').hidden=!me?.admin}
const refresh=async()=>{try{me=await(await api('/api/me')).json();who()}catch{}};
function points(){
  const day=me.until>Date.now(),note=el('p',{className:'bad'}),line=(a,b)=>el('div',{className:'row'},el('b',{textContent:a}),el('span',{textContent:b}));
  dialog('Поинты',el('p',{className:'big',textContent:`★ ${f3(me.points)}`}),el('small',{textContent:`Поинты выдаёт администратор. Скажите ему своё имя в Genius: ${me.login}`}),
    ...(me.pro?[el('p',{textContent:'У вас полный доступ, поинты тратить не нужно.'})]:[
      line('Команда из 10 ИИ',PRICE.crew+' поинтов'),line('Картинка «Высокая»',PRICE.photo25+' поинтов'),line('Картинка «Максимум»',PRICE.photo50+' поинтов'),
      row('Улучшенные игры',`${PRICE.app} поинтов за каждую игру или приложение`,mem('genius-app')==='1',i=>mem('genius-app',i.checked?'1':null)),
      el('div',{className:'row'},el('div',{},el('b',{textContent:'Премиум на день'}),el('small',{textContent:day?'Работает до '+new Date(me.until).toLocaleString('ru',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'60 сообщений, 3 картинки «Высокая», 2 улучшенные игры'})),
        twice(`${day?'Продлить':'Включить'} · ${PRICE.day}`,`Списать ${PRICE.day}?`,async()=>{me=await(await api('/api/day',post({}))).json();who();points()}))]),note,button('Закрыть',()=>box.close(),'main'));
}
$('admin').addEventListener('click',()=>{location.href='admin.html'});

/* звонок: голос распознаёт и озвучивает сам браузер */
const APPDESK=!!window.geniusDevice,EAR=window.geniusVoice;
// в программе для компьютера слушает и говорит отдельное окошко, здесь только переходник к нему
class Ear{start(){Ear.now=this;EAR.send({listen:true,lang:this.lang})}abort(){if(Ear.now===this)Ear.now=null;EAR.send({listen:false});setTimeout(()=>this.onend?.())}
  static got(m){if(m.spoken){Ear.done?.(m.spoken);return}if(m.closed)return call?.end();if(m.error){const r=Ear.now;Ear.now=null;r?.onerror?.({error:m.error});return r?.onend?.()}if(m.hear)Ear.now?.onresult?.({resultIndex:0,results:[Object.assign([{transcript:m.hear}],{isFinal:m.final})]})}}
const Hear=EAR?Ear:window.SpeechRecognition||window.webkitSpeechRecognition;
const PROGRAMS=[[/майнкрафт|minecraft/,'Minecraft'],[/стим|steam/,'Steam'],[/дискорд|discord/,'Discord'],[/роблокс|roblox/,'Roblox'],[/хром|chrome/,'Google Chrome'],[/опера|opera/,'Opera'],[/телеграм|telegram/,'Telegram'],[/обс|obs/,'OBS Studio'],[/геометри|geometry/,'Geometry Dash']];
const WAKE=/(?:^|\s)(?:(?:хей|хэй|эй|гей|хай|ей|окей|привет|hey|hi)[\s,]+)?(?:гениус|геніус|гениуз|джениус|дженіус|джиниус|genius)(?=$|[\s,.!?])[\s,.!?]*(.*)$/i;
const SITES=[[/гугл|google/,'Гугл','https://www.google.com/'],[/ютуб|ютюб|youtube/,'Ютуб','https://www.youtube.com/'],[/телеграм|telegram/,'Телеграм','https://web.telegram.org/'],[/дискорд|discord/,'Дискорд','https://discord.com/app'],[/роблокс|roblox/,'Роблокс','https://www.roblox.com/'],[/вики|вікі|wikipedia/,'Википедию','https://www.wikipedia.org/'],[/переводчик|перекладач/,'переводчик','https://translate.google.com/'],[/карт[ыуи]|мапи|maps/,'карты','https://www.google.com/maps']];
const T={ru:{code:'ru-RU',wait:'Скажите «Хей, Гениус»',on:'Слушаю',talk:'Говорю',think:'Думаю',open:'Открываю ',busy:'Я ещё отвечаю, подождите.',still:'Всё ещё работаю: ',free:'Сейчас я ничего не делаю.',bye:'Пока!',team:'Собираю команду.',press:' Нажмите кнопку на экране.'},
  uk:{code:'uk-UA',wait:'Скажіть «Хей, Геніус»',on:'Слухаю',talk:'Говорю',think:'Думаю',open:'Відкриваю ',busy:'Я ще відповідаю, зачекайте.',still:'Все ще працюю: ',free:'Зараз я нічого не роблю.',bye:'Бувай!',team:'Збираю команду.',press:' Натисніть кнопку на екрані.'}};
async function ring(){
  if(!me)return login();if(call)return;
  if(!Hear||ANDROID||(APPDESK&&!EAR))return dialog('Звонок',el('p',{textContent:'Здесь голос пока не работает. Откройте Genius в браузере Chrome или Edge.'}),button('Открыть в браузере',()=>{window.open('https://genius-sqrt-chat.netlify.app/','_blank','noopener');box.close()},'main'),button('Закрыть',()=>box.close()));
  if(EAR){$('ring').disabled=true;const bad=await EAR.start(Ear.got).catch(e=>say(e));$('ring').disabled=false;if(bad)return dialog('Звонок',el('p',{textContent:bad}),button('Закрыть',()=>box.close(),'main'))}
  const c=call={lang:mem('genius-voice')==='uk'?'uk':'ru',mute:false,until:0,talking:0,job:null,told:Date.now(),fails:0,said:0},t=()=>T[c.lang];
  const head=el('b'),line=el('p',{textContent:EAR?'Открылось маленькое окошко: разрешите в нём микрофон и не закрывайте его.':'Голос распознаёт сервис вашего браузера.'}),bar=el('div');head.setAttribute('role','status');
  const show=()=>{head.textContent=c.mute?'Микрофон выключен':c.talking?t().talk+'…':window.busy?t().think+'…':Date.now()<c.until?t().on+'…':t().wait;
    bar.replaceChildren(el('button',{type:'button',textContent:c.mute?'Включить микрофон':'Выключить микрофон',onclick:()=>{c.mute=!c.mute;c.mute?c.rec?.abort():listen();show()}}),
      el('button',{type:'button',textContent:c.lang==='ru'?'Русский':'Українська',ariaLabel:'Язык звонка',onclick:()=>{c.lang=c.lang==='ru'?'uk':'ru';mem('genius-voice',c.lang);c.rec?.abort();show()}}),
      el('button',{type:'button',className:'end',textContent:'Завершить',onclick:end}))};
  // пока Genius говорит, микрофон не слушает, иначе он услышит сам себя
  const tell=async s=>{
    s=s.replace(/https?:\/\/\S+/g,'').trim();if(!s||call!==c)return;
    const id=++c.said;c.talking=id;c.rec?.abort();speechSynthesis.cancel();show();
    if(EAR){EAR.send({say:s.slice(0,900),id,lang:t().code});await new Promise(ok=>{const stop=setTimeout(ok,8000+s.length*130);Ear.done=n=>{if(n===id){clearTimeout(stop);ok()}}})}else
    for(const bit of s.slice(0,900).match(/[^.!?\n]{1,180}(?:[.!?\n]+|\s|$)|\S{180}/g)||[]){if(call!==c||c.talking!==id)return;
      await new Promise(ok=>{const u=new SpeechSynthesisUtterance(bit);u.lang=t().code;const v=speechSynthesis.getVoices().find(v=>v.lang.replace('_','-').startsWith(c.lang));if(v)u.voice=v;const stop=setTimeout(ok,3000+bit.length*130);u.onend=u.onerror=()=>{clearTimeout(stop);ok()};speechSynthesis.speak(u)})}
    if(call!==c||c.talking!==id)return;c.talking=0;c.until=Date.now()+8000;show();listen()};
  const working=()=>hist.findLast(m=>m.job);
  const status=()=>{const m=working();if(!m)return window.busy?t().busy:t().free;const n=(m.steps||[]).filter(x=>x.state==='work').map(x=>DOING[x.name]||x.name);return n.length?t().still+n.join(', ')+'.':t().team};
  async function command(q){
    const l=q.toLowerCase();line.textContent=q;c.until=0;
    if(/^(стоп|хватит|замолчи|досить|тихо)/.test(l)){EAR?.send({quiet:true});speechSynthesis.cancel();return show()}
    if(/^(пока|заверши|закончи|бувай|до свидания)(?=$|\s|,)/.test(l)){await tell(t().bye);return call===c&&end()}
    if(/(как там|как дела с|что делаешь|что ты делаешь|долго ещё|долго еще|скоро|готово|як там|що робиш|довго ще)/.test(l)&&(working()||window.busy))return tell(status());
    if(/^(открой|відкрий|включи|запусти)(?=\s)/.test(l)){
      if(APPDESK){const p=PROGRAMS.find(p=>p[0].test(l));if(p&&!/ и | і |потом/.test(l)){const r=await window.geniusDevice.run('open_app',p[1]);if(call!==c)return;if(/^Открыто/.test(r))return tell(t().open+p[1])}}
      const s=SITES.find(s=>s[0].test(l));if(s&&!/ и | і |потом|найди|знайди|введи/.test(l)){
      if(APPDESK){await window.geniusDevice.run('open_url',s[2]);return tell(t().open+s[1])}
      const w=window.open(s[2],'_blank');if(w){try{w.opener=null}catch{}return tell(t().open+s[1])}
      bar.prepend(el('button',{type:'button',className:'go',textContent:'Открыть '+s[1],onclick:()=>{window.open(s[2],'_blank','noopener');show()}}));line.textContent='Браузер закрыл новое окно. Разрешите всплывающие окна для Genius или нажмите кнопку.';return}}
    if(window.busy)return tell(t().busy);
    if(mode()!=='work'&&/(сдела|созда|зроб|створ)/.test(l)&&/(сайт|игр|(^|\s)гр[уаи](\s|$)|приложен|додат|застосун)/.test(l)){mem('genius-mode','work');mem('genius-crew',null);modes()}
    const done=ask(q,[]);show();await done;if(call!==c)return;
    const m=hist.at(-1);if(m?.role==='assistant'){c.job=m.job?m:null;c.told=Date.now();await tell(m.content+(m.act?t().press:''))}
  }
  function heard(s){
    s=s.trim();if(!s||c.talking||c.mute)return;const w=WAKE.exec(s);
    if(w){if(w[1].trim())return command(w[1].trim());return tell(t().on)}
    if(Date.now()<c.until)command(s)}
  function listen(){
    if(call!==c||c.mute||c.talking||c.rec)return;
    const r=c.rec=new Hear;r.lang=t().code;r.continuous=true;r.interimResults=true;
    r.onresult=e=>{c.fails=0;for(let i=e.resultIndex;i<e.results.length;i++){const s=e.results[i][0].transcript;if(e.results[i].isFinal)heard(s);else if(!c.talking){line.textContent=s;if(Date.now()<c.until)c.until=Date.now()+4000}}};
    r.onerror=e=>{if(call!==c)return;if(e.error==='not-allowed'||e.error==='service-not-allowed'||e.error==='audio-capture'){c.mute=true;show();line.textContent=e.error==='audio-capture'?'Микрофон не найден.':EAR?'Разрешите микрофон в маленьком окошке и нажмите «Включить микрофон».':'Разрешите микрофон: значок слева от адреса сайта.'}else if(e.error!=='no-speech'&&e.error!=='aborted'&&++c.fails>4){c.mute=true;show();line.textContent='Не получается распознать голос. Проверьте интернет'+(EAR?'.':' или откройте Genius в Chrome.')}};
    r.onend=()=>{if(c.rec===r)c.rec=null;setTimeout(listen,300+c.fails*700)}; // браузер сам останавливает запись каждую минуту
    try{r.start()}catch{c.rec=null}}
  function end(){if(call!==c)return;call=null;clearInterval(c.tick);c.rec?.abort();EAR?.stop();speechSynthesis.cancel();$('call').hidden=true;root.classList.remove('calling');layout();$('ring').focus()}
  c.end=end;c.tick=setInterval(()=>{if(!c.talking&&!line.isConnected)return end();
    if(c.job&&!c.talking){if(!hist.includes(c.job))c.job=null;else if(!c.job.job){const m=c.job;c.job=null;tell(m.content)}else if(Date.now()-c.told>45000&&Date.now()>c.until){c.told=Date.now();tell(status())}}
    else if(!c.talking&&!c.mute&&!bar.querySelector('.go')){const h=window.busy?t().think+'…':Date.now()<c.until?t().on+'…':t().wait;if(head.textContent!==h)head.textContent=h}},1000);
  $('call').replaceChildren(head,line,bar);$('call').hidden=false;root.classList.add('calling');root.classList.remove('desk');show();layout();speechSynthesis.getVoices();listen();
}
$('ring').addEventListener('click',ring);

who();listChats();drawApps();layout();
let first=false;try{first=sessionStorage.getItem('genius-first')==='1';sessionStorage.removeItem('genius-first');text.value=sessionStorage.getItem('genius-draft')||'';sessionStorage.removeItem('genius-draft');fit()}catch{}
if(token)api('/api/me').then(r=>r.json()).then(j=>enter(j,first)).catch(e=>add({role:'assistant',content:say(e),err:true}));
if(location.hash)history.replaceState(null,'',location.pathname);
}
