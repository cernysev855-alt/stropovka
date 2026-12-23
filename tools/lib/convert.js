// Преобразование: форма window.CRANES ⇄ запись data/cranes/<id>.json. Числа не изменяются.
"use strict";
const fs = require("fs"), path = require("path");
const { SCHEMA_VERSION, PARAMETERS, MACHINE, FIT, applies } = require("./schema");
const { marksOf } = require("./provenance");
const ROOT = path.join(__dirname, "../.."), DIR = path.join(ROOT, "data/cranes"), ORDER = path.join(ROOT, "data/cranes-order.json"), DB = path.join(ROOT, "data/cranes-db.js");
const LEGACY = ["data/cranes.js", "data/cranes-web.js", "data/cranes-web-cn.js", "data/cranes-web-west.js"].map(p => path.join(ROOT, p));

const get = (o, p) => p.reduce((x, k) => (x == null ? undefined : x[k]), o);
const put = (o, p, v) => { p.slice(0, -1).forEach((k, i) => { o = o[k] ??= /^\d+$/.test(p[i + 1]) ? [] : {}; }); o[p[p.length - 1]] = v; };
const isObj = x => x && typeof x === "object" && !Array.isArray(x);
const num = s => +s.replace(",", ".");

// Файл текущей формы (window.CRANES = […] или .concat([…])) → массив кранов
function loadLegacy(file) { return evalLegacy(fs.readFileSync(file, "utf8"), file); }
function evalLegacy(src, name) {
  const w = { CRANES: [] };
  try { new Function("window", src)(w); } catch (e) { throw new Error(`${name}: файл не читается — ${e.message}`); }
  if (!Array.isArray(w.CRANES)) throw new Error(`${name}: нет массива window.CRANES`);
  return w.CRANES;
}
const colKey = c => c.key ?? (c.jib != null ? `${c.boom}+${c.jib}@${c.angle}` : String(c.boom));

// Условия таблицы — только то, что буквально написано в её тексте
function conditionsOf(zone) {
  const o = {}, z = zone || ""; let m;
  if ((m = /^(\d+)°/.exec(z))) o.sector = +m[1];
  if (/с пятой опорой/.test(z)) o.fifthOutrigger = true;
  if ((m = /(?<!подвесной )противовес (\d+(?:,\d+)?) т/.exec(z))) o.counterweight = num(m[1]);
  if ((m = /на базе (\d+(?:,\d+)?) т/.exec(z))) o.centralCounterweight = num(m[1]);
  if ((m = /задний ((?:\d+(?:,\d+)?\/)+\d+(?:,\d+)?) т/.exec(z))) o.rearCounterweights = m[1].split("/").map(num);
  if ((m = /подвесной противовес (\d+(?:,\d+)?)–(\d+(?:,\d+)?) т на радиусе (\d+(?:,\d+)?)–(\d+(?:,\d+)?) м/.exec(z))) { o.suspendedCounterweight = [num(m[1]), num(m[2])]; o.suspendedRadius = [num(m[3]), num(m[4])]; }
  if ((m = /(\d+(?:,\d+)?)\s?[×x]\s?(\d+(?:,\d+)?) м/.exec(z))) { o.outriggerLength = num(m[1]); o.outriggerWidth = num(m[2]); }
  else if ((m = /\(база (\d+(?:,\d+)?) м\)/.exec(z))) o.outriggerLength = num(m[1]);
  return o;
}
function sourceOf(c) {
  const url = /^https?:/.test(c.src || "") ? c.src : null, how = [], a = c.accuracy || "";
  const t = /Таблица (?:изготовителя|производителя) \(([^()]+)\)/.exec(a);
  if (/Оцифровано с графика/.test(a)) how.push("оцифровано с графика");
  if (/текст PDF|по тексту/.test(a)) how.push("текст PDF");
  if (/по изображению/.test(a)) how.push("изображение");
  return { title: url ? (t && t[1] !== "текст PDF" ? t[1] : null) : (c.src ?? null), url, page: null, howRead: how };
}

