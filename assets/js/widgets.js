/* Interactive mini-models for the experience & project cards. */
(function () {
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const C = { navy: '#0a2540', slate: '#425466', slate2: '#8898aa', blurple: '#635bff', cyan: '#00d4ff', orange: '#ff7a59', red: '#e5484d', green: '#0e9f6e', border: '#e3e8ee', bg: '#f6f9fc' };

  // Resize a canvas to its CSS box at device pixel ratio; returns 2D ctx in CSS pixels.
  function fit(canvas, cssH) {
    const w = canvas.clientWidth || canvas.parentElement.clientWidth;
    const h = cssH || canvas.clientHeight || +canvas.getAttribute('height');
    canvas.width = Math.round(w * DPR);
    canvas.height = Math.round(h * DPR);
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    return { ctx, w, h };
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  // Run a draw loop only while the element is on screen.
  function whenVisible(el, frame) {
    let on = false, last = 0;
    new IntersectionObserver(([e]) => {
      const was = on; on = e.isIntersecting;
      if (on && !was) { last = performance.now(); requestAnimationFrame(tick); }
    }).observe(el);
    function tick(now) {
      if (!on) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      frame(dt, now);
      requestAnimationFrame(tick);
    }
  }

  /* =======================================================
     1) Boeing — the CR bunk line from the Simio model, animated
        Discrete-event flow: panels → Pick_n_Panel → Minor/Floor assy (parallel)
        → Glue_Table → CR_SWIP → ToolStations (need a worker) → Wire_Table → WB1 → JoinTool → Bunk_Loading
     ======================================================= */
  (function lineSim() {
    const cvs = document.getElementById('line-sim');
    if (!cvs) return;
    const LW = 1000, LH = 400;                       // logical layout size
    const rand = (a, b) => a + Math.random() * (b - a);
    const KIND = { L: '#3b82f6', R: '#06b6d4', M: '#8b5cf6', F: '#f97316', B: '#22c55e' };
    // Station layout mirrors the CR line in the Simio facility view (rotated to run left → right).
    const S = {
      srcL: { label: 'L_Panels', x: 40, y: 120, type: 'source', every: 16, kind: 'L', to: 'pick', slot: 'A' },
      srcR: { label: 'R_Panels', x: 40, y: 280, type: 'source', every: 16, kind: 'R', to: 'pick', slot: 'B' },
      pick: { label: 'Pick_n_Panel', x: 145, y: 200, type: 'combine', proc: 10 },
      minor: { label: 'Minor_Assy', x: 255, y: 115, type: 'server', proc: 26 },
      floor: { label: 'Floor_Assy', x: 255, y: 285, type: 'server', proc: 28 },
      glue: { label: 'Glue_Table', x: 365, y: 200, type: 'combine', proc: 27 },
      swip: { label: 'CR_SWIP', x: 465, y: 200, type: 'buffer', cap: 8 },
      t11: { label: 'ToolStation1_1', x: 585, y: 55, type: 'tool', proc: 63 },
      t12: { label: 'ToolStation1_2', x: 585, y: 150, type: 'tool', proc: 63 },
      t21: { label: 'ToolStation2_1', x: 585, y: 250, type: 'tool', proc: 63 },
      t22: { label: 'ToolStation2_2', x: 585, y: 345, type: 'tool', proc: 63 },
      wire: { label: 'Wire_Table', x: 715, y: 200, type: 'server', proc: 24 },
      wb: { label: 'WB1', x: 800, y: 200, type: 'server', proc: 18 },
      join: { label: 'JoinTool', x: 880, y: 200, type: 'server', proc: 20 },
      sink: { label: 'Bunk_Loading', x: 955, y: 200, type: 'sink' },
    };
    const TOOLS = ['t11', 't12', 't21', 't22'];
    const NEXT = { minor: ['glue', 'A'], floor: ['glue', 'B'], wire: ['wb'], wb: ['join'], join: ['sink'] };
    TOOLS.forEach(t => { NEXT[t] = ['wire']; });
    const LINKS = [['srcL', 'pick'], ['srcR', 'pick'], ['pick', 'minor'], ['pick', 'floor'], ['minor', 'glue'], ['floor', 'glue'], ['glue', 'swip'],
      ...TOOLS.map(t => ['swip', t]), ...TOOLS.map(t => [t, 'wire']), ['wire', 'wb'], ['wb', 'join'], ['join', 'sink']];
    const QCAP = 3, PX_PER_MIN = 26, WALK_PX_PER_MIN = 34;
    const SCEN = { before: { tools: ['t11', 't21'], workers: 2 }, after: { tools: TOOLS, workers: 4 } };
    const inNode = s => [s.x - 26, s.y], outNode = s => [s.x + 26, s.y];
    const POOL = (i) => [455 + i * 22, 40];

    let mode = 'before', simT, done, doneLog, movers, workers, requests, running = true, nWorkers = 2;
    let speed = 45; // sim minutes per real second
    const ui = {
      out: document.getElementById('kpi-out'), uph: document.getElementById('kpi-uph'), bn: document.getElementById('kpi-bn'),
      wip: document.getElementById('kpi-wip'), clock: document.getElementById('sim-clock'), wc: document.getElementById('w-count'),
      run: document.getElementById('sim-run'), tip: document.getElementById('sim-tip'),
    };

    function reset(keepWorkers) {
      simT = 0; done = 0; doneLog = []; movers = []; requests = [];
      for (const [id, s] of Object.entries(S)) {
        Object.assign(s, { id, q: [], qA: [], qB: [], busy: null, blocked: null, inbound: 0, timer: rand(0, 4), busyT: 0, worker: null, closing: false });
        if (s.type === 'tool') s.enabled = SCEN[mode].tools.includes(id);
      }
      if (!keepWorkers) nWorkers = SCEN[mode].workers;
      workers = Array.from({ length: nWorkers }, (_, i) => ({ i, x: POOL(i)[0], y: POOL(i)[1], state: 'idle', st: null }));
      // start with WIP already in the line, as at shift start
      const put = (id, kind, slot) => (slot ? S[id]['q' + slot] : S[id].q).push({ kind });
      put('pick', 'L', 'A'); put('pick', 'R', 'B'); put('minor', 'M'); put('floor', 'F');
      put('glue', 'M', 'A'); put('glue', 'F', 'B');
      for (let i = 0; i < 3; i++) S.swip.q.push({ kind: 'B' });
      put('wire', 'B'); put('wb', 'B'); put('join', 'B');
      ui.wc.textContent = nWorkers;
      ui.uph.textContent = '…'; ui.uph.classList.remove('up');
    }

    // ---- movement along paths ----
    function send(ent, from, toId, slot) {
      const to = S[toId];
      const a = from.type === 'tool' || from.type === 'buffer' || from.type === 'server' || from.type === 'combine' || from.type === 'source' ? outNode(from) : [from.x, from.y];
      const b = inNode(to);
      const pts = [[from.x, from.y], a, b, [to.x, to.y]];
      let len = 0; const seg = [];
      for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); len += l; }
      to.inbound++;
      movers.push({ ent, pts, seg, len, d: 0, to, slot });
    }
    const room = (s, slot) => (slot ? s['q' + slot].length : s.q.length) + s.inbound < (s.cap || QCAP);
    function arrive(m) {
      const s = m.to; s.inbound--;
      if (s.type === 'sink') { done++; doneLog.push(simT); return; }
      if (s.type === 'tool') { s.busy = { ent: m.ent, rem: s.proc * rand(0.9, 1.1), dur: 0 }; s.busy.dur = s.busy.rem; requestWorker(s); return; }
      (m.slot ? s['q' + m.slot] : s.q).push(m.ent);
    }
    function requestWorker(s) { requests.push(s); }
    const workSpot = s => [s.x - 18, s.y - 22];

    function step(dt) {
      simT += dt;
      // sources
      for (const id of ['srcL', 'srcR']) {
        const s = S[id];
        s.timer -= dt;
        if (s.timer <= 0) {
          if (room(S[s.to], s.slot)) { send({ kind: s.kind }, s, s.to, s.slot); s.timer = s.every * rand(0.85, 1.15); s.blocked = null; }
          else s.blocked = true;
        }
      }
      // servers, combiners, tools
      for (const s of Object.values(S)) {
        if (s.type === 'source' || s.type === 'sink' || s.type === 'buffer') continue;
        if (s.busy) {
          const working = s.type !== 'tool' || (s.worker && s.worker.state === 'working');
          if (working && s.busy.rem > 0) { s.busy.rem -= dt; s.busyT += dt; }
          if (s.busy.rem <= 0) {
            if (s.type === 'tool' && s.worker) releaseWorker(s);   // the worker is free once the work is done
            // try to move the finished part downstream
            if (s.id === 'pick') {
              if (room(S.minor) && room(S.floor)) { send({ kind: 'M' }, s, 'minor'); send({ kind: 'F' }, s, 'floor'); s.busy = null; s.blocked = null; }
              else s.blocked = true;
            } else if (s.id === 'glue') {
              if (room(S.swip)) { send({ kind: 'B' }, s, 'swip'); s.busy = null; s.blocked = null; } else s.blocked = true;
            } else {
              const [nx, slot] = NEXT[s.id];
              if (room(S[nx], slot)) { send(s.busy.ent, s, nx, slot); s.busy = null; s.blocked = null; } else s.blocked = true;
            }
            if (!s.busy && s.type === 'tool' && s.closing) { s.enabled = false; s.closing = false; }
          }
        }
        if (!s.busy && s.type !== 'tool') {
          if (s.type === 'combine') {
            if (s.qA.length && s.qB.length) { s.qA.shift(); s.qB.shift(); s.busy = { ent: { kind: 'B' }, rem: s.proc * rand(0.9, 1.1) }; s.busy.dur = s.busy.rem; }
          } else if (s.q.length) { const e = s.q.shift(); s.busy = { ent: e, rem: s.proc * rand(0.9, 1.1) }; s.busy.dur = s.busy.rem; }
        }
      }
      // SWIP dispatches to free, open tool stations
      for (const t of TOOLS) {
        const s = S[t];
        if (S.swip.q.length && s.enabled && !s.closing && !s.busy && !s.inbound) send(S.swip.q.shift(), S.swip, t);
      }
      // workers: nearest free worker takes the oldest request
      for (let k = 0; k < requests.length; k++) {
        const s = requests[k];
        let best = null, bd = 1e9;
        for (const w of workers) {
          if (w.state !== 'idle' && w.state !== 'returning') continue;
          const [wx, wy] = workSpot(s), d = Math.hypot(w.x - wx, w.y - wy);
          if (d < bd) { bd = d; best = w; }
        }
        if (!best) break;
        best.state = 'walking'; best.st = s; s.worker = best;
        requests.splice(k--, 1);
      }
      for (const w of workers) {
        const tgt = w.state === 'walking' ? workSpot(w.st) : w.state === 'returning' ? POOL(w.i) : null;
        if (!tgt) continue;
        const dx = tgt[0] - w.x, dy = tgt[1] - w.y, d = Math.hypot(dx, dy), stepLen = WALK_PX_PER_MIN * dt;
        if (d <= stepLen) { w.x = tgt[0]; w.y = tgt[1]; w.state = w.state === 'walking' ? 'working' : 'idle'; }
        else { w.x += dx / d * stepLen; w.y += dy / d * stepLen; }
      }
      // parts on paths
      for (let i = movers.length - 1; i >= 0; i--) {
        const m = movers[i];
        m.d += PX_PER_MIN * dt;
        if (m.d >= m.len) { movers.splice(i, 1); arrive(m); }
      }
    }
    function releaseWorker(s) {
      const w = s.worker; s.worker = null;
      if (w) { w.state = 'returning'; w.st = null; }
    }

    // ---- KPIs ----
    const WARM = 240, WINDOW = 8 * 60;
    function kpis() {
      ui.out.textContent = done;
      const recent = doneLog.filter(t => t > Math.max(WARM, simT - WINDOW));
      const span = simT - Math.max(WARM, simT - WINDOW);
      if (simT > WARM + 150 && recent.length >= 2) {
        const uph = recent.length / span * 60;
        ui.uph.textContent = uph.toFixed(2);
        ui.uph.classList.toggle('up', uph > 1.95);
      } else ui.uph.textContent = '…';
      let best = null, bu = -1;
      for (const s of Object.values(S)) {
        if (!s.proc || (s.type === 'tool' && !s.enabled)) continue;
        const u = s.busyT / Math.max(1, simT);
        if (u > bu) { bu = u; best = s; }
      }
      // tool stations share one bottleneck: report the group's average when a tool station is the busiest
      if (simT < WARM) ui.bn.textContent = '…';
      else if (best && best.type === 'tool') {
        const open = TOOLS.map(t => S[t]).filter(s => s.enabled);
        ui.bn.textContent = `ToolStations ${Math.round(open.reduce((a, s) => a + s.busyT, 0) / open.length / Math.max(1, simT) * 100)}%`;
      } else ui.bn.textContent = best ? `${best.label} ${Math.round(bu * 100)}%` : '–';
      let wip = movers.length;
      for (const s of Object.values(S)) wip += s.q.length + s.qA.length + s.qB.length + (s.busy ? 1 : 0);
      ui.wip.textContent = wip;
      const day = Math.floor(simT / 1440) + 1, mins = (360 + simT) % 1440;
      ui.clock.textContent = `Day ${day} · ${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(Math.floor(mins % 60)).padStart(2, '0')}`;
    }

    // ---- drawing ----
    let view, scale, theme;
    function readTheme() {
      const cs = getComputedStyle(document.documentElement), dark = document.documentElement.dataset.theme === 'dark';
      theme = {
        dark, text: cs.getPropertyValue('--ink').trim() || '#0a2540', sub: cs.getPropertyValue('--slate-2').trim(),
        bg: dark ? '#0f1a2b' : '#ffffff', grid: dark ? 'rgba(255,255,255,.04)' : 'rgba(10,37,64,.045)',
        path: dark ? '#b98349' : '#9a6a3a', server: dark ? '#6b7484' : '#8a919c', tag: dark ? '#2b3445' : '#4b5059',
        node: dark ? '#8b94a3' : '#7d848f',
      };
    }
    function layout() {
      const w = cvs.clientWidth || cvs.parentElement.clientWidth;
      scale = w / LW;
      view = fit(cvs, Math.round(LH * scale));
    }
    function diamond(ctx, x, y, r, fill) {
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
    }
    function entityGlyph(ctx, x, y, kind, sz = 7) {
      ctx.fillStyle = KIND[kind]; ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 0.8; ctx.strokeRect(x - sz / 2, y - sz / 2, sz, sz);
    }
    function tag(ctx, s, text, x, y) {
      ctx.font = '600 11px Inter, sans-serif';
      const w = ctx.measureText(text).width + 10;
      ctx.fillStyle = theme.tag; rrect(ctx, x - w / 2, y, w, 16, 3); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 8.5);
    }
    let hover = null;
    function draw() {
      const { ctx } = view;
      ctx.save();
      ctx.scale(scale, scale);
      ctx.fillStyle = theme.bg; ctx.fillRect(0, 0, LW, LH);
      // facility grid
      ctx.strokeStyle = theme.grid; ctx.lineWidth = 1;
      for (let x = 0; x <= LW; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, LH); ctx.stroke(); }
      for (let y = 0; y <= LH; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(LW, y); ctx.stroke(); }
      // paths with direction markers
      for (const [a, b] of LINKS) {
        const A = S[a], B = S[b];
        if (B.type === 'tool' && !B.enabled) ctx.globalAlpha = .25;
        if (A.type === 'tool' && !A.enabled) ctx.globalAlpha = .25;
        const [x0, y0] = outNode(A), [x1, y1] = inNode(B);
        ctx.strokeStyle = theme.path; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        const ang = Math.atan2(y1 - y0, x1 - x0);
        for (const k of [0.35, 0.7]) {
          const px = x0 + (x1 - x0) * k, py = y0 + (y1 - y0) * k;
          ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
          ctx.fillStyle = '#3b9be8'; ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(-3, -3); ctx.lineTo(-3, 3); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }
      // stations
      for (const s of Object.values(S)) {
        const dim = s.type === 'tool' && !s.enabled;
        ctx.globalAlpha = dim ? .35 : 1;
        if (s.type !== 'source') { const [ix, iy] = inNode(s); diamond(ctx, ix, iy, 4.5, theme.node); }
        if (s.type !== 'sink') { const [ox, oy] = outNode(s); diamond(ctx, ox, oy, 4.5, '#2f8fe0'); }
        // queue line (green) above the object, with waiting parts
        if (s.type !== 'source' && s.type !== 'sink') {
          const qy = s.y - 19;
          ctx.strokeStyle = '#34c759'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(s.x - 22, qy); ctx.lineTo(s.x + 22, qy); ctx.stroke();
          const waiting = [...s.qA.map(e => e.kind), ...s.qB.map(e => e.kind), ...s.q.map(e => e.kind)];
          waiting.slice(0, 5).forEach((k, i) => entityGlyph(ctx, s.x + 18 - i * 9, qy - 6, k, 6.5));
          if (waiting.length > 5) { ctx.fillStyle = theme.sub; ctx.font = '600 9px Inter, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText('+' + (waiting.length - 5), s.x - 25, qy - 6); }
        }
        // body
        const w = 36, h = 22, x = s.x - w / 2, y = s.y - h / 2;
        let fill = theme.server;
        if (s.busy && s.busy.rem > 0 && (s.type !== 'tool' || (s.worker && s.worker.state === 'working'))) fill = '#22a447';
        if (s.blocked) fill = '#e0a100';
        if (s.type === 'source') fill = s.blocked ? '#e0a100' : '#22a447';
        if (s.type === 'buffer') fill = S.swip.q.length >= (S.swip.cap - 1) ? '#e0a100' : theme.server;
        ctx.fillStyle = fill; rrect(ctx, x, y, w, h, 3); ctx.fill();
        if (dim) { ctx.setLineDash([3, 3]); ctx.strokeStyle = theme.sub; ctx.lineWidth = 1.2; rrect(ctx, x, y, w, h, 3); ctx.stroke(); ctx.setLineDash([]); }
        if (hover === s) { ctx.strokeStyle = C.blurple; ctx.lineWidth = 2; rrect(ctx, x - 3, y - 3, w + 6, h + 6, 5); ctx.stroke(); }
        ctx.fillStyle = '#fff';
        if (s.type === 'sink') { ctx.fillRect(s.x - 8, s.y - 1.5, 12, 3); ctx.fillRect(s.x + 5, s.y - 6, 3, 12); }
        else if (s.type === 'buffer') { ctx.font = '700 11px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(S.swip.q.length + '/' + S.swip.cap, s.x, s.y + 0.5); }
        else { ctx.beginPath(); ctx.moveTo(s.x - 4, s.y - 6); ctx.lineTo(s.x + 6, s.y); ctx.lineTo(s.x - 4, s.y + 6); ctx.closePath(); ctx.fill(); }
        // progress sliver under busy servers
        if (s.busy && s.busy.dur) {
          const p = 1 - Math.max(0, s.busy.rem) / s.busy.dur;
          ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(x + 3, y + h - 4, (w - 6) * p, 2);
        }
        tag(ctx, s, s.label, s.x, s.y + 16);
        ctx.globalAlpha = 1;
        if (dim) { ctx.fillStyle = theme.sub; ctx.font = '600 10px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('closed', s.x + 34, s.y); }
      }
      // parts in motion
      for (const m of movers) {
        let d = m.d, i = 0;
        while (i < m.seg.length - 1 && d > m.seg[i]) { d -= m.seg[i]; i++; }
        const k = Math.min(1, d / (m.seg[i] || 1)), [ax, ay] = m.pts[i], [bx, by] = m.pts[i + 1];
        entityGlyph(ctx, ax + (bx - ax) * k, ay + (by - ay) * k, m.ent.kind);
      }
      // workers
      ctx.font = '600 9px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = theme.sub; ctx.fillText('Workers', 455 + (nWorkers - 1) * 11, 22);
      for (const w of workers) {
        ctx.fillStyle = w.state === 'working' ? '#1d4ed8' : '#3b82f6';
        ctx.beginPath(); ctx.arc(w.x, w.y - 6, 3.6, 0, 7); ctx.fill();
        rrect(ctx, w.x - 4.5, w.y - 1.5, 9, 9, 2.5); ctx.fill();
        if (w.state === 'walking') { ctx.strokeStyle = 'rgba(59,130,246,.35)'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(w.x, w.y); const t = workSpot(w.st); ctx.lineTo(t[0], t[1]); ctx.stroke(); ctx.setLineDash([]); }
      }
      // Simio-style output counter
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = theme.text; ctx.font = '700 20px Inter, sans-serif'; ctx.fillText('CR', 760, 52);
      ctx.font = '500 14px Inter, sans-serif'; ctx.fillText('Output:', 760, 78);
      ctx.fillStyle = '#2f6fe0'; ctx.font = '600 20px Inter, sans-serif'; ctx.fillText(String(done), 760, 102);
      // legend
      const leg = [['L', 'L panel'], ['R', 'R panel'], ['M', 'minor kit'], ['F', 'floor kit'], ['B', 'bunk']];
      ctx.font = '500 10.5px Inter, sans-serif'; ctx.textBaseline = 'middle';
      let lx = 20;
      for (const [k, t] of leg) { entityGlyph(ctx, lx + 3, 384, k, 7); ctx.fillStyle = theme.sub; ctx.fillText(t, lx + 11, 384.5); lx += ctx.measureText(t).width + 30; }
      ctx.restore();
    }

    // ---- interaction ----
    function stationAt(e) {
      const r = cvs.getBoundingClientRect(), x = (e.clientX - r.left) / scale, y = (e.clientY - r.top) / scale;
      return Object.values(S).find(s => Math.abs(x - s.x) < 24 && y > s.y - 16 && y < s.y + 34) || null;
    }
    cvs.addEventListener('mousemove', e => {
      hover = stationAt(e);
      cvs.style.cursor = hover && hover.type === 'tool' ? 'pointer' : 'default';
      if (!hover) { ui.tip.hidden = true; return; }
      const s = hover, util = s.proc ? Math.round(s.busyT / Math.max(1, simT) * 100) + '%' : '–';
      const q = s.q.length + s.qA.length + s.qB.length;
      let html = `<b>${s.label}</b>`;
      if (s.type === 'source') html += `<span>New ${s.kind === 'L' ? 'left' : 'right'} panel every ~${s.every} min</span>`;
      else if (s.type === 'sink') html += `<span>${done} bunks loaded</span>`;
      else if (s.type === 'buffer') html += `<span>Sequenced WIP buffer · ${S.swip.q.length}/${s.cap} waiting</span>`;
      else html += `<span>Process ${s.proc} min · utilization ${util} · queue ${q}</span>`;
      if (s.type === 'tool') html += `<span>${s.enabled ? (s.closing ? 'Closing after this job' : 'Needs a worker · click to close') : 'Closed · click to open'}</span>`;
      ui.tip.innerHTML = html;
      ui.tip.hidden = false;
      const wr = cvs.parentElement.getBoundingClientRect(), cr = cvs.getBoundingClientRect();
      ui.tip.style.left = Math.min(cr.left - wr.left + s.x * scale - 20, wr.width - 230) + cvs.parentElement.scrollLeft + 'px';
      ui.tip.style.top = (cr.top - wr.top + (s.y + 38) * scale) + 'px';
    });
    cvs.addEventListener('mouseleave', () => { hover = null; ui.tip.hidden = true; });
    cvs.addEventListener('click', e => {
      const s = stationAt(e);
      if (!s || s.type !== 'tool') return;
      if (!s.enabled) s.enabled = true;
      else if (s.busy || s.inbound) s.closing = !s.closing;
      else s.enabled = false;
      document.querySelectorAll('#line-seg button').forEach(x => x.classList.remove('active'));
    });
    document.querySelectorAll('#line-seg button').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('#line-seg button').forEach(x => x.classList.toggle('active', x === b));
      mode = b.dataset.mode; reset();
    }));
    ui.run.addEventListener('click', () => { running = !running; ui.run.textContent = running ? 'Pause' : 'Run'; });
    document.getElementById('sim-reset').addEventListener('click', () => reset(true));
    const sp = document.getElementById('sim-speed');
    sp.addEventListener('input', () => { speed = +sp.value; });
    speed = +sp.value;
    const setWorkers = n => {
      nWorkers = Math.max(1, Math.min(4, n));
      while (workers.length < nWorkers) { const i = workers.length; workers.push({ i, x: POOL(i)[0], y: POOL(i)[1], state: 'idle', st: null }); }
      while (workers.length > nWorkers) {
        const w = workers.pop();
        if (w.st) { const s = w.st; s.worker = null; requests.unshift(s); }
      }
      ui.wc.textContent = nWorkers;
      document.querySelectorAll('#line-seg button').forEach(x => x.classList.remove('active'));
    };
    document.getElementById('w-minus').addEventListener('click', () => setWorkers(nWorkers - 1));
    document.getElementById('w-plus').addEventListener('click', () => setWorkers(nWorkers + 1));

    readTheme(); layout(); reset();
    // headless check: run a scenario for `mins` simulated minutes and report throughput
    window.__line = { run(m, mins) { mode = m; reset(); while (simT < mins) step(0.5); kpis(); const t = doneLog.filter(x => x > WARM); return { out: done, uph: +(t.length / (simT - WARM) * 60).toFixed(3), busiest: ui.bn.textContent }; } };
    addEventListener('resize', () => { layout(); });
    addEventListener('themechange', () => { readTheme(); });
    whenVisible(cvs, dt => {
      if (running) {
        let left = dt * speed;
        while (left > 0) { const h = Math.min(0.5, left); step(h); left -= h; }
      }
      kpis();
      draw();
    });
  })();

  /* =======================================================
     2) Infineon — wafer test race
     ======================================================= */
  (function wafer() {
    const a = document.getElementById('wafer-a'), b = document.getElementById('wafer-b');
    if (!a) return;
    const S = 220, R = 100, D = 11;
    const dies = [];
    for (let y = -R; y < R; y += D) for (let x = -R; x < R; x += D) {
      const cx = x + D / 2, cy = y + D / 2;
      if (Math.hypot(cx, cy) < R - 6) dies.push({ x: x + S / 2, y: y + S / 2, bad: false });
    }
    // deterministic-ish defect pattern: an edge cluster plus a few random ones
    dies.forEach(d => {
      const ex = Math.hypot(d.x - S / 2, d.y - S / 2);
      d.bad = (ex > R - 22 && d.x > S * 0.62 && d.y < S * 0.45 && Math.random() < .6) || Math.random() < .035;
    });
    const LEGACY = 6, NEW = LEGACY * 0.53;
    let t = 0, running = false;
    const ta = document.getElementById('wafer-a-t'), tb = document.getElementById('wafer-b-t');
    function setup(c) { c.width = S * DPR; c.height = S * DPR; const x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); return x; }
    const xa = setup(a), xb = setup(b);
    function draw(ctx, dur, color) {
      const k = Math.min(1, t / dur), n = Math.floor(k * dies.length);
      ctx.clearRect(0, 0, S, S);
      const dark = document.documentElement.dataset.theme === 'dark';
      ctx.fillStyle = dark ? '#1d2a3f' : '#e9eef5'; ctx.beginPath(); ctx.arc(S / 2, S / 2, R, 0, 7); ctx.fill();
      ctx.strokeStyle = dark ? '#33445f' : '#cdd6e2'; ctx.lineWidth = 1.5; ctx.stroke();
      // wafer notch
      ctx.fillStyle = dark ? '#131d2e' : C.bg; ctx.beginPath(); ctx.arc(S / 2, S / 2 + R, 5, 0, 7); ctx.fill();
      dies.forEach((d, i) => {
        ctx.fillStyle = i < n ? (d.bad ? C.red : color) : (dark ? '#2b3a52' : '#fff');
        ctx.fillRect(d.x + 1, d.y + 1, D - 2, D - 2);
      });
      if (k < 1 && n < dies.length && running) {
        const d = dies[n];
        ctx.strokeStyle = C.navy; ctx.lineWidth = 2; ctx.strokeRect(d.x, d.y, D, D);
      }
      return k;
    }
    function render() {
      draw(xa, LEGACY, '#9fb0c3');
      const kb = draw(xb, NEW, C.blurple);
      ta.textContent = Math.min(100, t / LEGACY * 100).toFixed(0) + '%';
      tb.textContent = (Math.min(t, NEW) / LEGACY * 100).toFixed(0) + '%';
      tb.style.color = kb >= 1 ? C.green : '';
    }
    render();
    addEventListener('themechange', render);
    const btn = document.getElementById('wafer-run');
    btn.addEventListener('click', () => {
      t = 0; running = true; btn.disabled = true;
      let last = performance.now();
      (function tick(now) {
        t += (now - last) / 1000; last = now;
        render();
        if (t < LEGACY) requestAnimationFrame(tick);
        else { running = false; render(); btn.disabled = false; btn.textContent = 'Run again'; }
      })(last);
    });
    // auto-run once when first visible
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); setTimeout(() => btn.click(), 400); } }, { threshold: .6 });
    io.observe(a);
  })();

  /* =======================================================
     4) Crack detection — procedural sample + mask + report
     ======================================================= */
  (function crack() {
    const cvs = document.getElementById('crack');
    if (!cvs) return;
    const W = 560, H = 320, MM_PER_PX = 0.8;
    cvs.width = W * DPR; cvs.height = H * DPR;
    const ctx = cvs.getContext('2d'); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const bg = document.createElement('canvas'); bg.width = W; bg.height = H;
    const report = document.getElementById('crack-report').querySelectorAll('dd');
    const btnDetect = document.getElementById('crack-detect'), btnNew = document.getElementById('crack-new');
    let paths = [], busy = false;

    function rnd(a, b) { return a + Math.random() * (b - a); }
    function walk(x, y, heading, steps, w0) {
      const pts = [{ x, y, w: w0 }];
      for (let i = 0; i < steps; i++) {
        heading += rnd(-.28, .28);
        x += Math.cos(heading) * 6; y += Math.sin(heading) * 6;
        const taper = 1 - i / steps;
        pts.push({ x, y, w: Math.max(.6, w0 * (.45 + .55 * taper) * rnd(.75, 1.2)) });
        if (x < 4 || y < 4 || x > W - 4 || y > H - 4) break;
      }
      return pts;
    }
    function generate() {
      // concrete texture
      const b = bg.getContext('2d');
      const tone = rnd(168, 192);
      b.fillStyle = `rgb(${tone},${tone - 3},${tone - 8})`; b.fillRect(0, 0, W, H);
      for (let i = 0; i < 9000; i++) {
        const v = tone + rnd(-38, 30);
        b.fillStyle = `rgba(${v},${v - 4},${v - 10},${rnd(.3, .9)})`;
        b.fillRect(rnd(0, W), rnd(0, H), rnd(.6, 2.2), rnd(.6, 2.2));
      }
      for (let i = 0; i < 40; i++) {
        const v = tone + rnd(-25, 15);
        b.fillStyle = `rgba(${v},${v - 2},${v - 6},.55)`;
        b.beginPath(); b.ellipse(rnd(0, W), rnd(0, H), rnd(3, 9), rnd(2, 6), rnd(0, 3), 0, 7); b.fill();
      }
      // crack
      const w0 = rnd(2.2, 6);
      const main = walk(rnd(30, 110), rnd(90, 230), rnd(-.35, .35), Math.round(rnd(45, 75)), w0);
      paths = [main];
      const nb = Math.round(rnd(1, 3));
      for (let i = 0; i < nb; i++) {
        const p = main[Math.floor(rnd(.25, .8) * main.length)];
        paths.push(walk(p.x, p.y, rnd(-2.2, 2.2), Math.round(rnd(10, 22)), p.w * .6));
      }
      report.forEach(d => { d.textContent = '–'; d.className = ''; });
      drawBase();
    }
    function strokePaths(color, extra) {
      ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const p of paths) for (let i = 1; i < p.length; i++) {
        ctx.lineWidth = p[i].w + extra;
        ctx.beginPath(); ctx.moveTo(p[i - 1].x, p[i - 1].y); ctx.lineTo(p[i].x, p[i].y); ctx.stroke();
      }
    }
    function drawBase() {
      ctx.drawImage(bg, 0, 0);
      strokePaths('rgba(40,34,30,.95)', 0);
      strokePaths('rgba(20,16,14,.35)', 2.5);
    }
    function measure() {
      let len = 0, maxW = 0, minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      for (const p of paths) for (let i = 0; i < p.length; i++) {
        const q = p[i];
        minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y);
        maxW = Math.max(maxW, q.w);
        if (i) len += Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y);
      }
      const m = paths[0];
      const span = Math.hypot(m[m.length - 1].x - m[0].x, m[m.length - 1].y - m[0].y);
      return { len: len * MM_PER_PX, span: span * MM_PER_PX, maxW: maxW * MM_PER_PX, box: [minX - 10, minY - 10, maxX - minX + 20, maxY - minY + 20] };
    }
    function detect() {
      if (busy) return; busy = true; btnDetect.disabled = true;
      const t0 = performance.now(), m = measure();
      (function sweep(now) {
        const k = Math.min(1, (now - t0) / 700);
        drawBase();
        const y = k * H;
        const g = ctx.createLinearGradient(0, y - 40, 0, y);
        g.addColorStop(0, 'rgba(0,212,255,0)'); g.addColorStop(1, 'rgba(0,212,255,.35)');
        ctx.fillStyle = g; ctx.fillRect(0, y - 40, W, 40);
        ctx.fillStyle = C.cyan; ctx.fillRect(0, y - 1, W, 2);
        if (k < 1) return requestAnimationFrame(sweep);
        drawBase();
        ctx.fillStyle = 'rgba(10,37,64,.25)'; ctx.fillRect(0, 0, W, H);
        ctx.drawImage(bg, m.box[0], m.box[1], m.box[2], m.box[3], m.box[0], m.box[1], m.box[2], m.box[3]);
        strokePaths('rgba(99,91,255,.75)', 5);
        strokePaths('rgba(30,26,24,.95)', 0);
        ctx.strokeStyle = C.blurple; ctx.lineWidth = 2; ctx.strokeRect(...m.box);
        const conf = (0.86 + Math.random() * .11).toFixed(2);
        ctx.font = '600 12px "JetBrains Mono", monospace';
        const label = `crack ${conf}`, tw = ctx.measureText(label).width + 12;
        const ly = m.box[1] > 22 ? m.box[1] - 20 : m.box[1] + m.box[3];
        ctx.fillStyle = C.blurple; ctx.fillRect(m.box[0] - 1, ly, tw, 20);
        ctx.fillStyle = '#fff'; ctx.fillText(label, m.box[0] + 5, ly + 14);
        let sev = 'Low', cls = 'sev-low';
        if (m.maxW > 3.4 || m.len > 420) { sev = 'High'; cls = 'sev-high'; }
        else if (m.maxW > 2.2 || m.len > 300) { sev = 'Medium'; cls = 'sev-med'; }
        const vals = [m.len.toFixed(0) + ' mm', m.span.toFixed(0) + ' mm', m.maxW.toFixed(1) + ' mm', sev];
        report.forEach((d, i) => { d.textContent = vals[i]; d.className = i === 3 ? cls : ''; });
        busy = false; btnDetect.disabled = false;
      })(t0);
    }
    btnDetect.addEventListener('click', detect);
    btnNew.addEventListener('click', () => { if (!busy) generate(); });
    generate();
  })();
})();
