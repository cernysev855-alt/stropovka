"use strict";
// Общее ядро: доступ к таблицам ГВХ, высота крюка, векторная графика кранов.
// Используется программой (index.html) и каталогом (catalog.html). Подключать после базы data/cranes*.js.
const fmt = (v, d=1) => Number.isFinite(v) ? v.toLocaleString("ru-RU",{minimumFractionDigits:d,maximumFractionDigits:d}) : "—";
const deg = r => r*180/Math.PI;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

const CRANES = (window.CRANES||[]);
const CTYPE = {truck:"Автокран", allterrain:"Вездеходный (AT)", crawler:"Гусеничный"};

// Пята стрелы для чертежа; у части кранов расчётный шарнир (geo.pivotX/pivotH) подогнан по высоте крюка
const footX = c => c.geo.footX ?? c.geo.pivotX, footZ = c => c.geo.footH ?? c.geo.pivotH+1.5;
const viewsOf = c => c.variants ? c.variants.map(v=>({...c, chart:v.chart, variant:v})) : [c];
const variantName = c => c.variant ? c.variant.label : "";
const boomsOf = c => c.chart.order || Object.keys(c.chart.booms).sort((a,b)=>+a-+b);
const ptsOf = (c,k) => c.chart.booms[k];
const confOf = (c,k) => (c.chart.configs&&c.chart.configs[k]) || {boom:+k};
const boomLabel = (c,k) => { const f=confOf(c,k); return f.jib ? `${f.boom} + гусёк ${f.jib} м, ${f.angle}°` : `${fmt(f.boom,1)} м`; };
const groupOf = (c,k) => { const f=confOf(c,k); return f.jib ? f.boom+"@"+f.angle : "all"; };

// Грузоподъёмность по таблице: между точками — меньшее из соседних значений; вне диапазона — null
function capAt(pts, r){
  if(!pts||!pts.length) return null;
  if(r < pts[0][0]-1e-9 || r > pts[pts.length-1][0]+1e-9) return null;
  for(let i=0;i<pts.length;i++){
    if(Math.abs(pts[i][0]-r)<1e-9) return pts[i][1];
    if(i<pts.length-1 && r>pts[i][0] && r<pts[i+1][0]) return Math.min(pts[i][1],pts[i+1][1]);
  }
  return null;
}
// Векторная геометрия стрелы: шарнир пяты (pivotX, pivotH), оголовок на L+headExt
// Оголовок основной стрелы при фиксированном угле (для маневрового гуська)
function boomTip(c,k){ const g=c.geo, f=confOf(c,k), B=f.boom+g.headExt, a=f.angle*Math.PI/180; return {x:g.pivotX+B*Math.cos(a), z:g.pivotH+B*Math.sin(a)}; }
function hookH(c,k,r){
  const g=c.geo, f=confOf(c,k);
  if(f.jib){ const t=boomTip(c,k), dx=r-t.x, J=f.jib-(g.jibDrop||0); return (dx<0||dx>J) ? null : t.z+Math.sqrt(J*J-dx*dx); }  // jibDrop: крюк ниже оголовка гуська, подогнан по графику изготовителя
  const tab=g.hookTab&&g.hookTab[k];                                       // высоты сняты с диаграммы изготовителя для каждой точки таблицы
  if(tab){ for(let i=0;i<tab.length;i++){ if(Math.abs(tab[i][0]-r)<1e-9) return tab[i][1];
      if(i<tab.length-1 && r>tab[i][0] && r<tab[i+1][0]) return tab[i][1]+(tab[i+1][1]-tab[i][1])*(r-tab[i][0])/(tab[i+1][0]-tab[i][0]); }
    return null; }
  const R=f.boom+g.headExt, dx=r-g.pivotX;
  if(dx>R) return null;
  const h=g.pivotH+Math.sqrt(R*R-dx*dx);
  if(g.footX==null||g.footH==null) return h;
  const d=r-g.footX; return Math.min(h, g.footH+Math.sqrt(Math.max(0,f.boom*f.boom-d*d)));   // крюк не может быть выше оголовка
}
function boomAngle(c,k,r){ const g=c.geo, f=confOf(c,k);
  if(f.jib){ const t=boomTip(c,k); return deg(Math.acos(Math.min(1,(r-t.x)/f.jib))); }
  return deg(Math.acos(Math.min(1,(r-g.pivotX)/(f.boom+g.headExt)))); }