// Поля, которые понимает схема; остальные попадают в extra и в отчёт import.js
const KNOWN = {};
const know = p => p.reduce((o, k) => (o[k] ??= {}), KNOWN);
["id", "maker", "model", "type", "chassis", "src", "accuracy", "geo.err", "chassisGeom.cab", "chassisGeom.note", "check.heights", "check.printedRise", "chart", "variants", "prov", "sources"].forEach(p => know(p.split(".")));
[PARAMETERS, MACHINE, FIT].forEach(T => Object.values(T).forEach(d => know(d.path)));
function unknownOf(c) {
  const out = [];
  const walk = (o, k, p) => { for (const n in o) { const q = [...p, n]; if (!(n in k)) out.push([q, o[n]]); else if (o[n] && typeof o[n] === "object" && Object.keys(k[n]).length) walk(o[n], k[n], q); } };
  walk(c, KNOWN, []);
  const chart = (ch, p) => { for (const n in ch) if (!["zone", "booms", "configs", "order", "cond"].includes(n)) out.push([[...p, n], ch[n]]); };
  chart(c.chart, ["chart"]);
  (c.variants || []).forEach((v, i) => { for (const n in v) if (!["id", "label", "slcw", "slr", "chart"].includes(n)) out.push([["variants", String(i), n], v[n]]); chart(v.chart, ["variants", String(i), "chart"]); });
  return out;
}

function toRecord(c) {
  if (!c || !/^[a-z0-9][a-z0-9.-]*$/.test(c.id || "")) throw new Error(`недопустимый id: ${JSON.stringify(c && c.id)} (нужны строчные латинские буквы, цифры, «-», «.»)`);
  if (!c.chart || !c.chart.booms) throw new Error("нет таблицы chart.booms");
  const m = marksOf(c), R = { schema: SCHEMA_VERSION, id: c.id, identification: { maker: c.maker ?? null, model: c.model ?? null, type: c.type ?? null, chassis: c.chassis ?? null } };
  const val = d => { const v = get(c, d.path) ?? null; return { value: v, ...m(d.path.join("."), v) }; };
  // у гусеничных габарит и опорный контур повторяют размеры гусениц: одно значение вместо трёх
  const twin = c.type === "crawler" && c.tracks ? { transportLength: "trackLength", transportWidth: "trackWidth", outriggerLength: "trackLength", outriggerWidth: "trackWidth" } : {};
  R.parameters = {};
  for (const k in PARAMETERS) {
    const d = PARAMETERS[k], v = get(c, d.path);
    if (!applies(d, c.type) && v == null) continue;
    R.parameters[k] = twin[k] && v != null && v === get(c, MACHINE[twin[k]].path) ? { sameAs: "geometry.machine." + twin[k] } : val(d);
  }
  const table = (ch, v) => {
    const order = ch.order || Object.keys(ch.booms).sort((a, b) => +a - +b), t = {};
    if (v) { t.id = v.id; t.label = v.label; if (v.slcw != null || v.slr != null) t.superlift = { counterweight: v.slcw ?? null, radius: v.slr ?? null }; }
    t.zone = ch.zone ?? null; t.conditions = conditionsOf(ch.zone); Object.assign(t, m("chart", true));
    t.columns = order.map(k => {
      const cf = ch.configs && ch.configs[k], col = cf ? { ...cf } : { boom: +k };
      if (!ch.booms[k]) throw new Error(`колонка ${k} есть в order, но её нет в booms`);
      if (colKey(col) !== k) col.key = k;
      col.points = ch.booms[k]; return col;
    });
    const lost = Object.keys(ch.booms).filter(k => !order.includes(k)); if (lost.length) throw new Error("колонки вне order: " + lost.join(", "));
    return t;
  };
  R.loadTables = c.variants ? c.variants.map(v => table(v.chart, v)) : [table(c.chart)];
  const machine = {};
  for (const k in MACHINE) { const d = MACHINE[k], v = get(c, d.path); if (v != null || (applies(d, c.type) && !d.optional)) machine[k] = val(d); }
  const fit = {}; for (const k in FIT) fit[k] = get(c, FIT[k].path) ?? null;
  fit.heightError = (c.geo && c.geo.err) ?? null; Object.assign(fit, m("geo.fit", true));
  R.geometry = { machine, fit, drawing: { cab: (c.chassisGeom && c.chassisGeom.cab) ?? null } };
  const h = c.check && c.check.heights;
  R.checks = { heights: { points: h ?? null, ...m("check.heights", h) }, printedRise: (c.check && c.check.printedRise) ?? [] };
  R.sources = c.sources ? c.sources.map(s => ({ ...s })) : [sourceOf(c)];
  R.notes = { accuracy: c.accuracy ?? null, chassis: (c.chassisGeom && c.chassisGeom.note) ?? null };
  const un = unknownOf(c); if (un.length) R.extra = un.map(([p, value]) => ({ path: p, value }));
  // проверка на месте: обратное преобразование обязано дать исходного крана
  const d = diff(c, toRuntime(R)); if (d.length) throw new Error("запись не восстанавливает исходные данные: " + d.slice(0, 5).join("; "));
  return R;
}

