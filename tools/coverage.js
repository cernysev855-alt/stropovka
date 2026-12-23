// Полнота данных: node tools/coverage.js → docs/COVERAGE.md
"use strict";
const fs = require("fs"), path = require("path");
const L = require("./lib/convert"), { row, table } = require("./lib/completeness");
const recs = L.loadRecords(), out = path.join(L.ROOT, "docs/COVERAGE.md");
const list = recs.map(R => { const { missing, open } = row(R); return `### ${R.identification.maker} ${R.identification.model}\n\n- Нет данных: ${missing.join("; ") || "—"}\n- Не подтверждено: ${open.join("; ") || "—"}\n`; }).join("\n");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `# Полнота данных по кранам

Файл создаёт \`node tools/coverage.js\`, вручную не править. Кранов: ${recs.length}.

Столбцы «Печать» … «Нет данных» — число параметров и размеров машины с такой отметкой. Значение отметок — в [DATA.md](DATA.md).
«Не подтв.» значит, что запись не говорит, откуда взято число; само число может быть верным.

${table(recs, "md")}

## Что осталось подтвердить или найти

${list}`);
console.log("docs/COVERAGE.md: кранов", recs.length);
