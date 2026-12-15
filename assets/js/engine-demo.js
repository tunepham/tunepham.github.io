/* =========================================================
   Jet engine sandbox (Purdue Flexi Lab)
   The engine is the SOLIDWORKS assembly (JET ENGINE.STEP) tessellated to a web mesh: its rotor spins with
   spool lag, the variable-nozzle petals open in afterburner, and trees downstream bend, sway, shed leaves
   and uproot in the exhaust (spring-damper trunks with gravity, rigid-body falls, ground friction).
   ========================================================= */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const $ = id => document.getElementById(id);
const vp = $('engine-vp');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const AB_AT = 80; // throttle % where the afterburner lights

function main() {
  if (!vp) return;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
  catch (e) { $('engine-fallback').hidden = false; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  vp.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
  camera.position.set(-6.5, 4.3, 11.5);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(2.5, 1.9, 0);
  controls.enableDamping = true;
  controls.minDistance = 4;
  controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.update();

  // ---------------- Environment ----------------
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a96a8, 0.8);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.0);
  sun.position.set(-8, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  const abLight = new THREE.PointLight(0xff8a3d, 0, 18, 1.6);
  scene.add(abLight);

  const floorTex = (() => {
    const s = 512, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(0,0,0,.16)'; g.lineWidth = 3; g.strokeRect(0, 0, s, s);
    g.strokeStyle = 'rgba(0,0,0,.06)'; g.lineWidth = 1.5;
    for (let i = 1; i < 4; i++) { const p = i * s / 4; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.moveTo(0, p); g.lineTo(s, p); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(40, 40);
    t.anisotropy = 8;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95, metalness: 0 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // blast-pad marking behind the nozzle
  const padMat = new THREE.MeshStandardMaterial({ color: 0xf5b301, roughness: 0.8 });
  for (let i = 0; i < 9; i++) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 5), padMat);
    stripe.rotation.set(-Math.PI / 2, 0, 0.6);
    stripe.position.set(7 + i * 1.1, 0.005, 0);
    stripe.receiveShadow = true;
    scene.add(stripe);
  }

  function applyTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    const bg = new THREE.Color(dark ? 0x0d1626 : 0xe8edf4);
    scene.background = bg;
    scene.fog = new THREE.Fog(bg, 22, 70);
    floorMat.color.set(dark ? 0x3a4659 : 0xf4f6f9);
    hemi.intensity = dark ? 0.5 : 0.8;
    hemi.groundColor.set(dark ? 0x1a2333 : 0x8a96a8);
    sun.intensity = dark ? 1.4 : 2.0;
  }
  applyTheme();
  addEventListener('themechange', applyTheme);

  // ---------------- Materials for the CAD parts (double-sided: CAD face winding isn't consistent) ----------------
  const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, side: THREE.DoubleSide, ...extra });
  const MAT = {
    casing: std(0x5f636a, 0.55, 0.38),
    combustor: std(0xc6cad0, 0.7, 0.28),
    dark: std(0x232428, 0.45, 0.45, { emissive: 0xff5a1f, emissiveIntensity: 0 }),
    fastener: std(0xd4c5aa, 0.35, 0.45),
    petal: std(0xd8dadf, 0.65, 0.3),
    lever: std(0xa9adb4, 0.6, 0.35),
    nose: std(0x131417, 0.6, 0.2),
    fan: std(0x34373d, 0.7, 0.3),
    compressor: std(0x9ea4ac, 0.8, 0.28),
    turbine: std(0x8c8177, 0.7, 0.35, { emissive: 0xff5a1f, emissiveIntensity: 0 }),
    hotcase: std(0x1e1f23, 0.45, 0.42),
    nozzle: std(0xcfd2d7, 0.65, 0.3),
  };
  const steel = std(0x39404c, 0.5, 0.5);
  const yellow = std(0xf5b301, 0.1, 0.6);
  const shadow = m => { m.castShadow = true; m.receiveShadow = true; return m; };

  // ---------------- The engine: tessellated from the SOLIDWORKS STEP assembly ----------------
  const rig = new THREE.Group();            // stand + engine, draggable as one
  scene.add(rig);
  const eng = new THREE.Group();            // engine frame: local +Y = intake; laid along world X
  eng.rotation.z = Math.PI / 2;             // local +Y (intake) → world −X; exhaust points to world +X
  eng.position.y = 2.25;
  rig.add(eng);
  const cad = new THREE.Group();            // CAD frame: millimetres, axis along +X = intake
  cad.rotation.z = Math.PI / 2;             // CAD +X → engine local +Y
  cad.scale.setScalar(0.01);                // 1 scene unit = 100 mm
  eng.add(cad);
  const rotor = new THREE.Group();          // everything on the main shaft spins about CAD X
  cad.add(rotor);
  const petals = [];                        // variable-nozzle petals, each hinged at its upstream edge

  const loading = document.createElement('div');
  loading.className = 'eng-loading';
  loading.textContent = 'Loading the CAD model…';
  vp.appendChild(loading);

  async function loadCAD() {
    const base = new URL('../engine/', import.meta.url);
    const [man, buf] = await Promise.all([
      fetch(new URL('engine.json', base)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch(new URL('engine.bin', base)).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
    ]);
    const { center: c, half } = man;
    cad.position.y = -c[0] * 0.01;          // centre the engine lengthwise on the stand
    for (const e of man.meshes) {
      const qv = new Int16Array(buf, e.posOffset, e.vertices * 3);
      const pos = new Float32Array(qv.length);
      for (let i = 0; i < qv.length; i++) pos[i] = qv[i] / 32767 * half + c[i % 3];
      const idx = e.idx32 ? new Uint32Array(buf, e.idxOffset, e.triangles * 3) : new Uint16Array(buf, e.idxOffset, e.triangles * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeVertexNormals();
      const mesh = shadow(new THREE.Mesh(geo, MAT[e.mat] || MAT.casing));
      if (e.motion === 'rotor') rotor.add(mesh);
      else if (e.motion === 'petal') {
        const pivot = new THREE.Group();
        pivot.position.fromArray(e.hinge);
        mesh.position.set(-e.hinge[0], -e.hinge[1], -e.hinge[2]);
        pivot.add(mesh);
        pivot.userData.axis = new THREE.Vector3().fromArray(e.axis);
        cad.add(pivot);
        petals.push(pivot);
      } else cad.add(mesh);
    }
    loading.remove();
  }
  loadCAD().catch(err => { loading.textContent = 'Could not load the CAD model.'; console.error(err); });

  const PETAL_SIGN = -1;                    // measured: negative rotation about the stored tangent swings a petal outward
  function setNozzle(open) {                // open 0..1
    const a = PETAL_SIGN * lerp(0, 0.09, open);
    for (const p of petals) p.quaternion.setFromAxisAngle(p.userData.axis, a);
  }

  // ---------------- Afterburner plume ----------------
  const plume = new THREE.Group();
  plume.position.y = -4.55;                  // nozzle exit (engine local)
  eng.add(plume);
  const flameMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uLen: { value: 1 }, uCore: { value: new THREE.Color(0xfffbe8) }, uMid: { value: new THREE.Color(0xffa133) }, uEdge: { value: new THREE.Color(0xff4d1a) } },
    vertexShader: `
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      uniform float uTime, uPower, uLen; uniform vec3 uCore, uMid, uEdge;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        float s = 1.0 - vUv.y;                         // 0 at the nozzle → 1 at the tail
        float facing = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float flick = n2(vec2(vUv.x * 9.0, s * 10.0 - uTime * 14.0)) * 0.55 + n2(vec2(vUv.x * 23.0, s * 26.0 - uTime * 31.0)) * 0.45;
        float diamonds = 0.55 + 0.45 * cos(s * 6.2832 * 4.5 * uLen);
        float body = pow(1.0 - s, 1.35) * (0.55 + 0.45 * flick) * mix(1.0, diamonds, 0.5);
        float a = facing * body * uPower;
        vec3 col = mix(uEdge, mix(uMid, uCore, smoothstep(0.35, 0.95, facing * (1.0 - s))), smoothstep(0.0, 0.25, facing));
        gl_FragColor = vec4(col, clamp(a * 1.5, 0.0, 0.95));
      }`,
  });
  const flames = [];
  for (const [r0, r1, len] of [[1.05, 0.16, 8.5], [0.72, 0.1, 6.6], [0.42, 0.06, 4.6]]) {
    const g = new THREE.CylinderGeometry(r0, r1, len, 48, 24, true);
    g.translate(0, -len / 2, 0);
    const m = new THREE.Mesh(g, flameMat.clone());
    m.userData.len = len;
    plume.add(m);
    flames.push(m);
  }
  // shock diamonds: bright pinched cells along the axis
  const diamondMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8, transparent: true, opacity: 0, depthWrite: false });
  const diamonds = [];
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), diamondMat.clone());
    d.userData.i = i;
    plume.add(d);
    diamonds.push(d);
  }
  // heat haze for dry power: faint, short, blue-gray
  const hazeMat = flameMat.clone();
  hazeMat.uniforms.uCore.value = new THREE.Color(0xb8c6ff);
  hazeMat.uniforms.uMid.value = new THREE.Color(0x6f86c9);
  hazeMat.uniforms.uEdge.value = new THREE.Color(0x2b3a66);
  const hazeGeo = new THREE.CylinderGeometry(1.05, 0.5, 3.5, 40, 8, true); hazeGeo.translate(0, -1.75, 0);
  const haze = new THREE.Mesh(hazeGeo, hazeMat);
  plume.add(haze);

  // ---------------- Test stand (cradles sized to the CAD casing radii) ----------------
  const stand = new THREE.Group();
  rig.add(stand);
  const base = shadow(new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.28, 2.8), steel)); base.position.y = 0.14; stand.add(base);
  [-1.39, 1.39].forEach(z => { const e = shadow(new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.05, 0.08), yellow)); e.position.set(0, 0.3, z); stand.add(e); });
  [[-2.3, 1.29], [2.45, 1.58]].forEach(([x, r]) => {
    const bottom = 2.25 - r;
    [-0.55, 0.55].forEach(z => {
      const h = bottom - 0.2;
      const post = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.16, h + 0.1, 0.16), steel));
      post.position.set(x, 0.28 + h / 2, z * (1 + r * 0.25)); stand.add(post);
    });
    const cradle = shadow(new THREE.Mesh(new THREE.TorusGeometry(r + 0.06, 0.07, 8, 40, Math.PI * 0.8), steel));
    cradle.position.set(x, 2.25, 0); cradle.rotation.set(0, Math.PI / 2, Math.PI * 1.1); stand.add(cradle);
  });

  // ---------------- Trees: spring-damper trunks that bend, sway and can uproot in the exhaust ----------------
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9, flatShading: true });
  const leafMats = [0x3f8f4a, 0x2f7a43, 0x5aa04f, 0x4b8a3a].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }));
  const G = 9.81;
  const trees = [];
  // [x, z, height, kind] — downstream trees sit in the jet; the rest frame the pad
  const TREE_SPOTS = [
    [8.6, -0.9, 2.4, 'pine'], [10.2, 1.1, 2.9, 'round'], [11.8, -1.7, 3.3, 'pine'], [13.4, 0.4, 3.8, 'round'],
    [15.2, -0.6, 3.1, 'pine'], [16.8, 1.9, 4.2, 'round'], [18.6, -0.2, 4.6, 'pine'], [20.6, -2.0, 3.6, 'round'],
    [22.5, 1.2, 4.8, 'pine'],
    [-6.5, -6.5, 4.2, 'round'], [-9.5, 5.5, 5.0, 'pine'], [2.5, -8.5, 4.6, 'pine'], [6.5, 7.8, 3.9, 'round'],
    [-13, -1.5, 5.4, 'pine'], [14, -8.5, 4.4, 'round'], [24, 7, 5.2, 'pine'], [-3, -11, 3.6, 'round'],
  ];
  function makeTree([x, z, H, kind], i) {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    scene.add(root);
    const N = 3, trunkH = kind === 'pine' ? H * 0.42 : H * 0.55, L = trunkH / N, r0 = 0.07 + H * 0.035;
    const segs = [];
    let parent = root;
    for (let j = 0; j < N; j++) {
      const seg = new THREE.Group();
      seg.position.y = j ? L : 0;
      const ra = r0 * (1 - j / N * 0.55), rb = r0 * (1 - (j + 1) / N * 0.55);
      const g = new THREE.CylinderGeometry(rb, ra, L * 1.02, 7);
      g.translate(0, L / 2, 0);
      seg.add(shadow(new THREE.Mesh(g, trunkMat)));
      parent.add(seg);
      segs.push(seg);
      parent = seg;
    }
    const crown = new THREE.Group();
    crown.position.y = L;
    crown.rotation.y = i * 1.7;
    parent.add(crown);
    const leaf = leafMats[i % leafMats.length];
    const canopyH = H - trunkH;
    if (kind === 'pine') {
      for (let k = 0; k < 3; k++) {
        const rr = (0.95 - k * 0.25) * H * 0.26, hh = canopyH * (0.55 - k * 0.08);
        const c = shadow(new THREE.Mesh(new THREE.ConeGeometry(rr, hh, 8), leaf));
        c.position.y = -canopyH * 0.12 + k * canopyH * 0.3 + hh / 2;
        crown.add(c);
      }
    } else {
      [[0, 0.45, 0, 0.5], [0.28, 0.3, 0.1, 0.36], [-0.25, 0.32, -0.12, 0.38], [0.05, 0.72, -0.05, 0.34]].forEach(([a, b, cc, s]) => {
        const m = shadow(new THREE.Mesh(new THREE.IcosahedronGeometry(s * canopyH, 0), leaf));
        m.position.set(a * canopyH, b * canopyH, cc * canopyH);
        crown.add(m);
      });
    }
    // lumped model: crown mass at height hc; small-angle stiffness gives a ~0.6–1 Hz sway, lightly damped
    const hc = trunkH + canopyH * 0.45;
    const mass = 30 * H * H;                                   // kg, grows with size
    const fn = 1.25 - H * 0.12;                                // Hz, taller trees sway slower
    const wn = 2 * Math.PI * fn;
    return {
      root, segs, x0: x, z0: z, H, hc, mass, wn, zeta: 0.12, area: (kind === 'pine' ? 0.9 : 1.3) * canopyH * canopyH,
      th: new THREE.Vector2(), om: new THREE.Vector2(), state: 'standing', fall: 0, fallV: 0, dir: new THREE.Vector2(1, 0),
      vel: new THREE.Vector2(), seed: i * 12.9898, breakAt: 0.62 + (i % 3) * 0.06,
    };
  }
  TREE_SPOTS.forEach((s, i) => trees.push(makeTree(s, i)));
  function resetTrees() {
    for (const t of trees) {
      t.root.position.set(t.x0, 0, t.z0);
      t.root.quaternion.identity();
      t.th.set(0, 0); t.om.set(0, 0); t.vel.set(0, 0);
      t.state = 'standing'; t.fall = 0; t.fallV = 0;
      t.segs.forEach(s => s.quaternion.identity());
    }
    leaves.forEach(l => { l.life = 0; });
  }

  // Blown leaves (instanced quads)
  const LEAF_N = 260;
  const leafGeo = new THREE.PlaneGeometry(0.12, 0.08);
  const leafInst = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x4f9a45, side: THREE.DoubleSide, roughness: 0.8 }), LEAF_N);
  leafInst.frustumCulled = false;
  scene.add(leafInst);
  const leaves = Array.from({ length: LEAF_N }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3() }));
  let leafCursor = 0;
  const _m4 = new THREE.Matrix4(), _q4 = new THREE.Quaternion(), _s4 = new THREE.Vector3(1, 1, 1), _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  function spawnLeaf(at, wind) {
    const l = leaves[leafCursor = (leafCursor + 1) % LEAF_N];
    l.life = 4 + Math.random() * 3;
    l.p.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.3) * 0.8, (Math.random() - 0.5) * 0.8));
    l.v.set(wind.x * 0.6 + (Math.random() - 0.5), 0.5 + Math.random() * 1.5, wind.y * 0.6 + (Math.random() - 0.5));
    l.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    l.w.set(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4);
  }

  // Exhaust dynamic pressure at a ground point: decays downstream and off-axis (free-jet spreading).
  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _crown = new THREE.Vector3();
  function jetAt(px, pz, thrust) {
    const rx = px - _o.x, rz = pz - _o.z;
    const s = rx * _d.x + rz * _d.z;
    if (s <= 0) return 0;
    const lat = Math.hypot(rx - _d.x * s, rz - _d.z * s);
    const L = 9 + thrust * 0.2, w = 1.0 + s * 0.2;
    if (s > L) return 0;
    return thrust * 1000 * Math.pow(1 - s / L, 1.6) * Math.exp(-((lat / w) ** 2)) / (w * w);  // Pa-ish
  }
  const noise = (t, s) => Math.sin(t * 1.7 + s) * 0.5 + Math.sin(t * 4.3 + s * 2.1) * 0.3 + Math.sin(t * 9.1 + s * 0.7) * 0.2;

  function updateTrees(dt, thrust) {
    plume.getWorldPosition(_o);
    _d.set(1, 0, 0).applyQuaternion(rig.quaternion); _d.y = 0; _d.normalize();
    const breeze = 0.9;                                                     // ambient wind, m/s-ish
    for (const t of trees) {
      const px = t.root.position.x, pz = t.root.position.z;
      const q = jetAt(px, pz, thrust);
      // aerodynamic drag on the crown: F = q · Cd · A, buffeted by turbulence
      const gust = 1 + 0.35 * noise(time * 1.3, t.seed);
      const F = q * 0.5 * 0.9 * t.area * gust;
      const fx = _d.x * F + t.mass * breeze * 1.2 * noise(time * 0.6, t.seed + 3);
      const fz = _d.z * F + t.mass * breeze * 1.2 * noise(time * 0.5, t.seed + 7);
      if (t.state === 'standing') {
        // θ'' = (F·hc)/(m·hc²) − ωn²·θ − 2ζωn·θ' + (g/hc)·sinθ   (bending spring, damping, P-Δ from gravity)
        const I = t.mass * t.hc * t.hc;
        const mag = t.th.length(), pd = mag > 1e-6 ? (G / t.hc) * Math.sin(mag) / mag : G / t.hc;
        for (const [k, f] of [['x', fx], ['y', fz]]) {
          const acc = f * t.hc / I - t.wn * t.wn * t.th[k] - 2 * t.zeta * t.wn * t.om[k] + pd * t.th[k];
          t.om[k] += acc * dt;
          t.th[k] += t.om[k] * dt;
        }
        const ang = t.th.length();
        // the trunk curves: lower segments take less of the bend than the top
        if (ang > 1e-5) {
          const ax = new THREE.Vector3(t.th.y / ang, 0, -t.th.x / ang);
          t.segs.forEach((s, j) => s.quaternion.setFromAxisAngle(ax, ang * [0.22, 0.33, 0.45][j]));
        }
        if (q > 400 && Math.random() < Math.min(0.3, dt * q * 0.002)) {               // strong wind strips leaves
          t.segs[2].getWorldPosition(_crown); _crown.y += t.H * 0.25;
          spawnLeaf(_crown, new THREE.Vector2(_d.x * Math.sqrt(q) * 0.5, _d.z * Math.sqrt(q) * 0.5));
        }
        if (ang > t.breakAt) {                                         // roots fail: the tree goes over
          t.state = 'falling'; t.fall = ang * 0.6; t.fallV = t.om.length() * 0.5; t.dir.copy(t.th).normalize();
        }
      } else {
        // rigid fall about the base: φ'' = (3g / 2h)·sinφ + drag torque, until it lands
        if (t.state === 'falling') {
          const h = t.H;
          t.fallV += ((3 * G / (2 * h)) * Math.sin(t.fall) + F * 0.5 / (t.mass * h)) * dt;
          t.fall += t.fallV * dt;
          if (t.fall >= Math.PI / 2 - 0.05) { t.fall = Math.PI / 2 - 0.05; t.fallV *= -0.25; if (Math.abs(t.fallV) < 0.3) { t.fallV = 0; t.state = 'down'; } }
          t.segs.forEach(s => s.quaternion.slerp(new THREE.Quaternion(), Math.min(1, dt * 4)));
        }
        // a fallen tree slides along the ground when the jet pushes harder than friction
        const push = F / t.mass, mu = 0.6 * G;
        if (push > mu) { t.vel.x += _d.x * (push - mu) * dt; t.vel.y += _d.z * (push - mu) * dt; }
        t.vel.multiplyScalar(Math.max(0, 1 - mu * 0.4 * dt));
        t.root.position.x += t.vel.x * dt; t.root.position.z += t.vel.y * dt;
        const ax = new THREE.Vector3(t.dir.y, 0, -t.dir.x);
        t.root.quaternion.setFromAxisAngle(ax, t.fall);
      }
    }
    // leaves: drag toward the local wind, gravity, flutter, land and fade
    let n = 0;
    for (let i = 0; i < LEAF_N; i++) {
      const l = leaves[i];
      if (l.life <= 0) { leafInst.setMatrixAt(i, _zero); continue; }
      l.life -= dt;
      const q = jetAt(l.p.x, l.p.z, thrust), wv = Math.sqrt(q * 0.5) * 0.15;
      l.v.x += (_d.x * wv - l.v.x) * 1.5 * dt; l.v.z += (_d.z * wv - l.v.z) * 1.5 * dt;
      l.v.y += (-1.2 - l.v.y) * 1.2 * dt;
      l.p.addScaledVector(l.v, dt);
      if (l.p.y < 0.02) { l.p.y = 0.02; l.v.set(l.v.x * 0.9, 0, l.v.z * 0.9); }
      else { l.r.x += l.w.x * dt; l.r.y += l.w.y * dt; l.r.z += l.w.z * dt; }
      _q4.setFromEuler(l.r);
      const s = Math.min(1, l.life);
      _s4.set(s, s, s);
      leafInst.setMatrixAt(i, _m4.compose(l.p, _q4, _s4));
      n++;
    }
    leafInst.instanceMatrix.needsUpdate = true;
  }

  // ---------------- Engine state & HUD ----------------
  const thr = $('eng-throttle');
  const hud = { n1: $('eng-n1'), egt: $('eng-egt'), thrust: $('eng-thrust'), ab: $('eng-ab') };
  let n1 = 0, ab = 0, ang = 0, time = 0;
  function updateEngine(dt) {
    const t = +thr.value;
    const dry = Math.min(t, AB_AT) / AB_AT;                // 0..1 of military power
    const abCmd = t > AB_AT ? (t - AB_AT) / (100 - AB_AT) : 0;
    const target = 22 + dry * 78;                           // idle N1 ≈ 22 %
    const tau = target > n1 ? 1.7 : 2.8;                    // spool-up is quicker than spool-down
    n1 += (target - n1) * (1 - Math.exp(-dt / tau));
    const abGoal = n1 > 92 ? abCmd : 0;                     // afterburner lights only near military power
    ab += (abGoal - ab) * (1 - Math.exp(-dt / (abGoal > ab ? 0.35 : 0.25)));
    // visual shaft speed: fast enough to read as "spinning", slow enough not to strobe
    ang += (n1 / 100) * 26 * dt;
    rotor.rotation.x = ang;

    setNozzle(clamp(ab * 1.1 + (n1 > 90 ? 0.1 : 0), 0, 1));
    const glow = clamp((n1 - 40) / 60, 0, 1) * 0.5 + ab * 1.4;
    MAT.turbine.emissiveIntensity = glow;
    MAT.dark.emissiveIntensity = glow * 0.35;

    const hot = clamp((n1 - 55) / 45, 0, 1);
    hazeMat.uniforms.uPower.value = hot * 0.12 * (1 - ab);
    hazeMat.uniforms.uTime.value = time;
    flames.forEach((f, i) => {
      const u = f.material.uniforms;
      u.uTime.value = time + i * 3.1;
      u.uPower.value = ab * (i === 2 ? 1.25 : i === 1 ? 0.95 : 0.7);
      u.uLen.value = f.userData.len / 8.5;
      f.scale.set(1, 0.55 + ab * 0.45 + Math.sin(time * 40 + i) * 0.015, 1);
    });
    diamonds.forEach(d => {
      const i = d.userData.i;
      d.position.y = -(0.9 + i * 0.95) * (0.6 + 0.4 * ab);
      const r = 0.36 * (1 - i * 0.12);
      d.scale.set(r, r * 1.7, r);
      d.material.opacity = ab * (0.55 - i * 0.07) * (0.85 + 0.15 * Math.sin(time * 50 + i * 2));
    });
    eng.updateMatrixWorld(true);
    abLight.position.copy(plume.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(1.5, 0, 0).applyQuaternion(rig.quaternion));
    abLight.intensity = ab * (30 + Math.random() * 8);

    const egt = 420 + Math.pow(n1 / 100, 2) * 430 + ab * 260;
    const thrust = Math.pow(n1 / 100, 2.2) * 64 + ab * 34;
    hud.n1.textContent = Math.round(n1) + '%';
    hud.egt.textContent = Math.round(egt) + '°C';
    hud.thrust.textContent = thrust.toFixed(0) + ' kN';
    hud.ab.textContent = ab > 0.05 ? 'LIT' : t > AB_AT ? 'ARMED' : 'OFF';
    hud.ab.classList.toggle('lit', ab > 0.05);
    return thrust;
  }

  // ---------------- Interaction: drag the rig, rotate it, walk the camera ----------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let drag = null;
  function pick(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  renderer.domElement.addEventListener('pointerdown', e => {
    vp.focus({ preventScroll: true });          // so the keyboard controls work right after a click
    if (e.button !== 0) return;
    pick(e);
    const hit = ray.intersectObject(rig, true)[0];
    if (!hit) return;
    const g = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ground, g)) return;
    drag = { off: rig.position.clone().sub(g), id: e.pointerId };
    controls.enabled = false;
    vp.classList.add('dragging');
    renderer.domElement.setPointerCapture(e.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', e => {
    if (!drag) return;
    pick(e);
    const g = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ground, g)) return;
    const p = g.add(drag.off);
    rig.position.set(clamp(p.x, -30, 30), 0, clamp(p.z, -30, 30));
  });
  const endDrag = () => { if (!drag) return; drag = null; controls.enabled = true; vp.classList.remove('dragging'); };
  renderer.domElement.addEventListener('pointerup', endDrag);
  renderer.domElement.addEventListener('pointercancel', endDrag);

  // Throttle: every key press steps it (holding the key auto-repeats), so taps always register.
  const abBtn = $('eng-ab-btn');
  function setThrottle(v) {
    thr.value = clamp(Math.round(v), 0, 100);
    abBtn.classList.toggle('on', +thr.value > AB_AT);
  }
  const keys = new Set();
  const card = vp.closest('.engine-card') || vp;
  card.addEventListener('keydown', e => {
    if (e.target === thr) return;                // the slider handles its own arrow keys
    const k = e.key.toLowerCase();
    if (k === 'arrowup' || k === 'arrowdown' || k === 'pageup' || k === 'pagedown') {
      const step = (k.startsWith('page') ? 20 : e.repeat ? 2 : 5) * (k.endsWith('up') ? 1 : -1);
      setThrottle(+thr.value + step);
      e.preventDefault();
      return;
    }
    if (k === 'b') { setThrottle(+thr.value > AB_AT ? 70 : 100); return; }
    if (['w', 'a', 's', 'd', 'q', 'e', 'shift'].includes(k)) { keys.add(k); e.preventDefault(); }
    if (k === 'r') resetAll();
  });
  card.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  vp.addEventListener('blur', () => keys.clear());
  const _fwd = new THREE.Vector3(), _right = new THREE.Vector3();
  function updateKeys(dt) {
    if (!keys.size) return;
    const sp = (keys.has('shift') ? 14 : 6) * dt;
    camera.getWorldDirection(_fwd); _fwd.y = 0; _fwd.normalize();
    _right.crossVectors(_fwd, camera.up).normalize();
    const mv = new THREE.Vector3();
    if (keys.has('w')) mv.add(_fwd);
    if (keys.has('s')) mv.sub(_fwd);
    if (keys.has('d')) mv.add(_right);
    if (keys.has('a')) mv.sub(_right);
    if (mv.lengthSq()) { mv.normalize().multiplyScalar(sp); camera.position.add(mv); controls.target.add(mv); }
    if (keys.has('q')) rig.rotation.y += dt * 1.2;
    if (keys.has('e')) rig.rotation.y -= dt * 1.2;
  }
  function resetAll() { rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); resetTrees(); }
  $('eng-reset').addEventListener('click', () => { resetAll(); frameStart(); });
  abBtn.addEventListener('click', () => setThrottle(+thr.value > AB_AT ? 70 : 100));
  thr.addEventListener('input', () => setThrottle(+thr.value));

  // ---------------- Render loop (only while visible) ----------------
  function resize() {
    const w = vp.clientWidth, h = vp.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = h + 'px';
    camera.aspect = w / h;
    camera.fov = w < 560 ? 52 : 40;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(vp);
  resize();
  // narrow screens: start further back so the whole engine is in frame
  function frameStart() {
    camera.position.set(-6.5, 4.3, 11.5); controls.target.set(3.5, 1.9, 0);
    if (vp.clientWidth < 560) camera.position.sub(controls.target).multiplyScalar(1.75).add(controls.target);
    controls.update();
  }
  frameStart();
  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.05 }).observe(vp);
  let last = performance.now();
  renderer.setAnimationLoop(now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible) return;
    time += dt;
    updateKeys(dt);
    const thrust = updateEngine(dt);
    // physics in small fixed steps so the springs stay stable at any frame rate
    let left = dt;
    while (left > 1e-6) { const h = Math.min(1 / 120, left); updateTrees(h, thrust); left -= h; }
    controls.update();
    renderer.render(scene, camera);
  });
  // headless stepping for tests: advance engine + physics by `sec` seconds
  function simulate(sec) { const h = 1 / 120; for (let t = 0; t < sec; t += h) { time += h; const th = updateEngine(h); updateTrees(h, th); } }
  window.__engine = { scene, rig, trees, petals, rotor, camera, controls, setThrottle, simulate, resetAll, get n1() { return n1; }, set n1(v) { n1 = v; }, get ab() { return ab; }, set ab(v) { ab = v; } };
}

main();