const resolve = (R, x) => { if (!x || !x.sameAs) return x; const t = get(R, x.sameAs.split(".")); if (!t || t.sameAs) throw new Error(`sameAs указывает в пустоту: ${x.sameAs}`); return t; };
const provOf = x => { const o = { origin: x.origin }; if (x.tolerance != null) o.tolerance = x.tolerance; if (x.basis) o.basis = x.basis; return o; };

// Всё, кроме таблиц
function metaOf(R) {
  const I = R.identification, c = { id: R.id, maker: I.maker, model: I.model, type: I.type, chassis: I.chassis }, prov = {};
  const one = (d, x0) => { const x = resolve(R, x0); if (!x) return; if (x.value != null || d.emitNull) put(c, d.path, x.value); prov[d.path.join(".")] = provOf(x); };
  for (const k in PARAMETERS) one(PARAMETERS[k], R.parameters[k]);
  const G = R.geometry; for (const k in FIT) put(c, FIT[k].path, G.fit[k]);
  for (const k in MACHINE) one(MACHINE[k], G.machine[k]);
  prov["geo.fit"] = provOf(G.fit); if (G.fit.heightError != null) c.geo.err = G.fit.heightError;
  if (G.drawing.cab != null) put(c, ["chassisGeom", "cab"], G.drawing.cab);
  if (R.notes.chassis != null) put(c, ["chassisGeom", "note"], R.notes.chassis);
  if (c.upper && c.upper.rear == null && c.upper.top == null && c.upper.base == null) delete c.upper;
  const H = R.checks.heights; prov["check.heights"] = provOf(H); prov.chart = provOf(R.loadTables[0]);
  if (H.points || R.checks.printedRise.length) { c.check = {}; if (H.points) c.check.heights = H.points; if (R.checks.printedRise.length) c.check.printedRise = R.checks.printedRise; }
  c.src = R.sources[0].url ?? R.sources[0].title; c.accuracy = R.notes.accuracy; c.sources = R.sources; c.prov = prov;
  return c;
}
function chartOf(t) {
  const ch = { zone: t.zone, cond: t.conditions, order: [], booms: {} };
  t.columns.forEach(({ points, key, ...cf }) => { const k = colKey({ ...cf, key }); if (ch.booms[k]) throw new Error(`${t.id || "таблица"}: колонка ${k} повторяется`); ch.order.push(k); ch.booms[k] = points;
    if (cf.jib != null || key != null) (ch.configs ??= {})[k] = cf; });
  return ch;
}
function toRuntime(R) {
  const c = metaOf(R), T = R.loadTables.map(chartOf);
  c.chart = T[0];
  if (R.loadTables[0].id != null) c.variants = R.loadTables.map((t, i) => { const v = { id: t.id, label: t.label }; if (t.superlift) { v.slcw = t.superlift.counterweight; v.slr = t.superlift.radius; } v.chart = T[i]; return v; });
  (R.extra || []).forEach(e => put(c, e.path, e.value));
  return c;
}

