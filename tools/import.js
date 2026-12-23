// Перенос кранов из файла формы window.CRANES в data/cranes/<id>.json
// node tools/import.js data/cranes-web-new.js [ещё файлы] [--force] [--only=id1,id2] [--dry]
// --force: заменить существующие записи; отметки с "manual": true сохраняются, если значение не изменилось
"use strict";
const fs = require("fs"), path = require("path");
const L = require("./lib/convert");
const args = process.argv.slice(2), files = args.filter(a => !a.startsWith("--")), force = args.includes("--force"), dry = args.includes("--dry");
const only = (args.find(a => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
if (!files.length) { console.log("node tools/import.js <файл.js …> [--force] [--only=id,…] [--dry]"); process.exit(2); }

function keepManual(old, R) {
  const kept = [], lost = [];
  const val = x => JSON.stringify(x.value ?? x.points ?? x.columns ?? [x.pivotX, x.pivotHeight, x.headExtension]);
  const pair = (a, b, name) => { if (!a || !a.manual || !b) return;
    if (val(a) !== val(b)) { lost.push(name); return; }
    for (const k of ["origin", "tolerance", "basis", "manual"]) { delete b[k]; if (a[k] !== undefined) b[k] = a[k]; } kept.push(name); };
  for (const k in R.parameters) pair(old.parameters[k], R.parameters[k], k);
  for (const k in R.geometry.machine) pair(old.geometry.machine[k], R.geometry.machine[k], k);
  pair(old.geometry.fit, R.geometry.fit, "fit"); pair(old.checks.heights, R.checks.heights, "heights");
  R.loadTables.forEach((t, i) => pair(old.loadTables.find((o, j) => t.id != null ? o.id === t.id : i === j), t, "таблица " + (t.id || i + 1)));
  if (old.sources.some(s => s.manual)) { if ((old.sources[0].url ?? old.sources[0].title) === (R.sources[0].url ?? R.sources[0].title)) { R.sources = old.sources; kept.push("sources"); } else lost.push("sources"); }
  return { kept, lost };
}

let bad = 0, done = 0; const order = L.readOrder(), seen = new Set();
fs.mkdirSync(L.DIR, { recursive: true });
for (const file of files) {
  let list; try { list = L.loadLegacy(path.resolve(file)); } catch (e) { console.log("ОШИБКА", e.message); bad++; continue; }
  console.log(`${file}: кранов ${list.length}`);
  for (const c of list) {
    if (only.length && !only.includes(c.id)) continue;
    let R; try { R = L.toRecord(c); } catch (e) { console.log("  ОШИБКА", c && c.id, "—", e.message); bad++; continue; }
    if (seen.has(R.id)) { console.log("  ОШИБКА", R.id, "— id повторяется во входных файлах"); bad++; continue; } seen.add(R.id);
    const out = path.join(L.DIR, R.id + ".json"); let msg = "добавлен";
    if (fs.existsSync(out)) {
      if (!force) { console.log("  ОТКАЗ ", R.id, "— запись уже есть, для замены нужен --force"); bad++; continue; }
      let old; try { old = JSON.parse(fs.readFileSync(out, "utf8")); } catch (e) { console.log("  ОШИБКА", R.id, "— старая запись не читается:", e.message); bad++; continue; }
      const { kept, lost } = keepManual(old, R); msg = "заменён" + (kept.length ? `, сохранены ручные отметки: ${kept.join(", ")}` : "") + (lost.length ? `; СБРОШЕНЫ ручные отметки, значение изменилось: ${lost.join(", ")}` : "");
    }
    if (!dry) fs.writeFileSync(out, L.stringify(R));
    if (!order.includes(R.id)) order.push(R.id);
    done++; console.log("  " + R.id, "—", msg);
    (R.extra || []).forEach(e => console.log("    НЕИЗВЕСТНОЕ ПОЛЕ", e.path.join("."), "— сохранено в extra"));
  }
}
if (!dry && done) L.writeOrder(order);
console.log(`Записано: ${dry ? 0 : done}${dry ? ` (пробный запуск, было бы ${done})` : ""}, отказов и ошибок: ${bad}. Дальше: node tools/build.js && node tools/check.js`);
process.exit(bad ? 1 : 0);
