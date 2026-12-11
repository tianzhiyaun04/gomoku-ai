/**
 * engine.js — 五子棋核心引擎（棋型评估 + Alpha-Beta 搜索 + 迭代加深）
 * 纯原生 JavaScript，无任何依赖，可同时在浏览器和 Node.js 中运行。
 */
(function (global) {
  'use strict';

  var SIZE = 15;
  var N2 = SIZE * SIZE;
  var EMPTY = 0, BLACK = 1, WHITE = 2;
  var DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

  /* ---------------- 预计算：所有长度 ≥5 的直线 ---------------- */
  var LINES = [];
  var CELL_LINES = [];
  for (var c = 0; c < N2; c++) CELL_LINES.push([]);

  function addLine(list) {
    if (list.length < 5) return;
    LINES.push(list);
    for (var k = 0; k < list.length; k++) CELL_LINES[list[k]].push(list);
  }

  (function buildLines() {
    var x, y, l, k;
    for (y = 0; y < SIZE; y++) {
      l = [];
      for (x = 0; x < SIZE; x++) l.push(y * SIZE + x);
      addLine(l);
    }
    for (x = 0; x < SIZE; x++) {
      l = [];
      for (y = 0; y < SIZE; y++) l.push(y * SIZE + x);
      addLine(l);
    }
    for (k = -(SIZE - 5); k <= SIZE - 5; k++) {
      l = [];
      for (y = 0; y < SIZE; y++) {
        x = y + k;
        if (x >= 0 && x < SIZE) l.push(y * SIZE + x);
      }
      addLine(l);
    }
    for (k = 4; k <= 2 * SIZE - 6; k++) {
      l = [];
      for (y = 0; y < SIZE; y++) {
        x = k - y;
        if (x >= 0 && x < SIZE) l.push(y * SIZE + x);
      }
      addLine(l);
    }
  })();

  /* ---------------- 棋型评分表 ---------------- */
  /* 1 = 自己，0 = 空，2 = 对手或墙 */
  var PATTERNS = [
    ['11111', 10000000],   // 连五
    ['011110', 300000],    // 活四
    ['211110', 50000], ['011112', 50000],  // 冲四
    ['11011', 50000], ['10111', 50000], ['11101', 50000], // 跳冲四
    ['01110', 12000], ['010110', 12000], ['011010', 12000], // 活三
    ['001112', 2000], ['211100', 2000],  // 眠三
    ['010112', 2000], ['211010', 2000],
    ['011012', 2000], ['210110', 2000],
    ['10011', 2000], ['11001', 2000], ['10101', 2000],
    ['001100', 600], ['010100', 500], ['001010', 500], // 活二
    ['010010', 200], ['001000', 30]  // 单子 / 眠二
  ];

  function scoreString(s) {
    var score = 0;
    for (var k = 0; k < PATTERNS.length; k++) {
      var p = PATTERNS[k][0], v = PATTERNS[k][1];
      var idx = s.indexOf(p);
      while (idx !== -1) {
        score += v;
        idx = s.indexOf(p, idx + 1);
      }
    }
    return score;
  }

  function lineScore(board, line, me) {
    var s = '2';
    for (var k = 0; k < line.length; k++) {
      var v = board[line[k]];
      s += v === EMPTY ? '0' : (v === me ? '1' : '2');
    }
    return scoreString(s + '2');
  }

  /* ---------------- 基础工具 ---------------- */
  function createBoard() {
    return new Int8Array(N2);
  }

  function idx(x, y) {
    return y * SIZE + x;
  }

  function evaluate(board, me) {
    var total = 0;
    for (var k = 0; k < LINES.length; k++) total += lineScore(board, LINES[k], me);
    return total;
  }

  /** 返回从 i 出发、包含 i、连续同色的 >=5 个点（含 i）；否则 null */
  function getWinLine(board, i, p) {
    var x0 = i % SIZE, y0 = (i - x0) / SIZE;
    for (var d = 0; d < DIRS.length; d++) {
      var dx = DIRS[d][0], dy = DIRS[d][1];
      var cells = [i], s, x, y;
      for (s = 1; s <= 4; s++) {
        x = x0 + dx * s; y = y0 + dy * s;
        if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || board[y * SIZE + x] !== p) break;
        cells.push(y * SIZE + x);
      }
      for (s = 1; s <= 4; s++) {
        x = x0 - dx * s; y = y0 - dy * s;
        if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || board[y * SIZE + x] !== p) break;
        cells.unshift(y * SIZE + x);
      }
      if (cells.length >= 5) return cells;
    }
    return null;
  }

  function countStones(board) {
    var n = 0;
    for (var i = 0; i < N2; i++) if (board[i] !== EMPTY) n++;
    return n;
  }

  /** 候选点：任意已有棋子周围 2 格内的空点 */
  function genCandidates(board) {
    var out = [], found = false;
    for (var y = 0; y < SIZE; y++) {
      for (var x = 0; x < SIZE; x++) {
        if (board[y * SIZE + x] !== EMPTY) { found = true; continue; }
        var near = false;
        for (var dy = -2; dy <= 2 && !near; dy++) {
          var ny = y + dy;
          if (ny < 0 || ny >= SIZE) continue;
          for (var dx = -2; dx <= 2; dx++) {
            var nx = x + dx;
            if (nx < 0 || nx >= SIZE) continue;
            if (board[ny * SIZE + nx] !== EMPTY) { near = true; break; }
          }
        }
        if (near) out.push(y * SIZE + x);
      }
    }
    if (!found) return [Math.floor(N2 / 2)];
    return out;
  }

  /* ---------------- 着法排序 ---------------- */
  /** 粗排：邻域密度，仅用于筛掉明显无用的点 */
  function quickScore(board, i, mover) {
    var x0 = i % SIZE, y0 = (i - x0) / SIZE;
    var s = 0;
    for (var dy = -2; dy <= 2; dy++) {
      var y = y0 + dy;
      if (y < 0 || y >= SIZE) continue;
      for (var dx = -2; dx <= 2; dx++) {
        var x = x0 + dx;
        if (x < 0 || x >= SIZE) continue;
        if (dx === 0 && dy === 0) continue;
        var v = board[y * SIZE + x];
        if (v === EMPTY) continue;
        var w = 3 - Math.max(Math.abs(dx), Math.abs(dy));
        s += v === mover ? w * 2 : w;
      }
    }
    return s;
  }

  /** 精排：该点对双方棋型的增益 */
  function detailScore(board, i, mover) {
    var opp = mover === BLACK ? WHITE : BLACK;
    var lines = CELL_LINES[i];
    var s = 0;
    board[i] = mover;
    for (var k = 0; k < lines.length; k++) s += lineScore(board, lines[k], mover);
    board[i] = opp;
    for (k = 0; k < lines.length; k++) s += lineScore(board, lines[k], opp) * 0.9;
    board[i] = EMPTY;
    return s;
  }

  function now() {
    return (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
  }

  /* ---------------- 难度配置 ---------------- */
  var LEVELS = {
    easy:   { depth: 2, time: 400,  breadth: 6,  noise: 0.30 },
    normal: { depth: 4, time: 900,  breadth: 10, noise: 0.06 },
    hard:   { depth: 6, time: 1600, breadth: 10, noise: 0 }
  };

  var TIMEOUT = { name: 'timeout' };

  /* ---------------- 主搜索 ---------------- */
  function findBestMove(boardIn, player, levelKey) {
    var cfg = LEVELS[levelKey] || LEVELS.normal;
    var board = Int8Array.from(boardIn);
    var AI = player, HU = player === BLACK ? WHITE : BLACK;
    var start = now();
    var limit = cfg.time;
    var nodes = 0;

    var rootCands = genCandidates(board);
    if (!rootCands.length) return -1;
    if (countStones(board) === 0) return Math.floor(N2 / 2); // 空盘走天元

    // 1) 自己能一步成五 —— 直接赢
    for (var a = 0; a < rootCands.length; a++) {
      var m = rootCands[a];
      board[m] = AI;
      var w = getWinLine(board, m, AI);
      board[m] = EMPTY;
      if (w) return m;
    }

    // 2) 对手能一步成五 —— 必须堵（优先选同时能形成自己威胁的点）
    var blocks = [];
    for (var b = 0; b < rootCands.length; b++) {
      var m2 = rootCands[b];
      board[m2] = HU;
      var w2 = getWinLine(board, m2, HU);
      board[m2] = EMPTY;
      if (w2) blocks.push(m2);
    }
    if (blocks.length) {
      var pick = blocks[0], pickScore = -Infinity;
      for (var c2 = 0; c2 < blocks.length; c2++) {
        var sc = detailScore(board, blocks[c2], AI);
        if (sc > pickScore) { pickScore = sc; pick = blocks[c2]; }
      }
      return pick;
    }

    // 3) 常规搜索（增量评估）
    var curAI = evaluate(board, AI);
    var curHU = evaluate(board, HU);

    function place(i, p) {
      var lines = CELL_LINES[i];
      var bAI = [], bHU = [], k;
      for (k = 0; k < lines.length; k++) {
        bAI.push(lineScore(board, lines[k], AI));
        bHU.push(lineScore(board, lines[k], HU));
      }
      board[i] = p;
      for (k = 0; k < lines.length; k++) {
        curAI += lineScore(board, lines[k], AI) - bAI[k];
        curHU += lineScore(board, lines[k], HU) - bHU[k];
      }
      return [bAI, bHU, lines];
    }

    function unplace(i, before) {
      var bAI = before[0], bHU = before[1], lines = before[2];
      var aAI = [], aHU = [], k;
      for (k = 0; k < lines.length; k++) {
        aAI.push(lineScore(board, lines[k], AI));
        aHU.push(lineScore(board, lines[k], HU));
      }
      board[i] = EMPTY;
      for (k = 0; k < lines.length; k++) {
        curAI -= aAI[k] - bAI[k];
        curHU -= aHU[k] - bHU[k];
      }
    }

    function evalNow() {
      return curAI - 1.15 * curHU;
    }

    function checkTime() {
      if ((nodes & 31) === 0 && now() - start > limit) throw TIMEOUT;
    }

    function ordered(mover, breadth) {
      checkTime();
      var cands = genCandidates(board);
      var pre = [], k;
      for (k = 0; k < cands.length; k++) {
        pre.push([cands[k], quickScore(board, cands[k], mover)]);
      }
      pre.sort(function (p, q) { return q[1] - p[1]; });
      var top = [];
      for (k = 0; k < pre.length && k < 14; k++) top.push(pre[k][0]);

      var scored = [];
      for (k = 0; k < top.length; k++) {
        scored.push([top[k], detailScore(board, top[k], mover)]);
      }
      scored.sort(function (p, q) { return q[1] - p[1]; });
      var out = [];
      for (k = 0; k < scored.length && k < breadth; k++) out.push(scored[k][0]);
      return out;
    }

    function aiTurn(depth, alpha, beta) {
      nodes++;
      checkTime();
      if (depth === 0) return evalNow();
      var moves = ordered(AI, cfg.breadth);
      if (!moves.length) return evalNow();
      var best = -Infinity;
      for (var k = 0; k < moves.length; k++) {
        var m = moves[k];
        var before = place(m, AI);
        var val;
        if (getWinLine(board, m, AI)) val = 1e9 - (64 - depth);
        else val = huTurn(depth - 1, alpha, beta);
        unplace(m, before);
        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return best;
    }

    function huTurn(depth, alpha, beta) {
      nodes++;
      checkTime();
      if (depth === 0) return evalNow();
      var moves = ordered(HU, cfg.breadth);
      if (!moves.length) return evalNow();
      var best = Infinity;
      for (var k = 0; k < moves.length; k++) {
        var m = moves[k];
        var before = place(m, HU);
        var val;
        if (getWinLine(board, m, HU)) val = -1e9 + (64 - depth);
        else val = aiTurn(depth - 1, alpha, beta);
        unplace(m, before);
        if (val < best) best = val;
        if (best < beta) beta = best;
        if (alpha >= beta) break;
      }
      return best;
    }

    // 简单难度：随机性
    if (cfg.noise > 0 && Math.random() < cfg.noise) {
      var pool = ordered(AI, 5);
      if (pool.length > 1) return pool[1 + Math.floor(Math.random() * (pool.length - 1))];
    }

    var bestMove = rootCands[0];
    var bestVal = -Infinity;
    var firstMove = null;

    for (var d = 2; d <= cfg.depth; d += 2) {
      var alpha = -Infinity;
      var rootMoves = ordered(AI, d === 2 ? cfg.breadth + 4 : cfg.breadth);
      var localBest = null, localVal = -Infinity;
      try {
        for (var r = 0; r < rootMoves.length; r++) {
          var rm = rootMoves[r];
          var rb = place(rm, AI);
          var val;
          if (getWinLine(board, rm, AI)) val = 1e9;
          else val = huTurn(d - 1, alpha, Infinity);
          unplace(rm, rb);
          if (val > localVal) { localVal = val; localBest = rm; }
          if (val > alpha) alpha = val;
        }
      } catch (e) {
        if (e !== TIMEOUT) throw e;
        break;
      }
      if (localBest !== null) {
        if (firstMove === null) firstMove = localBest;
        bestMove = localBest;
        bestVal = localVal;
      }
      if (bestVal > 1e8) break;                 // 找到必胜，提前结束
      if (now() - start > limit * 0.55) break;  // 剩余时间不够搜更深
    }

    // 兜底：极端情况下返回第一个候选
    if (bestMove === null || bestMove === undefined) bestMove = firstMove !== null ? firstMove : rootCands[0];
    return bestMove;
  }

  var API = {
    SIZE: SIZE, EMPTY: EMPTY, BLACK: BLACK, WHITE: WHITE,
    createBoard: createBoard,
    idx: idx,
    evaluate: evaluate,
    getWinLine: getWinLine,
    genCandidates: genCandidates,
    findBestMove: findBestMove,
    LEVELS: LEVELS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  global.Gomoku = API;
})(typeof window !== 'undefined' ? window : globalThis);
