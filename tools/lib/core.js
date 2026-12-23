// Функции программы из js/crane-core.js для проверок в Node
"use strict";
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "../../js/crane-core.js"), "utf8");
module.exports = new Function("window", src + ";return{hookH,boomsOf,ptsOf,viewsOf,craneSVG,craneCloseupSVG,craneViewSVG}")({ CRANES: [] });
