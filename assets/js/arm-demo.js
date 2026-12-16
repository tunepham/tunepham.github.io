/* =========================================================
   VoxJEPA interactive demo
   The LeRobot SO-101 (official URDF + meshes) with numerical IK, and an illustrative language → grounding →
   latent-planning (CEM) → execution pipeline.
   ========================================================= */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildSO101 } from './so101-model.js';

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

// ---------------- Arm & scene constants ----------------
const SCALE = 10;          // URDF meters → scene units (1 unit = 10 cm)
const BASE_YAW = -0.6;     // the robot faces the middle of the workspace
const TIP_ABOVE = 0.12;    // fingertip frame height above an object's bottom when grasping
const HOME = { r: 1.5, phi: BASE_YAW, y: 0.9 };
// Rest pose of the real SO-101: upper arm upright, forearm folded down in front, jaws hanging just above the table
const REST = { pan: 0, lift: -1.2, elbow: 1.15, wflex: 1.4, roll: 0, grip: 0.1 };   // ready pose, high enough to clear a two-cube stack

async function main() {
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

  // ---------------- Materials ----------------
  const mat = (color, roughness = 0.45, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m; };

  // ---------------- The SO-101 arm (official URDF + meshes) ----------------
  let so;
  try {
    so = await buildSO101({ scale: SCALE });
  } catch (e) {
    $('vp-fallback').textContent = 'Could not load the SO-101 model.';
    $('vp-fallback').hidden = false;
    return;
  }
  const arm = new THREE.Group();
  arm.rotation.y = BASE_YAW;      // face the middle of the workspace
  so.root.position.y = 0.02;      // base plate sits on the table
  arm.add(so.root);
  scene.add(arm);
  const tip = so.tip;             // gripper_frame_link: on the fixed jaw's inner face, +Z points out of the jaws
  const gripperLink = so.links.gripper_link;

  // ---------------- Joint state & kinematics ----------------
  const JN = { pan: 'shoulder_pan', lift: 'shoulder_lift', elbow: 'elbow_flex', wflex: 'wrist_flex', roll: 'wrist_roll', grip: 'gripper' };
  const lim = k => so.joints[JN[k]];
  const q = { pan: 0, lift: -1.0, elbow: 1.1, wflex: 1.2, roll: 0, grip: 0.2 };
  function applyQ() { for (const k in JN) so.setJoint(JN[k], clamp(q[k], lim(k).lower, lim(k).upper)); }
  applyQ();

  // Jaw opening direction (fixed jaw → moving jaw) in the tip frame: world +Y at the all-zero pose.
  const jawLocal = (() => {
    const save = { ...q };
    Object.keys(q).forEach(k => { q[k] = 0; });
    const yaw = arm.rotation.y; arm.rotation.y = 0;
    applyQ(); arm.updateMatrixWorld(true);
    const v = new THREE.Vector3(0, 1, 0).applyQuaternion(tip.getWorldQuaternion(new THREE.Quaternion()).invert());
    arm.rotation.y = yaw; Object.assign(q, save); applyQ();
    return v;
  })();
  const GRIP_OPEN = 1.0;
  const BIN_OPEN = 0.22;    // inside the bin, open only this far past contact (≈1.5 cm) so the jaw clears the walls
  const BIN_WALL = 0.36;    // bin wall height

  // ---------------- Mesh-based geometry: jaw contact + collision model ----------------
  // Unique mesh vertices of a link, in that link's own frame (meters).
  function linkVerts(link, filter = () => true) {
    const seen = new Set(), out = [], v = new THREE.Vector3();
    for (const m of link.children) {
      if (!m.isMesh || !filter(m)) continue;
      m.updateMatrix();
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrix);
        const key = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
        if (seen.has(key)) continue;
        seen.add(key); out.push(v.x, v.y, v.z);
      }
    }
    return new Float32Array(out);
  }
  // Transform link-frame points to world space (into a reusable buffer).
  function toWorld(link, local, outBuf) {
    const e = link.matrixWorld.elements;
    for (let i = 0; i < local.length; i += 3) {
      const x = local[i], y = local[i + 1], z = local[i + 2];
      outBuf[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
      outBuf[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      outBuf[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    return outBuf;
  }
  // Jaw surfaces: the fixed jaw is part of gripper_link, the moving jaw is its own link.
  const jawLink = so.links.moving_jaw_so101_v1_link;
  const JAW = {
    fixed: { link: gripperLink, local: linkVerts(gripperLink, m => m.userData.part.startsWith('wrist_roll_follower')) },
    moving: { link: jawLink, local: linkVerts(jawLink) },
  };
  for (const j of Object.values(JAW)) j.world = new Float32Array(j.local.length);
  // Signed distance from a world point to an object's surface (negative = inside).
  function objSDF(obj, inv, x, y, z) {
    const e = inv.elements;
    const lx = e[0] * x + e[4] * y + e[8] * z + e[12], ly = e[1] * x + e[5] * y + e[9] * z + e[13], lz = e[2] * x + e[6] * y + e[10] * z + e[14];
    if (obj.shape === 'ball') return Math.hypot(lx, ly, lz) - obj.half;
    if (obj.shape === 'cylinder') {
      const dx = Math.hypot(lx, lz) - obj.half, dy = Math.abs(ly) - obj.h / 2;
      return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    }
    const qx = Math.abs(lx) - obj.half, qy = Math.abs(ly) - obj.h / 2, qz = Math.abs(lz) - obj.half;
    return Math.min(Math.max(qx, qy, qz), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
  }
  const _inv = new THREE.Matrix4();
  // Closest approach (world units) of a jaw to an object; negative means the jaw is inside it.
  function jawGap(which, obj) {
    arm.updateMatrixWorld(true);
    obj.mesh.updateMatrixWorld(true);
    _inv.copy(obj.mesh.matrixWorld).invert();
    const j = JAW[which], w = toWorld(j.link, j.local, j.world);
    let min = Infinity;
    for (let i = 0; i < w.length; i += 3) min = Math.min(min, objSDF(obj, _inv, w[i], w[i + 1], w[i + 2]));
    return min;
  }
  // Gripper angle at which the moving jaw just touches the object (found by bisection).
  const SQUEEZE = 0.004;
  function gripAtContact(obj) {
    const g0 = q.grip;
    let lo = lim('grip').lower, hi = GRIP_OPEN;
    for (let it = 0; it < 18; it++) {
      const mid = (lo + hi) / 2;
      q.grip = mid; applyQ();
      if (jawGap('moving', obj) < -SQUEEZE) lo = mid; else hi = mid;
    }
    q.grip = g0; applyQ();
    return hi;
  }

  // Collision model: each link's surface is covered by small spheres (1 cm voxels of its mesh vertices).
  // Links that share a joint are never tested against each other; everything is tested against the floor.
  const COLL = [
    ['base_link', 'base'], ['shoulder_link', 'shoulder'], ['upper_arm_link', 'upper arm'], ['lower_arm_link', 'forearm'],
    ['wrist_link', 'wrist'], ['gripper_link', 'gripper'], ['moving_jaw_so101_v1_link', 'jaw'],
  ].map(([name, label]) => {
    const link = so.links[name], local = linkVerts(link), CELL = 0.01, cells = new Map();
    for (let i = 0; i < local.length; i += 3) {
      const key = `${Math.floor(local[i] / CELL)},${Math.floor(local[i + 1] / CELL)},${Math.floor(local[i + 2] / CELL)}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = []));
      c.push(local[i], local[i + 1], local[i + 2]);
    }
    const sph = [];
    for (const pts of cells.values()) {
      let cx = 0, cy = 0, cz = 0;
      const n = pts.length / 3;
      for (let i = 0; i < pts.length; i += 3) { cx += pts[i]; cy += pts[i + 1]; cz += pts[i + 2]; }
      cx /= n; cy /= n; cz /= n;
      let r = 0;
      for (let i = 0; i < pts.length; i += 3) r = Math.max(r, Math.hypot(pts[i] - cx, pts[i + 1] - cy, pts[i + 2] - cz));
      sph.push(cx, cy, cz, r * SCALE);
    }
    const centers = new Float32Array(sph.filter((_, i) => i % 4 !== 3));
    const radii = new Float32Array(sph.filter((_, i) => i % 4 === 3));
    return { name, label, link, local, wverts: new Float32Array(local.length), centers, radii, wc: new Float32Array(centers.length), bc: new THREE.Vector3(), br: 0 };
  });
  const parentOf = {};
  for (const j of Object.values(so.joints)) parentOf[j.child] = j.parent;
  const COLL_PAIRS = [];
  for (let a = 0; a < COLL.length; a++) for (let b = a + 1; b < COLL.length; b++) {
    const A = COLL[a].name, B = COLL[b].name;
    if (parentOf[A] === B || parentOf[B] === A) continue;
    COLL_PAIRS.push([COLL[a], COLL[b]]);
  }
  const CONTACT_TOL = 0.04; // spheres over-cover the surface slightly; allow that much overlap
  function updateCollWorld(L) {
    toWorld(L.link, L.centers, L.wc);
    let x = 0, y = 0, z = 0;
    const n = L.wc.length / 3;
    for (let i = 0; i < L.wc.length; i += 3) { x += L.wc[i]; y += L.wc[i + 1]; z += L.wc[i + 2]; }
    L.bc.set(x / n, y / n, z / n);
    let r = 0;
    for (let i = 0, k = 0; i < L.wc.length; i += 3, k++) r = Math.max(r, Math.hypot(L.wc[i] - L.bc.x, L.wc[i + 1] - L.bc.y, L.wc[i + 2] - L.bc.z) + L.radii[k]);
    L.br = r;
  }
  // ---- Solid scene: oriented boxes / cylinders / spheres the arm (and anything it holds) cannot pass through ----
  let scenePrims = null;            // built once the objects and zones exist
  const collIgnore = new Set();     // object ids the jaws are allowed to touch (the one being grasped)
  const _pInv = new THREE.Matrix4(), _pv = new THREE.Vector3();
  // signed distance from a world point to a primitive (negative = inside)
  function primDist(P, x, y, z) {
    _pv.set(x, y, z).applyMatrix4(P.inv);
    if (P.kind === 'box') {
      const dx = Math.abs(_pv.x) - P.hx, dy = Math.abs(_pv.y) - P.hy, dz = Math.abs(_pv.z) - P.hz;
      const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
      return out > 0 ? out : Math.max(dx, dy, dz);
    }
    if (P.kind === 'cyl') {
      const dr = Math.hypot(_pv.x, _pv.z) - P.r, dy = Math.abs(_pv.y) - P.hy;
      const out = Math.hypot(Math.max(dr, 0), Math.max(dy, 0));
      return out > 0 ? out : Math.max(dr, dy);
    }
    return _pv.length() - P.r;     // sphere
  }
  // Current primitives: loose objects (not held, not ignored) plus the bin and tray parts.
  function livePrims() {
    const out = [];
    for (const P of scenePrims) {
      if (P.obj && (P.obj.mesh.parent !== scene || collIgnore.has(P.obj.id))) continue;
      P.node.updateMatrixWorld(true);
      P.inv.copy(P.node.matrixWorld).invert();
      P.node.getWorldPosition(P.c);
      out.push(P);
    }
    return out;
  }
  // Sample points (local) of a held object, for its own contacts with the scene.
  function heldPoints(obj) {
    const pts = [], h = obj.shape === 'cylinder' ? 0.21 : 0.17, w = obj.shape === 'cube' ? 0.17 : obj.shape === 'ball' ? 0.12 : 0.14;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const c of [-1, 0, 1]) pts.push(new THREE.Vector3(a * w, b * h, c * w));
    return pts;
  }
  const SCENE_TOL = 0.03;           // arm spheres over-cover the meshes a little
  // Deepest scene penetration (world units) of the arm and of a held object; and who touched what.
  function sceneContact(stopAtFirst = true) {
    if (!scenePrims) return null;
    const prims = livePrims();
    let worst = null;
    const note = (depth, a, b) => { if (depth > 0 && (!worst || depth > worst.depth)) worst = { a, b, depth }; return stopAtFirst && worst; };
    for (let k = 1; k < COLL.length; k++) {
      const L = COLL[k];
      for (const P of prims) {
        if (L.bc.distanceTo(P.c) > L.br + P.bound) continue;
        for (let i = 0, j = 0; i < L.wc.length; i += 3, j++) {
          const d = primDist(P, L.wc[i], L.wc[i + 1], L.wc[i + 2]) - L.radii[j];
          if (d < -SCENE_TOL && note(-d - SCENE_TOL, L.label, P.label)) return worst;
        }
      }
    }
    for (const o of objects) {
      if (o.mesh.parent === scene) continue;                 // held: test its body against the scene and table
      o.mesh.updateMatrixWorld(true);
      for (const lp of (o._pts ||= heldPoints(o))) {
        _pv.copy(lp).applyMatrix4(o.mesh.matrixWorld);
        const px = _pv.x, py = _pv.y, pz = _pv.z;
        if (py < -0.012 && note(-py, `${o.color} ${o.shape}`, 'table')) return worst;
        for (const P of prims) {
          const d = primDist(P, px, py, pz);
          if (d < -0.012 && note(-d, `${o.color} ${o.shape}`, P.label)) return worst;
        }
      }
    }
    return worst;
  }

  // Returns the first contact found ({a, b} labels) or null.
  function findCollision() {
    arm.updateMatrixWorld(true);
    COLL.forEach(updateCollWorld);
    const sc = sceneContact(true);
    if (sc) return { a: sc.a, b: sc.b, links: COLL.filter(L => L.label === sc.a) };
    // floor: test the actual mesh vertices of every moving link
    for (let k = 1; k < COLL.length; k++) {
      const L = COLL[k];
      if (L.bc.y - L.br > 0) continue;
      const w = toWorld(L.link, L.local, L.wverts);
      for (let i = 1; i < w.length; i += 3) if (w[i] < 0) return { a: L.label, b: 'table', links: [L] };
    }
    for (const [A, B] of COLL_PAIRS) {
      if (A.bc.distanceTo(B.bc) > A.br + B.br) continue;
      const ca = A.wc, cb = B.wc;
      for (let i = 0, ia = 0; i < ca.length; i += 3, ia++) {
        const ax = ca[i], ay = ca[i + 1], az = ca[i + 2], ra = A.radii[ia];
        if (Math.hypot(ax - B.bc.x, ay - B.bc.y, az - B.bc.z) > ra + B.br) continue;
        for (let j = 0, ib = 0; j < cb.length; j += 3, ib++) {
          const d = Math.hypot(ax - cb[j], ay - cb[j + 1], az - cb[j + 2]);
          if (d < ra + B.radii[ib] - CONTACT_TOL) return { a: A.label, b: B.label, links: [A, B] };
        }
      }
    }
    return null;
  }
  // Total penetration depth (self + table + scene), so a pose already in contact can only be moved out of it.
  function contactDepth() {
    arm.updateMatrixWorld(true);
    COLL.forEach(updateCollWorld);
    let depth = 0;
    for (let k = 1; k < COLL.length; k++) {
      const L = COLL[k];
      if (L.bc.y - L.br > 0) continue;
      const w = toWorld(L.link, L.local, L.wverts);
      for (let i = 1; i < w.length; i += 3) if (w[i] < 0) depth = Math.max(depth, -w[i]);
    }
    for (const [A, B] of COLL_PAIRS) {
      if (A.bc.distanceTo(B.bc) > A.br + B.br) continue;
      for (let i = 0, ia = 0; i < A.wc.length; i += 3, ia++) for (let j = 0, ib = 0; j < B.wc.length; j += 3, ib++) {
        const d = Math.hypot(A.wc[i] - B.wc[j], A.wc[i + 1] - B.wc[j + 1], A.wc[i + 2] - B.wc[j + 2]);
        depth = Math.max(depth, A.radii[ia] + B.radii[ib] - CONTACT_TOL - d);
      }
    }
    const sc = sceneContact(false);
    if (sc) depth = Math.max(depth, sc.depth);
    return depth;
  }
  // Briefly tint the links that touched.
  const flashMat = new THREE.MeshStandardMaterial({ color: 0xff6b5a, emissive: 0xff2d1a, emissiveIntensity: 0.35, roughness: 0.5 });
  const flashing = new Map();
  function flashContact(hit) {
    for (const L of hit.links) {
      const meshes = L.link.children.filter(c => c.isMesh);
      if (!flashing.has(L)) flashing.set(L, meshes.map(m => [m, m.material]));
      meshes.forEach(m => { m.material = flashMat; });
      clearTimeout(L.flashT);
      L.flashT = setTimeout(() => { (flashing.get(L) || []).forEach(([m, mt]) => { m.material = mt; }); flashing.delete(L); }, 450);
    }
  }

  // Damped least-squares IK on the real chain: fingertip position, with the gripper pointing down as a softer goal
  // (the SO-101's wrist can't keep it vertical when the arm is high, so it tilts there).
  const IKJ = ['pan', 'lift', 'elbow', 'wflex'];
  const DOWN = new THREE.Vector3(0, -1, 0), _tp = new THREE.Vector3(), _ap = new THREE.Vector3();
  let W_ORI = 0.15;
  function fk(v) {
    IKJ.forEach((k, i) => so.setJoint(JN[k], v[i]));
    arm.updateMatrixWorld(true);
    tip.getWorldPosition(_tp);
    _ap.set(0, 0, 1).transformDirection(tip.matrixWorld);
    return [_tp.x, _tp.y, _tp.z, W_ORI * (_ap.x - DOWN.x), W_ORI * (_ap.y - DOWN.y), W_ORI * (_ap.z - DOWN.z)];
  }
  let lastIKErr = 0;
  const JOINT_MARGIN = 0.08;
  // Pan that turns the arm toward a world point (pan is negative world yaw about the base).
  function panToward(target) {
    const t = tipWorld();
    return clamp(q.pan - wrapPi(Math.atan2(-target.z, target.x) - Math.atan2(-t.z, t.x)), lim('pan').lower, lim('pan').upper);
  }
  // For planning: solve from the current pose, and if that lands in a poor local minimum (a joint pinned at
  // its limit, the elbow folded the wrong way), retry from a canonical elbow-up seed facing the target.
  const SEED = { lift: -0.3, elbow: 0.4, wflex: 1.2 };
  function solveIKRobust(target, iters = 40) {
    const save = { ...q };
    const a = solveIK(target, iters), ea = lastIKErr;
    Object.assign(q, save, SEED, { pan: panToward(target) }); applyQ();
    const b = solveIK(target, iters), eb = lastIKErr;
    Object.assign(q, save); applyQ();
    const pinned = v => IKJ.filter(k => k !== 'wflex' && (v[k] <= lim(k).lower + JOINT_MARGIN + 0.02 || v[k] >= lim(k).upper - JOINT_MARGIN - 0.02)).length;
    const cost = (v, e) => e + 0.05 * pinned(v);
    const best = cost(a, ea) <= cost(b, eb) ? [a, ea] : [b, eb];
    lastIKErr = best[1];
    return best[0];
  }
  function solveIK(target, iters = 8) {
    so.setJoint(JN.roll, q.roll);
    let v = IKJ.map(k => q[k]);
    // keep a margin from every hard stop: a real servo shouldn't park on its end stop, and the gripper may tilt instead
    const lo = IKJ.map(k => lim(k).lower + JOINT_MARGIN), hi = IKJ.map(k => lim(k).upper - JOINT_MARGIN);
    for (let it = 0; it < iters; it++) {
      const f = fk(v);
      const r = [f[0] - target.x, f[1] - target.y, f[2] - target.z, f[3], f[4], f[5]];
      lastIKErr = Math.hypot(r[0], r[1], r[2]);
      if (Math.hypot(...r) < 1e-4) break;
      const J = IKJ.map((_, k) => { const v2 = v.slice(); v2[k] += 1e-4; return fk(v2).map((x, i) => (x - f[i]) / 1e-4); });
      const A = J.map((a, i) => J.map((c, j) => a.reduce((s, x, n) => s + x * c[n], 0) + (i === j ? 2e-3 : 0)));
      const b = J.map(a => -a.reduce((s, x, n) => s + x * r[n], 0));
      for (let i = 0; i < 4; i++) {           // Gaussian elimination, 4×4
        let p = i; for (let j = i + 1; j < 4; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
        [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
        for (let j = i + 1; j < 4; j++) { const m = A[j][i] / A[i][i]; for (let c = i; c < 4; c++) A[j][c] -= m * A[i][c]; b[j] -= m * b[i]; }
      }
      const dx = [0, 0, 0, 0];
      for (let i = 3; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < 4; c++) s -= A[i][c] * dx[c]; dx[i] = s / A[i][i]; }
      v = v.map((x, i) => clamp(x + clamp(dx[i], -0.3, 0.3), lo[i], hi[i]));
    }
    { const f = fk(v); lastIKErr = Math.hypot(f[0] - target.x, f[1] - target.y, f[2] - target.z); }
    // Position comes first: if keeping the gripper vertical cost accuracy (a wrist at its margin), re-solve with
    // only a faint pull toward vertical so the fingertip lands where asked and simply tilts a little.
    if (lastIKErr > 0.002 && W_ORI > 0.02) {
      // seed from the current pose (not the drifted one) so successive solves along a path stay continuous
      const w0 = W_ORI; W_ORI = 0.015;
      const r = solveIK(target, Math.max(iters, 8));
      W_ORI = w0;
      return r;
    }
    applyQ();
    return Object.fromEntries(IKJ.map((k, i) => [k, v[i]]));
  }
  const toCyl = v => ({ r: Math.hypot(v.x, v.z), phi: Math.atan2(-v.z, v.x), y: v.y });
  const fromCyl = c => new THREE.Vector3(c.r * Math.cos(c.phi), c.y, -c.r * Math.sin(c.phi));
  function tipWorld() { arm.updateMatrixWorld(true); return tip.getWorldPosition(new THREE.Vector3()); }
  function jawDirWorld() { arm.updateMatrixWorld(true); return jawLocal.clone().applyQuaternion(tip.getWorldQuaternion(new THREE.Quaternion())); }
  function setTip(c, roll, iters = 6) {
    if (roll !== undefined) q.roll = roll;
    Object.assign(q, solveIK(fromCyl(c), iters));
    applyQ();
  }

  // Where the fingertip and wrist roll must be so the object sits between the jaws, faces aligned for cubes.
  // `turn` picks another jaw heading (multiples of 90° for a cube's faces, any angle for round objects).
  function planGrasp(obj, turn = 0) {
    const save = { ...q };
    const c = obj.mesh.position, y = obj.bottom + TIP_ABOVE;
    let tipT = new THREE.Vector3(c.x, y, c.z);
    for (let it = 0; it < 4; it++) {
      Object.assign(q, it === 0 ? solveIKRobust(tipT) : solveIK(tipT, 40)); applyQ();
      if (obj.shape !== 'ball') {
        const yawOf = d => Math.atan2(d.x, d.z);
        const y0 = yawOf(jawDirWorld());
        q.roll += 0.05; applyQ(); const slope = wrapPi(yawOf(jawDirWorld()) - y0) / 0.05; q.roll -= 0.05;
        const delta = (obj.shape === 'cube' ? wrapHalfPi(obj.mesh.rotation.y - y0) : 0) + (it === 0 ? turn : 0);
        q.roll = clamp(q.roll + delta / (slope || 1), lim('roll').lower, lim('roll').upper);
        applyQ();
        Object.assign(q, solveIK(tipT, 40)); applyQ();
      }
      const d = jawDirWorld(); d.y = 0; d.normalize();
      tipT = new THREE.Vector3(c.x, y, c.z).addScaledVector(d, -(obj.half + 0.01));
    }
    // Refine against the real meshes: slide the fixed jaw until its face rests on the object.
    for (let it = 0; it < 4; it++) {
      Object.assign(q, solveIK(tipT, 40)); applyQ();
      const gap = jawGap('fixed', obj);
      if (Math.abs(gap - 0.002) < 0.001) break;
      const d = jawDirWorld(); d.y = 0; d.normalize();
      tipT.addScaledVector(d, gap - 0.002);
    }
    const jy = (d => Math.atan2(d.x, d.z))(jawDirWorld());
    const aligned = obj.shape !== 'cube' || Math.abs(wrapHalfPi(jy - obj.mesh.rotation.y)) < 0.06;
    const res = { tip: tipT, roll: q.roll, err: aligned ? lastIKErr : Infinity, pose: { ...q } };
    Object.assign(q, save); applyQ();
    return res;
  }
  // Fingertip target that puts a held object's center at `center`.
  function planPlace(obj, center) {
    const save = { ...q };
    const tipT = tipWorld().add(center.clone().sub(obj.mesh.getWorldPosition(new THREE.Vector3())));
    for (let it = 0; it < 4; it++) {
      Object.assign(q, solveIK(tipT, 40)); applyQ();
      tipT.add(center.clone().sub(obj.mesh.getWorldPosition(new THREE.Vector3())));
    }
    Object.assign(q, save); applyQ();
    return tipT;
  }

  Object.assign(q, REST); applyQ();

  // ---------------- Scene objects ----------------
  const OBJ_DEFS = [
    { id: 'red', color: 'red', shape: 'cube', hex: 0xef4444, r: 2.15, phi: -0.1, yaw: 0.3 },
    { id: 'blue', color: 'blue', shape: 'cube', hex: 0x3b82f6, r: 1.75, phi: -0.62, yaw: -0.4 },
    { id: 'purple', color: 'purple', shape: 'ball', hex: 0x8b5cf6, r: 2.3, phi: -1.05, yaw: 0 },
    { id: 'yellow', color: 'yellow', shape: 'cylinder', hex: 0xf5b301, r: 1.9, phi: -1.5, yaw: 0 },
    { id: 'green', color: 'green', shape: 'cube', hex: 0x10b981, r: 2.2, phi: 0.3, yaw: 0.7 },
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
    const tp = fromCyl({ r: 1.9, phi: 0.85, y: 0 });
    tray.position.set(tp.x, 0, tp.z); tray.rotation.y = 0.85;
    scene.add(tray);
    zones.tray = { id: 'tray', label: 'tray', mesh: tray, surface: 0.05, center: tp, yaw: 0.85 };

    const binMat = mat(0x0a2540, 0.6, 0.1);
    const bin = new THREE.Group();
    const floor = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 1.0), binMat));
    floor.position.y = 0.02; bin.add(floor);
    const wallH = 0.36;
    [[0, 0.48, 1.0, 0.04], [0, -0.48, 1.0, 0.04], [0.48, 0, 0.04, 1.0], [-0.48, 0, 0.04, 1.0]].forEach(([x, z, w, dpt]) => {
      const wall = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, wallH, dpt), binMat));
      wall.position.set(x, wallH / 2, z); bin.add(wall);
    });
    const bp = fromCyl({ r: 1.8, phi: -2.0, y: 0 });
    bin.position.set(bp.x, 0, bp.z); bin.rotation.y = -2.0;
    scene.add(bin);
    zones.bin = { id: 'bin', label: 'bin', mesh: bin, surface: 0.04, center: bp, yaw: -2.0 };
  }

  // Collision primitives taken from the actual scene meshes.
  scenePrims = [];
  const addPrim = (node, P) => scenePrims.push({ node, inv: new THREE.Matrix4(), c: new THREE.Vector3(), ...P });
  for (const o of objects) {
    if (o.shape === 'cube') addPrim(o.mesh, { obj: o, kind: 'box', hx: 0.17, hy: 0.17, hz: 0.17, bound: 0.3, label: `${o.color} cube` });
    else if (o.shape === 'cylinder') addPrim(o.mesh, { obj: o, kind: 'cyl', r: 0.14, hy: 0.21, bound: 0.26, label: `${o.color} cylinder` });
    else addPrim(o.mesh, { obj: o, kind: 'sphere', r: 0.17, bound: 0.17, label: `${o.color} ball` });
  }
  for (const [zone, name] of [[zones.bin, 'bin'], [zones.tray, 'tray']]) zone.mesh.traverse(m => {
    if (!m.isMesh || !m.geometry.parameters?.width) return;
    const { width: w, height: h, depth: d } = m.geometry.parameters;
    addPrim(m, { kind: 'box', hx: w / 2, hy: h / 2, hz: d / 2, bound: Math.hypot(w, h, d) / 2, label: h > 0.1 ? `${name} wall` : name === 'bin' ? 'bin floor' : name });
  });

  // Smallest gap (world units) between the bin's inner wall faces and any gripper/jaw vertex below the rim; negative = inside the wall.
  const _bv = new THREE.Vector3(), _binInv = new THREE.Matrix4();
  function binWallClearance() {
    const bin = zones.bin.mesh; arm.updateMatrixWorld(true); bin.updateMatrixWorld(true);
    _binInv.copy(bin.matrixWorld).invert();
    const inner = 0.5 - 0.04;   // wall centre ±0.48, 0.04 thick
    let worst = Infinity;
    for (const link of [gripperLink, so.links.moving_jaw_so101_v1_link]) link.traverse(o => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 2) {
        _bv.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        if (_bv.y > BIN_WALL) continue;
        _bv.applyMatrix4(_binInv);
        const m = Math.max(Math.abs(_bv.x), Math.abs(_bv.z));
        if (m < inner + 0.25) worst = Math.min(worst, inner - m);
      }
    });
    return worst;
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
  let testClock = null;                       // set by the test driver to step motion deterministically
  const clockNow = () => (testClock ?? performance.now());
  function tween(dur, update) {
    return new Promise(res => tweens.push({ t0: clockNow(), dur, update, res }));
  }
  function runTweens(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const k = Math.min(1, (now - tw.t0) / tw.dur);
      const stop = tw.update(ease(k), k) === false; // an update can end its tween early (e.g. on contact)
      if (k >= 1 || stop) { tweens.splice(i, 1); tw.res(stop); }
    }
  }
  // Cartesian path in cylindrical coords with a smooth lift bump (and optional CEM noise).
  // Azimuth is measured from the direction the robot faces (−π…π, its back at ±π), so interpolating it linearly
  // always sweeps through the front of the workspace and never asks the pan joint to cross its ±110° stops.
  const relPhi = phi => wrapPi(phi - BASE_YAW);
  function arcPath(A, B, lift, n = { dr: 0, dy: 0, dphi: 0 }) {
    const dphi = relPhi(B.phi) - relPhi(A.phi);
    return t => {
      const s = Math.sin(Math.PI * t);
      return {
        r: Math.max(0.8, lerp(A.r, B.r, t) + n.dr * s),
        phi: A.phi + dphi * t + n.dphi * s,
        y: Math.max(0.05, lerp(A.y, B.y, t) + (lift + n.dy) * s),
      };
    };
  }
  // Duration from both tip travel and base sweep, so peak pan speed stays under ~3 rad/s (the cubic ease peaks at 3× mean)
  const pathDur = (A, B) => {
    const sweep = Math.abs(relPhi(B.phi) - relPhi(A.phi));
    const travel = sweep * (A.r + B.r) / 2 + Math.abs(B.r - A.r) + Math.abs(B.y - A.y);
    return clamp(Math.max(700 + 450 * travel, 1250 * sweep + 250), 700, 4800);
  };
  // While a task runs, every step is checked against the arm, table and scene; an unplanned contact stops the arm
  // (like a real arm's collision detection) instead of letting it pass through.
  let execGuard = false;
  function followPath(fn, dur, roll0, roll1) {
    return tween(dur, e => {
      const prev = { ...q };
      setTip(fn(e), roll0 === undefined ? undefined : lerp(roll0, roll1, e));
      if (execGuard) {
        const hit = findCollision();
        if (hit) { Object.assign(q, prev); applyQ(); lastHit = hit; flashContact(hit); return false; }
      }
    });
  }
  // Joint-space duration: peak joint speed stays under ~2.5 rad/s (the cubic ease peaks at 3× the mean)
  const jointDur = (a, b) => clamp(250 + 1200 * Math.max(...['pan', 'lift', 'elbow', 'wflex', 'roll'].map(k => Math.abs((b[k] ?? a[k]) - a[k]))), 500, 3600);
  // Is the straight joint-space move from `a` to `b` free of contacts? (sampled)
  function jointPathClear(a, b, n = 24) {
    const sv = { ...q };
    let ok = true;
    for (let i = 1; i <= n && ok; i++) {
      for (const k of Object.keys(b)) q[k] = lerp(a[k], b[k], i / n);
      applyQ();
      if (findCollision()) ok = false;
    }
    Object.assign(q, sv); applyQ();
    return ok;
  }
  // Joint-space move that first rises through a tucked "carry" posture when the direct sweep would hit something.
  const CARRY = { lift: -0.9, elbow: 0.75, wflex: 1.3 };
  // REST, turned (pan nearest straight ahead) so the folded arm doesn't come down on anything.
  function restPose() {
    const sv = { ...q };
    for (const pan of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2]) {
      Object.assign(q, REST, { pan }); applyQ();
      const clear = !findCollision();
      Object.assign(q, sv); applyQ();
      if (clear && jointPathClear(sv, { ...REST, pan })) return { ...REST, pan };
    }
    return { ...REST };
  }
  async function jointMove(target, gripTo) {
    const from = { ...q };
    const legs = [];
    if (jointPathClear(from, target)) legs.push(target);
    else {
      const up1 = { ...from, ...CARRY }, up2 = { ...target, ...CARRY };
      legs.push(up1, { ...up2, roll: target.roll }, target);
    }
    for (let i = 0; i < legs.length; i++) {
      const to = legs[i], a = { ...q };
      const moves = [moveJoints(to, jointDur(a, to), true)];
      if (gripTo !== undefined && i === legs.length - 1) moves.push(setGrip(gripTo, 400));
      const [stopped] = await Promise.all(moves);
      if (stopped && lastHit) return false;
    }
    return true;
  }
  // Joint-space move. With guard, the arm stops at the first contact (self or table) instead of passing through.
  let lastHit = null;
  function moveJoints(target, dur, guard = false) {
    const from = { ...q };
    target = { ...target };
    for (const k of Object.keys(target)) target[k] = clamp(target[k], lim(k).lower, lim(k).upper);
    const startsInContact = guard && !!findCollision();
    lastHit = null;
    return tween(dur, e => {
      const prev = { ...q };
      for (const k of Object.keys(target)) q[k] = lerp(from[k], target[k], e);
      applyQ();
      if (guard && !startsInContact) {
        const hit = findCollision();
        if (hit) { Object.assign(q, prev); applyQ(); lastHit = hit; flashContact(hit); return false; }
      }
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
  let contactLogT = 0, contactKey = '';
  function reportContact(hit) {
    const key = hit.a + hit.b, now = performance.now();
    setBadge(`Contact: ${hit.a} ↔ ${hit.b}`);
    clearTimeout(reportContact.t);
    reportContact.t = setTimeout(() => { if (!busy) setBadge('Idle'); }, 1400);
    if (key !== contactKey || now - contactLogT > 1500) log(`collide ✗ ${hit.a} touches the ${hit.b}, motion stopped`, 'warn');
    contactKey = key; contactLogT = now;
  }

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
  const slotR = (zone, a, b) => { const c = Math.cos(zone.yaw), s = Math.sin(zone.yaw); return Math.hypot(zone.center.x + a * c + b * s, zone.center.z - a * s + b * c); };
  function zoneSlot(zone, mover) {
    // A grid of spots inside the walls (bin) or rim (tray), tried nearest the robot first: far bin spots make the
    // wrist lean into the far wall when picking back out. Spots must clear every object's real footprint.
    const e = zone.id === 'bin' ? 0.2 : 0.26;
    const grid = [-e, 0, e].flatMap(a => [-e, 0, e].map(b => [a, b]));
    const offs = grid.sort(([a, b], [c, d]) => slotR(zone, a, b) - slotR(zone, c, d));
    const reachOf = o => (o.shape === 'cube' ? 0.245 : o.shape === 'ball' ? 0.17 : 0.14);   // a cube's corners reach 0.24 at any yaw
    const c = Math.cos(zone.yaw), s = Math.sin(zone.yaw);
    for (const [a, b] of offs) {
      const p = new THREE.Vector3(zone.center.x + a * c + b * s, 0, zone.center.z - a * s + b * c);
      const busyHere = objects.some(o => o !== mover && o.mesh.parent === scene && Math.hypot(o.mesh.position.x - p.x, o.mesh.position.z - p.z) < reachOf(o) + reachOf(mover) + 0.015);
      if (!busyHere) return p;
    }
    return null;   // full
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
    const fail = (msg, step = 'ground', info) => { log(msg, 'warn'); setStep(step, 'error'); setBadge('Idle'); setBusy(false); window.__armFail = info; };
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
    // Choose how to grip it: each jaw heading (cube faces at 90°, any angle for round things) and jaw opening
    // (wide → just past contact) is checked against the whole scene — walls, neighbours, table — at the grasp pose
    // and down the vertical approach. The first clear combination wins; none clear means the pick is refused.
    const turns = obj.shape === 'cube' ? [0, Math.PI / 2, -Math.PI / 2, Math.PI] : [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2];
    let grasp = null;
    collIgnore.add(obj.id);
    search: for (const tr of turns) {
      const g = planGrasp(obj, tr);
      if (!(g.err < 0.04)) continue;
      const sv = { ...q };
      Object.assign(q, g.pose); applyQ();
      const closedHere = gripAtContact(obj);
      for (const open of [GRIP_OPEN, closedHere + 0.4, closedHere + BIN_OPEN]) {
        const gripOpen = Math.min(GRIP_OPEN, open);
        let clear = true;
        // the closing sweep, open → contact, must not pass through a wall or neighbour either
        for (let k = 0; k <= 4 && clear; k++) {
          Object.assign(q, g.pose, { grip: lerp(gripOpen, closedHere, k / 4) }); applyQ();
          if (findCollision() || (obj.on === 'bin' && binWallClearance() < 0.005)) clear = false;
        }
        for (const dy of [0, 0.15, 0.3, 0.45]) {
          if (!clear) break;          // grasp pose, then up the approach line
          Object.assign(q, solveIK(g.tip.clone().setY(g.tip.y + dy), 20), { roll: g.roll, grip: gripOpen }); applyQ();
          if (findCollision()) { clear = false; break; }
          Object.assign(q, g.pose); applyQ();
        }
        if (clear) { grasp = { ...g, open: gripOpen, closed: closedHere }; Object.assign(q, sv); applyQ(); break search; }
      }
      Object.assign(q, sv); applyQ();
    }
    collIgnore.delete(obj.id);
    if (!grasp) return fail(`plan    ✗ there's no room around the ${obj.color} ${obj.shape} for the open jaws without hitting what's next to it.`, 'plan');
    const graspC = toCyl(grasp.tip);
    const preGrasp = { ...graspC, y: graspC.y + 0.5 };
    const gripOffset = grasp.tip.clone().sub(objPos).setY(0); // fingertip relative to the object's center
    let placeXZ, surface;
    if (p.dest?.zone) {
      placeXZ = zoneSlot(p.dest.zone, obj); surface = p.dest.zone.surface;
      if (!placeXZ) return fail(`plan    ✗ the ${p.dest.zone.label} has no free spot big enough for the ${obj.color} ${obj.shape}.`, 'plan');
    }
    else if (p.dest?.obj) { placeXZ = p.dest.obj.mesh.position.clone(); surface = p.dest.obj.bottom + p.dest.obj.h; }
    else { placeXZ = objPos.clone(); surface = obj.bottom; }
    const goalPos = new THREE.Vector3(placeXZ.x, surface + obj.h / 2, placeXZ.z);
    // into the bin the object is dropped from just above the rim; the gripper never goes down between the walls
    const dropH = p.dest?.zone?.id === 'bin' ? BIN_WALL + 0.05 - surface : 0;
    const releasePos = goalPos.clone().setY(goalPos.y + dropH);
    // estimated fingertip pose for placing; refined once the object is in hand
    let placeC = toCyl(new THREE.Vector3(placeXZ.x, surface + dropH + TIP_ABOVE + 0.005, placeXZ.z).add(gripOffset));
    // Feasibility: every key pose must be reachable by the real chain within its joint limits.
    const reach = c => { const v = solveIKRobust(fromCyl(c)); return { err: lastIKErr, v }; };
    // Hover waypoints come down (never below `minY`) until the arm can actually reach them.
    const hover = (c, minY) => {
      let h = { ...c };
      while (reach(h).err > 0.01 && h.y - 0.05 >= minY) h = { ...h, y: h.y - 0.05 };
      return h;
    };
    // a carried object's bottom must clear the bin walls / tray rim with 8 cm to spare
    const wallTop = id => (id === 'bin' ? 0.36 : id === 'tray' ? 0.08 : 0);
    const clearY = id => wallTop(id) + 0.08 + TIP_ABOVE;
    Object.assign(preGrasp, hover(preGrasp, Math.max(graspC.y + 0.25, clearY(obj.on))));
    const prePlace = hover({ ...placeC, y: Math.max(placeC.y + 0.5, 0.75) },
      Math.max(placeC.y + (dropH ? 0.2 : Math.max(0.3, obj.h * 0.8)), clearY(p.dest?.zone?.id)));
    // picking out of the bin: the open jaws must fit between the walls at the grasp pose
    const checks = [['grasp', { err: grasp.err }], ['pre-grasp', { ...reach(preGrasp), c: preGrasp }]];
    if (p.dest) checks.push(['pre-place', { ...reach(prePlace), c: prePlace }], ['place', { ...reach(placeC), c: placeC }]);
    const bad = checks.find(([name, r]) => r.err > (name.startsWith('pre-') ? 0.08 : 0.04));  // hover waypoints needn't be exact
    if (bad) return fail(`plan    ✗ the ${bad[0]} pose is out of the SO-101's reach (${(bad[1].err * CM).toFixed(1)} cm short). Try a closer spot.`, 'plan', bad);


    // 3 — Latent planning: CEM over trajectory perturbations, scored by "latent distance"
    setBadge('Planning', true);
    setStep('plan', 'active');
    showGhost(obj, goalPos);
    log(`plan    ▸ vjepa2.encode(frame) → z ∈ R^1024   goal ← condition(z, text)`, 'dim');
    const legs = [[curCyl(), preGrasp, 0.3]];
    if (p.dest) legs.push([preGrasp, prePlace, 0.35]);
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

    // A contact the plan didn't expect halts the task where it is, like a real arm's collision stop.
    const halt = () => {
      execGuard = false; collIgnore.clear();
      reportContact(lastHit);
      log(`exec    ✗ stopped: ${lastHit.a} would hit the ${lastHit.b}`, 'warn');
      setStep('exec', 'error'); setBusy(false);
    };
    const go = async pr => !((await pr) && lastHit);
    execGuard = true; lastHit = null;
    // unfold from wherever the arm is (normally its rest pose) to above the object, in joint space like the real arm
    const preGraspPose = (() => { const r0 = q.roll; q.roll = grasp.roll; const v = solveIKRobust(fromCyl(preGrasp)); q.roll = r0; return { ...v, roll: grasp.roll }; })();
    if (!(await jointMove(preGraspPose, grasp.open))) return halt();
    collIgnore.add(obj.id);                        // from here the jaws are meant to touch it
    if (!(await go(followPath(arcPath(curCyl(), graspC, 0), 650)))) return halt();
    // close until the moving jaw meets the object's surface (measured on the meshes at this exact pose)
    const closed = gripAtContact(obj);
    await setGrip(closed, 380);
    gripperLink.attach(obj.mesh);
    log(`exec    ▸ grasp ${obj.color} ${obj.shape}  (gripper ${(closed * 57.3).toFixed(0)}°)`);
    if (!(await go(followPath(arcPath(graspC, preGrasp, 0), 550)))) return halt();

    if (p.dest) {
      if (!(await go(followPath(arcPath(preGrasp, prePlace, 0.35), pathDur(preGrasp, prePlace))))) return halt();
      // refine with the object in hand, line up above the exact spot, then descend straight down
      placeC = toCyl(planPlace(obj, releasePos));
      const above = { ...placeC, y: curCyl().y };
      const here = curCyl();
      if (fromCyl(here).distanceTo(fromCyl(above)) > 0.005 && !(await go(followPath(arcPath(here, above, 0), 450)))) return halt();
      if (p.dest.obj) collIgnore.add(p.dest.obj.id);   // setting it down onto another object: contact intended
      if (!(await go(followPath(arcPath(above, placeC, 0), 800)))) return halt();
    } else {
      // no destination: lift, show it off with a wrist twist, put it back
      const high = { ...preGrasp, y: preGrasp.y + 0.25 };
      if (!(await go(followPath(arcPath(preGrasp, high, 0), 500)))) return halt();
      const r0 = q.roll;
      await tween(900, e => { q.roll = r0 + Math.sin(e * Math.PI * 2) * 0.8; applyQ(); });
      placeC = toCyl(planPlace(obj, releasePos));
      if (!(await go(followPath(arcPath(curCyl(), placeC, 0), 1000)))) return halt();
    }
    // release: only let go if the object actually arrived where it should
    const miss = obj.mesh.getWorldPosition(new THREE.Vector3()).distanceTo(releasePos);
    if (miss > 0.08) log(`exec    ! placed ${(miss * CM).toFixed(1)} cm from the goal`, 'warn');
    scene.attach(obj.mesh);
    obj.mesh.scale.set(1, 1, 1);
    const zAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(obj.mesh.quaternion);
    obj.mesh.rotation.set(0, Math.atan2(zAxis.x, zAxis.z), 0);
    obj.mesh.position.set(placeXZ.x, releasePos.y, placeXZ.z);
    if (dropH > 0) {   // free fall: y = y0 − ½gt², with g scaled to scene units (1 unit = 10 cm)
      const y0 = releasePos.y, t1 = Math.sqrt(2 * dropH / 98.1);
      tween(Math.max(160, t1 * 1000), (_, k) => { obj.mesh.position.y = y0 - dropH * k * k; });
    }
    obj.bottom = surface;
    obj.on = p.dest?.zone ? p.dest.zone.id : p.dest?.obj ? p.dest.obj.id : 'table';
    removeGhost();
    // open just enough to let go, and no wider than the neighbours / walls allow
    const relOpen = (() => {
      const g0 = q.grip;
      for (const o of [closed + 0.45, closed + BIN_OPEN, closed + 0.1]) { q.grip = Math.min(GRIP_OPEN, o); applyQ(); if (!findCollision()) { q.grip = g0; applyQ(); return Math.min(GRIP_OPEN, o); } }
      q.grip = g0; applyQ(); return closed + 0.05;
    })();
    await setGrip(relOpen, 280);
    log(`exec    ▸ release on ${destLabel === 'hold' ? 'table' : destLabel}`);
    const after = curCyl();
    if (!(await go(followPath(arcPath(after, { ...after, y: after.y + 0.45 }, 0), 450)))) return halt();
    collIgnore.clear();
    // fold back to rest, as the real arm does between tasks, over a clear patch of table
    if (!(await jointMove(restPose(), REST.grip))) return halt();
    execGuard = false;
    clearTraj(); clearBoxes();
    setStep('exec', 'done', '✓');
    log(`done    ✓ task complete`, 'ok');
    setBadge('Idle');
    setBusy(false);
  }

  async function resetScene() {
    clearBoxes(); clearTraj(); removeGhost();
    resetObjects();
    await moveJoints({ ...REST }, jointDur(q, REST));   // scene was just reset, so the default rest is clear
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
    { k: 'pan', label: 'shoulder_pan' }, { k: 'lift', label: 'shoulder_lift' }, { k: 'elbow', label: 'elbow_flex' },
    { k: 'wflex', label: 'wrist_flex' }, { k: 'roll', label: 'wrist_roll' }, { k: 'grip', label: 'gripper' },
  ].map(s => ({ ...s, min: +(lim(s.k).lower * DEG).toFixed(1), max: +(lim(s.k).upper * DEG).toFixed(1) }));
  const sliderBox = $('sliders');
  const sliderEls = SLIDERS.map(s => {
    const row = document.createElement('label');
    row.className = 'slider-row';
    row.innerHTML = `<span>${s.label}</span><span></span><input type="range" min="${s.min}" max="${s.max}" step="0.5">`;
    sliderBox.appendChild(row);
    const inp = row.querySelector('input'), out = row.querySelectorAll('span')[1];
    inp.addEventListener('input', () => {
      if (busy) return;
      const prev = q[s.k], target = inp.value / DEG;
      // Parts can't pass through each other, the table, the objects, the bin or the tray. A pose that is already
      // touching may only move so the overlap shrinks, never deeper.
      const d0 = contactDepth();
      q[s.k] = target; applyQ();
      const blocked = () => (d0 > 0 ? contactDepth() > d0 + 1e-4 : !!findCollision());
      const hit = blocked() && (findCollision() || { a: SLIDERS.find(x => x.k === s.k).label, b: 'contact', links: [] });
      if (hit) {
        let ok = prev, bad = target;
        for (let it = 0; it < 14; it++) {
          const mid = (ok + bad) / 2;
          q[s.k] = mid; applyQ();
          if (blocked()) bad = mid; else ok = mid;
        }
        q[s.k] = ok; applyQ();
        inp.value = ok * DEG;
        flashContact(hit);
        reportContact(hit);
      }
    });
    return { s, inp, out };
  });
  const tipEl = $('tip-xyz');
  function syncSliders() {
    for (const { s, inp, out } of sliderEls) {
      const v = q[s.k] * DEG;
      if (document.activeElement !== inp) inp.value = v;
      out.textContent = `${v.toFixed(1)}°`;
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
    const target = solveIKRobust(fromCyl(c), 60);
    if (lastIKErr > 0.05) {          // e.g. behind the base, past the ±110° pan stops
      log(`ik      ✗ (${(p.x * CM).toFixed(1)}, ${(p.z * CM).toFixed(1)}) cm is outside the SO-101's workspace`, 'warn');
      setTimeout(() => { marker.visible = false; }, 600);
      return;
    }
    setBusy(true);
    await moveJoints(target, 900, true);
    if (lastHit) { reportContact(lastHit); setBusy(false); setTimeout(() => { marker.visible = false; }, 600); return; }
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
    if (testClock === null) runTweens(now);
    if (!visible && !tweens.length) return;
    controls.update();
    if (ghost) ghost.material.opacity = 0.22 + Math.sin(now / 250) * 0.08;
    updateBoxes();
    if (manualMode && (frame++ % 3 === 0)) syncSliders();
    renderer.render(scene, camera);
  });
  syncSliders();

  // expose for debugging in the console
  // Test driver: freeze real time, then advance motion in fixed steps and capture frames.
  const test = {
    start() { testClock = performance.now(); },
    stop() { testClock = null; },
    advance(ms) { testClock += ms; runTweens(testClock); return tweens.length; },
    busy: () => busy,
    snap(w = 640, h = 400) {
      const save = [renderer.domElement.width, renderer.domElement.height, camera.aspect];
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/jpeg', 0.85);
      resize();
      return url;
    },
    camera, controls, BASE_YAW, lim,
  };
  window.__arm = { q, so, test, zones, binWallClearance, BIN_OPEN, solveIKRobust, contactDepthAll: () => contactDepth(), ikErr: () => lastIKErr, findCollisionAll: () => findCollision(), solveIK, planGrasp, tipWorld, toCyl, fromCyl, objects, runCommand, applyQ, jawGap, findCollision, gripAtContact, COLL_PAIRS: () => COLL_PAIRS.map(([a, b]) => a.label + '|' + b.label) };
}

main();
