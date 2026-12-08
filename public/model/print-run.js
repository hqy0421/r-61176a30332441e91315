import {readBoard, serialiseBoard} from "./board.js";
import {recipe, words} from "../materials/recipes.js";
import {evaluateBearing} from "../analysis/bearing.js";

export const RUN_FORMAT = "stencilgap.proof-run/1";
export const STATUSES = ["planned", "pulled", "approved", "repeat"];
export const MAX_RUNS = 20;

// 确认门控：按归档原稿自身的格距和纸料要求查承载，不达标则禁止「已确认」。
// 用更粗的试版应另建记录确认；改工作稿格距不会替这份老记录重算。
export function approvalGate(record) {
  const board = readBoard(record.board);
  const setup = recipe(record.recipe);
  const result = evaluateBearing(board, setup.minBearingMm);
  if (result.allMeet) return {ok: true, board, setup, result};
  const worst = result.failures[0];
  const reason = !worst.connected
    ? "存在到不了外框的悬空纸片，无法确认这份试刷。"
    : `纸片到外框的最好连接只有 ${worst.widthMm} mm，低于纸料要求的 ${result.requiredMm} mm` +
      `（颈口在第 ${[...new Set(worst.neck.map(n => n.y + 1))].join("、")} 行附近），` +
      "原归档不允许确认；可用更粗的试版另作确认。";
  return {ok: false, board, setup, result, reason};
}

function stamp(value) {
  if (typeof value !== "string") {
    throw new Error("试刷记录缺少时间。");
  }
  const date = new Date(value);
  if (Number.isNaN(date.valueOf()) || date.toISOString() !== value) {
    throw new Error("试刷时间格式不正确。");
  }
  return value;
}

export function validKey(value) {
  return typeof value === "string" && /^[a-zA-Z\d_-]{2,48}$/.test(value);
}

export function readRun(record) {
  if (record?.format !== RUN_FORMAT || !validKey(record.id)) {
    throw new Error("无法识别这张试刷记录。");
  }
  const board = readBoard(record.board);
  const status = record.status;
  if (!STATUSES.includes(status)) {
    throw new Error("无法识别试刷状态。");
  }
  const created = stamp(record.created);
  const modified = stamp(record.modified);
  if (modified < created) {
    throw new Error("试刷的更新日期早于创建日期。");
  }
  const comment = words(record.comment, "试刷记录", 480, true);
  if (status === "repeat" && !comment) {
    throw new Error("需要重试时，请写下原因。");
  }
  return {
    format: RUN_FORMAT, id: record.id,
    board: JSON.parse(serialiseBoard(board)),
    recipe: recipe(record.recipe), created, modified, status, comment,
  };
}

export function recordRun(id, board, setup, when) {
  return readRun({
    format: RUN_FORMAT, id, board, recipe: setup,
    created: when.toISOString(), modified: when.toISOString(),
    status: "planned", comment: "",
  });
}

export function reviseRun(previous, patch, now) {
  const next = readRun({
    ...previous, status: patch.status, comment: patch.comment,
    modified: now.toISOString(),
  });
  if (next.status === "approved") {
    const gate = approvalGate(next);
    if (!gate.ok) throw new Error(gate.reason);
  }
  return next;
}

