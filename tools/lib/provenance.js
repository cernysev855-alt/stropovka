// Происхождение значений. Отметка выводится ТОЛЬКО из слов, которые уже есть в записи (accuracy, chassisGeom.note, src).
// Если слов нет — «не подтверждено». «по чертежу» без указания, напечатан размер или измерен, — тоже «не подтверждено».
"use strict";
const ru = v => String(v).replace(".", ",");
const reNum = v => ru(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:,?0+)?(?![,\\d])";
const tolOf = s => { const m = /±\s*(\d+(?:,\d+)?)\s*м/.exec(s || ""); return m ? +m[1].replace(",", ".") : undefined; };
const sentences = s => (s || "").split(/(?<=[а-яёa-z%)!\d])\.\s+(?=[А-ЯЁA-Z])|(?<=!)\s+/).map(x => x.trim().replace(/\.$/, "")).filter(Boolean);
const mark = (origin, basis, tolerance) => { const m = { origin }; if (tolerance != null) m.tolerance = tolerance; if (basis) m.basis = basis; return m; };

// c — кран в форме window.CRANES. Возвращает функцию: (путь "dims.0", значение) → {origin, tolerance?, basis?}
function marksOf(c) {
  const acc = c.accuracy || "", note = (c.chassisGeom && c.chassisGeom.note) || "", M = {};
  const set = (paths, m) => paths.split(" ").forEach(p => { M[p] = m; });
  const sent = re => sentences(acc).find(s => re.test(s));

  // — таблица грузоподъёмности
  const tbl = sent(/Таблица (изготовителя|производителя)/), graph = sent(/Оцифровано с графика/);
  if (tbl) set("chart", mark("печать", tbl));
  else if (graph) set("chart", mark("измерено", graph, tolOf(graph)));

  // — параметры, которые буквально стоят в напечатанной таблице или названы в тексте о документе
  if (tbl) {
    const charts = (c.variants || [c]).map(v => v.chart), booms = [], qs = [], rs = [];
    charts.forEach(ch => Object.keys(ch.booms).forEach(k => { const cf = (ch.configs && ch.configs[k]) || { boom: +k }; booms.push(cf.boom); ch.booms[k].forEach(([r, q]) => { rs.push(r); qs.push(q); }); }));
    const max = a => a.reduce((x, y) => Math.max(x, y), -Infinity), min = a => a.reduce((x, y) => Math.min(x, y), Infinity);
    const same = (p, v, w, what) => { if (v != null && v === w) set(p, mark("печать", "совпадает с таблицей изготовителя: " + what)); };
    same("capacity", c.capacity, max(qs), "наибольшее значение");
    same("boom.0", c.boom && c.boom[0], min(booms), "самая короткая стрела");
    same("boom.1", c.boom && c.boom[1], max(booms), "самая длинная стрела");
    same("maxRadius.0", c.maxRadius && c.maxRadius[0], max(rs), "наибольший вылет");
    const star = sent(new RegExp(`Значени[ея] ${reNum(c.capacity)} т на вылете`)); if (star && !M.capacity) set("capacity", mark("печать", star));
    if (c.counterweight != null) { const s = sent(new RegExp(`полный противовес ${reNum(c.counterweight)} т|Противовес ${reNum(c.counterweight)} т — полный`)); if (s) set("counterweight", mark("печать", s)); }
  }

  // — чертёж машины: примечание к шасси делится на части через «;»
  const X = "chassisGeom.chFront chassisGeom.chRear chassisGeom.overRear chassisGeom.axles chassisGeom.outr chassisGeom.boomFront";
  const parts = note.replace(/\.$/, "").split(";").map(s => s.trim());
  const contrast = parts.some(p => /измерен/.test(p));        // текст сам различает «по чертежу» и «измерено»
  for (const p of parts) {
    if (/измерен/.test(p)) continue;
    if (/по чертежу/.test(p)) {
      const m = contrast ? mark("печать", p) : mark("не подтверждено", p + " (напечатан размер или измерен — не сказано)");
      if (/Все размеры/.test(p)) set(X + " chassisGeom.tireR", m);
      if (/Оси и длины/.test(p)) set("dims.0 " + X, m);
      if (/габариты/.test(p)) set("dims.0 dims.1 dims.2", m);
      if (/вынос опор/.test(p)) set("outriggers.0 outriggers.1", m);
      if (/Межосевые/.test(p)) set(X, m);
    }
    if (/База( шасси)? — с сайта/.test(p)) set("axleBase", mark("печать", p));
    if (/оценка/.test(p)) {
      const m = mark("оценка", p);
      if (/передний свес/.test(p)) set("chassisGeom.chFront", m);
      if (/задний свес/.test(p)) set("chassisGeom.chRear", m);
      if (/положение оси вращения/.test(p)) set(X, m);         // все x отсчитаны от оси вращения
    }
  }
  for (const p of parts) if (/измерен/.test(p)) {
    const m = mark("измерено", p, tolOf(p));
    if (/ос[ьи] вращения/.test(p)) set(X, mark("измерено", p + " (все x отсчитаны от оси вращения)", tolOf(p)));
    if (/задний край рамы/.test(p)) set("chassisGeom.chRear", m);
    if (/радиус колеса|колёса измерены/.test(p)) set("chassisGeom.tireR", m);
    if (/высота пяты стрелы/.test(p)) set("geo.footH", m); else if (/пята стрелы/.test(p)) set("geo.footX geo.footH", m);
  }
  const crawl = sent(/^Габариты — по чертежу/);
  if (crawl) {
    const m = mark("не подтверждено", crawl + " (напечатан размер или измерен — не сказано)");
    if (/гусениц/.test(crawl)) set("tracks.length tracks.width", m);
    if (/башмаках/.test(crawl)) set("tracks.shoe", m);
    if (/хвостовой радиус/.test(crawl)) set("tail", m);
  }

  // — высота крюка: подогнанные константы и контрольные точки
  const est = sent(/^Высота крюка — оценка/), calc = sent(/^Высота крюка(:| — расчёт)/);
  if (est) set("geo.fit", mark("оценка", est, tolOf(est)));
  else if (calc) set("geo.fit", mark("расчёт", calc, /^Высота крюка: ±/.test(calc) ? tolOf(calc) : undefined));
  if (calc && /измерен/.test(calc)) set("check.heights", mark("измерено", calc, /точки измерены/.test(calc) ? tolOf(calc) : undefined));

  return (path, value) => {
    if (value == null || value === "" || value === "—") return mark("нет данных");
    if (c.prov && c.prov[path]) return { ...c.prov[path] };      // отметка уже задана во входном файле
    return { ...(M[path] || mark("не подтверждено")) };
  };
}
module.exports = { marksOf, sentences };
