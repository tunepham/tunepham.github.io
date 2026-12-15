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
     1) Boeing — line balancing discrete-event simulation
     ======================================================= */
  (function lineSim() {
    const cvs = document.getElementById('line-sim');
    if (!cvs) return;
    const TAKT = 48;
    const MODES = {
      before: [
        { name: 'Seat frame', ct: 42, n: 1 }, { name: 'Wiring', ct: 58, n: 1 }, { name: 'Panels', ct: 36, n: 1 },
        { name: 'Upholstery', ct: 61, n: 1 }, { name: 'Trim', ct: 40, n: 1 }, { name: 'QA + pack', ct: 55, n: 1 },
      ],
      after: [
        { name: 'Seat frame', ct: 44, n: 1 }, { name: 'Wiring', ct: 90, n: 2 }, { name: 'Panels', ct: 42, n: 1 },
        { name: 'Upholstery', ct: 91.6, n: 2 }, { name: 'Trim', ct: 43, n: 1 }, { name: 'QA + pack', ct: 89, n: 2 },
      ],
    };
    const CAP = 5, SPEED = 40, WARM = 60;
    let mode = "before", st, simT, done, doneAfterWarm, view = fit(cvs, 260);
    const uphEl = document.getElementById('kpi-uph'), ctEl = document.getElementById('kpi-ct'), bnEl = document.getElementById('kpi-bn');

    function reset() {
      st = MODES[mode].map(s => ({ ...s, eff: s.ct / s.n, q: 0, srv: Array.from({ length: s.n }, () => ({ busy: false, rem: 0, dur: 1 })) }));
      // pre-fill buffers a bit so the line isn't empty
      st.forEach((s, i) => { if (i) s.q = 1; });
      simT = 0; done = 0; doneAfterWarm = 0;
      const worst = Math.max(...st.map(s => s.eff));
      ctEl.textContent = worst.toFixed(1) + 's';
      const over = st.filter(s => s.eff > TAKT).length;
      bnEl.textContent = over;
      bnEl.classList.toggle('up', over === 0);
      uphEl.textContent = '…';
      uphEl.classList.remove('up');
    }
    function step(dt) {
      const sdt = dt * SPEED;
      simT += sdt;
      for (let i = st.length - 1; i >= 0; i--) {
        const s = st[i];
        for (const v of s.srv) {
          if (!v.busy) continue;
          v.rem -= sdt;
          if (v.rem > 0) continue;
          if (i === st.length - 1) { v.busy = false; done++; if (simT > WARM) doneAfterWarm++; }
          else if (st[i + 1].q < CAP) { st[i + 1].q++; v.busy = false; }
          else v.rem = 0; // blocked
        }
        for (const v of s.srv) {
          if (v.busy) continue;
          if (i === 0 || s.q > 0) {
            if (i > 0) s.q--;
            v.busy = true; v.dur = s.ct * (0.92 + Math.random() * 0.16); v.rem = v.dur;
          }
        }
      }
      if (simT > WARM + 90) {
        const uph = doneAfterWarm / (simT - WARM) * 3600;
        uphEl.textContent = uph.toFixed(1);
        uphEl.classList.toggle('up', mode === 'after');
      }
    }
    function draw() {
      const { ctx, w, h } = view;
      ctx.clearRect(0, 0, w, h);
      // Layout: header row, bar chart (takt label in its own right gutter), flow row, names.
      const n = st.length, pad = 16, GUT = 60;
      const chartR = w - pad - GUT, colW = (chartR - pad) / n;
      const barTop = 48, barBot = 132, maxCT = 70;
      const yOf = v => barBot - (v / maxCT) * (barBot - barTop);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left'; ctx.fillStyle = C.slate2; ctx.font = '500 11px Inter, sans-serif';
      ctx.fillText('Effective cycle time per station', pad, 16);
      ctx.textAlign = 'right'; ctx.fillText(`finished: ${done}`, w - pad, 16);
      // takt line sits behind the bars; its label lives in the right gutter
      const ty = yOf(TAKT);
      ctx.strokeStyle = C.orange; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(pad, ty); ctx.lineTo(chartR + 4, ty); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.orange; ctx.font = '600 11px Inter, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText('takt', chartR + 10, ty - 2);
      ctx.fillText(`${TAKT}s`, chartR + 10, ty + 11);

      const fy = 166, boxW = Math.min(56, colW * .72), boxH = 44;
      const sq = Math.max(3, Math.min(6, (boxW - 2 * (CAP - 1)) / CAP));
      // one font size for all station names: the largest that fits every column
      let fs = 10.5;
      ctx.font = `500 ${fs}px Inter, sans-serif`;
      while (fs > 7 && st.some(x => ctx.measureText(x.name).width > colW - 6)) { fs -= 0.5; ctx.font = `500 ${fs}px Inter, sans-serif`; }
      st.forEach((s, i) => {
        const cx = pad + colW * i + colW / 2, bw = Math.min(40, colW * .55);
        const over = s.eff > TAKT;
        const top = yOf(s.eff);
        const g = ctx.createLinearGradient(0, top, 0, barBot);
        g.addColorStop(0, over ? C.red : C.blurple); g.addColorStop(1, over ? '#ff9b9e' : C.cyan);
        ctx.fillStyle = g; rrect(ctx, cx - bw / 2, top, bw, barBot - top, 4); ctx.fill();
        // value label inside the top of the bar
        const fsV = Math.min(11, bw / 3.2);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `700 ${fsV}px Inter, sans-serif`;
        const lbl = s.eff.toFixed(s.eff % 1 ? 1 : 0) + (ctx.measureText(s.eff.toFixed(s.eff % 1 ? 1 : 0) + 's').width < bw - 4 ? 's' : '');
        ctx.fillText(lbl, cx, top + fsV + 4);

        // flow row
        const bx = cx - boxW / 2;
        for (let k = 0; k < s.q; k++) {
          ctx.fillStyle = k >= CAP - 1 ? C.red : C.slate2;
          ctx.fillRect(bx + k * (sq + 2), fy - sq - 5, sq, sq);
        }
        s.srv.forEach((v, j) => {
          const sh = (boxH - (s.n - 1) * 4) / s.n, sy = fy + j * (sh + 4);
          ctx.fillStyle = '#fff'; rrect(ctx, bx, sy, boxW, sh, 6); ctx.fill();
          ctx.strokeStyle = over ? 'rgba(229,72,77,.5)' : C.border; ctx.lineWidth = 1; ctx.stroke();
          if (v.busy) {
            const p = 1 - Math.max(0, v.rem) / v.dur;
            ctx.fillStyle = v.rem <= 0 ? 'rgba(229,72,77,.25)' : 'rgba(99,91,255,.16)';
            rrect(ctx, bx, sy, boxW * Math.min(1, p), sh, 6); ctx.fill();
            ctx.fillStyle = v.rem <= 0 ? C.red : C.blurple;
            ctx.beginPath(); ctx.arc(bx + boxW / 2, sy + sh / 2, Math.min(6, sh / 3), 0, 7); ctx.fill();
          }
        });
        if (i < n - 1) {
          ctx.strokeStyle = C.slate2; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(bx + boxW + 3, fy + boxH / 2); ctx.lineTo(bx + colW - 3, fy + boxH / 2); ctx.stroke();
        }
        // station name, shrunk to fit its column; parallel stations get a second line
        ctx.font = `500 ${fs}px Inter, sans-serif`;
        ctx.fillStyle = C.slate; ctx.textAlign = 'center';
        ctx.fillText(s.name, cx, fy + boxH + 16);
        if (s.n > 1) {
          ctx.fillStyle = C.green; ctx.font = `700 ${Math.min(10, fs)}px Inter, sans-serif`;
          ctx.fillText(`×${s.n} parallel`, cx, fy + boxH + 30);
        }
      });
    }
    reset();
    document.querySelectorAll('#line-seg button').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('#line-seg button').forEach(x => x.classList.toggle('active', x === b));
      mode = b.dataset.mode; reset();
    }));
    addEventListener('resize', () => { view = fit(cvs, 260); });
    whenVisible(cvs, dt => { step(dt); draw(); });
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
      ctx.fillStyle = '#e9eef5'; ctx.beginPath(); ctx.arc(S / 2, S / 2, R, 0, 7); ctx.fill();
      ctx.strokeStyle = '#cdd6e2'; ctx.lineWidth = 1.5; ctx.stroke();
      // wafer notch
      ctx.fillStyle = C.bg; ctx.beginPath(); ctx.arc(S / 2, S / 2 + R, 5, 0, 7); ctx.fill();
      dies.forEach((d, i) => {
        ctx.fillStyle = i < n ? (d.bad ? C.red : color) : '#fff';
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
     3) Purdue Flexi Lab — turbofan with spool inertia
     ======================================================= */
  (function fan() {
    const cvs = document.getElementById('fan');
    if (!cvs) return;
    let view = fit(cvs, 240);
    const thr = document.getElementById('throttle'), pill = document.getElementById('n1-pill');
    let n1 = 0, ang = 0;
    const BLADES = 22;
    function draw() {
      const { ctx, w, h } = view, cx = w / 2, cy = h / 2, R = Math.min(h * .44, w * .3);
      ctx.clearRect(0, 0, w, h);
      // nacelle
      const ng = ctx.createRadialGradient(cx, cy, R * .9, cx, cy, R * 1.18);
      ng.addColorStop(0, '#2a3f58'); ng.addColorStop(.5, '#c7d2df'); ng.addColorStop(1, '#eef2f7');
      ctx.fillStyle = ng; ctx.beginPath(); ctx.arc(cx, cy, R * 1.18, 0, 7); ctx.fill();
      ctx.fillStyle = '#13263d'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
      // motion blur disc at speed
      const blur = Math.min(1, n1 / 70);
      ctx.save(); ctx.translate(cx, cy);
      for (let i = 0; i < BLADES; i++) {
        ctx.save(); ctx.rotate(ang + i * Math.PI * 2 / BLADES);
        const bg = ctx.createLinearGradient(0, 0, R, 0);
        bg.addColorStop(0, '#8fa3ba'); bg.addColorStop(1, '#d7e0ea');
        ctx.fillStyle = bg; ctx.globalAlpha = 1 - blur * .75;
        ctx.beginPath();
        ctx.moveTo(R * .22, -3);
        ctx.quadraticCurveTo(R * .6, -R * .16, R * .97, -R * .05);
        ctx.lineTo(R * .97, R * .07);
        ctx.quadraticCurveTo(R * .6, -R * .02, R * .22, 6);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = blur * .55;
      const dg = ctx.createRadialGradient(0, 0, R * .2, 0, 0, R);
      dg.addColorStop(0, '#9fb0c3'); dg.addColorStop(1, '#5b708a');
      ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(0, 0, R * .97, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
      // spinner with swirl mark
      ctx.rotate(ang);
      const sg = ctx.createRadialGradient(-R * .06, -R * .06, 2, 0, 0, R * .22);
      sg.addColorStop(0, '#ffffff'); sg.addColorStop(1, '#9aa9bb');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, R * .22, 0, 7); ctx.fill();
      ctx.strokeStyle = C.navy; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, R * .12, 0, Math.PI * .9); ctx.stroke();
      ctx.restore();
      // N1 gauge
      const gx = w - 56, gy = h - 50, gr = 32;
      ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.strokeStyle = C.border; ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * .75, Math.PI * 2.25); ctx.stroke();
      ctx.strokeStyle = C.blurple; ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * .75, Math.PI * (.75 + 1.5 * n1 / 100)); ctx.stroke();
      ctx.strokeStyle = C.orange; ctx.lineWidth = 2;
      const ta = Math.PI * (.75 + 1.5 * thr.value / 100);
      ctx.beginPath(); ctx.moveTo(gx + Math.cos(ta) * (gr - 7), gy + Math.sin(ta) * (gr - 7)); ctx.lineTo(gx + Math.cos(ta) * (gr + 7), gy + Math.sin(ta) * (gr + 7)); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = C.navy; ctx.font = '600 13px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(Math.round(n1) + '%', gx, gy + 5);
      ctx.fillStyle = C.slate2; ctx.font = '500 10px Inter, sans-serif'; ctx.fillText('N1', gx, gy + 34);
      ctx.textAlign = 'left'; ctx.fillStyle = C.slate2; ctx.font = '500 11px Inter, sans-serif';
      ctx.fillText('● target  ', 14, h - 14); ctx.fillStyle = C.orange; ctx.fillText('●', 14, h - 14);
    }
    addEventListener('resize', () => { view = fit(cvs, 240); });
    whenVisible(cvs, dt => {
      const target = +thr.value;
      const tau = target > n1 ? 1.6 : 2.6; // spool-up faster than spool-down
      n1 += (target - n1) * (1 - Math.exp(-dt / tau));
      ang += (n1 / 100) * 26 * dt;
      pill.textContent = `N1 ${Math.round(n1)}%`;
      draw();
    });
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
