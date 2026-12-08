import {isRim, neighbourIndices} from "../model/board.js";

function connectedComponents(mask, width, height) {
  const seen = new Uint8Array(mask.length);
  const components = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const cells = [start];
    seen[start] = 1;
    for (let cursor = 0; cursor < cells.length; cursor++) {
      for (const next of neighbourIndices(cells[cursor], width, height)) {
        if (!mask[next] || seen[next]) continue;
        seen[next] = 1;
        cells.push(next);
      }
    }
    components.push(cells);
  }
  return components;
}

// 承载宽度分析（毫米口径，格距取自具体稿件，改工作稿不会重算老记录）。
//
// 每个纸格的「局部承载」= 该格所在横向连续纸条与纵向连续纸条的较窄者（格数）。
// 一格薄颈因此只记 1 格；颈口越宽，局部承载越大。
// 每个纸格到外框的「全程承载」= 所有可行路径中，沿途局部承载最小值的最大值
// （最大瓶颈 / 最宽路）。悬空纸片到不了外框，全程承载为 0。
// 要求最小承载 minBearingMm：换算成格数后，凡全程承载不足的纸格都不达标。

function cellBearing(solid, width, height) {
  const total = width * height;
  const horizontal = new Uint8Array(total);
  const vertical = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    let run = 0;
    const start = y * width;
    for (let x = 0; x < width; x++) {
      run = solid[start + x] ? run + 1 : 0;
      horizontal[start + x] = run;
    }
    run = 0;
    for (let x = width - 1; x >= 0; x--) {
      run = solid[start + x] ? run + 1 : 0;
      if (run > horizontal[start + x]) horizontal[start + x] = run;
    }
  }
  for (let x = 0; x < width; x++) {
    let run = 0;
    for (let y = 0; y < height; y++) {
      run = solid[y * width + x] ? run + 1 : 0;
      vertical[y * width + x] = run;
    }
    run = 0;
    for (let y = height - 1; y >= 0; y--) {
      run = solid[y * width + x] ? run + 1 : 0;
      if (run > vertical[y * width + x]) vertical[y * width + x] = run;
    }
  }
  const bearing = new Uint8Array(total);
  for (let index = 0; index < total; index++) {
    if (solid[index]) bearing[index] = Math.min(horizontal[index], vertical[index]);
  }
  return bearing;
}

// 二叉最大堆：每次取出当前全程承载最高的格子。
class MaxHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(index, score) {
    const items = this.items;
    items.push({index, score});
    let child = items.length - 1;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (items[parent].score >= items[child].score) break;
      [items[parent], items[child]] = [items[child], items[parent]];
      child = parent;
    }
  }

  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      let parent = 0;
      for (;;) {
        const left = parent * 2 + 1;
        const right = left + 1;
        let next = parent;
        if (left < items.length && items[left].score > items[next].score) next = left;
        if (right < items.length && items[right].score > items[next].score) next = right;
        if (next === parent) break;
        [items[parent], items[next]] = [items[next], items[parent]];
        parent = next;
      }
    }
    return top;
  }
}

// 多源最宽路（Dijkstra）：从所有外框纸格出发，求每格到外框的最大全程承载与回溯链。
function widestPaths(solid, bearing, seeds, width, height) {
  const total = width * height;
  const best = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const heap = new MaxHeap();
  for (const seed of seeds) {
    best[seed] = bearing[seed];
    heap.push(seed, best[seed]);
  }
  while (heap.size) {
    const {index: cell, score} = heap.pop();
    if (score < best[cell]) continue;
    for (const next of neighbourIndices(cell, width, height)) {
      if (!solid[next]) continue;
      const candidate = Math.min(score, bearing[next]);
      if (candidate > best[next]) {
        best[next] = candidate;
        parent[next] = cell;
        heap.push(next, candidate);
      }
    }
  }
  return {best, parent};
}

function trace(parent, start) {
  const path = [];
  let cell = start;
  while (cell !== -1) {
    path.push(cell);
    cell = parent[cell];
  }
  return path;
}

function roundMm(value) {
  return Math.round(value * 100) / 100;
}

function point(index, width) {
  return {x: index % width, y: Math.floor(index / width)};
}

// 评估整版纸料到外框的承载宽度是否全程达到 minBearingMm（毫米）。
export function evaluateBearing(board, minBearingMm) {
  if (!Number.isFinite(minBearingMm) || minBearingMm <= 0) {
    throw new Error("最小承载宽度须为正数（毫米）。");
  }
  const {width, height, pitchMm} = board;
  const total = width * height;
  const raw = board.rows.join("");
  const solid = new Uint8Array(total);
  for (let i = 0; i < total; i++) solid[i] = raw[i] === "o" ? 0 : 1;

  const bearingCells = cellBearing(solid, width, height);
  const rimCells = [];
  for (let index = 0; index < total; index++) {
    if (solid[index] && isRim(width, height, index % width, Math.floor(index / width))) {
      rimCells.push(index);
    }
  }
  const {best, parent} = widestPaths(solid, bearingCells, rimCells, width, height);
  const requiredCells = Math.ceil(minBearingMm / pitchMm - 1e-9);

  // 不达标纸格：非外圈、且到外框的最宽承载仍低于要求。best=0 即悬空纸片。
  const failingMask = new Uint8Array(total);
  for (let index = 0; index < total; index++) {
    if (!solid[index]) continue;
    const {x, y} = point(index, width);
    if (isRim(width, height, x, y)) continue;
    if (best[index] < requiredCells) failingMask[index] = 1;
  }

  // 先按四邻接把不达标格分成一张张纸片，再以各自的全程瓶颈描述颈口，
  // 避免两片互不相通、瓶颈值却相同的纸片被并成一组。
  const failures = connectedComponents(failingMask, width, height).map(cells => {
    const widthCells = Math.max(...cells.map(index => best[index]));
    const connected = widthCells > 0;
    // 取片内瓶颈最宽的代表格回溯其最宽路径，颈口是路径上承载等于全程瓶颈的格。
    const representative = cells.reduce((a, b) => (best[b] > best[a] ? b : a), cells[0]);
    const path = connected ? trace(parent, representative) : [];
    const neck = path
      .filter(index => bearingCells[index] === widthCells)
      .map(index => ({...point(index, width), widthMm: roundMm(bearingCells[index] * pitchMm)}));
    return {
      connected,
      cellCount: cells.length,
      cells: cells.map(index => point(index, width)),
      widthCells,
      widthMm: roundMm(widthCells * pitchMm),
      requiredMm: minBearingMm,
      neck,
      path: path.map(index => point(index, width)),
    };
  }).sort((a, b) => a.widthCells - b.widthCells || b.cellCount - a.cellCount);

  return {
    requiredMm: minBearingMm,
    pitchMm,
    requiredCells,
    allMeet: failures.length === 0,
    failures,
  };
}
