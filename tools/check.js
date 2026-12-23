// Проверка файла с кранами: node tools/check.js data/cranes-web.js
// check.printedRise = ["стрела@вылет", ...] — рост с вылетом, который действительно напечатан в документе (перечитан дважды)
// Необязательные поля крана для сверки: check.heights = [[стрела, вылет, высота крюка по документу], ...]
const fs=require("fs"),path=require("path");const f=process.argv[2];
global.window={CRANES:[]};require(path.resolve(f));
const src=fs.readFileSync(path.join(__dirname,"../js/crane-core.js"),"utf8");
const A=new Function("window",src+";return{hookH,boomsOf,ptsOf,viewsOf,craneSVG,craneCloseupSVG,craneViewSVG}")(window);
let err=0;const E=(c,...a)=>{err++;console.log("  ОШИБКА",c.id,...a)};
const seen=new Set();
for(const c of window.CRANES){
  for(const k of ["id","maker","model","type","capacity","chassis","dims","boom","maxHook","maxRadius","src","accuracy","geo","chart","outriggers"]) if(c[k]==null) E(c,"нет поля",k);
  if(seen.has(c.id)) E(c,"повтор id"); seen.add(c.id);
  if(!["truck","allterrain","crawler"].includes(c.type)) E(c,"тип",c.type);
  if(c.type==="crawler"&&!c.tracks) E(c,"нет tracks");
  let n=0,mq=0,mm=0,mr=0;
  for(const v of A.viewsOf(c)) for(const k of A.boomsOf(v)){ const p=A.ptsOf(v,k); if(!p.length) E(c,"пустая колонка",k);
    p.forEach(([r,q],i)=>{ n++; if(!(r>0&&q>0)||q>c.capacity*1.001) E(c,"значение",k,r,q); mq=Math.max(mq,q);mm=Math.max(mm,r*q);mr=Math.max(mr,r);
      if(i&&r<=p[i-1][0]) E(c,"порядок вылетов",k,r); if(i&&q>p[i-1][1]*1.03&&!((c.check&&c.check.printedRise)||[]).includes(k+"@"+r)) E(c,"рост грузоподъёмности с вылетом",k,p[i-1],[r,q]);
      const h=A.hookH(v,k,r); if(h==null||Number.isNaN(h)) E(c,"нет высоты крюка",k,r); }); }
  if(c.moment&&Math.abs(mm/c.moment-1)>.08) console.log("  ПРОВЕРИТЬ",c.id,"момент по таблице",mm.toFixed(0),"паспорт",c.moment,"т·м");
  if(c.maxRadius[0]&&Math.abs(c.maxRadius[0]-mr)>1) console.log("  ПРОВЕРИТЬ",c.id,"вылет по таблице",mr,"указан",c.maxRadius[0]);
  if(c.check&&c.check.heights){ const d=c.check.heights.map(([b,r,h])=>{ const k=A.boomsOf(c).find(k=>Math.abs(parseFloat(k)-b)<.06); if(!k){E(c,"heights: нет стрелы",b);return 0;} return A.hookH(c,k,r)-h; });
    const hi=Math.max(...d); console.log("  высота крюка, отклонение от документа:",Math.min(...d).toFixed(2),"…",hi.toFixed(2)); if(hi>.55) E(c,"высота завышена более чем на 0,5 м"); } else if(process.argv[3]!=="--quiet") console.log("  нет check.heights:",c.id);
  try{ for(const s of [A.craneSVG(c,{labelAll:true}),A.craneCloseupSVG(c),A.craneViewSVG(c,"work"),A.craneViewSVG(c,"transport")]) if(/NaN|undefined/.test(s)) E(c,"NaN на чертеже"); }catch(e){E(c,"чертёж:",e.message)}
  console.log(c.id,"·",n,"точек · макс.",mq,"т ·",mm.toFixed(0),"т·м · вылет",mr);
}
console.log(err?`Ошибок: ${err}`:"Ошибок нет"); process.exit(err?1:0);