// Все размеры — в метрах; X(), Y(), sc — преобразование в координаты чертежа.
const ART = {
  yel:"#f2b705", yelD:"#c99400", yelL:"#ffd54a", ink:"#1f2937", steel:"#6b7280", steelL:"#9ca3af", dark:"#374151", glass:"#bfdbfe"
};
function artCtx(X,Y,sc){
  const P=(x,y)=>`${X(x).toFixed(1)},${Y(y).toFixed(1)}`;
  const poly=(pts,a)=>`<polygon points="${pts.map(p=>P(p[0],p[1])).join(" ")}" ${a}/>`;
  const rect=(x0,y0,x1,y1,a)=>`<rect x="${X(Math.min(x0,x1)).toFixed(1)}" y="${Y(Math.max(y0,y1)).toFixed(1)}" width="${(Math.abs(x1-x0)*sc).toFixed(1)}" height="${(Math.abs(y1-y0)*sc).toFixed(1)}" ${a}/>`;
  const line=(x0,y0,x1,y1,a)=>`<line x1="${X(x0).toFixed(1)}" y1="${Y(y0).toFixed(1)}" x2="${X(x1).toFixed(1)}" y2="${Y(y1).toFixed(1)}" ${a}/>`;
  const circ=(x,y,r,a)=>`<circle cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="${Math.max(1,r*sc).toFixed(1)}" ${a}/>`;
  return {P,poly,rect,line,circ,sc,X,Y};
}
// Колесо: шина + диск
function artWheel(k,x,r){ return k.circ(x,r,r,`fill="${ART.ink}"`)+k.circ(x,r,r*0.55,`fill="${ART.steelL}" stroke="${ART.ink}" stroke-width="1"`)+k.circ(x,r,r*0.15,`fill="${ART.ink}"`); }
// Выносная опора: балка, гидроцилиндр, башмак
function artOutrigger(k,xFrame,xJack,yBeam){
  return k.rect(Math.min(xFrame,xJack),yBeam-0.12,Math.max(xFrame,xJack),yBeam+0.12,`fill="${ART.yelD}" stroke="${ART.ink}" stroke-width=".8"`)
   + k.rect(xJack-0.13,0.2,xJack+0.13,yBeam+0.15,`fill="${ART.steelL}" stroke="${ART.ink}" stroke-width=".8"`)
   + k.rect(xJack-0.45,0.02,xJack+0.45,0.2,`fill="${ART.dark}"`);
}
function artCylinder(k,a,b){
  const m=[a[0]+(b[0]-a[0])*0.55, a[1]+(b[1]-a[1])*0.55];
  return k.line(a[0],a[1],m[0],m[1],`stroke="${ART.dark}" stroke-width="${Math.max(4,0.42*k.sc)}" stroke-linecap="round"`)
       + k.line(m[0],m[1],b[0],b[1],`stroke="${ART.steelL}" stroke-width="${Math.max(2.5,0.22*k.sc)}" stroke-linecap="round"`);
}
// Решётчатая секция (стрела/гусёк): пояса + раскосы; ширина сужается к концам
function artLattice(k,p0,p1,wMid,wEnd,col){
  const dx=p1[0]-p0[0], dy=p1[1]-p0[1], len=Math.hypot(dx,dy), ux=dx/len, uy=dy/len, nx=-uy, ny=ux;
  const W=t=>wEnd+(wMid-wEnd)*Math.sin(Math.PI*t);
  const pt=(t,sg)=>[p0[0]+ux*len*t+nx*sg*W(t)/2, p0[1]+uy*len*t+ny*sg*W(t)/2];
  const N=Math.max(6,Math.round(len/(wMid*1.1)));
  let top="",bot="",lace="";
  for(let i=0;i<=N;i++){ const t=i/N, a=pt(t,1), b=pt(t,-1); top+=(i?"L":"M")+k.P(...a); bot+=(i?"L":"M")+k.P(...b);
    if(i<N){ const c2=pt((i+1)/N, i%2?1:-1); lace+=`M${k.P(...(i%2?b:a))}L${k.P(...c2)}`; } }
  const sw=Math.max(1,0.12*k.sc);
  return `<path d="${lace}" stroke="${col}" stroke-width="${(sw*0.6).toFixed(1)}" fill="none"/><path d="${top}" stroke="${col}" stroke-width="${(sw*1.4).toFixed(1)}" fill="none"/><path d="${bot}" stroke="${col}" stroke-width="${(sw*1.4).toFixed(1)}" fill="none"/>`;
}
// Геометрия шасси (x от оси вращения, перёд «−»): точная из базы (chassisGeom) или оценка по габаритной длине
function chassisOf(c){
  if(c.chassisGeom) return c.chassisGeom;
  const Lc=c.dims[0]||11, ob=(c.outriggers||[6,6])[0]/2;
  return {chFront:-Lc*0.62,chRear:Lc*0.38,axles:truckAxlesEst(c),outr:[-ob,ob],cab:"kamaz",tireR:c.capacity>=70?0.62:0.55,est:true};
}
function truckAxlesEst(c){ const Lc=c.dims[0]||11, x0=-Lc*0.62, x1=Lc*0.38, n=c.axles||3; return [...Array(n)].map((_,i)=>x0+2.0+i*(Lc-3.6)/(n-1)); }
function truckAxles(c){ return chassisOf(c).axles; }
// Кабина водителя по типу шасси: kamaz — бескапотная со скруглённым передом; mzkt — широкая плоская; ltm/sany — низкая кабина вездеходного шасси
function artCab(k,type,f){
  let o="";
  if(type==="ltm"||type==="sany"){
    const L=type==="ltm"?2.3:2.5, top=type==="ltm"?3.05:3.25;
    o+=k.poly([[f,0.75],[f,1.55],[f+0.25,1.75],[f+0.95,top],[f+L,top],[f+L,0.75]],`fill="${ART.yel}" stroke="#1f2937" stroke-width="1.2"`);
    o+=k.poly([[f+0.33,1.8],[f+0.98,top-0.12],[f+1.35,top-0.12],[f+1.35,1.8]],`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
    o+=k.rect(f+1.5,1.8,f+L-0.15,top-0.12,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
    o+=k.rect(f-0.05,0.55,f+0.4,0.9,`fill="#374151"`)+k.rect(f-0.03,0.98,f+0.18,1.2,`fill="#fde68a" stroke="#1f2937" stroke-width=".5"`);
    if(type==="sany") o+=k.rect(f+0.1,1.25,f+0.6,1.42,`fill="#b91c1c"`);
    return o;
  }
  if(type==="mzkt"){
    const L=2.5, top=3.15;
    o+=k.poly([[f,0.7],[f,top-0.1],[f+0.1,top],[f+L,top],[f+L,0.7]],`fill="${ART.yel}" stroke="#1f2937" stroke-width="1.2"`);
    o+=k.rect(f+0.06,top-1.15,f+0.18,top-0.15,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
    o+=k.rect(f+0.35,top-1.15,f+1.3,top-0.15,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`)+k.rect(f+1.45,top-1.15,f+2.35,top-0.15,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
    o+=k.rect(f+0.3,0.85,f+1.35,top-0.05,`fill="none" stroke="#1f2937" stroke-width=".7"`);
    for(let i=0;i<5;i++) o+=k.line(f+0.01,0.95+i*0.15,f+0.04,0.95+i*0.15,`stroke="#1f2937" stroke-width="2"`);
    o+=k.rect(f-0.1,0.45,f+0.3,0.8,`fill="#374151"`)+k.rect(f-0.08,0.55,f+0.04,0.72,`fill="#fde68a"`);
    return o;
  }
  // КАМАЗ: бескапотная, скруглённый верх передка, большая решётка, козырёк
  const L=2.25, top=3.05;
  o+=`<path d="M${k.P(f,0.62)} L${k.P(f,top-0.6)} Q${k.P(f,top)} ${k.P(f+0.45,top)} L${k.P(f+L,top)} L${k.P(f+L,0.62)} Z" fill="${ART.yel}" stroke="#1f2937" stroke-width="1.2"/>`;
  o+=k.poly([[f+0.04,top-1.2],[f+0.04,top-0.62],[f+0.12,top-0.25],[f+0.3,top-0.12],[f+0.3,top-1.2]],`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
  o+=k.rect(f+0.5,top-1.2,f+1.45,top-0.2,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`)+k.rect(f+1.7,top-1.2,f+2.1,top-0.2,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".7"`);
  o+=k.rect(f+0.42,0.92,f+1.55,top-0.08,`fill="none" stroke="#1f2937" stroke-width=".7"`)+k.rect(f+1.3,1.75,f+1.45,1.8,`fill="#1f2937"`);
  o+=k.rect(f-0.02,top-0.08,f+0.5,top+0.05,`fill="#1f2937"`);                                                          // козырёк
  for(let i=0;i<5;i++) o+=k.line(f+0.01,0.98+i*0.12,f+0.3,0.98+i*0.12,`stroke="#1f2937" stroke-width=".8"`);
  o+=k.line(f-0.05,top-0.95,f-0.3,top-0.95,`stroke="#1f2937" stroke-width="1.2"`)+k.rect(f-0.42,top-1.3,f-0.28,top-0.85,`fill="#374151"`);
  o+=k.rect(f-0.1,0.48,f+0.35,0.84,`fill="#374151"`)+k.rect(f-0.08,0.58,f+0.05,0.74,`fill="#fde68a"`)+k.rect(f+0.55,0.42,f+1.0,0.52,`fill="#374151"`);
  return o;
}
function artTruckSide(c,k,transport){
  const g=chassisOf(c), f=g.chFront, x1=g.chRear, r=g.tireR, ax=g.axles; let o="";
  const cabL = g.cab==="mzkt"?2.5:(g.cab==="ltm"?2.3:(g.cab==="sany"?2.5:2.25));
  o+=k.rect(f+0.2,0.98,x1-0.05,1.48,`fill="#374151"`)+k.rect(f+0.2,1.38,x1-0.05,1.48,`fill="#4b5563"`);
  if(g.cab==="ltm"||g.cab==="sany"){                                      // вездеходное шасси: сплошной кузов с боковыми ящиками
    o+=k.rect(f+cabL,0.78,x1-0.05,1.66,`fill="${ART.yel}" stroke="#1f2937" stroke-width="1"`);
    ax.forEach(x=>o+=`<path d="M${k.P(x-r-0.12,0.78)} A${((r+0.12)*k.sc).toFixed(1)} ${((r+0.12)*k.sc).toFixed(1)} 0 0 1 ${k.P(x+r+0.12,0.78)}" fill="#f3f4f6" stroke="#1f2937"/>`);
    for(let i=0;i<ax.length-1;i++){ const a=ax[i]+r+0.25, b=ax[i+1]-r-0.25; if(b-a>0.5) o+=k.rect(a,0.92,b,1.45,`fill="#d1a400" stroke="#1f2937" stroke-width=".6"`); }
  } else {
    o+=k.rect(f+cabL+0.2,0.62,f+cabL+1.3,1.05,`fill="#9ca3af" stroke="#374151" rx="2"`);
    o+=k.rect(f+cabL+0.1,1.48,x1-0.1,1.66,`fill="#d1d5db" stroke="#6b7280" stroke-width=".6"`);
    ax.forEach(x=>o+=`<path d="M${k.P(x-r-0.15,1.0)} A${((r+0.15)*k.sc).toFixed(1)} ${((r+0.15)*k.sc).toFixed(1)} 0 0 1 ${k.P(x+r+0.15,1.0)}" fill="#1f2937" opacity=".85"/>`);
  }
  ax.forEach(x=>o+=artWheelD(k,x,r));
  o+=artCab(k,g.cab,f);
  // опоры: короба и выдвинутые балки на точных позициях
  g.outr.forEach((xj,i)=>{ const xb=i===0?Math.max(xj,f+cabL+0.35):Math.min(xj,x1-0.3);
    o+=k.rect(xb-0.35,0.85,xb+0.35,1.42,`fill="${ART.yelD}" stroke="#1f2937"`);
    if(transport){ o+=k.rect(xb-0.14,0.7,xb+0.14,0.9,`fill="#6b7280" stroke="#1f2937" stroke-width=".6"`); return; }   // втянуты
    o+=k.rect(xj-0.16,0.25,xj+0.16,1.3,`fill="#6b7280" stroke="#1f2937" stroke-width=".8"`)+k.rect(xj-0.08,0.15,xj+0.08,0.3,`fill="#d1d5db"`);
    o+=k.poly([[xj-0.45,0.02],[xj+0.45,0.02],[xj+0.3,0.15],[xj-0.3,0.15]],`fill="#1f2937"`); });
  o+=k.rect(x1-0.15,1.1,x1,1.35,`fill="#ef4444"`);
  return o;
}
// Поворотная часть: противовес по массе (задняя грань — на хвостовом радиусе, если он известен); dir=-1 — развёрнута для транспорта
function artTruckUpper(c,k,px,dir,noCW){
  dir=dir||1; const pz=footZ(c), cw=c.counterweight||6;
  const cwH=Math.min(1.8,0.75+cw/45), cwL=Math.min(2.2,Math.max(0.7,cw/(7.85*2.3*cwH)*1.6));
  const back = c.tail ? -c.tail : px-0.45-cwL;                           // задняя грань противовеса
  let o="";
  o+=k.rect(-1.05,1.66,1.05,1.9,`fill="#6b7280" stroke="#1f2937" stroke-width=".8"`);
  for(let i=-4;i<=4;i++) o+=k.line(i*0.22,1.66,i*0.22,1.9,`stroke="#374151" stroke-width=".5"`);
  o+=k.poly([[back+0.2,1.9],[back+0.2,2.45],[px-0.2,2.6],[1.7,2.6],[1.95,2.2],[1.95,1.9]],`fill="${ART.yel}" stroke="#1f2937" stroke-width="1.2"`);
  if(!noCW){ o+=k.rect(back,1.95,back+cwL,1.95+cwH,`fill="#374151" stroke="#1f2937"`);
    const np=Math.max(2,Math.round(cwH/0.3)); for(let i=1;i<np;i++) o+=k.line(back,1.95+i*cwH/np,back+cwL,1.95+i*cwH/np,`stroke="#6b7280"`); }
  o+=k.rect(px-0.35,2.3,px+0.55,3.0,`fill="#4b5563" stroke="#1f2937"`)+k.circ(px+0.1,2.65,0.3,`fill="#9ca3af" stroke="#1f2937"`)+k.circ(px+0.1,2.65,0.12,`fill="#374151"`);
  o+=k.poly([[px-0.5,2.4],[px+0.6,2.4],[px+0.25,pz+0.15],[px-0.25,pz+0.15]],`fill="${ART.yelD}" stroke="#1f2937"`);
  o+=k.poly([[0.55,2.6],[0.55,4.0],[1.6,4.0],[1.95,3.35],[1.95,2.6]],`fill="${ART.yel}" stroke="#1f2937" stroke-width="1.2"`);
  o+=k.poly([[0.67,2.85],[0.67,3.88],[1.53,3.88],[1.82,3.36],[1.82,2.85]],`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`)+k.line(1.2,2.85,1.2,3.88,`stroke="#1f2937" stroke-width=".6"`);
  if(dir<0){ const cx=k.X(0); o=`<g transform="translate(${cx},0) scale(-1,1) translate(${-cx},0)">${o}</g>`; }
  return o;
}

function artWheelD(k,x,r){
  return k.circ(x,r,r,`fill="#111827"`)+k.circ(x,r,r*0.86,`fill="none" stroke="#4b5563" stroke-width="${Math.max(1,0.06*k.sc)}" stroke-dasharray="${Math.max(1,0.08*k.sc)} ${Math.max(1,0.06*k.sc)}"`)
   +k.circ(x,r,r*0.55,`fill="#d1d5db" stroke="#374151"`)+k.circ(x,r,r*0.38,`fill="#9ca3af"`)
   +[0,1,2,3,4,5].map(i=>{const a=i*Math.PI/3; return k.circ(x+Math.cos(a)*r*0.3,r+Math.sin(a)*r*0.3,0.03,`fill="#374151"`);}).join("")+k.circ(x,r,r*0.12,`fill="#374151"`);
}
// Телескопическая стрела: коробчатые секции с поясами, оголовок с блоками, пята с проушиной
function artTeleBoom(c,k,p0,p1,nSec,minLen){
  const dx=p1[0]-p0[0], dy=p1[1]-p0[1], len=Math.hypot(dx,dy), ang=Math.atan2(dy,dx)*180/Math.PI;
  const s=k.sc, Lpx=len*s, sec=Math.min(len,minLen*0.95), sw=Math.max(.6,0.04*s);
  let g=`<g transform="translate(${k.X(p0[0]).toFixed(1)},${k.Y(p0[1]).toFixed(1)}) rotate(${(-ang).toFixed(2)})">`;
  for(let i=nSec-1;i>=0;i--){
    const st=(nSec>1? i*(len-sec)/(nSec-1):0)*s, w=(1.0-0.11*i)*s, l=(i===nSec-1? len*s-st : sec*s), x2=st+l;
    // коробчатое сечение: верхний пояс скошен к нижнему у торца
    g+=`<path d="M${st.toFixed(1)},${(-w/2).toFixed(1)} L${(x2-0.25*w).toFixed(1)},${(-w/2).toFixed(1)} L${x2.toFixed(1)},${(-w/4).toFixed(1)} L${x2.toFixed(1)},${(w/2).toFixed(1)} L${st.toFixed(1)},${(w/2).toFixed(1)} Z" fill="${i%2?ART.yelL:ART.yel}" stroke="#1f2937" stroke-width="${sw*1.6}"/>`;
    g+=`<line x1="${(st+0.15*s).toFixed(1)}" y1="${(-w/2+0.12*s).toFixed(1)}" x2="${(x2-0.35*w).toFixed(1)}" y2="${(-w/2+0.12*s).toFixed(1)}" stroke="#c99400" stroke-width="${sw}"/>`;
    if(i>0) g+=`<rect x="${st.toFixed(1)}" y="${(-w/2-0.04*s).toFixed(1)}" width="${(0.3*s).toFixed(1)}" height="${(w+0.08*s).toFixed(1)}" fill="#374151" opacity=".55"/>`; // направляющие
  }
  g+=`<circle cx="0" cy="0" r="${(0.32*s).toFixed(1)}" fill="#9ca3af" stroke="#1f2937"/><circle cx="0" cy="0" r="${(0.12*s).toFixed(1)}" fill="#1f2937"/>`;
  // оголовок с двумя блоками
  g+=`<rect x="${(Lpx-0.3*s).toFixed(1)}" y="${(-0.6*s).toFixed(1)}" width="${(0.95*s).toFixed(1)}" height="${(1.05*s).toFixed(1)}" rx="3" fill="#4b5563" stroke="#1f2937"/>`;
  [[0.35,0.05],[0.05,-0.15]].forEach(([u,v])=>g+=`<circle cx="${(Lpx+u*s).toFixed(1)}" cy="${(v*s).toFixed(1)}" r="${(0.36*s).toFixed(1)}" fill="#d1d5db" stroke="#1f2937"/><circle cx="${(Lpx+u*s).toFixed(1)}" cy="${(v*s).toFixed(1)}" r="${(0.1*s).toFixed(1)}" fill="#374151"/>`);
  return g+`</g>`;
}
// Крюковая подвеска: обоймы с блоками, щёки, траверса, крюк
function artHook(k,xh,yHead,yHook){
  const s=k.sc; let o="";
  [-0.18,-0.06,0.06,0.18].forEach(d=>o+=k.line(xh+d,yHead,xh+d*0.8,yHook+1.25,`stroke="#1f2937" stroke-width=".9"`));
  o+=k.rect(xh-0.42,yHook+0.45,xh+0.42,yHook+1.3,`fill="${ART.yel}" stroke="#1f2937" rx="3"`);
  o+=k.circ(xh,yHook+0.95,0.3,`fill="#d1d5db" stroke="#1f2937"`)+k.circ(xh,yHook+0.95,0.09,`fill="#374151"`);
  o+=k.rect(xh-0.2,yHook+0.32,xh+0.2,yHook+0.45,`fill="#374151"`);
  o+=`<path d="M${k.P(xh,yHook+0.32)} L${k.P(xh,yHook+0.18)} A${(0.2*s).toFixed(1)} ${(0.2*s).toFixed(1)} 0 1 1 ${k.P(xh+0.22,yHook+0.04)}" fill="none" stroke="#1f2937" stroke-width="${Math.max(1.8,0.11*s).toFixed(1)}" stroke-linecap="round"/>`;
  return o;
}
// Гусеничный кран: тележки с башмаками, ведущее колесо, натяжное колесо, катки, рама, платформа, противовес, кабина, мачта
function artCrawlerBase(c,k,slcw,slr,stub){
  let o=""; const Lt=(c.tracks&&c.tracks.length)||10, x0=-Lt/2, x1=Lt/2, h=(c.tracks&&c.tracks.height)||1.45, up=c.upper||{};
  const rr=h/2, s=k.sc;
  // гусеничная лента: контур + башмаки
  o+=`<rect x="${k.X(x0).toFixed(1)}" y="${k.Y(h).toFixed(1)}" width="${(Lt*s).toFixed(1)}" height="${(h*s).toFixed(1)}" rx="${(rr*s).toFixed(1)}" fill="#1f2937"/>`;
  const nSh=Math.round(Lt/0.38); for(let i=0;i<=nSh;i++){ const x=x0+rr+i*(Lt-2*rr)/nSh; o+=k.rect(x-0.04,0,x+0.04,0.12,`fill="#6b7280"`)+k.rect(x-0.04,h-0.12,x+0.04,h,`fill="#6b7280"`); }
  o+=`<rect x="${k.X(x0+0.18).toFixed(1)}" y="${k.Y(h-0.18).toFixed(1)}" width="${((Lt-0.36)*s).toFixed(1)}" height="${((h-0.36)*s).toFixed(1)}" rx="${((rr-0.18)*s).toFixed(1)}" fill="#4b5563"/>`;
  // ведущее (зубчатое) и натяжное колёса, опорные катки
  const sp=x1-rr, id=x0+rr;
  o+=k.circ(sp,rr,rr*0.82,`fill="#9ca3af" stroke="#1f2937"`); for(let i=0;i<10;i++){const a=i*Math.PI/5; o+=k.circ(sp+Math.cos(a)*rr*0.72,rr+Math.sin(a)*rr*0.72,0.06,`fill="#1f2937"`);} o+=k.circ(sp,rr,rr*0.25,`fill="#374151"`);
  o+=k.circ(id,rr,rr*0.8,`fill="#9ca3af" stroke="#1f2937"`)+k.circ(id,rr,rr*0.25,`fill="#374151"`);
  const nR=Math.max(6,Math.round((Lt-2*h)/0.8)); for(let i=0;i<nR;i++){ const x=id+rr+0.4+i*(sp-id-2*rr-0.8)/(nR-1); o+=k.circ(x,0.38,0.24,`fill="#6b7280" stroke="#1f2937"`); }
  [-Lt*0.22,0,Lt*0.22].forEach(x=>o+=k.circ(x,h-0.2,0.13,`fill="#6b7280"`));
  o+="<!--upper-->";
  // ходовая рама, противовес на базе, ОПУ
  const ub=up.base||h+0.25;
  o+=k.rect(-2.4,h,2.4,ub-0.2,`fill="#374151" stroke="#1f2937"`)+k.rect(-1.4,ub-0.2,1.4,ub,`fill="#6b7280" stroke="#1f2937"`);
  // поворотная платформа до точного выноса противовеса
  const rear=up.rear||7.2, top=up.top||(ub+3.4);
  o+=k.poly([[-rear+1.2,ub],[-rear+1.2,ub+1.4],[0.3,ub+1.9],[2.9,ub+1.9],[2.9,ub]],`fill="${ART.yel}" stroke="#1f2937" stroke-width="1.2"`);
  for(let i=0;i<4;i++) o+=k.rect(-rear+2.0+i*0.9,ub+0.5,-rear+2.6+i*0.9,ub+1.1,`fill="#d1a400" stroke="#1f2937" stroke-width=".6"`); // жалюзи моторного отсека
  // задний противовес — плиты до выноса rear и высоты top
  o+=k.rect(-rear,ub+0.1,-rear+1.4,top,`fill="#374151" stroke="#1f2937"`);
  const np=Math.max(3,Math.round((top-ub-0.1)/0.5)); for(let i=1;i<np;i++) o+=k.line(-rear,ub+0.1+i*(top-ub-0.1)/np,-rear+1.4,ub+0.1+i*(top-ub-0.1)/np,`stroke="#6b7280"`);
  // кабина крановщика
  o+=k.poly([[1.5,ub+1.9],[1.5,ub+3.7],[2.8,ub+3.7],[3.25,ub+2.9],[3.25,ub+1.9]],`fill="${ART.yel}" stroke="#1f2937" stroke-width="1.2"`);
  o+=k.poly([[1.65,ub+2.1],[1.65,ub+3.55],[2.72,ub+3.55],[3.1,ub+2.9],[3.1,ub+2.1]],`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
  // мачта и ванты
  // деррик (LR 1300-2): деррик-стрела к оголовку над подвесным противовесом; радиус противовеса — из техлиста, длина деррик-стрелы — условно
  const dr=c.derrick, dR=dr?(dr.r[0]+dr.r[1])/2:0, dLen=28;
  const mastTop = stub ? [-1.9,ub+6.2] : dr ? [-dR, ub+1.6+Math.sqrt(dLen*dLen-(dR-1)*(dR-1))] : [-3.6,h+15];
  o+=artLattice(k,[-1.0,ub+1.6],mastTop,dr&&!stub?2.2:1.4,dr&&!stub?1.0:0.7,ART.yelD);
  if(stub){}
  else if(dr){
    const tw=4.2, th=2.2;                                                   // поддон подвесного противовеса
    o+=k.rect(-dR-tw/2,0.35,-dR+tw/2,0.35+th,`fill="#374151" stroke="#1f2937"`); for(let i=1;i<4;i++) o+=k.line(-dR-tw/2,0.35+i*th/4,-dR+tw/2,0.35+i*th/4,`stroke="#6b7280"`);
    o+=k.line(mastTop[0]-0.4,mastTop[1],-dR-1.2,0.35+th,`stroke="#1f2937" stroke-width="1.2"`)+k.line(mastTop[0]+0.4,mastTop[1],-dR+1.2,0.35+th,`stroke="#1f2937" stroke-width="1.2"`);
    o+=`<text x="${k.X(-dR-tw/2).toFixed(1)}" y="${(k.Y(0.35+th)-6).toFixed(1)}" font-size="10" fill="#374151">противовес до ${dr.cw} т, R ${fmt(dr.r[0],1)}–${fmt(dr.r[1],1)} м</text>`;
  }
  else if(slcw>0){
    const xs=-slr, hh=Math.min(4,0.9+slcw/70);
    o+=k.rect(xs-2.2,0.1,xs+2.2,0.1+hh,`fill="#374151" stroke="#1f2937"`); for(let i=1;i<4;i++) o+=k.line(xs-2.2,0.1+i*hh/4,xs+2.2,0.1+i*hh/4,`stroke="#6b7280"`);
    o+=k.line(mastTop[0],mastTop[1],xs,0.1+hh,`stroke="#1f2937" stroke-width="1.2"`);
    o+=`<text x="${k.X(xs-2.2).toFixed(1)}" y="${(k.Y(0)+14).toFixed(1)}" font-size="10" fill="#374151">суперлифт ${slcw} т</text>`;
  } else o+=k.line(mastTop[0],mastTop[1],-rear+0.7,top,`stroke="#1f2937" stroke-width="1.2"`);
  return {o,mastTop};
}

// Шасси автокрана с кормы: сдвоенные колёса, рама, поперечные балки опор, гидроцилиндры, башмаки, фонари
function artTruckEnd(c,k){
  const Wc=c.dims[1]||2.55, ob=c.outriggers[1]/2, r=c.capacity>=70?0.62:0.55; let o="";
  [-1,1].forEach(sg=>{ const xj=sg*ob, xb=sg*(Wc/2-0.15);
    o+=k.rect(Math.min(xb,xj),1.02,Math.max(xb,xj),1.26,`fill="${ART.yel}" stroke="#1f2937" stroke-width=".8"`);
    o+=k.rect(xj-0.16,0.25,xj+0.16,1.3,`fill="#6b7280" stroke="#1f2937" stroke-width=".8"`)+k.rect(xj-0.08,0.15,xj+0.08,0.3,`fill="#d1d5db"`);
    o+=k.poly([[xj-0.45,0.02],[xj+0.45,0.02],[xj+0.3,0.15],[xj-0.3,0.15]],`fill="#1f2937"`);
    // сдвоенные шины
    [0.36,0.36+0.33].forEach(d=>{ const x=sg*(Wc/2-d); o+=k.rect(x-0.15,0.02,x+0.15,2*r,`fill="#111827" rx="4"`)+k.rect(x-0.1,r-0.22,x+0.1,r+0.22,`fill="#6b7280"`); });
    o+=k.rect(sg>0?Wc/2-0.9:-Wc/2,2*r+0.02,sg>0?Wc/2:-Wc/2+0.9,2*r+0.12,`fill="#1f2937"`);          // брызговик
    o+=k.rect(sg*(Wc/2-0.25)-0.12,1.12,sg*(Wc/2-0.25)+0.12,1.3,`fill="#ef4444"`);                   // фонарь
  });
  o+=k.rect(-0.55,0.95,0.55,1.5,`fill="#374151"`)+k.rect(-Wc/2+0.1,1.45,Wc/2-0.1,1.66,`fill="#d1d5db" stroke="#6b7280" stroke-width=".6"`);
  o+=k.rect(-0.4,0.5,0.4,0.95,`fill="#4b5563"`)+k.rect(-0.25,0.62,0.25,0.78,`fill="#f9fafb" stroke="#1f2937" stroke-width=".5"`); // мост, номер
  return o;
}
// Гусеничная тележка с торца: две гусеницы на колее, ходовая рама
function artCrawlerEnd(c,k){
  const t=c.tracks||{width:8,shoe:1.2,height:1.45}, W=t.width, sh=t.shoe, h=t.height; let o="";
  [-1,1].forEach(sg=>{ const xa=sg>0?W/2-sh:-W/2, xb=xa+sh;
    o+=k.rect(xa,0,xb,h,`fill="#1f2937" rx="3"`)+k.rect(xa+0.12,0.15,xb-0.12,h-0.15,`fill="#4b5563"`);
    for(let i=1;i<5;i++) o+=k.line(xa+i*sh/5,0,xa+i*sh/5,0.12,`stroke="#6b7280"`); });
  o+=k.rect(-W/2+sh,h*0.35,W/2-sh,h*0.8,`fill="#374151" stroke="#1f2937"`)+k.rect(-1.6,h*0.8,1.6,h+0.25,`fill="#374151" stroke="#1f2937"`);
  return o;
}
// ---------- Крупный чертёж крана с габаритами из базы: вид сбоку и с торца
function craneCloseupSVG(c){
  const W=1100,H=430, gnd=320, dimC="#475467";
  const isCr=c.type==="crawler", g=c.geo;
  const Lc = isCr ? ((c.upper&&c.upper.rear)||c.tracks.length/2)+c.tracks.length/2 : c.dims[0];
  const Wd = isCr ? c.tracks.width : Math.max(c.outriggers[1], c.dims[1]);
  const Hc = isCr ? Math.max((c.upper&&c.upper.top)||6, ((c.upper&&c.upper.base)||c.tracks.height+0.25)+7) : Math.max(c.dims[2]||4, g.pivotH+2.6);
  const sc=Math.min(600/(Lc+6), 330/(Wd+3), (gnd-30)/(Hc+3));
  const k1x0=40, side0 = isCr ? -((c.upper&&c.upper.rear)||c.tracks.length/2) : Math.min(chassisOf(c).chFront, c.geo.headX ?? -c.geo.pivotX - c.boom[0]);
  const k1=artCtx(x=>k1x0+(x-side0+1.5)*sc, y=>gnd-y*sc, sc);
  const ex0=700+ (330-(Wd)*sc)/2 + Wd/2*sc;
  const k2=artCtx(x=>ex0+x*sc, y=>gnd-y*sc, sc);
  const ar=`marker-start="url(#cz)" marker-end="url(#cz)"`;
  const hd=(k,a,b,y,t)=>`<line x1="${k.X(a)}" y1="${y}" x2="${k.X(b)}" y2="${y}" stroke="${dimC}" ${ar}/><text x="${(k.X(a)+k.X(b))/2}" y="${y-4}" text-anchor="middle" font-size="11" fill="${dimC}">${t}</text>`;
  const vd=(k,x,a,b,t)=>`<line x1="${x}" y1="${k.Y(a)}" x2="${x}" y2="${k.Y(b)}" stroke="${dimC}" ${ar}/><text x="${x+5}" y="${(k.Y(a)+k.Y(b))/2+4}" font-size="11" fill="${dimC}">${t}</text>`;
  let o=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Inter,Arial,sans-serif" font-size="11">
  <defs><marker id="cz" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 2 L10 5 L0 8 z" fill="${dimC}"/></marker></defs>
  <clipPath id="czc"><rect x="2" y="60" width="${W-4}" height="${H-62}"/></clipPath>
  <rect x="1" y="1" width="${W-2}" height="${H-2}" fill="#fff" stroke="#d5d9e0"/>
  <text x="16" y="22" font-weight="600" font-size="13">${esc(c.maker)} ${esc(c.model)} — габариты</text>
  <text x="${W-16}" y="22" text-anchor="end" font-size="10.5" fill="#b45309">размеры — из базы (паспорт/чертёж); форма деталей — условная</text>
  <line x1="20" y1="${gnd}" x2="660" y2="${gnd}" stroke="#1f2937" stroke-width="1.5"/><line x1="690" y1="${gnd}" x2="${W-20}" y2="${gnd}" stroke="#1f2937" stroke-width="1.5"/>
  <text x="20" y="44" fill="#667085">вид сбоку</text><text x="690" y="44" fill="#667085">${isCr?"вид с торца гусениц":"вид с кормы"}</text>`;
  const px=footX(c), pz=footZ(c);
  if(isCr){
    const r=artCrawlerBase(c,k1,0,0,true);
    const ang=72*Math.PI/180, Lb=6.5;                                  // фрагмент стрелы: её длина на этом чертеже не показывается
    o+=`<g clip-path="url(#czc)">`+r.o+artLattice(k1,[px,pz],[px+Lb*Math.cos(ang),pz+Lb*Math.sin(ang)],2.0,1.9,ART.yelD)+`</g>`;
    const ub=(c.upper&&c.upper.base)||c.tracks.height+0.25, top=(c.upper&&c.upper.top)||ub+3.4;
    o+=artCrawlerEnd(c,k2)+k2.rect(-1.8,ub,1.8,ub+1.9,`fill="${ART.yel}" stroke="#1f2937"`)+k2.rect(-2.2,ub+0.1,-0.6,top,`fill="#374151" stroke="#1f2937"`)
      +k2.rect(0.4,ub+1.9,1.7,ub+3.7,`fill="${ART.yel}" stroke="#1f2937"`)+k2.rect(0.55,ub+2.1,1.55,ub+3.55,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
    const t=c.tracks;
    o+=hd(k1,-t.length/2,t.length/2,gnd+20,`гусеницы ${fmt(t.length,3)} м`);
    if(c.upper&&c.upper.rear) o+=hd(k1,-c.upper.rear,0,gnd+48,`вынос противовеса ${fmt(c.upper.rear,3)} м`);
    if(c.upper&&c.upper.top) o+=vd(k1,k1.X(-c.upper.rear)-12,0,c.upper.top,`${fmt(c.upper.top,2)} м`);
    o+=`<line x1="${k1.X(px)}" y1="${k1.Y(0)}" x2="${k1.X(px)}" y2="${k1.Y(pz)}" stroke="#b45309" stroke-dasharray="3 2"/><circle cx="${k1.X(px)}" cy="${k1.Y(pz)}" r="3" fill="#b45309"/><text x="${k1.X(px)+6}" y="${k1.Y(pz)-6}" font-size="11" fill="#b45309">пята ${fmt(pz,2)} м</text>`;
    o+=hd(k2,-t.width/2,t.width/2,gnd+20,`по гусеницам ${fmt(t.width,3)} м`);
    o+=hd(k2,-t.width/2+t.shoe/2,t.width/2-t.shoe/2,gnd+48,`колея ${fmt(t.width-t.shoe,3)} м · башмак ${fmt(t.shoe*1000,0)} мм`);
    o+=vd(k2,k2.X(t.width/2)+10,0,t.height,`${fmt(t.height,3)} м`);
    if(c.tail) o+=`<text x="20" y="${H-10}" fill="${dimC}">хвостовой радиус поворотной части ${fmt(c.tail,3)} м · ось вращения — в центре гусениц</text>`;
  } else {
    const ptr=-px;                                                     // пята в транспорте — со стороны кормы
    o+=`<g clip-path="url(#czc)">`+artTruckSide(c,k1,true)+artTruckUpper(c,k1,px,-1,c.type==="allterrain");
    // стрела в транспортном положении — над кабиной, минимальная длина; оголовок — на габаритной длине
    o+=artTeleBoom(c,k1,[ptr,pz],[g.headX??ptr-c.boom[0],Math.max(pz,(c.dims[2]||3.8)-0.5)],c.capacity>=70?6:c.capacity>=50?5:c.capacity>=32?4:3,c.boom[0]);
    o+=`</g>`+artTruckEnd(c,k2)+artTruckUpperEnd(c,k2);
    const gC=chassisOf(c), xr=gC.overRear??gC.chRear, x0=xr-c.dims[0];
    o+=hd(k1,x0,xr,gnd+20,`длина ${fmt(c.dims[0],2)} м`);
    o+=hd(k1,gC.outr[0],gC.outr[1],gnd+48,`база опор вдоль ${fmt(c.outriggers[0],2)} м`);
    if(c.dims[2]) o+=vd(k1,k1.X(Math.max(xr,c.tail||0))+12,0,c.dims[2],`${fmt(c.dims[2],2)} м`);
    o+=hd(k2,-c.dims[1]/2,c.dims[1]/2,gnd+20,`ширина ${fmt(c.dims[1],2)} м`);
    o+=hd(k2,-c.outriggers[1]/2,c.outriggers[1]/2,gnd+48,`база опор поперёк ${fmt(c.outriggers[1],2)} м`);
    const gA=chassisOf(c), dd=gA.axles.slice(1).map((v,i)=>v-gA.axles[i]);
    const ab=`оси: ${gA.axles.length} шт., база ${dd.map(v=>fmt(v,2)).join(" + ")} м${gA.est?" (расстановка условная)":""}`;
    o+=`<text x="20" y="${H-10}" fill="${dimC}">${ab}${c.tail?` · хвостовой радиус ${fmt(c.tail,2)} м`:""} · стрела ${fmt(c.boom[0],1)}–${fmt(c.boom[1],1)} м</text>`;
  }
  return o+"</svg>";
}
// Поворотная часть автокрана с кормы
function artTruckUpperEnd(c,k){
  let o=k.rect(-1.0,1.66,1.0,1.9,`fill="#6b7280" stroke="#1f2937"`);
  o+=k.rect(-1.25,1.9,1.25,3.05,`fill="#374151" stroke="#1f2937"`); for(let i=1;i<4;i++) o+=k.line(-1.25,1.9+i*0.29,1.25,1.9+i*0.29,`stroke="#6b7280"`);
  o+=k.rect(0.3,2.6,1.25,4.0,`fill="${ART.yel}" stroke="#1f2937"`)+k.rect(0.42,2.85,1.13,3.85,`fill="${ART.glass}" stroke="#1f2937" stroke-width=".8"`);
  return o;
}

// ---------- Визуализация крана без размеров и графиков (справочник)
function craneViewSVG(c,pose){
  const W=1100,H=620, isCr=c.type==="crawler", g=c.geo, px=footX(c), pz=footZ(c);
  const work = isCr || pose!=="transport";
  // геометрия стрелы в рабочем положении
  const L = c.boom[0], ang=(isCr?72:55)*Math.PI/180;                    // стрела минимальной длины (реальный размер)
  const tip = work ? [px+L*Math.cos(ang), pz+L*Math.sin(ang)] : [g.headX??-px-c.boom[0], Math.max(pz,(c.dims[2]||3.8)-0.5)];   // верх уложенной стрелы — на паспортной высоте
  const gV = isCr ? null : chassisOf(c);
  const xs0 = isCr ? -Math.max((c.upper&&c.upper.rear)||(c.tracks?c.tracks.length/2:6), c.derrick?c.derrick.r[1]+1.5:0)-1 : Math.min(gV.chFront, tip[0], -(c.tail||0))-1;
  const xs1 = Math.max(isCr?(c.tracks?c.tracks.length/2:6):gV.chRear, tip[0])+1.5;
  const ys1 = Math.max(work?tip[1]+1.5:0, isCr?((c.upper&&c.upper.top)||6)+1:(c.dims[2]||4)+1, c.derrick?30:0);
  const sideW=780, sc=Math.min((sideW-60)/(xs1-xs0),(H-110)/ys1);
  const gnd=H-50;
  const k1=artCtx(x=>40+(x-xs0)*sc, y=>gnd-y*sc, sc);
  const ew = isCr ? (c.tracks?c.tracks.width:8) : Math.max(c.outriggers[1],c.dims[1]);
  const eh = isCr ? ((c.upper&&c.upper.top)||6) : Math.max(c.dims[2]||4,4.2);
  const sc2=Math.min(260/(ew+1), (H-130)/(eh+1), 60);
  const k2=artCtx(x=>sideW+150+x*sc2, y=>gnd-y*sc2, sc2);
  let o=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Inter,Arial,sans-serif">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef4fb"/><stop offset="1" stop-color="#fbfcfe"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <rect x="0" y="${gnd}" width="${W}" height="${H-gnd}" fill="#e7e2d6"/><line x1="0" y1="${gnd}" x2="${W}" y2="${gnd}" stroke="#a8a29e" stroke-width="2"/>
  <text x="24" y="34" font-size="18" font-weight="700" fill="#1f2937">${esc(c.maker)} ${esc(c.model)}</text>
  <text x="24" y="56" font-size="13" fill="#6b7280">${CTYPE[c.type]} · ${c.capacity} т · ${work?"рабочее положение":"транспортное положение"}</text>
  <text x="${sideW+150}" y="${gnd+30}" text-anchor="middle" font-size="12" fill="#6b7280">${isCr?"с торца гусениц":"с кормы"}</text>
  <text x="${40+(0-xs0)*sc}" y="${gnd+30}" text-anchor="middle" font-size="12" fill="#6b7280">вид сбоку</text>`;
  if(isCr){
    const r=artCrawlerBase(c,k1,0,0); o+=r.o;
    o+=artLattice(k1,[px,pz],tip,2.2,0.9,ART.yelD)+k1.line(r.mastTop[0],r.mastTop[1],tip[0],tip[1],`stroke="#1f2937" stroke-width="1.2"`);
    o+=k1.circ(tip[0],tip[1],0.5,`fill="#9ca3af" stroke="#1f2937"`)+artHook(k1,tip[0],tip[1]-0.3,Math.max(2.5,tip[1]*0.35));
    o+=artCrawlerEnd(c,k2)+k2.rect(-1.6,(c.tracks?c.tracks.height:1.45)+0.25,1.6,((c.upper&&c.upper.top)||5),`fill="${ART.yel}" stroke="#1f2937"`)
      +k2.rect(-1.6,((c.upper&&c.upper.top)||5)-2.2,-0.4,((c.upper&&c.upper.top)||5),`fill="#374151" stroke="#1f2937"`);
  } else {
    o+=artTruckSide(c,k1,!work)+artTruckUpper(c,k1,px,work?1:-1,!work&&c.type==="allterrain");
    const nSec=c.capacity>=70?6:c.capacity>=50?5:c.capacity>=32?4:3;
    if(work) o+=artCylinder(k1,[px+1.3,2.05],[px+(tip[0]-px)*0.3,pz+(tip[1]-pz)*0.3]);
    o+=artTeleBoom(c,k1,work?[px,pz]:[-px,pz],tip,nSec,c.boom[0]);
    if(work) o+=artHook(k1,tip[0]+0.3,tip[1]-0.3,Math.max(1.5,tip[1]*0.45));
    o+=artTruckEnd(c,k2)+artTruckUpperEnd(c,k2);
  }
  return o+"</svg>";
}

// ---------- Векторный чертёж: кран + дуги ГВХ + рабочая точка
function craneSVG(c, opts={}){
  const W=1100,H=700, pad={l:60,r:30,t:40,b:70};
  const all=boomsOf(c);
  const grp = opts.boom ? groupOf(c,opts.boom) : (opts.group || groupOf(c,all[0]));
  const booms = all.filter(k=>groupOf(c,k)===grp);
  const maxR=Math.max(...booms.map(L=>ptsOf(c,L).at(-1)[0]), opts.R||0)+2;
  const maxH=Math.max(...booms.map(L=>hookH(c,L,ptsOf(c,L)[0][0])||0), opts.Hreq||0)+4;
  const xmin = c.type==="crawler" ? -Math.max(9, (c.variant&&c.variant.slcw>0? c.variant.slr+3.5 : 0), c.derrick?c.derrick.r[1]+2:0) : Math.min(chassisOf(c).chFront, -(c.tail||0))-1;
  const sc=Math.min((W-pad.l-pad.r)/(maxR-xmin),(H-pad.t-pad.b)/maxH);
  const X=x=>pad.l+(x-xmin)*sc, Y=y=>H-pad.b-y*sc;
  let o=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial, sans-serif" font-size="11">
  <rect x="1" y="1" width="${W-2}" height="${H-2}" fill="#fff" stroke="#1d2430"/>`;
  // сетка
  const step = maxR>40?5:2;
  for(let x=0;x<=maxR;x+=step) o+=`<line x1="${X(x)}" y1="${Y(0)}" x2="${X(x)}" y2="${Y(maxH)}" stroke="#eaecf0"/><text x="${X(x)}" y="${Y(0)+16}" text-anchor="middle" fill="#667085">${x}</text>`;
  for(let y=0;y<=maxH;y+=step) o+=`<line x1="${X(xmin)}" y1="${Y(y)}" x2="${X(maxR)}" y2="${Y(y)}" stroke="#eaecf0"/><text x="${pad.l-6}" y="${Y(y)+4}" text-anchor="end" fill="#667085">${y}</text>`;
  o+=`<text x="${X(maxR)}" y="${H-12}" text-anchor="end" fill="#475467">Вылет, м</text><text x="14" y="${pad.t-12}" fill="#475467">Высота крюка, м</text>`;
  o+=`<line x1="${X(xmin)}" y1="${Y(0)}" x2="${X(maxR)}" y2="${Y(0)}" stroke="#1d2430" stroke-width="1.5"/>`;
  // кран: детальная векторная графика по габаритам из базы
  const k=artCtx(X,Y,sc), side=opts.orient==="side", gg=c.geo;
  let mastTop=null, body="";
  if(c.type==="crawler"){
    const v=c.variant||{slcw:0,slr:0}; const r=artCrawlerBase(c,k,v.slcw,v.slr); mastTop=r.mastTop;
    body+= (side && c.tracks) ? r.o.replace(/^[\s\S]*?<!--upper-->/,"")+artCrawlerEnd(c,k) : r.o;
    body+= c.tracks ? `<text x="${X(xmin)+4}" y="${Y(0)+60}" fill="#475467">гусеницы ${fmt(c.tracks.length,2)} × ${fmt(c.tracks.width,2)} м, хвостовой радиус ${fmt(c.tail,2)} м</text>` : `<text x="${X(xmin)+4}" y="${Y(0)+60}" fill="#b45309">гусеничный кран — габариты условные (нет в данных)</text>`;
  } else {
    body+= side ? artTruckEnd(c,k) : artTruckSide(c,k);
    body+= artTruckUpper(c,k,footX(c));
    if(!side){ const gS=chassisOf(c), x0=gS.chFront, Lc=gS.chRear-gS.chFront, yy=Y(0)+20;
      body+=`<line x1="${X(x0)}" y1="${yy}" x2="${X(x0+Lc)}" y2="${yy}" stroke="#475467" marker-start="url(#a3)" marker-end="url(#a3)"/><text x="${X(x0+Lc/2)}" y="${yy+12}" text-anchor="middle" font-size="10" fill="#475467">шасси ${fmt(Lc,2)} м${gS.est?" (оценка)":""}</text>`;
      if(c.dims[2]) body+=`<line x1="${X(x0+Lc)+10}" y1="${Y(0)}" x2="${X(x0+Lc)+10}" y2="${Y(c.dims[2])}" stroke="#475467" marker-start="url(#a3)" marker-end="url(#a3)"/><text x="${X(x0+Lc)+14}" y="${Y(c.dims[2])+10}" font-size="10" fill="#475467">H ${fmt(c.dims[2],2)} м</text>`;
    }
    body+=`<text x="${X(xmin)+4}" y="${Y(0)+60}" text-anchor="start" fill="#475467">опорный контур ${fmt(c.outriggers[0],2)} × ${fmt(c.outriggers[1],2)} м${side?" · вид с кормы":" · вид сбоку"}</text>`;
  }
  // стрела в транспортном/рабочем положении рисуется ниже; без рабочей точки — стрела под 60° на средней длине
  o+=body;
  // дуги ГВХ
  booms.forEach(L=>{
    const pts=ptsOf(c,L), sel=(L===opts.boom);
    const r0=pts[0][0], r1=pts.at(-1)[0];
    let d="";
    for(let i=0;i<=40;i++){ const r=r0+(r1-r0)*i/40, h=hookH(c,L,r); if(h==null) continue; d+=(d?"L":"M")+X(r).toFixed(1)+" "+Y(h).toFixed(1); }
    o+=`<path d="${d}" fill="none" stroke="${sel?"#1f5fbf":"#98a2b3"}" stroke-width="${sel?2.6:1.2}"/>`;
    let lastLbl=null;
    pts.forEach(([r,q])=>{ const h=hookH(c,L,r); if(h==null) return;
      o+=`<circle cx="${X(r)}" cy="${Y(h)}" r="${sel?3.2:2.2}" fill="${sel?"#1f5fbf":"#475467"}"/>`;
      const far = !lastLbl || Math.hypot(X(r)-lastLbl[0],Y(h)-lastLbl[1]) > (sel?26:20);   // подписи не налезают друг на друга
      if((sel||opts.labelAll) && far) lastLbl=[X(r),Y(h)];
      if((sel||opts.labelAll) && far) o+=`<text x="${X(r)+4}" y="${Y(h)-4}" font-size="${sel?11:9}" fill="${sel?"#1f5fbf":"#667085"}">${fmt(q,q<10?2:1).replace(/,?0+$/,"")}</text>`;
    });
    const hl=hookH(c,L,r0);
    o+=`<text x="${X(r0)-4}" y="${Y(hl)-6}" text-anchor="end" font-size="10.5" font-weight="${sel?"bold":"normal"}" fill="${sel?"#1f5fbf":"#475467"}">${confOf(c,L).jib?confOf(c,L).jib+" м":fmt(confOf(c,L).boom,1)+" м"}</text>`;
  });
  // рабочая конфигурация
  if(opts.boom){
    const L=opts.boom, R=opts.R, hk=hookH(c,L,R), g=c.geo, f=confOf(c,L);
    const px=footX(c), py=footZ(c), hx=R, hy=hk+1.5;
    if(c.type==="crawler"){
      const foot=[px,py], tip=f.jib?[boomTip(c,L).x,boomTip(c,L).z+1.5]:[hx,hy];
      o+=artLattice(k,foot,tip,2.2,0.9,ART.yelD);
      if(f.jib){ o+=artLattice(k,tip,[hx,hy],1.4,0.6,ART.yelD);
        const strut=[tip[0]-2.5,tip[1]+6]; o+=artLattice(k,tip,strut,0.8,0.4,ART.yelD);
        o+=k.line(strut[0],strut[1],hx,hy,`stroke="${ART.ink}" stroke-width="1"`)+k.line(strut[0],strut[1],foot[0]+0.4*(tip[0]-foot[0]),foot[1]+0.4*(tip[1]-foot[1]),`stroke="${ART.ink}" stroke-width="1"`); }
      if(mastTop) o+=k.line(mastTop[0],mastTop[1],tip[0],tip[1],`stroke="${ART.ink}" stroke-width="1.2"`);
      o+=k.circ(hx,hy,0.5,`fill="${ART.steelL}" stroke="${ART.ink}"`);
    } else {
      const nSec = c.capacity>=70?6:c.capacity>=50?5:c.capacity>=32?4:3;
      o+=artCylinder(k,[px+1.3,2.05],[px+(hx-px)*0.3,py+(hy-py)*0.3]);
      o+=artTeleBoom(c,k,[px,py],[hx,hy],nSec,c.boom[0]);
    }
    o+=artHook(k,R,hy-0.3,hk);

    // груз
    if(opts.load){
      const lw=opts.load.L, lh=opts.load.H, by=opts.elev;
      o+=`<rect x="${X(R-lw/2)}" y="${Y(by+lh)}" width="${lw*sc}" height="${lh*sc}" fill="url(#none)" fill-opacity="0" stroke="#1d2430" stroke-width="1.5"/>`;
      o+=`<rect x="${X(R-lw/2)}" y="${Y(by+lh)}" width="${lw*sc}" height="${lh*sc}" fill="#fde7c5" opacity=".7"/>`;
      o+=`<line x1="${X(R)}" y1="${Y(hk)}" x2="${X(R-lw/2+opts.load.a1)}" y2="${Y(by+opts.load.za)}" stroke="#b42318"/><line x1="${X(R)}" y1="${Y(hk)}" x2="${X(R+lw/2-opts.load.a2)}" y2="${Y(by+opts.load.za)}" stroke="#b42318"/>`;
      if(by>0) o+=`<line x1="${X(R-lw/2-1)}" y1="${Y(by)}" x2="${X(R+lw/2+1)}" y2="${Y(by)}" stroke="#475467" stroke-dasharray="6 3"/>`;
    }
    // размеры
    o+=`<line x1="${X(0)}" y1="${Y(0)+42}" x2="${X(R)}" y2="${Y(0)+42}" stroke="#1f5fbf" marker-start="url(#a2)" marker-end="url(#a2)"/>
      <text x="${X(R/2)}" y="${Y(0)+38}" text-anchor="middle" fill="#1f5fbf" font-weight="bold">R = ${fmt(R,1)} м</text>`;
    if(opts.Hreq) o+=`<line x1="${X(xmin)}" y1="${Y(opts.Hreq)}" x2="${X(maxR)}" y2="${Y(opts.Hreq)}" stroke="#067647" stroke-dasharray="8 4"/><text x="${X(maxR)-4}" y="${Y(opts.Hreq)-5}" text-anchor="end" fill="#067647">требуемая высота крюка ${fmt(opts.Hreq,1)} м</text>`;
    o+=`<text x="${X(R)+10}" y="${Y(hk)+4}" fill="#b42318" font-weight="bold">${fmt(opts.cap,2)} т · Hкр ${fmt(hk,1)} м · ${fmt(boomAngle(c,L,R),0)}°</text>`;
  }
  o+=`<defs><marker id="a3" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 2 L10 5 L0 8 z" fill="#475467"/></marker></defs>`;
  o+=`<defs><marker id="a2" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 2 L10 5 L0 8 z" fill="#1f5fbf"/></marker></defs>`;
  o+=`<text x="${W-14}" y="22" text-anchor="end" font-size="14" font-weight="bold">${esc(c.maker)} ${esc(c.model)} — ${c.capacity} т${c.variant?" · "+esc(c.variant.label):""}</text>
    <text x="${W-14}" y="38" text-anchor="end" fill="#667085">${grp!=="all"?`Стрела ${confOf(c,booms[0]).boom} м, угол ${confOf(c,booms[0]).angle}°; дуги — длины гуська`:"ГВХ: "+esc(c.chart.zone).slice(0,90)}</text>
    <text x="${W-14}" y="52" text-anchor="end" fill="#b54708" font-size="10">Чертёж построен по данным; высоты крюка — расчёт (${c.geo.err||"±"+(c.type==="crawler"?"2":"0,5")} м)</text>`;
  return o+"</svg>";
}

