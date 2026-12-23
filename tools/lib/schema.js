// Схема записи крана (data/cranes/<id>.json): имена полей, единицы, допустимые пределы, место в window.CRANES.
// Единицы указаны только здесь; в записях — числа без единиц. Из этого файла берут правила import.js, build.js, check.js.
"use strict";
const SCHEMA_VERSION = 1;

// Происхождение значения
const ORIGINS = ["печать", "измерено", "расчёт", "оценка", "нет данных", "не подтверждено"];
const TYPES = ["truck", "allterrain", "crawler"];

// [единица, путь в window.CRANES, мин, макс, описание, прочее]
const f = (unit, path, min, max, text, o) => ({ unit, path: path.split("."), min, max, text, ...o });

// parameters — паспортные параметры. При отсутствии данных value:null
const PARAMETERS = {
  capacity:         f("т",   "capacity",      1, 5000, "грузоподъёмность по названию модели", { required: true }),
  moment:           f("т·м", "moment",       10, 100000, "грузовой момент по паспорту", { emitNull: true }),
  axles:            f("шт.", "axles",         2, 12, "число осей", { integer: true, wheeled: true }),
  mass:             f("т",   "mass",          5, 3000, "масса в транспортном положении", { emitNull: true }),
  counterweight:    f("т",   "counterweight", 0, 2000, "противовес, для которого внесена таблица", { emitNull: true }),
  boomMin:          f("м",   "boom.0",        3, 200, "стрела, наименьшая длина", { required: true }),
  boomMax:          f("м",   "boom.1",        3, 250, "стрела, наибольшая длина", { required: true }),
  jib:              f("",    "jib",           null, null, "гусёк, текст", { string: true, emitNull: true }),
  hookHeightMain:   f("м",   "maxHook.0",     5, 300, "наибольшая высота крюка, основная стрела", { emitNull: true }),
  hookHeightJib:    f("м",   "maxHook.1",     5, 300, "наибольшая высота крюка с гуськом", { emitNull: true }),
  radiusMain:       f("м",   "maxRadius.0",   3, 250, "наибольший вылет, основная стрела", { emitNull: true }),
  radiusJib:        f("м",   "maxRadius.1",   3, 250, "наибольший вылет с гуськом", { emitNull: true }),
  transportLength:  f("м",   "dims.0",        5, 25, "длина в транспортном положении", { emitNull: true }),
  transportWidth:   f("м",   "dims.1",        2, 13, "ширина в транспортном положении", { emitNull: true }),
  transportHeight:  f("м",   "dims.2",        2, 6, "высота в транспортном положении", { emitNull: true }),
  outriggerLength:  f("м",   "outriggers.0",  3, 20, "опорный контур вдоль машины", { required: true }),
  outriggerWidth:   f("м",   "outriggers.1",  3, 20, "опорный контур поперёк машины", { required: true }),
  tailRadius:       f("м",   "tail",          1, 30, "хвостовой радиус", {}),
};

// geometry.machine — размеры машины по документу. x — от оси вращения, вперёд «−», назад «+»
const MACHINE = {
  chassisFront:     f("м", "chassisGeom.chFront",  -20, 0, "x переднего края шасси", { wheeled: true }),
  chassisRear:      f("м", "chassisGeom.chRear",     0, 20, "x заднего края шасси", { wheeled: true }),
  overallRear:      f("м", "chassisGeom.overRear",   0, 20, "x самой задней точки в транспортном положении", { wheeled: true, optional: true }),
  axlePositions:    f("м", "chassisGeom.axles",    -20, 20, "x осей колёс", { wheeled: true, array: true, ascending: true }),
  axleSpacing:      f("м", "axleBase",             0.5, 10, "межосевые расстояния, если указаны отдельно", { wheeled: true, optional: true, array: true }),
  outriggerPositions: f("м", "chassisGeom.outr",   -20, 20, "x передних и задних опор", { wheeled: true, array: true, len: 2, ascending: true }),
  boomHeadFront:    f("м", "chassisGeom.boomFront",-30, 0, "x самой передней точки уложенной стрелы", { wheeled: true }),
  tireRadius:       f("м", "chassisGeom.tireR",    0.3, 1.5, "радиус колеса", { wheeled: true }),
  boomFootX:        f("м", "geo.footX",            -10, 10, "x шарнира пяты стрелы", {}),
  boomFootHeight:   f("м", "geo.footH",            0.5, 10, "высота шарнира пяты стрелы", {}),
  boomHeadX:        f("м", "geo.headX",            -30, 0, "x оголовка уложенной стрелы", { wheeled: true }),
  trackLength:      f("м", "tracks.length",          2, 25, "длина гусениц", { crawler: true }),
  trackWidth:       f("м", "tracks.width",           2, 20, "ширина по гусеницам", { crawler: true }),
  trackShoe:        f("м", "tracks.shoe",          0.3, 3, "ширина башмака", { crawler: true }),
  trackHeight:      f("м", "tracks.height",        0.5, 4, "высота гусеницы", { crawler: true }),
  upperRear:        f("м", "upper.rear",             1, 30, "вынос заднего противовеса от оси вращения", { crawler: true, emitNull: true }),
  upperTop:         f("м", "upper.top",              1, 15, "верх заднего противовеса от земли", { crawler: true, emitNull: true }),
  upperBase:        f("м", "upper.base",           0.5, 6, "низ поворотной платформы от земли", { crawler: true, emitNull: true }),
  derrickRadius:    f("м", "derrick.r",              3, 60, "радиус подвесного противовеса, от и до", { crawler: true, optional: true, array: true, len: 2, ascending: true }),
  derrickCounterweight: f("т", "derrick.cw",         1, 3000, "подвесной противовес, наибольший", { crawler: true, optional: true }),
};

// geometry.fit — подогнанные расчётные константы высоты крюка. Это НЕ размеры машины:
// H = pivotHeight + √((L + headExtension)² − (R − pivotX)²)
const FIT = {
  pivotX:        f("м", "geo.pivotX",  -10, 10, "x расчётного шарнира", { required: true }),
  pivotHeight:   f("м", "geo.pivotH",   -5, 10, "высота расчётного шарнира", { required: true }),
  headExtension: f("м", "geo.headExt",  -5, 5, "поправка к длине стрелы", { required: true }),
};

// loadTables[].conditions — условия таблицы, прочитанные из её же текста zone
const CONDITIONS = {
  sector: "сектор работы, °", fifthOutrigger: "с пятой опорой", counterweight: "противовес, т", centralCounterweight: "противовес на базе, т",
  rearCounterweights: "задний противовес, варианты, т", suspendedCounterweight: "подвесной противовес, от и до, т", suspendedRadius: "радиус подвесного противовеса, от и до, м",
  outriggerLength: "опорный контур вдоль, м", outriggerWidth: "опорный контур поперёк, м",
};

const applies = (def, type) => !(def.crawler && type !== "crawler") && !(def.wheeled && type === "crawler");
module.exports = { SCHEMA_VERSION, ORIGINS, TYPES, PARAMETERS, MACHINE, FIT, CONDITIONS, applies };
