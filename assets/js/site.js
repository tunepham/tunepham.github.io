/* Site chrome: nav, hero gradient, hero code typing, counters, reveal. */
(function () {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Nav background on scroll ----------
  const nav = document.getElementById('nav');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 20);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  document.getElementById('year').textContent = new Date().getFullYear();

  // ---------- Animated mesh gradient (rendered small, upscaled = soft blur) ----------
  const cvs = document.getElementById('hero-gradient');
  const ctx = cvs.getContext('2d');
  const blobs = [
    { c: [255, 122, 89], x: .78, y: .10, r: .55, sx: .13, sy: .21, p: 0.0 },  // orange
    { c: [255, 203, 87], x: .95, y: .45, r: .45, sx: .17, sy: .11, p: 1.3 },  // yellow
    { c: [255, 94, 168], x: .60, y: .35, r: .50, sx: .09, sy: .15, p: 2.1 },  // pink
    { c: [169, 96, 238], x: .40, y: .05, r: .55, sx: .12, sy: .08, p: 3.7 },  // purple
    { c: [99, 91, 255], x: .70, y: .70, r: .50, sx: .14, sy: .12, p: 4.4 },   // blurple
    { c: [0, 212, 255], x: .20, y: .55, r: .50, sx: .10, sy: .18, p: 5.2 },   // cyan
  ];
  function sizeGradient() {
    cvs.width = Math.max(80, Math.round(cvs.clientWidth / 8));
    cvs.height = Math.max(60, Math.round(cvs.clientHeight / 8));
  }
  function drawGradient(t) {
    const w = cvs.width, h = cvs.height, m = Math.max(w, h);
    ctx.fillStyle = '#a960ee';
    ctx.fillRect(0, 0, w, h);
    for (const b of blobs) {
      const x = (b.x + Math.sin(t * b.sx + b.p) * .12) * w;
      const y = (b.y + Math.cos(t * b.sy + b.p) * .14) * h;
      const r = b.r * m;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${b.c},1)`);
      g.addColorStop(1, `rgba(${b.c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }
  sizeGradient();
  addEventListener('resize', sizeGradient);
  let heroVisible = true;
  new IntersectionObserver(([e]) => { heroVisible = e.isIntersecting; }).observe(cvs);
  (function loop(ms) {
    if (heroVisible) drawGradient(ms / 1000);
    if (!reduce) requestAnimationFrame(loop);
  })(0);

  // ---------- Hero code typing ----------
  const codeLines = [
    ['c', '# pseudocode: the VoxJEPA loop'],
    ['', ''],
    ['k', 'cmd  ', '', '= ', 'f', 'listen', '', '(mic)            ', 'c', '# 17 MB STT'],
    ['k', 'obs  ', '', '= ', 'f', 'camera', '', '.read()'],
    ['k', 'box  ', '', '= ', 'f', 'yoloe', '', '(obs, prompt=cmd)'],
    ['', ''],
    ['k', 'z    ', '', '= ', 'f', 'vjepa2.encode', '', '(obs)'],
    ['k', 'goal ', '', '= ', 'f', 'condition', '', '(z, cmd, box)  ', 'c', '# no goal image'],
    ['k', 'plan ', '', '= ', 'f', 'cem', '', '(world_model, z, goal,'],
    ['', '             horizon=', 'n', '8', '', ', samples=', 'n', '256', '', ')'],
    ['', ''],
    ['f', 'arm.execute', '', '(plan[', 'n', '0', '', '])           ', 'c', '# 6-DoF, MPC'],
  ];
  const codeEl = document.getElementById('hero-code');
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  function renderLine(parts, upto) {
    let out = '', used = 0;
    for (let i = 0; i < parts.length; i += 2) {
      const cls = parts[i], txt = parts[i + 1] || '';
      const take = Math.max(0, Math.min(txt.length, upto - used));
      used += txt.length;
      if (take > 0) out += cls ? `<span class="${cls}">${esc(txt.slice(0, take))}</span>` : esc(txt.slice(0, take));
    }
    return out;
  }
  const lineLen = parts => parts.filter((_, i) => i % 2 === 1).join('').length;
  if (reduce) {
    codeEl.innerHTML = codeLines.map(l => renderLine(l, 1e9)).join('\n');
  } else {
    let li = 0, ci = 0;
    const done = [];
    (function type() {
      if (li >= codeLines.length) {
        codeEl.innerHTML = done.join('\n') + '<span class="cursor"></span>';
        return;
      }
      const L = codeLines[li];
      ci += 2;
      const cur = renderLine(L, ci);
      codeEl.innerHTML = [...done, cur].join('\n') + '<span class="cursor"></span>';
      if (ci >= lineLen(L)) { done.push(cur); li++; ci = 0; setTimeout(type, 120); }
      else setTimeout(type, 22);
    })();
  }

  // ---------- Count-up stats ----------
  const counters = document.querySelectorAll('[data-count]');
  const cio = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      cio.unobserve(e.target);
      const end = +e.target.dataset.count, t0 = performance.now();
      (function tick(now) {
        const k = Math.min(1, (now - t0) / 1200);
        e.target.textContent = Math.round(end * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(tick);
      })(t0);
    }
  }, { threshold: .5 });
  counters.forEach(c => cio.observe(c));

  // ---------- Light / dark theme ----------
  const root = document.documentElement, toggle = document.getElementById('theme-toggle');
  function setTheme(t, save) {
    root.dataset.theme = t;
    if (save) localStorage.setItem('theme', t);
    toggle.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    dispatchEvent(new Event('themechange'));
  }
  setTheme(root.dataset.theme || 'light', false);
  toggle.addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
    if (!localStorage.getItem('theme')) setTheme(e.matches ? 'dark' : 'light', false);
  });

  // ---------- Experience "See more" ----------
  document.querySelectorAll('.xp-toggle').forEach(btn => {
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', open);
      panel.classList.toggle('open', open);
      btn.querySelector('span').textContent = open ? 'See less' : 'See more';
    });
  });

  // ---------- Reveal ----------
  const revealEls = document.querySelectorAll('.section-head, .xp-row, .project-card, .skill-card, .stat');
  revealEls.forEach(el => el.classList.add('reveal'));
  const rio = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target); }
  }, { threshold: .12 });
  revealEls.forEach(el => rio.observe(el));
})();
