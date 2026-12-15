/* =========================================================
   VoxJEPA interactive demo
   A 6-DoF arm (pan, shoulder lift, elbow, wrist flex, wrist roll,
   gripper) with analytic IK, an illustrative language → grounding →
   latent-planning (CEM) → execution pipeline.
   ========================================================= */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const $ = id => document.getElementById(id);
const vp = $('arm-viewport');
const overlay = $('vp-overlay');
const badge = $('vp-badge');
const consoleBody = $('console-body');
const input = $('cmd-input');
const runBtn = $('run-btn');

const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const wrapHalfPi = a => { a = wrapPi(a); while (a > Math.PI / 4) a -= Math.PI / 2; while (a < -Math.PI / 4) a += Math.PI / 2; return a; };
const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const DEG = 180 / Math.PI;
const CM = 10; // 1 world unit = 10 cm

// ---------------- Arm geometry ----------------
const H0 = 0.75;   // shoulder height
const L1 = 1.6;    // upper arm
const L2 = 1.5;    // forearm
const L3 = 0.8;    // wrist → fingertips
const GRASP_OFF = 0.06; // fingertips sit this far above the object's bottom when grasping
const HOME = { r: 1.45, phi: -0.55, y: 1.45 };

function main() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch (e) {
    $('vp-fallback').hidden = false;
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  vp.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  camera.position.set(4.9, 3.7, 5.5);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0.3, 0.55, 0.45);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 4.5;
  controls.maxDistance = 13;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.update();

  // ---------------- Lights ----------------
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb6c3d6, 1.25));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(3, 8, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // ---------------- Table: a soft round grid that fades out ----------------
  {
    const s = 1024, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    g.strokeStyle = '#d7dfea'; g.lineWidth = 2;
    const cells = 20;
    for (let i = 0; i <= cells; i++) {
      const p = (i / cells) * s;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(s, p); g.stroke();
    }
    // fade edges to transparent
    g.globalCompositeOperation = 'destination-in';
    const rg = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s / 2);
    rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, s, s);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const table = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.95 }));
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    table.name = 'table';
    scene.add(table);
    var tableMesh = table;
  }

  // ---------------- Materials (SO-101 look: white printed plastic, black servos, red/black wires) ----------------
  const mat = (color, roughness = 0.45, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const M = {
    shell: mat(0xf3f3f1, 0.55, 0.0),
    servo: mat(0x1c1c20, 0.38, 0.15),
    servoLabel: mat(0x2c2c33, 0.5, 0.1),
    wireR: mat(0xd03b3b, 0.45, 0.0),
    wireB: mat(0x202024, 0.45, 0.0),
    horn: mat(0xc9ccd2, 0.3, 0.6),
  };
  const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m; };
  const rbox = (w, h, d, m, r = 0.04) => shadowed(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)), m));
  // An STS3215-style servo: black body with a silver horn on its output axis (local Z).
  function servo(w, h, d) {
    const g = new THREE.Group();
    g.add(rbox(w, h, d, M.servo, 0.03));
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(w, h) * 0.28, Math.min(w, h) * 0.28, 0.02, 24), M.horn);
    horn.rotation.x = Math.PI / 2; horn.position.z = d / 2 + 0.01;
    g.add(horn);
    return g;
  }
  // A thin cable running along a link (local +X), sagging a little.
  function wire(len, y, z, m) {
    const pts = [0.08, 0.35, 0.65, 0.92].map((t, i) => new THREE.Vector3(len * t, y + (i === 1 || i === 2 ? 0.03 : 0), z));
    return shadowed(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.014, 6, false), m));
  }
  // A white link from 0 to len along +X, with cables on its side.
  function link(len, h, d) {
    const g = new THREE.Group();
    const body = rbox(len, h, d, M.shell, 0.06);
    body.position.x = len / 2;
    g.add(body);
    g.add(wire(len, h / 2 + 0.01, d / 2 - 0.05, M.wireR), wire(len, h / 2 + 0.01, d / 2 - 0.1, M.wireB));
    return g;
  }

  // ---------------- Arm hierarchy ----------------
  const arm = new THREE.Group();
  scene.add(arm);
  {
    // clamp foot + base plate
    const plate = rbox(1.2, 0.1, 1.05, M.shell, 0.04); plate.position.set(-0.05, 0.05, 0); arm.add(plate);
    const foot = rbox(0.5, 0.12, 0.9, M.shell, 0.04); foot.position.set(-0.5, 0.16, 0); arm.add(foot);
  }
  const panG = new THREE.Group(); arm.add(panG);
  {
    // pan servo sitting upright in a white cradle
    const cradle = rbox(0.62, H0 - 0.28, 0.6, M.shell, 0.05);
    cradle.position.y = 0.1 + (H0 - 0.28) / 2;
    panG.add(cradle);
    const ps = servo(0.48, 0.3, 0.26);
    ps.position.set(0.02, 0.32, 0.22);
    panG.add(ps);
    // shoulder bracket cheeks
    [-1, 1].forEach(s => { const cheek = rbox(0.42, 0.32, 0.06, M.shell, 0.03); cheek.position.set(0, H0 - 0.1, s * 0.3); panG.add(cheek); });
  }

  const shoulderG = new THREE.Group(); shoulderG.position.y = H0; panG.add(shoulderG);
  shoulderG.add(servo(0.44, 0.3, 0.46));
  shoulderG.add(link(L1, 0.24, 0.3));

  const elbowG = new THREE.Group(); elbowG.position.x = L1; shoulderG.add(elbowG);
  elbowG.add(servo(0.4, 0.28, 0.42));
  elbowG.add(link(L2, 0.21, 0.26));

  const wristG = new THREE.Group(); wristG.position.x = L2; elbowG.add(wristG);
  wristG.add(servo(0.34, 0.26, 0.38));
  const rollG = new THREE.Group(); wristG.add(rollG);
  {
    // wrist-roll servo, then the gripper body with its own servo on the side
    const rs = servo(0.24, 0.26, 0.3); rs.rotation.y = Math.PI / 2; rs.position.x = 0.15; rollG.add(rs);
    const palm = rbox(0.14, 0.22, 0.62, M.shell, 0.04); palm.position.x = 0.33; rollG.add(palm);
    const gs = servo(0.2, 0.14, 0.26); gs.position.set(0.3, 0.17, 0.05); rollG.add(gs);
  }
  const fingers = [-1, 1].map(s => {
    const f = new THREE.Group();
    const body = rbox(0.44, 0.16, 0.07, M.shell, 0.025);
    body.position.x = 0.58;
    const tipJaw = rbox(0.16, 0.12, 0.05, M.shell, 0.02);
    tipJaw.position.set(0.72, 0, -s * 0.012);
    f.add(body, tipJaw);
    f.userData.side = s;
    rollG.add(f);
    return f;
  });
  const tip = new THREE.Object3D(); tip.position.x = L3; rollG.add(tip);


  // ---------------- Joint state & kinematics ----------------
  const q = { pan: 0, lift: 0, elbow: 0, wflex: 0, roll: 0, grip: 1 };
  let gripMin = 0; // when holding, fingers can't close past the object
  function fingerZ(g) { return Math.max(gripMin, 0.05 + g * 0.26); }
  function applyQ() {
    panG.rotation.y = q.pan;
    shoulderG.rotation.z = q.lift;
    elbowG.rotation.z = q.elbow;
    wristG.rotation.z = q.wflex;
    rollG.rotation.x = q.roll;
    const z = fingerZ(q.grip);
    fingers.forEach(f => { f.position.z = f.userData.side * z; });
  }
  // Inverse kinematics for a fingertip position in cylindrical coords, gripper pointing straight down.
  function ik(r, phi, y) {
    let dr = Math.max(0.35, r), dy = y + L3 - H0;
    let d = Math.hypot(dr, dy);
    const max = L1 + L2 - 1e-3, min = Math.abs(L1 - L2) + 0.2;
    if (d > max) { dr *= max / d; dy *= max / d; d = max; }
    if (d < min) { dr *= min / d; dy *= min / d; d = min; }
    const c2 = clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
    const t2 = Math.acos(c2);
    const a1 = Math.atan2(dy, dr) + Math.atan2(L2 * Math.sin(t2), L1 + L2 * Math.cos(t2));
    const a2 = a1 - t2;
    // unwrap pan so it stays continuous with the current value
    let pan = phi;
    pan += Math.round((q.pan - pan) / (2 * Math.PI)) * 2 * Math.PI;
    return { pan, lift: a1, elbow: -t2, wflex: -Math.PI / 2 - a2 };
  }
  const toCyl = v => ({ r: Math.hypot(v.x, v.z), phi: Math.atan2(-v.z, v.x), y: v.y });
  const fromCyl = c => new THREE.Vector3(c.r * Math.cos(c.phi), c.y, -c.r * Math.sin(c.phi));
  function tipWorld() { arm.updateMatrixWorld(true); return tip.getWorldPosition(new THREE.Vector3()); }
  function setTip(c, roll) {
    Object.assign(q, ik(c.r, c.phi, c.y));
    if (roll !== undefined) q.roll = roll;
    applyQ();
  }
  // Wrist roll that lines the fingers up with an object's faces.
  const rollFor = (phi, yaw) => -wrapHalfPi(yaw - phi);

  setTip(HOME, 0);

  // ---------------- Scene objects ----------------
  const OBJ_DEFS = [
    { id: 'red', color: 'red', shape: 'cube', hex: 0xef4444, r: 2.1, phi: -0.17, yaw: 0.3 },
    { id: 'blue', color: 'blue', shape: 'cube', hex: 0x3b82f6, r: 1.8, phi: -0.72, yaw: -0.4 },
    { id: 'purple', color: 'purple', shape: 'ball', hex: 0x8b5cf6, r: 2.3, phi: -1.1, yaw: 0 },
    { id: 'yellow', color: 'yellow', shape: 'cylinder', hex: 0xf5b301, r: 1.95, phi: -1.55, yaw: 0 },
    { id: 'green', color: 'green', shape: 'cube', hex: 0x10b981, r: 2.2, phi: 0.38, yaw: 0.7 },
  ];
  const SIZE = { cube: { h: 0.34, half: 0.17 }, ball: { h: 0.34, half: 0.17 }, cylinder: { h: 0.42, half: 0.14 } };
  const objects = OBJ_DEFS.map(d => {
    let geo;
    if (d.shape === 'cube') geo = new THREE.BoxGeometry(0.34, 0.34, 0.34);
    else if (d.shape === 'ball') geo = new THREE.SphereGeometry(0.17, 32, 24);
    else geo = new THREE.CylinderGeometry(0.14, 0.14, 0.42, 32);
    const mesh = shadowed(new THREE.Mesh(geo, mat(d.hex, 0.4, 0.05)));
    scene.add(mesh);
    return { ...d, ...SIZE[d.shape], mesh, on: 'table', bottom: 0 };
  });
  function resetObjects() {
    for (const o of objects) {
      if (o.mesh.parent !== scene) scene.attach(o.mesh);
      const p = fromCyl({ r: o.r, phi: o.phi, y: 0 });
      o.bottom = 0; o.on = 'table';
      o.mesh.position.set(p.x, o.h / 2, p.z);
      o.mesh.rotation.set(0, o.yaw, 0);
    }
  }
  resetObjects();

  // Destination zones
  const zones = {};
  {
    const trayMat = mat(0xe4e2ff, 0.7, 0);
    const tray = new THREE.Group();
    const plate = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.05, 1.05), trayMat));
    plate.position.y = 0.025; tray.add(plate);
    const rimMat = mat(0x635bff, 0.5, 0.1);
    [[0, 0.52, 1.05, 0.04], [0, -0.52, 1.05, 0.04], [0.52, 0, 0.04, 1.05], [-0.52, 0, 0.04, 1.05]].forEach(([x, z, w, dpt]) => {
      const rim = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, dpt), rimMat));
      rim.position.set(x, 0.04, z); tray.add(rim);
    });
    const tp = fromCyl({ r: 2.15, phi: 1.2, y: 0 });
    tray.position.set(tp.x, 0, tp.z); tray.rotation.y = 1.2;
    scene.add(tray);
    zones.tray = { id: 'tray', label: 'tray', mesh: tray, surface: 0.05, center: tp, yaw: 1.2 };

    const binMat = mat(0x0a2540, 0.6, 0.1);
    const bin = new THREE.Group();
    const floor = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 1.0), binMat));
    floor.position.y = 0.02; bin.add(floor);
    const wallH = 0.36;
    [[0, 0.48, 1.0, 0.04], [0, -0.48, 1.0, 0.04], [0.48, 0, 0.04, 1.0], [-0.48, 0, 0.04, 1.0]].forEach(([x, z, w, dpt]) => {
      const wall = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, wallH, dpt), binMat));
      wall.position.set(x, wallH / 2, z); bin.add(wall);
    });
    const bp = fromCyl({ r: 2.1, phi: -2.35, y: 0 });
    bin.position.set(bp.x, 0, bp.z); bin.rotation.y = -2.35;
    scene.add(bin);
    zones.bin = { id: 'bin', label: 'bin', mesh: bin, surface: 0.04, center: bp, yaw: -2.35 };
  }

  // ---------------- Overlay: detection boxes ----------------
  const boxes = new Map(); // entity -> {el, kind}
  function clearBoxes() { boxes.forEach(b => b.el.remove()); boxes.clear(); }
  function addBox(key, mesh, label, kind = '') {
    const el = document.createElement('div');
    el.className = 'det-box ' + kind;
    el.innerHTML = `<span>${label}</span>`;
    overlay.appendChild(el);
    boxes.set(key, { el, mesh });
  }
  function setBoxKind(key, kind, label) {
    const b = boxes.get(key); if (!b) return;
    b.el.className = 'det-box ' + kind;
    if (label) b.el.querySelector('span').textContent = label;
  }
  const _box = new THREE.Box3(), _v = new THREE.Vector3();
  function updateBoxes() {
    if (!boxes.size) return;
    const w = vp.clientWidth, h = vp.clientHeight;
    boxes.forEach(({ el, mesh }) => {
      _box.setFromObject(mesh);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i < 8; i++) {
        _v.set(i & 1 ? _box.max.x : _box.min.x, i & 2 ? _box.max.y : _box.min.y, i & 4 ? _box.max.z : _box.min.z).project(camera);
        const sx = (_v.x + 1) / 2 * w, sy = (1 - _v.y) / 2 * h;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      el.style.transform = `translate(${x0 - 4}px, ${y0 - 4}px)`;
      el.style.width = (x1 - x0 + 8) + 'px';
      el.style.height = (y1 - y0 + 8) + 'px';
    });
  }

  // ---------------- Trajectory visuals ----------------
  const trajGroup = new THREE.Group(); scene.add(trajGroup);
  function clearTraj() {
    trajGroup.children.slice().forEach(c => { trajGroup.remove(c); c.geometry?.dispose(); c.material?.dispose(); });
  }
  function addLine(points, color, opacity) {
    const g = new THREE.BufferGeometry().setFromPoints(points);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    trajGroup.add(l);
  }
  function addTube(points) {
    const curve = new THREE.CatmullRomCurve3(points);
    const g = new THREE.TubeGeometry(curve, 160, 0.022, 8, false);
    trajGroup.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x635bff, transparent: true, opacity: 0.85 })));
    [points[0], points[points.length - 1]].forEach(p => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color: 0x00d4ff }));
      s.position.copy(p); trajGroup.add(s);
    });
  }
  let ghost = null;
  function showGhost(obj, pos) {
    removeGhost();
    ghost = new THREE.Mesh(obj.mesh.geometry, new THREE.MeshBasicMaterial({ color: obj.hex, transparent: true, opacity: 0.28, depthWrite: false }));
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(obj.mesh.geometry), new THREE.LineBasicMaterial({ color: obj.hex, transparent: true, opacity: 0.8 }));
    ghost.add(edges);
    ghost.position.copy(pos);
    ghost.rotation.y = obj.mesh.rotation.y;
    scene.add(ghost);
  }
  function removeGhost() {
    if (!ghost) return;
    scene.remove(ghost); ghost.material.dispose(); ghost.children[0].geometry.dispose(); ghost = null;
  }

  // ---------------- Motion: tweens driven by the render loop ----------------
  const tweens = [];
  function tween(dur, update) {
    return new Promise(res => tweens.push({ t0: performance.now(), dur, update, res }));
  }
  function runTweens(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const k = Math.min(1, (now - tw.t0) / tw.dur);
      tw.update(ease(k), k);
      if (k >= 1) { tweens.splice(i, 1); tw.res(); }
    }
  }
  // Cartesian path in cylindrical coords with a smooth lift bump (and optional CEM noise).
  function arcPath(A, B, lift, n = { dr: 0, dy: 0, dphi: 0 }) {
    const dphi = wrapPi(B.phi - A.phi);
    return t => {
      const s = Math.sin(Math.PI * t);
      return {
        r: Math.max(0.8, lerp(A.r, B.r, t) + n.dr * s),
        phi: A.phi + dphi * t + n.dphi * s,
        y: Math.max(0.05, lerp(A.y, B.y, t) + (lift + n.dy) * s),
      };
    };
  }
  const pathDur = (A, B) => clamp(650 + 520 * (Math.abs(wrapPi(B.phi - A.phi)) * (A.r + B.r) / 2 + Math.abs(B.r - A.r) + Math.abs(B.y - A.y)) / 2, 700, 2000);
  function followPath(fn, dur, roll0, roll1) {
    return tween(dur, e => setTip(fn(e), roll0 === undefined ? undefined : lerp(roll0, roll1, e)));
  }
  function moveJoints(target, dur) {
    const from = { ...q };
    target = { ...target };
    target.pan = from.pan + wrapPi(target.pan - from.pan);
    return tween(dur, e => {
      for (const k of Object.keys(target)) q[k] = lerp(from[k], target[k], e);
      applyQ();
    });
  }
  const setGrip = (g, dur = 320) => { const g0 = q.grip; return tween(dur, e => { q.grip = lerp(g0, g, e); applyQ(); }); };
  const curCyl = () => toCyl(tipWorld());

  // ---------------- Console & pipeline UI ----------------
  function log(text, cls = '') {
    const d = document.createElement('div');
    d.className = 'ln ' + cls;
    d.textContent = text;
    consoleBody.appendChild(d);
    while (consoleBody.children.length > 80) consoleBody.firstChild.remove();
    consoleBody.scrollTop = consoleBody.scrollHeight;
  }
  const steps = {};
  document.querySelectorAll('#pipeline li').forEach(li => { steps[li.dataset.step] = li; });
  function setStep(name, state, ms) {
    const li = steps[name];
    li.classList.remove('active', 'done', 'error');
    if (state) li.classList.add(state);
    if (ms !== undefined) li.querySelector('.pip-ms').textContent = ms;
  }
  function resetSteps() { Object.keys(steps).forEach(k => setStep(k, null, '')); }
  function setBadge(text, isBusy) { badge.textContent = text; badge.classList.toggle('busy', !!isBusy); }

  // Energy chart
  const ec = $('energy-chart'), eVal = $('energy-val');
  let energyData = [];
  function drawEnergy() {
    const dpr = Math.min(devicePixelRatio, 2), w = ec.clientWidth, h = 90;
    if (ec.width !== Math.round(w * dpr)) { ec.width = Math.round(w * dpr); ec.height = h * dpr; }
    const g = ec.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, i * h / 4); g.lineTo(w, i * h / 4); g.stroke(); }
    if (!energyData.length) return;
    const maxE = Math.max(...energyData.flatMap(d => d.all)), iters = 5;
    const X = i => 14 + (i / (iters - 1)) * (w - 28), Y = e => h - 8 - (e / maxE) * (h - 16);
    energyData.forEach((d, i) => {
      g.fillStyle = 'rgba(173,189,204,.35)';
      d.all.forEach(e => { g.beginPath(); g.arc(X(i) + rnd(-5, 5), Y(e), 1.6, 0, 7); g.fill(); });
    });
    g.strokeStyle = '#00d4ff'; g.lineWidth = 2; g.beginPath();
    energyData.forEach((d, i) => (i ? g.lineTo(X(i), Y(d.best)) : g.moveTo(X(i), Y(d.best))));
    g.stroke();
    energyData.forEach((d, i) => { g.fillStyle = '#00d4ff'; g.beginPath(); g.arc(X(i), Y(d.best), 3, 0, 7); g.fill(); });
  }
  drawEnergy();

  // ---------------- Language parsing (stand-in for the language-conditioned goal) ----------------
  const SHAPES = { cube: ['cube', 'block', 'box', 'square'], cylinder: ['cylinder', 'can', 'tube', 'bottle', 'cup'], ball: ['ball', 'sphere', 'orb'] };
  const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'];
  function matchObjects(str, allowBoxAsCube = true) {
    const has = w => new RegExp(`\\b${w}s?\\b`).test(str);
    const color = COLORS.find(has);
    const shape = Object.keys(SHAPES).find(s => SHAPES[s].some(w => (w === 'box' && !allowBoxAsCube) ? false : has(w)));
    if (!color && !shape) return [];
    return objects.filter(o => (!color || o.color === color) && (!shape || o.shape === shape));
  }
  function parse(text) {
    const s = ' ' + text.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
    if (/\b(reset|restart|start over)\b/.test(s)) return { reset: true };
    const m = s.match(/^(.*?)\b(on top of|onto|into|inside|in|on|to|over)\b(.*)$/);
    const objPart = m ? m[1] : s, destPart = m ? m[3] : '';
    const cands = matchObjects(objPart);
    const res = { obj: cands[0] || null, ambiguous: cands.length > 1 };
    if (m) {
      if (/\b(bin|basket|bucket|container|box)\b/.test(destPart)) res.dest = { zone: zones.bin };
      else if (/\b(tray|plate|mat|pad|dish)\b/.test(destPart)) res.dest = { zone: zones.tray };
      else {
        const d = matchObjects(destPart, true).filter(o => o !== res.obj);
        if (d[0]) res.dest = { obj: d[0] };
        else res.badDest = destPart.trim();
      }
    }
    return res;
  }

  // Pick a free spot in a zone
  function zoneSlot(zone) {
    const offs = [[0, 0], [0.24, 0.24], [-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24]];
    const c = Math.cos(zone.yaw), s = Math.sin(zone.yaw);
    for (const [a, b] of offs) {
      const p = new THREE.Vector3(zone.center.x + a * c + b * s, 0, zone.center.z - a * s + b * c);
      const busyHere = objects.some(o => o.mesh.parent === scene && Math.hypot(o.mesh.position.x - p.x, o.mesh.position.z - p.z) < 0.32);
      if (!busyHere) return p;
    }
    return new THREE.Vector3(zone.center.x, 0, zone.center.z);
  }

  // ---------------- The pipeline ----------------
  let busy = false;
  let manualMode = false;
  function setBusy(b) {
    busy = b;
    runBtn.disabled = b;
    document.querySelectorAll('#sliders input').forEach(i => { i.disabled = b; });
  }

  async function runCommand(text) {
    text = (text || '').trim();
    if (!text || busy) return;
    setBusy(true);
    resetSteps(); clearBoxes(); clearTraj(); removeGhost();
    energyData = []; drawEnergy(); eVal.textContent = '–';
    log('');
    log(`$ voxjepa run --voice`, 'dim');

    // 1 — Speech to text
    setBadge('Listening', true);
    setStep('stt', 'active');
    await sleep(420);
    const sttMs = Math.round(rnd(34, 58));
    log(`stt     ▸ "${text}"  (${sttMs} ms, on-device)`);
    setStep('stt', 'done', sttMs + ' ms');

    const p = parse(text);
    if (p.reset) {
      log('cmd     ▸ reset scene', 'acc');
      await resetScene();
      resetSteps(); setBusy(false); return;
    }

    // 2 — Grounding with open-vocabulary detection
    setBadge('Grounding', true);
    setStep('ground', 'active');
    const visible = objects.filter(o => o.mesh.parent === scene);
    for (const o of visible) addBox(o.id, o.mesh, `${o.color} ${o.shape} ${rnd(.84, .97).toFixed(2)}`);
    addBox('tray', zones.tray.mesh, `tray ${rnd(.82, .95).toFixed(2)}`);
    addBox('bin', zones.bin.mesh, `bin ${rnd(.85, .96).toFixed(2)}`);
    await sleep(650);
    const fail = (msg, step = 'ground') => { log(msg, 'warn'); setStep(step, 'error'); setBadge('Idle'); setBusy(false); };
    if (!p.obj) return fail('ground  ✗ no object in the scene matches that phrase. Try a color + shape, e.g. "the red cube".');
    if (p.badDest) return fail(`ground  ✗ couldn't find a destination for "${p.badDest}". Try "bin", "tray" or another object.`);
    const obj = p.obj;
    if (objects.some(o => o.on === obj.id)) return fail(`ground  ✗ something is resting on the ${obj.color} ${obj.shape}. Move that first.`);
    if (p.dest?.obj && p.dest.obj.shape === 'ball') return fail(`ground  ✗ can't stack on a ball. It would roll off.`);
    if (p.dest?.obj && objects.some(o => o.on === p.dest.obj.id)) return fail(`ground  ✗ the ${p.dest.obj.color} ${p.dest.obj.shape} already has something on it.`);
    const conf = rnd(.9, .97).toFixed(2);
    setBoxKind(obj.id, 'target', `target: ${obj.color} ${obj.shape} ${conf}`);
    let destKey = null, destLabel = 'hold';
    if (p.dest?.zone) { destKey = p.dest.zone.id; destLabel = p.dest.zone.label; }
    if (p.dest?.obj) { destKey = p.dest.obj.id; destLabel = `${p.dest.obj.color} ${p.dest.obj.shape}`; }
    if (destKey) setBoxKind(destKey, 'dest', `goal: ${destLabel}`);
    boxes.forEach((b, k) => { if (k !== obj.id && k !== destKey) b.el.style.opacity = .35; });
    if (p.ambiguous) log(`ground  ! more than one match, picking the ${obj.color} ${obj.shape}`, 'warn');
    log(`ground  ▸ yoloe(prompt="${obj.color} ${obj.shape}") → conf ${conf}` + (destKey ? `   goal="${destLabel}"` : ''));
    const gMs = Math.round(rnd(18, 30));
    setStep('ground', 'done', gMs + ' ms');

    // Compute grasp & place poses
    const objPos = obj.mesh.position.clone();
    const graspC = toCyl(new THREE.Vector3(objPos.x, obj.bottom + GRASP_OFF, objPos.z));
    const preGrasp = { ...graspC, y: graspC.y + 0.75 };
    let placeXZ, surface;
    if (p.dest?.zone) { placeXZ = zoneSlot(p.dest.zone); surface = p.dest.zone.surface; }
    else if (p.dest?.obj) { placeXZ = p.dest.obj.mesh.position.clone(); surface = p.dest.obj.bottom + p.dest.obj.h; }
    else { placeXZ = objPos.clone(); surface = obj.bottom; }
    const placeC = toCyl(new THREE.Vector3(placeXZ.x, surface + GRASP_OFF + 0.005, placeXZ.z));
    const prePlace = { ...placeC, y: Math.max(placeC.y + 0.75, 0.95) };
    const goalPos = new THREE.Vector3(placeXZ.x, surface + obj.h / 2, placeXZ.z);

    // Bring the wrist to a gripper-down pose (manual mode may have left it elsewhere)
    const start = curCyl();
    const down = ik(start.r, start.phi, start.y);
    if (Math.abs(down.wflex - q.wflex) + Math.abs(down.lift - q.lift) > 0.02) await moveJoints({ ...down, grip: 1 }, 500);

    // 3 — Latent planning: CEM over trajectory perturbations, scored by "latent distance"
    setBadge('Planning', true);
    setStep('plan', 'active');
    showGhost(obj, goalPos);
    log(`plan    ▸ vjepa2.encode(frame) → z ∈ R^1024   goal ← condition(z, text)`, 'dim');
    const legs = [[curCyl(), preGrasp, 0.35]];
    if (p.dest) legs.push([preGrasp, prePlace, 0.45]);
    const ITERS = 5, N = 30, ELITE = 6;
    let mu = legs.map(() => ({ dr: rnd(-.6, .6), dy: rnd(-.1, .7), dphi: rnd(-.45, .45) }));
    let sig = legs.map(() => ({ dr: .55, dy: .45, dphi: .4 }));
    const legPoints = (noise, n = 36) => legs.flatMap(([A, B, lift], li) => {
      const f = arcPath(A, B, lift, noise[li]);
      return Array.from({ length: n + 1 }, (_, i) => fromCyl(f(i / n)));
    });
    const tPlan = performance.now();
    for (let it = 0; it < ITERS; it++) {
      clearTraj();
      const samples = Array.from({ length: N }, () => {
        const noise = legs.map((_, li) => ({
          dr: mu[li].dr + sig[li].dr * gauss(),
          dy: mu[li].dy + sig[li].dy * gauss(),
          dphi: mu[li].dphi + sig[li].dphi * gauss(),
        }));
        const e = noise.reduce((s, n) => s + n.dr * n.dr * 1.1 + n.dy * n.dy * 0.7 + n.dphi * n.dphi * 2.4, 0) + rnd(0, .03);
        return { noise, e };
      }).sort((a, b) => a.e - b.e);
      const elite = samples.slice(0, ELITE);
      samples.forEach((smp, i) => addLine(legPoints(smp.noise), i < ELITE ? 0x635bff : 0x8898aa, i < ELITE ? 0.9 : 0.22));
      mu = legs.map((_, li) => {
        const m = { dr: 0, dy: 0, dphi: 0 };
        elite.forEach(s => { for (const k in m) m[k] += s.noise[li][k] / ELITE; });
        return m;
      });
      sig = legs.map((_, li) => {
        const sd = { dr: 0, dy: 0, dphi: 0 };
        elite.forEach(s => { for (const k in sd) sd[k] += (s.noise[li][k] - mu[li][k]) ** 2 / ELITE; });
        for (const k in sd) sd[k] = Math.sqrt(sd[k]) * 0.85 + 0.01;
        return sd;
      });
      energyData.push({ best: samples[0].e, all: samples.map(s => s.e) });
      drawEnergy();
      eVal.textContent = 'E = ' + samples[0].e.toFixed(3);
      log(`cem     ▸ iter ${it + 1}/${ITERS}  samples=${N}  elite=${ELITE}  best E=${samples[0].e.toFixed(3)}`, 'acc');
      await sleep(it === 0 ? 650 : 420);
    }
    clearTraj();
    // Converge to the mean as the final plan
    mu = mu.map(() => ({ dr: 0, dy: 0, dphi: 0 }));
    addTube(legPoints(mu, 60));
    const pMs = Math.round(performance.now() - tPlan);
    log(`plan    ✓ trajectory selected, horizon=${legs.length * 8} steps`, 'ok');
    setStep('plan', 'done', (pMs / 1000).toFixed(1) + ' s');

    // 4 — Execute
    setBadge('Executing', true);
    setStep('exec', 'active');
    boxes.forEach(b => { b.el.style.opacity = 0; });
    const roll0 = q.roll, rollG1 = rollFor(graspC.phi, obj.mesh.rotation.y);
    await setGrip(1, 200);
    await followPath(arcPath(legs[0][0], preGrasp, 0.35), pathDur(legs[0][0], preGrasp), roll0, rollG1);
    await followPath(arcPath(preGrasp, graspC, 0), 650);
    const closed = (obj.half + 0.03 - 0.05) / 0.26;
    await setGrip(closed, 360);
    gripMin = obj.half + 0.03;
    rollG.attach(obj.mesh);
    log(`exec    ▸ grasp ${obj.color} ${obj.shape}  (gripper ${(closed * 100).toFixed(0)}%)`);
    await followPath(arcPath(graspC, preGrasp, 0), 550);

    if (p.dest) {
      await followPath(arcPath(preGrasp, prePlace, 0.45), pathDur(preGrasp, prePlace));
      await followPath(arcPath(prePlace, placeC, 0), 700);
    } else {
      // no destination: lift, show it off with a wrist twist, put it back
      const high = { ...preGrasp, y: preGrasp.y + 0.4 };
      await followPath(arcPath(preGrasp, high, 0), 500);
      const r0 = q.roll;
      await tween(900, e => { q.roll = r0 + Math.sin(e * Math.PI * 2) * 0.8; applyQ(); });
      await followPath(arcPath(high, placeC, 0), 1000);
    }
    // release
    gripMin = 0;
    scene.attach(obj.mesh);
    const zAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(obj.mesh.quaternion);
    obj.mesh.rotation.set(0, Math.atan2(zAxis.x, zAxis.z), 0);
    obj.mesh.position.set(placeXZ.x, surface + obj.h / 2, placeXZ.z);
    obj.bottom = surface;
    obj.on = p.dest?.zone ? p.dest.zone.id : p.dest?.obj ? p.dest.obj.id : 'table';
    removeGhost();
    await setGrip(1, 280);
    log(`exec    ▸ release on ${destLabel === 'hold' ? 'table' : destLabel}`);
    const after = curCyl();
    await followPath(arcPath(after, { ...after, y: after.y + 0.6 }, 0), 450);
    const up = curCyl();
    await followPath(arcPath(up, HOME, 0.15), pathDur(up, HOME), q.roll, 0);
    clearTraj(); clearBoxes();
    setStep('exec', 'done', '✓');
    log(`done    ✓ task complete`, 'ok');
    setBadge('Idle');
    setBusy(false);
  }

  async function resetScene() {
    clearBoxes(); clearTraj(); removeGhost();
    gripMin = 0;
    resetObjects();
    const h = ik(HOME.r, HOME.phi, HOME.y);
    await moveJoints({ ...h, roll: 0, grip: 1 }, 700);
    q.pan = wrapPi(q.pan); applyQ();
    setBadge('Idle');
    log('scene reset', 'dim');
  }

  // ---------------- UI wiring ----------------
  let userInteracted = false;
  $('cmd-form').addEventListener('submit', e => { e.preventDefault(); userInteracted = true; runCommand(input.value || input.placeholder); });
  document.querySelectorAll('#chips .chip').forEach(ch => ch.addEventListener('click', () => {
    userInteracted = true; input.value = ch.textContent; runCommand(ch.textContent);
  }));
  $('vp-reset').addEventListener('click', () => { if (!busy) { setBusy(true); resetScene().then(() => setBusy(false)); } });

  // Voice input via the Web Speech API (where the browser supports it)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = $('mic-btn');
  if (!SR) {
    micBtn.title = 'Voice input is not supported in this browser. Type a command instead.';
    micBtn.style.opacity = .45;
  }
  micBtn.addEventListener('click', () => {
    userInteracted = true;
    if (!SR) { log('mic     ✗ this browser has no speech recognition API. Type a command instead.', 'warn'); return; }
    if (busy) return;
    const rec = new SR();
    rec.lang = 'en-US'; rec.interimResults = true; rec.maxAlternatives = 1;
    micBtn.classList.add('listening');
    setBadge('Listening', true);
    rec.onresult = ev => {
      const r = ev.results[ev.results.length - 1];
      input.value = r[0].transcript;
      if (r.isFinal) runCommand(r[0].transcript);
    };
    rec.onerror = ev => log(`mic     ✗ ${ev.error}`, 'warn');
    rec.onend = () => { micBtn.classList.remove('listening'); if (!busy) setBadge('Idle'); };
    rec.start();
  });

  // Tabs
  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
    document.querySelectorAll('.tab-body').forEach(b => b.classList.toggle('hidden', b.dataset.body !== t.dataset.tab));
    manualMode = t.dataset.tab === 'manual';
    vp.classList.toggle('manual', manualMode);
    userInteracted = true;
  }));

  // Manual sliders (forward kinematics)
  const SLIDERS = [
    { k: 'pan', label: 'Shoulder pan', min: -180, max: 180 },
    { k: 'lift', label: 'Shoulder lift', min: -10, max: 170 },
    { k: 'elbow', label: 'Elbow flex', min: -170, max: 0 },
    { k: 'wflex', label: 'Wrist flex', min: -180, max: 90 },
    { k: 'roll', label: 'Wrist roll', min: -180, max: 180 },
    { k: 'grip', label: 'Gripper', min: 0, max: 100, pct: true },
  ];
  const sliderBox = $('sliders');
  const sliderEls = SLIDERS.map(s => {
    const row = document.createElement('label');
    row.className = 'slider-row';
    row.innerHTML = `<span>${s.label}</span><span></span><input type="range" min="${s.min}" max="${s.max}" step="0.5">`;
    sliderBox.appendChild(row);
    const inp = row.querySelector('input'), out = row.querySelectorAll('span')[1];
    inp.addEventListener('input', () => {
      if (busy) return;
      q[s.k] = s.pct ? inp.value / 100 : inp.value / DEG;
      applyQ();
    });
    return { s, inp, out };
  });
  const tipEl = $('tip-xyz');
  function syncSliders() {
    for (const { s, inp, out } of sliderEls) {
      const v = s.pct ? q[s.k] * 100 : wrapPi(q[s.k]) * DEG;
      if (document.activeElement !== inp) inp.value = v;
      out.textContent = s.pct ? `${v.toFixed(0)}%` : `${v.toFixed(1)}°`;
    }
    const t = tipWorld();
    tipEl.textContent = `x ${(t.x * CM).toFixed(1)} · y ${(t.y * CM).toFixed(1)} · z ${(t.z * CM).toFixed(1)} cm`;
  }

  // Click-to-reach (inverse kinematics) in manual mode
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let downAt = null;
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.12, 32), new THREE.MeshBasicMaterial({ color: 0x635bff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  marker.rotation.x = -Math.PI / 2; marker.visible = false; scene.add(marker);
  renderer.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', async e => {
    if (!manualMode || busy || !downAt) return;
    if (Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return; // that was an orbit drag
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(tableMesh)[0];
    if (!hit) return;
    const c = toCyl(hit.point);
    c.r = clamp(c.r, 0.9, 2.75);
    c.y = 0.3;
    const p = fromCyl(c);
    marker.position.set(p.x, 0.01, p.z); marker.visible = true;
    setBusy(true);
    const target = ik(c.r, c.phi, c.y);
    await moveJoints(target, 900);
    log(`ik      ▸ reach (${(p.x * CM).toFixed(1)}, ${(c.y * CM).toFixed(1)}, ${(p.z * CM).toFixed(1)}) cm  pan=${(wrapPi(target.pan) * DEG).toFixed(1)}°  lift=${(target.lift * DEG).toFixed(1)}°  elbow=${(target.elbow * DEG).toFixed(1)}°`, 'acc');
    setBusy(false);
    setTimeout(() => { marker.visible = false; }, 600);
  });

  // ---------------- Render loop (only while visible) ----------------
  let visible = false;
  function resize() {
    const w = vp.clientWidth, h = vp.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = h + 'px';
    camera.aspect = w / h;
    camera.fov = w < 560 ? 48 : 36;
    camera.updateProjectionMatrix();
    drawEnergy();
  }
  new ResizeObserver(resize).observe(vp);
  resize();
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !userInteracted && !busy && !runCommand.auto) {
      runCommand.auto = true;
      setTimeout(() => { if (!userInteracted && !busy) { input.value = 'put the red cube in the bin'; runCommand(input.value); } }, 900);
    }
  }, { threshold: 0.45 }).observe(vp);

  let frame = 0;
  renderer.setAnimationLoop(now => {
    runTweens(now);
    if (!visible && !tweens.length) return;
    controls.update();
    if (ghost) ghost.material.opacity = 0.22 + Math.sin(now / 250) * 0.08;
    updateBoxes();
    if (manualMode && (frame++ % 3 === 0)) syncSliders();
    renderer.render(scene, camera);
  });
  syncSliders();

  // expose for debugging in the console
  window.__arm = { q, ik, tipWorld, toCyl, fromCyl, objects, rollG, runCommand };
}

main();
