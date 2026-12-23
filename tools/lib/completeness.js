// Сводка полноты: сколько значений напечатано, измерено, оценено, отсутствует
"use strict";
const S = require("./schema"), L = require("./convert");
const HEAD = ["Кран", "Т", "Таблица ГВХ", "Точек", "Печать", "Измерено", "Расчёт", "Оценка", "Не подтв.", "Нет данных", "Высота крюка", "Контр. точек"];
function row(R) {
  const n = Object.fromEntries(S.ORIGINS.map(o => [o, 0])), missing = [], open = [];
  const scan = (defs, src) => { for (const k in src) { const d = defs[k]; if (!d) continue; const x = L.resolve(R, src[k]); n[x.origin]++; if (x.origin === "нет данных") missing.push(d.text); if (x.origin === "не подтверждено") open.push(d.text); } };
  scan(S.PARAMETERS, R.parameters); scan(S.MACHINE, R.geometry.machine);
  const t = R.loadTables, H = R.checks.heights, I = R.identification;
  return { missing, open, cells: [`${I.maker} ${I.model}`, L.resolve(R, R.parameters.capacity).value, t[0].origin, t.reduce((s, x) => s + x.columns.reduce((a, c) => a + c.points.length, 0), 0),
    n["печать"], n["измерено"], n["расчёт"], n["оценка"], n["не подтверждено"], n["нет данных"], R.geometry.fit.origin, H.points ? H.points.length : 0] };
}
function table(recs, fmt) {
  const rows = recs.map(R => { try { return row(R).cells.map(String); } catch (e) { return [R.id, "запись не по схеме"]; } });
  if (fmt === "md") return [HEAD, HEAD.map(() => "---"), ...rows].map(r => "| " + r.join(" | ") + " |").join("\n");
  const w = HEAD.map((h, i) => Math.max(h.length, ...rows.map(r => (r[i] || "").length)));
  return [HEAD, ...rows].map(r => r.map((s, i) => i ? s.padStart(w[i]) : s.padEnd(w[i])).join("  ")).join("\n");
}
module.exports = { row, table };
