// Сборка data/cranes-db.js из data/cranes/*.json: node tools/build.js [--check]
// Таблицы сжаты: сетка вылетов одна на кран, колонка = [номер первого вылета, значения подряд]; распаковка — в конце выходного файла.
"use strict";
const fs = require("fs");
const L = require("./lib/convert");

function pack(R) {
  const bad = m => { throw new Error(`${R.id}: ${m}`); };
  let c; try { c = L.metaOf(R); } catch (e) { bad("запись не по схеме — " + e.message); }
  const grid = [...new Set(R.loadTables.flatMap(t => t.columns.flatMap(k => k.points.map(p => p[0]))))].sort((a, b) => a - b), at = new Map(grid.map((r, i) => [r, i]));
  const cols = [], ix = new Map();
  const tables = R.loadTables.map(t => {
    const name = t.id || t.zone, line = [], o = { zone: t.zone, cond: t.conditions, k: [], q: line };
    if (t.id != null) { o.id = t.id; o.label = t.label; if (t.superlift) { o.slcw = t.superlift.counterweight; o.slr = t.superlift.radius; } }
    const seen = new Set();
    t.columns.forEach(({ points, key, ...cf }) => {
      const k = L.colKey({ ...cf, key }); if (seen.has(k)) bad(`${name}: колонка ${k} повторяется`); seen.add(k);
      if (!points.length) bad(`${name}: колонка ${k} пустая`);
      const id = JSON.stringify([k, cf]);
      if (!ix.has(id)) { ix.set(id, cols.length); cols.push(cf.jib != null || key != null ? [k, cf] : k); }
      const s = at.get(points[0][0]), row = [s]; let i = s;
      points.forEach(([r, q], n) => { const j = at.get(r); if (n && j < i) bad(`${name}: колонка ${k}: вылеты не по возрастанию у ${r} м`); while (i < j) { row.push(null); i++; } row.push(q); i++; });
      o.k.push(ix.get(id)); line.push(row);
    });
    // номера колонок подряд от нуля можно не писать
    if (o.k.every((v, i) => v === i)) delete o.k;
    return o;
  });
  c._ = { r: grid, c: cols, t: tables }; if (R.extra) c._.x = R.extra;
  return c;
}
const DECODER = `const chart=(g,t)=>{const ch={zone:t.zone,cond:t.cond,order:[],booms:{}};
  t.q.forEach((a,i)=>{const c=g.c[t.k?t.k[i]:i],k=typeof c==="string"?c:c[0],p=[];for(let j=1;j<a.length;j++)if(a[j]!==null)p.push([g.r[a[0]+j-1],a[j]]);
    ch.order.push(k);ch.booms[k]=p;if(typeof c!=="string")(ch.configs=ch.configs||{})[k]=c[1];});return ch;};
D.forEach(c=>{const g=c._;delete c._;const T=g.t.map(t=>chart(g,t));c.chart=T[0];
  if(g.t[0].id!=null)c.variants=g.t.map((t,i)=>{const v={id:t.id,label:t.label};if("slcw" in t){v.slcw=t.slcw;v.slr=t.slr;}v.chart=T[i];return v;});
  (g.x||[]).forEach(e=>{let o=c;e.path.slice(0,-1).forEach((k,i)=>{o=o[k]=o[k]||(/^\\d+$/.test(e.path[i+1])?[]:{});});o[e.path[e.path.length-1]]=e.value;});});
window.CRANES=(window.CRANES||[]).concat(D);`;
function build(records) {
  const D = records.map(pack);
  return `// База кранов. Собрано tools/build.js из data/cranes/*.json — не редактировать вручную.\n(function(){\nconst D=[\n${D.map(c => JSON.stringify(c)).join(",\n")}\n];\n${DECODER}\n})();\n`;
}
module.exports = { build };
if (require.main === module) {
  try {
    const recs = L.loadRecords(); if (!recs.length) throw new Error("в data/cranes нет записей");
    const out = build(recs), w = L.evalLegacy(out, "cranes-db.js");
    recs.forEach((R, i) => { const d = L.diff(L.toRuntime(R), w[i]); if (d.length) throw new Error(`${R.id}: распаковка не совпала — ${d.slice(0, 3).join("; ")}`); });
    if (process.argv.includes("--check")) { const same = fs.existsSync(L.DB) && fs.readFileSync(L.DB, "utf8") === out; console.log(same ? "data/cranes-db.js соответствует записям" : "data/cranes-db.js УСТАРЕЛ: node tools/build.js"); process.exit(same ? 0 : 1); }
    fs.writeFileSync(L.DB, out);
    console.log(`data/cranes-db.js: кранов ${recs.length}, ${(Buffer.byteLength(out) / 1024).toFixed(0)} КБ`);
  } catch (e) { console.log("ОШИБКА СБОРКИ:", e.message); process.exit(1); }
}
