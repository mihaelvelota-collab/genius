{
const $=i=>document.getElementById(i);
/* 3D-модель: каждая формула превращает (u, v) от 0 до 1 и время t в точку [x, y, z] */
const cv=$('wave'),g=cv.getContext('2d'),calm=matchMedia('(prefers-reduced-motion:reduce)');
// анимацию можно выключить в настройках
const still={get matches(){try{if(localStorage.getItem('genius-anim')==='0')return true}catch{}return calm.matches}};
const {sin,cos,PI,hypot,min,max}=Math,TAU=PI*2,NU=108,NV=36,N=(NU+1)*(NV+1);
// труба радиуса r вокруг кривой c(a)
const tube=(c,a,b,r)=>{
  const p=c(a),n=c(a+.01);let T=[n[0]-p[0],n[1]-p[1],n[2]-p[2]],l=hypot(...T);T=T.map(k=>k/l);
  const h=hypot(T[0],T[1])||1e-6,A=[-T[1]/h,T[0]/h,0],B=[-T[2]*A[1],T[2]*A[0],T[0]*A[1]-T[1]*A[0]];
  return p.map((k,i)=>k+r*(A[i]*cos(b)+B[i]*sin(b)));
};
// контур символа π, точки равномерно по длине
const PI_LINE=(()=>{
  const q=[600,55,700,54,800,54,900,55,985,54,998,72,982,138,960,156,850,157,822,180,800,250,765,370,737,490,750,530,785,546,835,520,885,463,897,482,860,560,800,625,710,657,650,620,630,560,645,450,690,330,735,210,755,165,735,153,685,156,630,154,605,180,590,240,545,390,490,530,420,635,355,667,300,640,288,590,320,540,390,500,440,400,490,270,540,170,520,155,430,175,355,231,350,215,410,135,500,75];
  const n=q.length/2,at=i=>{i=(i+n)%n;return[(q[i*2]-640)/215,(360-q[i*2+1])/215]},pts=[];
  for(let i=0;i<n;i++)for(let k=0;k<20;k++){const f=k/20,[a,b,c,d]=[-1,0,1,2].map(o=>at(i+o));
    pts.push([0,1].map(m=>.5*(2*b[m]+(c[m]-a[m])*f+(2*a[m]-5*b[m]+4*c[m]-d[m])*f*f+(3*b[m]-a[m]-3*c[m]+d[m])*f*f*f)))}
  pts.push(pts[0]);const L=[0];for(let i=1;i<pts.length;i++)L.push(L[i-1]+hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
  return Array.from({length:NU+1},(_,i)=>{const d=i/NU*L.at(-1);let k=L.findIndex(x=>x>=d-1e-9);return pts[max(0,k)]});
})();
const LORENZ=(()=>{let x=1,y=1,z=20;const a=[];for(let i=0;i<=(NV+1)*NU+500;i++){const h=.007,X=10*(y-x),Y=x*(28-z)-y,Z=x*y-z*8/3;x+=X*h;y+=Y*h;z+=Z*h;if(i>=500)a.push([x/15,(z-25)/15,y/18])}return a})();
// четвёртое поле 1: одна длинная линия, без поперечной сетки
const FORMS=[
 ['Волна','y = sin(x − t) · cos z',(u,v,t)=>{const x=(u-.5)*4,z=(v-.5)*2.8;return[x,.36*sin(x*3-t)*cos(z*2.7+t*.3),z]}],
 ['Рябь','z = sin(r − t),  r = √(x² + y²)',(u,v,t)=>{const x=(u-.5)*3,z=(v-.5)*3,r=hypot(x,z);return[x,.36*sin(r*7-t*2)/(1+r*.35),z]}],
 ['Число π','π = 3,14159…',(u,v)=>{const p=PI_LINE[Math.round(u*NU)];return[p[0],p[1],(v-.5)*.55]}],
 ['Тождество Эйлера','e^(iπ) + 1 = 0',(u,v,t)=>{const s=(v*NV+u)/(NV+1),a=s*TAU*5+t*.5,b=s*TAU*110,q=.95+.2*cos(b);return[q*cos(a),(s-.5)*2.5+.2*sin(b),q*sin(a)]},1],
 ['След числа π','z = e^(iθ) + e^(iπθ)',(u,v,t,age)=>{const a=(v*NV+u)/(NV+1)*TAU*30*min(1,age/8);return[(cos(a)+cos(PI*a))*.72,(sin(a)+sin(PI*a))*.72,.45*sin((PI-1)*a)]},1],
 ['Колокол Гаусса','z = e^(−x² − y²)',(u,v,t)=>{const x=(u-.5)*3,z=(v-.5)*3;return[x,(1.5+.25*sin(t))*Math.exp(-(x*x+z*z)*2.2)-.55,z]}],
 ['Аттрактор Лоренца','x′ = σ(y − x),  y′ = x(ρ − z) − y',(u,v)=>LORENZ[Math.round((v*NV+u)*NU)],1],
 ['Тор','x = (R + r · cos v) · cos u',(u,v,t)=>{const a=u*TAU,b=v*TAU,r=.5+.05*sin(a*5+t*2),q=1.15+r*cos(b);return[q*cos(a),r*sin(b),q*sin(a)]}],
 ['Лента Мёбиуса','x = (1 + v · cos(u/2)) · cos u',(u,v,t)=>{const a=u*TAU,w=(v-.5)*1.15,h=a/2+t*.4,q=1.2+w*cos(h);return[q*cos(a),w*sin(h),q*sin(a)]}],
 ['Гармоника','r = 1 + a · sin 4θ · cos 5φ',(u,v,t)=>{const a=u*TAU,b=v*PI,r=1.08+.28*sin(t)*sin(b)**4*cos(a*5)+.14*cos(b*6+t);return[r*sin(b)*cos(a),r*cos(b),r*sin(b)*sin(a)]}],
 ['Трилистник','x = sin u + 2 · sin 2u',(u,v,t)=>{
   const a=u*TAU;return tube(a=>[sin(a)+2*sin(2*a),cos(a)-2*cos(2*a),-sin(3*a)],a,v*TAU,.5+.08*sin(a*6-t*3)).map(k=>k*.41)}],
 ['Геликоид','x = v · cos u,  y = u',(u,v,t)=>{const a=(u-.5)*TAU*1.5,w=(v-.5)*2;return[w*cos(a+t*.5),a*.23,w*sin(a+t*.5)]}],
 ['Бутылка Клейна','x = (2 + cos(u/2) · sin v) · cos u',(u,v)=>{const a=u*TAU,b=v*TAU,q=2+cos(a/2)*sin(b)-sin(a/2)*sin(2*b);return[q*cos(a)*.56,(sin(a/2)*sin(b)+cos(a/2)*sin(2*b))*.62,q*sin(a)*.56]}],
 ['Фигура Лиссажу','x = cos 3θ,  y = cos 2θ,  z = cos 7θ',(u,v)=>tube(a=>[1.35*cos(3*a+.7),1.15*cos(2*a+.2),.8*cos(7*a)],u*TAU,v*TAU,.09)],
 ['Раковина','r = e^(kθ)',(u,v,t)=>{const a=u*TAU*3.5,k=Math.exp((u-1)*2.6),b=v*TAU,w=k*(.95+.5*cos(b));return[w*cos(a+t*.3),.95-k*1.75+k*.5*sin(b),w*sin(a+t*.3)]}],
 ['Поверхность Эннепера','x = u − u³/3 + u · v²',(u,v)=>{const r=u*1.55,a=v*TAU,x=r*cos(a),y=r*sin(a);return[(x-x*x*x/3+x*y*y)*.55,(x*x-y*y)*.5,(y-y*y*y/3+y*x*x)*.55]}],
 ['Сердце','x = 16 · sin³ t',(u,v,t)=>{const a=u*TAU,b=v*PI,k=(1+.05*sin(t*4))*.085*sin(b);return[16*sin(a)**3*k,(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a))*k+.1,.6*cos(b)]}],
 ['Седло','y = x² − z²',(u,v,t)=>{const x=(u-.5)*2.7,z=(v-.5)*2.7;return[x,(x*x-z*z)*.42*cos(t*.5),z]}],
];
// размер отдельных фигур и те, что должны дольше смотреть на зрителя
const FIT={'Число π':.78,'Тождество Эйлера':.8,'След числа π':.86,'Аттрактор Лоренца':.72,'Фигура Лиссажу':.8,'Раковина':.88},FACE=['Число π','Сердце','След числа π'];
for(const m of FORMS){const k=FIT[m[0]],f=m[2];if(k)m[2]=(...a)=>f(...a).map(x=>x*k)}
const P=new Float32Array(N*3),B=5;
let W,H,energy=0,time=0,last=0,cur=0,prev=0,mix=1,next=9,rx=.5,ry=.4,vx=0,vy=.35,age=0,cyN=.36,drag=null;
function draw(){
  g.globalAlpha=1;
  // тёмный фон: два цвета медленно идут по кругу
  const hue=(225+time*5)%360,bg=g.createLinearGradient(0,0,W,H);
  bg.addColorStop(0,`hsl(${hue} 62% 13%)`);bg.addColorStop(.5,`hsl(${hue+35} 55% 5%)`);bg.addColorStop(1,`hsl(${hue+75} 62% 11%)`);
  g.fillStyle=bg;g.fillRect(0,0,W,H);
  const e=mix*mix*(3-2*mix),f=FORMS[cur][2],o=FORMS[prev][2],a=cos(ry),b=sin(ry),c=cos(rx),d=sin(rx);
  const S=min(W*.235,H*.2)*(1+energy*.06),net=(FORMS[prev][3]?0:1)*(1-e)+(FORMS[cur][3]?0:1)*e,X=W/2,Y=H*cyN;
  for(let j=0,k=0;j<=NV;j++)for(let i=0;i<=NU;i++,k+=3){
    let q=f(i/NU,j/NV,time,age);
    if(e<1){const p=o(i/NU,j/NV,time,99);q=[p[0]+(q[0]-p[0])*e,p[1]+(q[1]-p[1])*e,p[2]+(q[2]-p[2])*e]}
    const x=q[0]*a+q[2]*b,z=q[2]*a-q[0]*b,y=q[1]*c-z*d,w=q[1]*d+z*c,s=6/(6-w);
    P[k]=X+x*s*S;P[k+1]=Y-y*s*S;P[k+2]=w;
  }
  // ближние линии ярче и толще, дальние тусклее: так читается объём
  const set=()=>Array.from({length:B},()=>new Path2D()),R=(NU+1)*3;
  const seg=(to,p,q)=>{const l=to[max(0,min(B-1,((P[p+2]+P[q+2])/2+1.7)/3.4*B|0))];l.moveTo(P[p],P[p+1]);l.lineTo(P[q],P[q+1])};
  const show=(set,k)=>set.forEach((l,i)=>{const n=i/(B-1);g.globalAlpha=(.2+.75*n)*k;g.lineWidth=.6+.8*n;g.stroke(l)});
  const rows=set(),odd=set(),cross=set();
  for(let j=0;j<=NV;j+=net<1?1:2)for(let i=0;i<NU;i++){const p=j*R+i*3;seg(j%2?odd:rows,p,p+3)}
  if(net>0)for(let i=0;i<=NU;i+=3)for(let j=0;j<NV;j++){const p=j*R+i*3;seg(cross,p,p+R)}
  g.strokeStyle='#fff';g.lineCap='round';
  const thin=.62+.38*net;show(rows,thin);show(odd,thin*(1-net));show(cross,net);
}
function pick(n,wait=9){
  prev=cur;cur=(n+FORMS.length)%FORMS.length;mix=still.matches?1:0;age=still.matches?99:0;next=wait+(FORMS[cur][1].includes('πθ')?4:0);
  $('name').textContent=FORMS[cur][0];$('formula').textContent=FORMS[cur][1];if(still.matches)draw();
}
function size(){const r=min(devicePixelRatio||1,2);W=cv.clientWidth;H=cv.clientHeight;cv.width=W*r;cv.height=H*r;g.setTransform(r,0,0,r,0,0);draw()}
function frame(t){
  const dt=min((t-last)/1000,.05);last=t;
  energy+=((window.busy?1:0)-energy)*dt*2.5;time+=dt*(1+energy*2);mix=min(1,mix+dt/1.8);age+=dt;
  cyN+=((document.body.dataset.chat?.38:.36)-cyN)*dt*3;
  if(!drag){
    vy+=((FACE.includes(FORMS[cur][0])?.22+1.8*sin(ry)**2:.35)+energy*.9-vy)*dt*(FACE.includes(FORMS[cur][0])?4:1.2);vx+=(-vx)*dt*1.5;
    ry+=vy*dt;rx+=vx*dt+(.5+.25*sin(time*.23)-rx)*dt*.35;
    if((next-=dt)<0)pick(cur+1);
  }
  draw();if(!still.matches)requestAnimationFrame(frame);
}
cv.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY,e.timeStamp];vx=vy=0;cv.setPointerCapture(e.pointerId)});
cv.addEventListener('pointermove',e=>{
  if(!drag)return;const x=(e.clientX-drag[0])*.008,y=(e.clientY-drag[1])*.008,s=max(8,e.timeStamp-drag[2])/1000;
  ry+=x;rx+=y;vy=max(-6,min(6,x/s));vx=max(-6,min(6,y/s));drag=[e.clientX,e.clientY,e.timeStamp];if(still.matches)draw();
});
for(const n of['pointerup','pointercancel'])cv.addEventListener(n,e=>{if(drag&&e.timeStamp-drag[2]>80)vx=vy=0;drag=null});
$('back').addEventListener('click',()=>pick(cur-1,25));$('fwd').addEventListener('click',()=>pick(cur+1,25));
addEventListener('resize',size);
for(const[o,n]of[[calm,'change'],[window,'genius-anim']])o.addEventListener(n,()=>requestAnimationFrame(frame));

pick(0);size();requestAnimationFrame(frame);
}
