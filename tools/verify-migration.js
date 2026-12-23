// Доказательство переноса без потерь: старые файлы window.CRANES против data/cranes-db.js.
// node tools/verify-migration.js [старые файлы …]   — по умолчанию четыре исходных файла
// node tools/verify-migration.js --git=<коммит>     — те же файлы из истории git, если с диска они уже удалены
"use strict";
const path = require("path"), { execFileSync } = require("child_process");
const L = require("./lib/convert"), A = require("./lib/core");
const args = process.argv.slice(2), rev = (args.find(a => a.startsWith("--git=")) || "").slice(6), files = args.filter(a => !a.startsWith("--"));
const list = files.length ? files.map(f => path.resolve(f)) : L.LEGACY;
const old = list.flatMap(f => rev ? L.evalLegacy(execFileSync("git", ["-C", L.ROOT, "show", rev + ":" + path.relative(L.ROOT, f)], { encoding: "utf8", maxBuffer: 1 << 28 }), f) : L.loadLegacy(f));
const now = L.loadLegacy(L.DB), pick = (c, ks) => Object.fromEntries(ks.filter(k => k in c).map(k => [k, c[k]]));
const TAB = ["chart", "variants"], GEO = ["geo", "chassisGeom", "axleBase", "tracks", "upper", "derrick", "check"];
const sum = { table: 0, param: 0, geom: 0, text: 0, hook: 0, svg: 0 }; let bad = 0;
const fail = (id, a) => { bad += a.length; a.slice(0, 5).forEach(s => console.log("  РАЗЛИЧИЕ", id, s)); if (a.length > 5) console.log(`  … ещё ${a.length - 5}`); };

for (const a of old) {
  const same = now.filter(c => c.id === a.id); if (same.length !== 1) { fail(a.id, [`в новой базе записей: ${same.length}`]); continue; }
  const b = same[0], rest = Object.keys({ ...a, ...b }).filter(k => !TAB.includes(k) && !GEO.includes(k) && k !== "prov" && k !== "sources"), st = [{}, {}, {}];
  fail(a.id, [...L.diff(pick(a, TAB), pick(b, TAB), st[0]), ...L.diff(pick(a, rest), pick(b, rest), st[1]), ...L.diff(pick(a, GEO), pick(b, GEO), st[2])]);
  sum.table += st[0].numbers; sum.param += st[1].numbers; sum.geom += st[2].numbers; sum.text += st[0].texts + st[1].texts + st[2].texts;
  // высота крюка на каждой точке и четыре чертежа каждого варианта
  const va = A.viewsOf(a), vb = A.viewsOf(b), d = []; let hook = 0;
  if (va.length !== vb.length) d.push(`вариантов ${va.length} ≠ ${vb.length}`);
  else va.forEach((v, i) => { const w = vb[i], K = A.boomsOf(v); if (K.join() !== A.boomsOf(w).join()) { d.push("порядок стрел"); return; }
    for (const k of K) { const q = A.ptsOf(w, k); A.ptsOf(v, k).forEach(([r, t], j) => { hook++; if (!q[j] || q[j][0] !== r || q[j][1] !== t) d.push(`точка ${k} @ ${r}`); if (!Object.is(A.hookH(v, k, r), A.hookH(w, k, r))) d.push(`hookH ${k} @ ${r}`); }); }
    for (const f of [x => A.craneSVG(x, {}), x => A.craneCloseupSVG(x), x => A.craneViewSVG(x, "work"), x => A.craneViewSVG(x, "transport")]) { sum.svg++; if (f(v) !== f(w)) d.push("чертёж отличается"); } });
  fail(a.id, d); sum.hook += hook;
  console.log(`${a.id}: таблица ${st[0].numbers} чисел, параметры ${st[1].numbers}, геометрия ${st[2].numbers}, высота крюка ${hook} точек`);
}
const extra = now.filter(c => !old.some(a => a.id === c.id)).map(c => c.id); if (extra.length) console.log("Новые краны, которых не было в старых файлах:", extra.join(", "));
const o1 = old.map(c => c.id).join(), o2 = now.filter(c => old.some(a => a.id === c.id)).map(c => c.id).join(); if (o1 !== o2) fail("порядок кранов", ["отличается"]);
console.log(`Кранов ${old.length}. Сверено: чисел таблиц ${sum.table}, параметров ${sum.param}, геометрии ${sum.geom}, текстов ${sum.text}, высот крюка ${sum.hook}, чертежей ${sum.svg}. Различий: ${bad}.`);
process.exit(bad ? 1 : 0);
