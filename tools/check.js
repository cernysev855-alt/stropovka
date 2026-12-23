// Проверка базы кранов.
// node tools/check.js                      — все записи data/cranes/*.json и свежесть data/cranes-db.js
// node tools/check.js stc250 qy50ka        — только эти краны
// node tools/check.js data/cranes-web.js   — файл старой формы (window.CRANES), без записи на диск
// --all: показать каждую ошибку отдельно; --quiet: без таблицы полноты. Код выхода 1, если есть ошибки.
"use strict";
const fs = require("fs"), path = require("path");
const S = require("./lib/schema"), L = require("./lib/convert"), A = require("./lib/core"), { table } = require("./lib/completeness");
const args = process.argv.slice(2), all = args.includes("--all"), quiet = args.includes("--quiet"), names = args.filter(a => !a.startsWith("--"));

const issues = []; // {level, id, code, text}
const add = (level, id, code, text = "") => issues.push({ level, id, code, text });
const near = (a, b, t) => Math.abs(a - b) <= t + 1e-9;
const n2 = v => String(Math.round(v * 100) / 100).replace(".", ",");

function checkMark(E, name, x) {
  if (!S.ORIGINS.includes(x.origin)) E("происхождение", `${name}: «${x.origin}» — нет в списке`);
  if (x.tolerance != null && !(typeof x.tolerance === "number" && x.tolerance > 0)) E("происхождение", `${name}: tolerance — не положительное число`);
}
function checkValue(E, W, name, d, x) {
  const v = x.value; checkMark(E, name, x);
  if ((v == null) !== (x.origin === "нет данных") && !(d.string && v === "—")) E("происхождение", `${name}: значение ${JSON.stringify(v)} и отметка «${x.origin}» противоречат`);
  if (v == null) { if (d.required) E("нет обязательного поля", name); return; }
  if (d.string) { if (typeof v !== "string") E("тип", `${name}: нужна строка`); return; }
  if (d.array !== undefined ? !Array.isArray(v) : Array.isArray(v)) { E("тип", `${name}: ${d.array ? "нужен массив" : "нужно число"}`); return; }
  const a = [].concat(v);
  if (!a.length || !a.every(Number.isFinite)) { E("тип", `${name}: ${JSON.stringify(v)} — нужны числа`); return; }
  if (d.len && a.length !== d.len) E("тип", `${name}: нужно ${d.len} числа`);
  if (d.integer && !Number.isInteger(v)) E("тип", `${name}: нужно целое`);
  a.forEach(n => { if (n < d.min || n > d.max) E("вне допустимых пределов", `${name} = ${n} ${d.unit} (${d.min}…${d.max})`); if (String(n).length > 10) W("хвост двоичной дроби", `${name} = ${n}`); });
  if (d.ascending && a.some((n, i) => i && n <= a[i - 1])) E("порядок", `${name}: значения не по возрастанию`);
}
function placeholders(E, o, p) {
  if (typeof o === "string") { if (!o.trim()) E("пустая строка", p); else if (/@[A-ZА-Я]+@|\bTODO\b|\bFIXME\b|\{\{|\bundefined\b|\bNaN\b|\?\?\?/.test(o)) E("заглушка в тексте", `${p}: ${o.slice(0, 60)}`); }
  else if (o && typeof o === "object") { if (Array.isArray(o) && typeof o[0] === "number") return; for (const k in o) if (k !== "points") placeholders(E, o[k], p ? p + "." + k : k); }
}

function checkRecord(R) {
  const E = (code, t) => add("ОШИБКА", R.id, code, t), W = (code, t) => add("ПРОВЕРИТЬ", R.id, code, t);
  const top = ["schema", "id", "identification", "parameters", "loadTables", "geometry", "checks", "sources", "notes"];
  const miss = top.filter(k => R[k] == null); if (miss.length) { E("нет раздела", miss.join(", ")); return; }
  Object.keys(R).filter(k => !top.includes(k) && k !== "extra").forEach(k => E("лишний раздел", k));
  if (R.schema !== S.SCHEMA_VERSION) E("версия схемы", String(R.schema));
  placeholders(E, R, "");
  const I = R.identification, type = I.type; for (const k of ["maker", "model", "type", "chassis"]) if (!I[k]) E("нет обязательного поля", k);
  if (!S.TYPES.includes(type)) { E("тип", `type = ${type}`); return; }
  const P = {}, M = {};
  const section = (defs, src, dst, name) => {
    for (const k in src) if (!defs[k]) E("неизвестное поле", `${name}.${k}`);
    for (const k in defs) { const d = defs[k]; if (!src[k]) { if (S.applies(d, type) && !d.optional) E("нет поля", `${name}.${k} (при отсутствии данных нужно value: null)`); continue; }
      let x; try { x = L.resolve(R, src[k]); } catch (e) { E("ссылка", `${k}: ${e.message}`); continue; }
      if (x === src[k]) checkValue(E, W, k, d, x); dst[k] = x.value; } };
  section(S.PARAMETERS, R.parameters, P, "parameters"); section(S.MACHINE, R.geometry.machine, M, "geometry.machine");
  const F = R.geometry.fit; checkMark(E, "fit", F);
  for (const k in S.FIT) { const d = S.FIT[k], v = F[k]; if (!Number.isFinite(v)) E("нет обязательного поля", "fit." + k); else if (v < d.min || v > d.max) E("вне допустимых пределов", `fit.${k} = ${v}`); }
  if (!R.sources.length || !(R.sources[0].url || R.sources[0].title)) E("нет источника"); if (!R.notes.accuracy) E("нет обязательного поля", "notes.accuracy");
  (R.extra || []).forEach(e => W("поле вне схемы", e.path.join(".")));
  if (issues.some(i => i.id === R.id && i.level === "ОШИБКА" && /тип|нет обяз|ссылка/.test(i.code))) return;

  // — таблицы
  const rise = R.checks.printedRise, used = new Set(), ids = new Set(); let mq = 0, mr = 0, mr0 = 0, mAll = 0, base = null; const booms = [];
  if (R.loadTables.length > 1 && R.loadTables.some(t => !t.id || !t.label)) E("нет обязательного поля", "id и label у вариантов таблицы");
  for (const t of R.loadTables) {
    const nm = t.id ? t.id + " " : ""; checkMark(E, nm + "таблица", t); if (ids.has(t.id)) E("повтор id таблицы", t.id); ids.add(t.id);
    if (!t.zone) E("нет обязательного поля", nm + "zone");
    if (JSON.stringify(t.conditions) !== JSON.stringify(L.conditionsOf(t.zone))) E("условия не совпадают с текстом zone", nm + JSON.stringify(t.conditions));
    const C = t.conditions, cmp = (a, b, tol, s) => { if (a != null && b != null && !near(a, b, tol)) W("условие таблицы и параметр расходятся", `${nm}${s}: ${n2(a)} и ${n2(b)}`); };
    cmp(C.counterweight, P.counterweight, .05, "противовес"); cmp(C.outriggerLength, P.outriggerLength, .051, "опоры вдоль"); cmp(C.outriggerWidth, P.outriggerWidth, .051, "опоры поперёк");
    if (t.superlift && t.label) { const m = /суперлифт (\d+) т, радиус (\d+) м/.exec(t.label), z = /без суперлифта, радиус (\d+) м/.exec(t.label); if (m && (+m[1] !== t.superlift.counterweight || +m[2] !== t.superlift.radius) || z && (t.superlift.counterweight !== 0 || +z[1] !== t.superlift.radius)) E("label и superlift расходятся", t.label); }
    if (!t.columns.length) E("пустая таблица", nm);
    const keys = new Set();
    for (const c of t.columns) {
      const k = L.colKey(c); if (keys.has(k)) E("повтор колонки", nm + k); keys.add(k);
      if (!Number.isFinite(c.boom) || c.jib != null && !(Number.isFinite(c.jib) && Number.isFinite(c.angle))) { E("тип", `${nm}колонка ${k}`); continue; }
      booms.push(c.boom); if (!c.points || !c.points.length) { E("пустая колонка", nm + k); continue; }
      let m = 0;
      c.points.forEach((p, i) => {
        const [r, q] = p, a = c.points[i - 1];
        if (p.length !== 2 || !(r > 0 && q > 0) || q > P.capacity * 1.001) E("значение таблицы", `${nm}${k}: ${JSON.stringify(p)}`);
        if (i && r <= a[0]) E("порядок вылетов", `${nm}${k} @ ${r}`);
        if (i && q > a[1]) { const id = k + "@" + r; if (rise.includes(id)) used.add(id); else if (q > a[1] * 1.03) E("рост грузоподъёмности с вылетом более 3 %", `${nm}${k}: ${a[0]} м — ${a[1]} т, ${r} м — ${q} т`); else W("рост грузоподъёмности с вылетом до 3 %", `${nm}${k}: ${a[0]} м — ${a[1]} т, ${r} м — ${q} т`); }
        mq = Math.max(mq, q); mr = Math.max(mr, r); if (c.jib == null) mr0 = Math.max(mr0, r); m = Math.max(m, r * q); mAll = Math.max(mAll, r * q);
      });
      if (c.jib == null && (!base || c.boom < base.boom || c.boom === base.boom && m > base.m)) base = { boom: c.boom, m };
    }
  }
  rise.filter(id => !used.has(id)).forEach(id => W("printedRise не найден в таблице", id));

  // — паспорт против таблицы
  if (P.moment) { if (!base) W("момент: нет таблицы основной стрелы, сверка невозможна", `паспорт ${P.moment}, наибольший по таблицам ${mAll.toFixed(0)} т·м`); else if (Math.abs(base.m / P.moment - 1) > .08) W("момент основной стрелы расходится с паспортом более чем на 8 %", `по таблице ${base.m.toFixed(0)}, паспорт ${P.moment} т·м`); }
  if (mq < P.capacity * .999) W("наибольшее значение таблицы меньше паспортного", `${mq} и ${P.capacity} т`);
  if (P.radiusMain != null && !near(P.radiusMain, mr0 || mr, 1)) W("вылет: таблица и параметр расходятся", `${mr0 || mr} и ${P.radiusMain} м`);
  if (!near(Math.min(...booms), P.boomMin, .05)) W("наименьшая стрела: таблица и параметр расходятся", `${Math.min(...booms)} и ${P.boomMin} м`);
  if (!near(Math.max(...booms), P.boomMax, .05)) W("наибольшая стрела: таблица и параметр расходятся", `${Math.max(...booms)} и ${P.boomMax} м`);

  // — размеры машины между собой
  const rear = M.overallRear ?? M.chassisRear, front = M.boomHeadFront != null && M.chassisFront != null ? Math.min(M.boomHeadFront, M.chassisFront) : null;
  if (rear != null && front != null && P.transportLength != null && !near(rear - front, P.transportLength, .1)) W("цепочка размеров и габаритная длина расходятся более чем на 0,1 м", `${n2(rear - front)} и ${n2(P.transportLength)} м`);
  if (M.axlePositions) {
    if (P.axles != null && P.axles !== M.axlePositions.length) E("число осей расходится", `${P.axles} и ${M.axlePositions.length}`);
    const ax = M.axlePositions; if (M.chassisFront != null && ax[0] < M.chassisFront || rear != null && ax[ax.length - 1] > rear) E("ось колёс за пределами шасси");
    if (M.axleSpacing && !(M.axleSpacing.length === ax.length - 1 && M.axleSpacing.every((s, i) => near(s, ax[i + 1] - ax[i], .011)))) W("межосевые расстояния и положения осей расходятся", `${M.axleSpacing.join(" + ")} и ${ax.slice(1).map((v, i) => n2(v - ax[i])).join(" + ")}`);
  }
  const said = /(\d+) ос(?:ь|и|ей)/.exec(I.chassis || ""); if (said && P.axles != null && +said[1] !== P.axles) E("число осей расходится с текстом шасси", `${I.chassis} и ${P.axles}`);
  if (M.outriggerPositions && !near(M.outriggerPositions[1] - M.outriggerPositions[0], P.outriggerLength, .1)) W("положения опор и опорный контур расходятся", `${n2(M.outriggerPositions[1] - M.outriggerPositions[0])} и ${P.outriggerLength} м`);

  // — высота крюка и чертежи, через функции программы
  let c; try { c = L.toRuntime(R); } catch (e) { E("сборка крана", e.message); return; }
  for (const v of A.viewsOf(c)) for (const k of A.boomsOf(v)) for (const [r] of A.ptsOf(v, k)) { const h = A.hookH(v, k, r); if (h == null || !Number.isFinite(h)) E("нет высоты крюка: вылет за пределом расчётной стрелы", `${v.variant ? v.variant.id + " " : ""}${k} @ ${r}`); }
  if (P.hookHeightMain != null) { let hm = 0; for (const v of A.viewsOf(c)) for (const k of A.boomsOf(v)) if (!/@/.test(k)) for (const [r] of A.ptsOf(v, k)) hm = Math.max(hm, A.hookH(v, k, r) || 0);
    if (hm > P.hookHeightMain + .505) W("расчётная высота крюка больше паспортной более чем на 0,5 м", `${n2(hm)} и ${n2(P.hookHeightMain)} м`); }
  const H = R.checks.heights; checkMark(E, "heights", H);
  if (!H.points) W("нет контрольных точек высоты крюка");
  else { const d = []; for (const [b, r, h] of H.points) { const k = A.boomsOf(c).find(k => !/@/.test(k) && Math.abs(parseFloat(k) - b) < .06); const x = k && A.hookH(c, k, r); if (x == null) { E("контрольная точка высоты вне таблицы", `${b} @ ${r}`); continue; }
      const e = Math.round((x - h) * 100) / 100; d.push(e); if (e > .5) E("высота крюка завышена более чем на 0,5 м", `${b} @ ${r}: +${n2(e)}`); else if (e < -2) W("высота крюка занижена более чем на 2 м", `${b} @ ${r}: ${n2(e)}`); }
    if (d.length) info.push(`${R.id}: высота крюка против документа ${n2(Math.min(...d))} … +${n2(Math.max(...d))} м, точек ${d.length}`); }
  try { for (const f of [() => A.craneSVG(c, { labelAll: true }), () => A.craneCloseupSVG(c), () => A.craneViewSVG(c, "work"), () => A.craneViewSVG(c, "transport")]) if (/NaN|undefined/.test(f())) E("NaN на чертеже"); } catch (e) { E("чертёж не строится", e.message); }
}

const info = []; let recs = [];
const files = names.filter(n => /\.js$/.test(n)), ids = names.filter(n => !/\.js$/.test(n)).map(n => path.basename(n, ".json"));
try {
  if (files.length) for (const f of files) for (const c of L.loadLegacy(path.resolve(f))) { try { recs.push(L.toRecord(c)); } catch (e) { add("ОШИБКА", (c && c.id) || f, "не переносится", e.message); } }
  if (!files.length || ids.length) { const R = L.loadRecords(); ids.filter(i => !R.some(r => r.id === i)).forEach(i => add("ОШИБКА", i, "нет такой записи")); recs.push(...(ids.length ? R.filter(r => ids.includes(r.id)) : R)); }
} catch (e) { console.log("ОШИБКА", e.message); process.exit(1); }
const seen = new Set(), names2 = new Map();
for (const R of recs) { if (seen.has(R.id)) add("ОШИБКА", R.id, "повтор id"); seen.add(R.id); const I = R.identification || {}, n = I.maker + " " + I.model; if (names2.has(n)) add("ПРОВЕРИТЬ", R.id, "та же модель, что и у", names2.get(n)); names2.set(n, R.id);
  try { checkRecord(R); } catch (e) { add("ОШИБКА", R.id, "запись не по схеме", e.message); } }
if (!names.length) { L.readOrder().filter(i => !seen.has(i)).forEach(i => add("ПРОВЕРИТЬ", i, "есть в cranes-order.json, но нет записи"));
  try { const { build } = require("./build"); if (!fs.existsSync(L.DB) || fs.readFileSync(L.DB, "utf8") !== build(recs)) add("ОШИБКА", "cranes-db.js", "сборка устарела", "node tools/build.js"); } catch (e) { add("ОШИБКА", "cranes-db.js", "сборка невозможна", e.message); } }

const show = level => { const g = new Map(); issues.filter(i => i.level === level).forEach(i => { const k = i.id + "|" + i.code; (g.get(k) || g.set(k, []).get(k)).push(i); });
  for (const L2 of g.values()) { const t = L2.map(i => i.text).filter(Boolean); console.log(`  ${L2[0].id}: ${L2[0].code}${L2.length > 1 ? ` — ${L2.length} шт.` : ""}${t.length ? ": " + (all ? t : t.slice(0, 3)).join("; ") + (!all && t.length > 3 ? "; …" : "") : ""}`); } return issues.filter(i => i.level === level).length; };
if (!quiet) { console.log(table(recs, "text")); info.forEach(s => console.log("  " + s)); console.log(); }
console.log("ПРОВЕРИТЬ (не блокирует):"); const w = show("ПРОВЕРИТЬ"); console.log("\nОШИБКИ:"); const e = show("ОШИБКА");
console.log(`\nКранов ${recs.length}. Ошибок: ${e}, предупреждений: ${w}.`);
process.exit(e ? 1 : 0);