// Сравнение двух кранов формы window.CRANES. null и отсутствие поля равнозначны; новые поля (ADDED) не сравниваются.
const ADDED = new Set(["prov", "sources", "cond"]);
function diff(a, b, stat = {}) {
  const out = []; stat.numbers ??= 0; stat.texts ??= 0;
  const walk = (x, y, p) => {
    if (x == null && y == null) return;
    if (isObj(x) && isObj(y) && x.booms && y.booms) { x = normChart(x); y = normChart(y); }
    if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) {
      if (Array.isArray(x) && x.length !== y.length && !(x.length <= 3 && [...x, ...y].some(v => v == null))) out.push(`${p}: длина ${x.length} ≠ ${y.length}`);
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!ADDED.has(k)) walk(x[k], y[k], p ? p + "." + k : k);
      return;
    }
    if (typeof x === "number") stat.numbers++; else stat.texts++;
    if (!Object.is(x, y)) out.push(`${p}: ${JSON.stringify(x)} ≠ ${JSON.stringify(y)}`);
  };
  walk(a, b, ""); return out;
}
// order и configs, равные значениям по умолчанию, несущественны
function normChart(ch) { const order = ch.order || Object.keys(ch.booms).sort((a, b) => +a - +b), configs = {}; order.forEach(k => { configs["cfg " + k] = (ch.configs && ch.configs[k]) || { boom: +k }; }); return { ...ch, order, configs, booms: { ...ch.booms } }; }

// Запись JSON: значение с отметкой, колонка таблицы и строка точек — в одну строку
function stringify(o) {
  const flat = v => Array.isArray(v) ? "[" + v.map(flat).join(",") + "]" : isObj(v) ? "{" + Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => JSON.stringify(k) + ": " + flat(x)).join(", ") + "}" : JSON.stringify(v);
  const go = (v, ind) => {
    if (!v || typeof v !== "object") return JSON.stringify(v);
    const vals = Object.values(v);
    if (!vals.length || "points" in v && "boom" in v || "value" in v || "sameAs" in v || vals.every(x => !x || typeof x !== "object") && flat(v).length < 160 || Array.isArray(v) && !vals.some(isObj)) return flat(v);
    const pad = "\n" + "  ".repeat(ind + 1), e = "\n" + "  ".repeat(ind);
    return Array.isArray(v) ? "[" + v.map(x => pad + go(x, ind + 1)).join(",") + e + "]" : "{" + Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => pad + JSON.stringify(k) + ": " + go(x, ind + 1)).join(",") + e + "}";
  };
  return go(o, 0) + "\n";
}

// Порядок кранов в каталоге; краны не из списка — в конце по алфавиту
const readOrder = () => fs.existsSync(ORDER) ? JSON.parse(fs.readFileSync(ORDER, "utf8")) : [];
const writeOrder = a => fs.writeFileSync(ORDER, JSON.stringify(a, null, 1) + "\n");
function loadRecords() {
  if (!fs.existsSync(DIR)) return [];
  const order = readOrder(), pos = id => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  return fs.readdirSync(DIR).filter(f => f.endsWith(".json")).map(f => {
    let R; try { R = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch (e) { throw new Error(`data/cranes/${f}: ошибка JSON — ${e.message}`); }
    if (R.id !== f.slice(0, -5)) throw new Error(`data/cranes/${f}: id «${R.id}» не совпадает с именем файла`);
    return R;
  }).sort((a, b) => pos(a.id) - pos(b.id) || (a.id < b.id ? -1 : 1));
}
module.exports = { ROOT, DIR, DB, LEGACY, loadLegacy, evalLegacy, toRecord, toRuntime, metaOf, conditionsOf, colKey, resolve, diff, stringify, loadRecords, readOrder, writeOrder, put, get };