function chartTable(c,grp){
  const all=boomsOf(c); grp = grp || groupOf(c,all[0]);
  const booms=all.filter(k=>groupOf(c,k)===grp);
  const rs=[...new Set(booms.flatMap(L=>ptsOf(c,L).map(p=>p[0])))].sort((a,b)=>a-b);
  let t=`<div class="tblwrap"><table><tr><th>Вылет, м \\ ${grp!=="all"?"гусёк":"стрела"}, м</th>${booms.map(L=>`<th>${confOf(c,L).jib?confOf(c,L).jib:fmt(confOf(c,L).boom,1)}</th>`).join("")}</tr>`;
  rs.forEach(r=>{ t+=`<tr><th>${fmt(r,1)}</th>${booms.map(L=>{const p=ptsOf(c,L).find(p=>Math.abs(p[0]-r)<1e-9); return `<td class="num">${p?fmt(p[1],p[1]<10?2:1):""}</td>`;}).join("")}</tr>`; });
  return t+"</table></div>";
}

// ---------- Масштабирование чертежей: кнопки, Ctrl+колесо, двойной щелчок, перетаскивание
function attachZoom(host){
  const svg=host&&host.querySelector("svg"); if(!svg) return;
  host.classList.add("zoomwrap");
  const vb0=svg.viewBox.baseVal, W=vb0.width, H=vb0.height; let z=1, cx=W/2, cy=H/2;
  const bar=document.createElement("div"); bar.className="zoombar";
  bar.innerHTML='<span></span><button type="button" title="Приблизить">+</button><button type="button" title="Отдалить">−</button><button type="button" class="rs" title="Показать целиком">1:1</button>';
  host.appendChild(bar);
  const lbl=bar.querySelector("span");
  const apply=()=>{ const w=W/z, h=H/z; cx=Math.min(Math.max(cx,w/2),W-w/2); cy=Math.min(Math.max(cy,h/2),H-h/2);
    svg.setAttribute("viewBox",`${cx-w/2} ${cy-h/2} ${w} ${h}`); lbl.textContent=z>1.001?Math.round(z*100)+"%":""; host.classList.toggle("zoomed",z>1.001); };
  const toSvg=(e)=>{ const r=svg.getBoundingClientRect(), w=W/z, h=H/z; return [cx-w/2+(e.clientX-r.left)/r.width*w, cy-h/2+(e.clientY-r.top)/r.height*h]; };
  const zoomAt=(f,pt)=>{ const nz=Math.min(8,Math.max(1,z*f)); if(pt){ cx=pt[0]+(cx-pt[0])*z/nz; cy=pt[1]+(cy-pt[1])*z/nz; } z=nz; apply(); };
  const [bIn,bOut,bRs]=bar.querySelectorAll("button");
  bIn.onclick=()=>zoomAt(1.4); bOut.onclick=()=>zoomAt(1/1.4); bRs.onclick=()=>{ z=1; cx=W/2; cy=H/2; apply(); };
  svg.addEventListener("wheel",e=>{ if(!e.ctrlKey&&!e.metaKey) return; e.preventDefault(); zoomAt(e.deltaY<0?1.2:1/1.2,toSvg(e)); },{passive:false});
  svg.addEventListener("dblclick",e=>{ e.preventDefault(); zoomAt(1.8,toSvg(e)); });
  let drag=null;
  svg.addEventListener("pointerdown",e=>{ if(z<=1.001) return; drag={x:e.clientX,y:e.clientY,cx,cy}; svg.setPointerCapture(e.pointerId); svg.style.cursor="grabbing"; });
  svg.addEventListener("pointermove",e=>{ if(!drag) return; const r=svg.getBoundingClientRect(); cx=drag.cx-(e.clientX-drag.x)/r.width*W/z; cy=drag.cy-(e.clientY-drag.y)/r.height*H/z; apply(); });
  const end=()=>{ drag=null; svg.style.cursor=""; }; svg.addEventListener("pointerup",end); svg.addEventListener("pointercancel",end);
  apply();
}
