/**
 * main.js — 界面渲染与对局流程
 */
(function () {
  'use strict';

  var G = window.Gomoku;
  var SIZE = G.SIZE, EMPTY = G.EMPTY, BLACK = G.BLACK, WHITE = G.WHITE;

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');

  var el = {
    turnDot: document.getElementById('turnDot'),
    turnLabel: document.getElementById('turnLabel'),
    turnHint: document.getElementById('turnHint'),
    statMoves: document.getElementById('statMoves'),
    statTime: document.getElementById('statTime'),
    statThink: document.getElementById('statThink'),
    result: document.getElementById('result'),
    resultTitle: document.getElementById('resultTitle'),
    resultSub: document.getElementById('resultSub'),
    resultAgain: document.getElementById('resultAgain'),
    difficulty: document.getElementById('difficulty'),
    firstMove: document.getElementById('firstMove'),
    restart: document.getElementById('restart'),
    undo: document.getElementById('undo'),
    soundToggle: document.getElementById('soundToggle')
  };

  var state = {
    board: G.createBoard(),
    history: [],
    humanColor: BLACK,
    turn: BLACK,
    over: false,
    winLine: null,
    thinking: false,
    hover: -1,
    level: 'normal',
    startedAt: 0,
    elapsed: 0,
    lastThink: null,
    soundOn: true
  };

  var geo = { size: 0, pad: 0, cell: 0 };
  var winPulse = 0;
  var rafId = null;

  /* ---------------- 音效 ---------------- */
  var audioCtx = null;
  function playClick(color) {
    if (!state.soundOn) return;
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var t = audioCtx.currentTime;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(color === BLACK ? 460 : 350, t);
      osc.frequency.exponentialRampToValueAtTime(color === BLACK ? 220 : 170, t + 0.07);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.14, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.16);
    } catch (e) { /* 忽略音频异常 */ }
  }

  /* ---------------- 画布尺寸 ---------------- */
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var rect = canvas.getBoundingClientRect();
    var size = Math.max(240, Math.round(rect.width));
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    geo.size = size;
    geo.pad = Math.round(size * 0.062);
    geo.cell = (size - geo.pad * 2) / (SIZE - 1);
    draw();
  }

  function cx(x) { return geo.pad + x * geo.cell; }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /* ---------------- 绘制 ---------------- */
  function drawBoard() {
    var s = geo.size, pad = geo.pad, cell = geo.cell;

    ctx.clearRect(0, 0, s, s);

    var bg = ctx.createLinearGradient(0, 0, s, s);
    bg.addColorStop(0, '#f2d9ab');
    bg.addColorStop(0.45, '#e9c992');
    bg.addColorStop(1, '#d8ae72');
    ctx.fillStyle = bg;
    roundRect(ctx, 0, 0, s, s, s * 0.022);
    ctx.fill();

    // 木纹质感
    ctx.save();
    ctx.globalAlpha = 0.055;
    ctx.strokeStyle = '#8a5a24';
    ctx.lineWidth = 1;
    for (var i = 0; i < 26; i++) {
      var y = (i / 26) * s + ((i * 37) % 11);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(s * 0.3, y + 6, s * 0.6, y - 7, s, y + 2);
      ctx.stroke();
    }
    ctx.restore();

    // 内阴影边框
    ctx.save();
    var vig = ctx.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s * 0.75);
    vig.addColorStop(0, 'rgba(120,70,20,0)');
    vig.addColorStop(1, 'rgba(120,70,20,0.16)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, s, s);
    ctx.restore();

    // 网格
    ctx.save();
    ctx.strokeStyle = 'rgba(101, 65, 24, 0.62)';
    ctx.lineWidth = Math.max(1, cell * 0.032);
    ctx.beginPath();
    for (var k = 0; k < SIZE; k++) {
      var p = pad + k * cell;
      ctx.moveTo(pad, p); ctx.lineTo(pad + cell * (SIZE - 1), p);
      ctx.moveTo(p, pad); ctx.lineTo(p, pad + cell * (SIZE - 1));
    }
    ctx.stroke();
    ctx.restore();

    // 星位
    ctx.save();
    ctx.fillStyle = 'rgba(90, 57, 20, 0.8)';
    var stars = [[3, 3], [11, 3], [3, 11], [11, 11], [7, 7]];
    for (var st = 0; st < stars.length; st++) {
      ctx.beginPath();
      ctx.arc(cx(stars[st][0]), cx(stars[st][1]), cell * 0.078, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 坐标
    ctx.save();
    ctx.fillStyle = 'rgba(101, 65, 24, 0.55)';
    ctx.font = '500 ' + Math.round(cell * 0.32) + "px 'Helvetica Neue', Arial, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var q = 0; q < SIZE; q++) {
      var label = String.fromCharCode(65 + q);
      ctx.fillText(label, cx(q), pad + cell * (SIZE - 1) + geo.pad * 0.62);
      ctx.fillText(String(q + 1), pad - geo.pad * 0.6, cx(q));
    }
    ctx.restore();
  }

  function drawStone(x, y, color, alpha) {
    var px = cx(x), py = cx(y), r = geo.cell * 0.44;
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;

    ctx.beginPath();
    ctx.arc(px, py + r * 0.1, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(60, 38, 12, 0.28)';
    ctx.fill();

    var g = ctx.createRadialGradient(px - r * 0.36, py - r * 0.42, r * 0.08, px, py, r * 1.06);
    if (color === BLACK) {
      g.addColorStop(0, '#7b8290');
      g.addColorStop(0.28, '#3b414a');
      g.addColorStop(0.75, '#16191e');
      g.addColorStop(1, '#08090b');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, '#f6f7f8');
      g.addColorStop(0.86, '#d7dbe1');
      g.addColorStop(1, '#bcc2ca');
    }
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.lineWidth = Math.max(0.6, r * 0.06);
    ctx.strokeStyle = color === BLACK ? 'rgba(0,0,0,0.55)' : 'rgba(150,156,166,0.55)';
    ctx.stroke();
    ctx.restore();
  }

  function drawLastMark(i) {
    var x = i % SIZE, y = (i - x) / SIZE;
    var px = cx(x), py = cx(y), r = geo.cell * 0.16;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.strokeStyle = state.board[i] === BLACK ? 'rgba(240, 200, 130, 0.95)' : 'rgba(190, 90, 60, 0.9)';
    ctx.lineWidth = Math.max(1.2, r * 0.55);
    ctx.stroke();
    ctx.restore();
  }

  function drawWinLine() {
    if (!state.winLine) return;
    var a = state.winLine[0], b = state.winLine[state.winLine.length - 1];
    var x1 = cx(a % SIZE), y1 = cx(Math.floor(a / SIZE));
    var x2 = cx(b % SIZE), y2 = cx(Math.floor(b / SIZE));
    var pulse = 0.55 + 0.35 * Math.sin(winPulse / 260);

    ctx.save();
    ctx.strokeStyle = 'rgba(248, 113, 113, ' + pulse.toFixed(3) + ')';
    ctx.lineWidth = Math.max(3, geo.cell * 0.13);
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(248, 113, 113, 0.7)';
    ctx.shadowBlur = geo.cell * 0.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    drawBoard();
    for (var i = 0; i < state.board.length; i++) {
      if (state.board[i] === EMPTY) continue;
      drawStone(i % SIZE, Math.floor(i / SIZE), state.board[i]);
    }
    if (state.hover >= 0 && state.board[state.hover] === EMPTY && !state.over && !state.thinking
        && state.turn === state.humanColor) {
      drawStone(state.hover % SIZE, Math.floor(state.hover / SIZE), state.humanColor, 0.38);
    }
    if (state.history.length) drawLastMark(state.history[state.history.length - 1].i);
    drawWinLine();
  }

  function startPulse() {
    stopPulse();
    var loop = function () {
      winPulse += 16;
      draw();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }
  function stopPulse() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  /* ---------------- 状态展示 ---------------- */
  function fmtTime(ms) {
    var s = Math.floor(ms / 1000);
    var m = Math.floor(s / 60);
    var ss = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
  }

  function updateStatus() {
    var dot = el.turnDot;
    dot.classList.toggle('white', state.turn === WHITE);

    if (state.over) {
      dot.style.visibility = 'hidden';
    } else {
      dot.style.visibility = 'visible';
    }

    if (state.over) {
      el.turnLabel.textContent = '本局结束';
      el.turnHint.textContent = '点击「重新开始」或「再来一局」继续';
    } else if (state.thinking) {
      el.turnLabel.textContent = 'AI 正在思考…';
      el.turnHint.textContent = '难度：' + levelName(state.level);
    } else if (state.turn === state.humanColor) {
      el.turnLabel.textContent = '轮到你落子';
      el.turnHint.textContent = '你执' + (state.humanColor === BLACK ? '黑' : '白') + ' · 第 ' + (state.history.length + 1) + ' 手';
    } else {
      el.turnLabel.textContent = 'AI 回合';
      el.turnHint.textContent = '难度：' + levelName(state.level);
    }

    el.statMoves.textContent = state.history.length;
    el.statTime.textContent = fmtTime(state.elapsed);
    el.statThink.textContent = state.lastThink === null ? '—' : (state.lastThink / 1000).toFixed(1) + 's';
    el.undo.disabled = state.thinking || state.history.length === 0;
  }

  function levelName(k) {
    return k === 'easy' ? '简单' : k === 'hard' ? '困难' : '普通';
  }

  /* ---------------- 计时 ---------------- */
  setInterval(function () {
    if (state.startedAt && !state.over) {
      state.elapsed = Date.now() - state.startedAt;
      el.statTime.textContent = fmtTime(state.elapsed);
    }
  }, 250);

  /* ---------------- 对局流程 ---------------- */
  function reset() {
    gameId++;
    stopPulse();
    state.board = G.createBoard();
    state.history = [];
    state.turn = BLACK;
    state.over = false;
    state.winLine = null;
    state.thinking = false;
    state.hover = -1;
    state.startedAt = 0;
    state.elapsed = 0;
    state.lastThink = null;
    el.result.hidden = true;
    el.resultTitle.className = 'result-title';
    updateStatus();
    draw();
    if (state.humanColor === WHITE) scheduleAI();
  }

  function place(i) {
    if (state.over || state.board[i] !== EMPTY) return false;
    var color = state.turn;
    state.board[i] = color;
    state.history.push({ i: i, color: color });
    playClick(color);
    if (!state.startedAt) state.startedAt = Date.now();

    var win = G.getWinLine(state.board, i, color);
    if (win) {
      state.winLine = win;
      finish(color);
      return true;
    }
    if (state.history.length >= SIZE * SIZE) {
      finish(0);
      return true;
    }

    state.turn = 3 - color;
    updateStatus();
    draw();
    if (state.turn !== state.humanColor) scheduleAI();
    return true;
  }

  function finish(winner) {
    state.over = true;
    state.thinking = false;
    state.elapsed = state.startedAt ? Date.now() - state.startedAt : 0;

    var title, sub, cls;
    if (winner === 0) {
      title = '平局';
      sub = '棋盘已满，势均力敌';
      cls = 'draw';
    } else if (winner === state.humanColor) {
      title = '你赢了';
      sub = '用时 ' + fmtTime(state.elapsed) + ' · 共 ' + state.history.length + ' 手';
      cls = 'win';
    } else {
      title = '你输了';
      sub = '再来一局，换个思路试试';
      cls = 'lose';
    }
    el.resultTitle.textContent = title;
    el.resultTitle.className = 'result-title ' + cls;
    el.resultSub.textContent = sub;
    el.result.hidden = false;

    updateStatus();
    draw();
    if (winner !== 0) startPulse();
  }

  var gameId = 0;

  function scheduleAI() {
    var id = gameId;
    state.thinking = true;
    updateStatus();
    setTimeout(function () {
      if (id !== gameId) return;   // 已重开新局，丢弃过期任务
      runAI();
    }, 60);
  }

  function runAI() {
    if (state.over) { state.thinking = false; updateStatus(); return; }
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    var move = G.findBestMove(state.board, state.turn, state.level);
    var t1 = (window.performance && performance.now) ? performance.now() : Date.now();
    state.lastThink = Math.round(t1 - t0);
    state.thinking = false;
    if (move >= 0 && state.board[move] === EMPTY) {
      place(move);
    } else {
      updateStatus();
      draw();
    }
  }

  function undo() {
    if (state.thinking || !state.history.length) return;
    stopPulse();
    state.over = false;
    state.winLine = null;
    el.result.hidden = true;

    // 撤销最后一手；若那是 AI 的一手，则连同自己的一手一起撤销
    var last = state.history.pop();
    state.board[last.i] = EMPTY;
    if (last.color !== state.humanColor && state.history.length) {
      var mine = state.history.pop();
      state.board[mine.i] = EMPTY;
    }
    state.turn = state.humanColor;
    if (!state.history.length) { state.startedAt = 0; state.elapsed = 0; }
    updateStatus();
    draw();
    // 人执白时棋盘被撤空，让 AI 重新开局
    if (!state.history.length && state.humanColor === WHITE) {
      state.turn = BLACK;
      updateStatus();
      draw();
      scheduleAI();
    }
  }

  /* ---------------- 交互 ---------------- */
  function hitTest(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    var px = clientX - rect.left;
    var py = clientY - rect.top;
    var gx = Math.round((px - geo.pad) / geo.cell);
    var gy = Math.round((py - geo.pad) / geo.cell);
    if (gx < 0 || gx >= SIZE || gy < 0 || gy >= SIZE) return -1;
    var dx = px - (geo.pad + gx * geo.cell);
    var dy = py - (geo.pad + gy * geo.cell);
    if (Math.sqrt(dx * dx + dy * dy) > geo.cell * 0.62) return -1;
    return G.idx(gx, gy);
  }

  canvas.addEventListener('pointerdown', function (e) {
    if (state.over || state.thinking || state.turn !== state.humanColor) return;
    var i = hitTest(e.clientX, e.clientY);
    if (i < 0) return;
    if (place(i)) {
      state.hover = -1;
    }
  });

  canvas.addEventListener('pointermove', function (e) {
    if (state.over || state.thinking || state.turn !== state.humanColor) {
      if (state.hover !== -1) { state.hover = -1; draw(); }
      return;
    }
    var i = hitTest(e.clientX, e.clientY);
    if (i !== state.hover) {
      state.hover = i;
      canvas.style.cursor = i >= 0 && state.board[i] === EMPTY ? 'pointer' : 'default';
      draw();
    }
  });

  canvas.addEventListener('pointerleave', function () {
    if (state.hover !== -1) { state.hover = -1; draw(); }
  });

  el.difficulty.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-level]');
    if (!btn) return;
    state.level = btn.dataset.level;
    Array.prototype.forEach.call(el.difficulty.children, function (b) {
      b.classList.toggle('active', b === btn);
    });
    updateStatus();
  });

  el.firstMove.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-first]');
    if (!btn) return;
    var humanFirst = btn.dataset.first === 'human';
    state.humanColor = humanFirst ? BLACK : WHITE;
    Array.prototype.forEach.call(el.firstMove.children, function (b) {
      b.classList.toggle('active', b === btn);
    });
    reset();
  });

  el.restart.addEventListener('click', reset);
  el.resultAgain.addEventListener('click', reset);
  el.undo.addEventListener('click', undo);
  el.soundToggle.addEventListener('change', function () {
    state.soundOn = el.soundToggle.checked;
  });

  window.addEventListener('keydown', function (e) {
    if (e.key === 'u' || e.key === 'U') undo();
    if (e.key === 'r' || e.key === 'R') reset();
  });

  window.addEventListener('resize', resize);
  if (window.ResizeObserver) {
    new ResizeObserver(function () { resize(); }).observe(canvas);
  }

  /* ---------------- 启动 ---------------- */
  resize();
  updateStatus();
})();
