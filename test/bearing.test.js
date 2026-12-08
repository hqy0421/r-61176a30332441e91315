import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

import {evaluateBearing} from "../public/analysis/bearing.js";
import {readBoard} from "../public/model/board.js";

const demo = key => readBoard(JSON.parse(readFileSync(
  new URL("../public/samples/" + key + ".json", import.meta.url), "utf8")));

// 开口环把内片围在 x=4..8,y=3..7；右墙 x=9 上留高度 H 的纸颈通向外侧纸区。
function chamberRows(neckHeight) {
  const rows = [];
  for (let y = 0; y < 11; y++) {
    let row = "";
    for (let x = 0; x < 13; x++) {
      const ring = (x >= 3 && x <= 9 && (y === 2 || y === 8)) ||
        ((x === 3 || x === 9) && y >= 3 && y <= 7);
      const neck = x === 9 && y >= 5 && y < 5 + neckHeight;
      row += ring && !neck ? "o" : ".";
    }
    rows.push(row);
  }
  return rows;
}

const chamber = (neckHeight, pitchMm) =>
  readBoard({format: "stencilgap/1", title: "内片颈", pitchMm, rows: chamberRows(neckHeight)});

test("a fully enclosed interior sheet has no connection and reports zero width", () => {
  const result = evaluateBearing(chamber(0, 2), 2);
  assert.equal(result.allMeet, false);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].connected, false);
  assert.equal(result.failures[0].widthMm, 0);
  assert.deepEqual(result.failures[0].neck, []);
});

test("a one-cell neck is 2 mm at 2 mm pitch and fails a 4 mm requirement at the exact neck", () => {
  const result = evaluateBearing(chamber(1, 2), 4);
  assert.equal(result.requiredCells, 2);
  assert.equal(result.allMeet, false);
  const failure = result.failures[0];
  assert.equal(failure.connected, true);
  assert.equal(failure.widthCells, 1);
  assert.equal(failure.widthMm, 2);
  assert.ok(failure.neck.some(n => n.x === 9 && n.y === 5 && n.widthMm === 2));
});

test("the same one-cell neck already meets a 2 mm requirement", () => {
  assert.equal(evaluateBearing(chamber(1, 2), 2).allMeet, true);
});

test("a two-cell neck carries 4 mm and passes", () => {
  const result = evaluateBearing(chamber(2, 2), 4);
  assert.equal(result.allMeet, true);
  assert.deepEqual(result.failures, []);
});

test("a coarser test plate confirms the same geometry without touching the old record", () => {
  const fine = evaluateBearing(chamber(1, 2), 4);
  const coarse = evaluateBearing(chamber(1, 5), 4);
  assert.equal(fine.allMeet, false);
  assert.equal(coarse.requiredCells, 1);
  assert.equal(coarse.allMeet, true);
});

test("the bridged sample is connected only through a one-cell bridge row under a strict requirement", () => {
  const result = evaluateBearing(demo("bridged"), 4);
  assert.equal(result.allMeet, false);
  const neck = result.failures.flatMap(f => f.neck);
  assert.ok(neck.every(n => n.widthMm === 2));
  assert.ok(neck.some(n => n.y === 10 && n.x === 5));
});

test("loose and corner samples fail because their islands cannot reach the rim", () => {
  for (const key of ["loose", "corner"]) {
    const result = evaluateBearing(demo(key), 2);
    assert.equal(result.allMeet, false);
    assert.ok(result.failures.some(f => !f.connected && f.widthMm === 0));
  }
});

test("two disconnected islands with the same zero width are reported as separate sheets", () => {
  // 两个互不接触、各自被开口围死的内片。
  const rows = [
    "...............",
    "...............",
    "..ooo...ooo....",
    "..o.o...o.o....",
    "..ooo...ooo....",
    "...............",
    "...............",
  ];
  const board = readBoard({format: "stencilgap/1", title: "双岛", pitchMm: 2, rows});
  const result = evaluateBearing(board, 2);
  assert.equal(result.allMeet, false);
  assert.equal(result.failures.length, 2);
  assert.ok(result.failures.every(f => f.connected === false && f.widthMm === 0));
});

test("bearing requirement must be a positive finite millimetre value", () => {
  assert.throws(() => evaluateBearing(demo("bridged"), 0), /正数/);
  assert.throws(() => evaluateBearing(demo("bridged"), -1), /正数/);
  assert.throws(() => evaluateBearing(demo("bridged"), NaN), /正数/);
});
