/* =========================================================
   Jet engine sandbox (Purdue Flexi Lab)
   A procedural afterburning turbofan on a test stand: throttle with spool lag, spinning fan,
   variable nozzle, afterburner plume with shock diamonds, and loose props the exhaust can push.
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

  // ---------------- Materials ----------------
  const M = {
    case: new THREE.MeshStandardMaterial({ color: 0x6f737a, metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide }),
    caseIn: new THREE.MeshStandardMaterial({ color: 0x2c2f34, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }),
    core: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide }),
    hot: new THREE.MeshStandardMaterial({ color: 0x18191c, metalness: 0.4, roughness: 0.45, side: THREE.DoubleSide }),
    petal: new THREE.MeshStandardMaterial({ color: 0xd9dbdf, metalness: 0.65, roughness: 0.32, side: THREE.DoubleSide }),
    bolt: new THREE.MeshStandardMaterial({ color: 0xd8c9b0, metalness: 0.3, roughness: 0.5 }),
    boltDark: new THREE.MeshStandardMaterial({ color: 0x3b3e44, metalness: 0.6, roughness: 0.4 }),
    blade: new THREE.MeshStandardMaterial({ color: 0x2a2c31, metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide, transparent: true }),
    spinner: new THREE.MeshStandardMaterial({ color: 0x141518, metalness: 0.6, roughness: 0.22 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x39404c, metalness: 0.5, roughness: 0.5 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xf5b301, metalness: 0.1, roughness: 0.6 }),
  };
  const shadow = m => { m.castShadow = true; m.receiveShadow = true; return m; };
  const lathe = (pts, mat, seg = 64) => shadow(new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), mat));

  // ---------------- The engine (built along local +Y = intake, then laid along world X) ----------------
  const rig = new THREE.Group();            // stand + engine, draggable as one
  scene.add(rig);
  const eng = new THREE.Group();
  eng.rotation.z = Math.PI / 2;             // local +Y (intake) → world −X; exhaust points to world +X
  eng.position.y = 2.25;
  rig.add(eng);

  // Bolt heads (instanced): rings of bolts around the axis or around a pod's face.
  const boltGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.06, 8);
  const boltSets = { light: [], dark: [] };
  function boltRing(y, r, n, kind = 'light', phase = 0) {
    for (let i = 0; i < n; i++) {
      const a = phase + i / n * Math.PI * 2;
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, -a, Math.PI / 2)).setPosition(Math.cos(a) * r, y, Math.sin(a) * r);
      boltSets[kind].push(m);
    }
  }

  // Intake + fan case: grooved outer skin, smooth inner duct
  eng.add(lathe([[1.06, 4.62], [1.18, 4.66], [1.27, 4.55], [1.28, 4.3], [1.28, 1.75], [1.18, 1.62]], M.case));
  eng.add(lathe([[1.06, 4.62], [1.1, 4.4], [1.12, 3.6], [1.08, 2.9], [0.98, 1.7]], M.caseIn));
  for (let i = 0; i < 11; i++) {
    const ring = shadow(new THREE.Mesh(new THREE.TorusGeometry(1.285, 0.018, 6, 72), M.case));
    ring.rotation.x = Math.PI / 2; ring.position.y = 2.05 + i * 0.12;
    eng.add(ring);
  }
  boltRing(4.22, 1.29, 14, 'light'); boltRing(3.55, 1.29, 14, 'light', 0.2); boltRing(2.95, 1.29, 14, 'light');
  // flange between fan case and core
  const fl1 = shadow(new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.32, 0.1, 64), M.case)); fl1.position.y = 1.72; eng.add(fl1);
  boltRing(1.72, 1.33, 40, 'light');

  // Fan rotor: twisted, swept blades + ogive spinner
  const fan = new THREE.Group();
  fan.position.y = 3.95;
  eng.add(fan);
  const BLADES = 22;
  const bladeGeo = (() => {
    const g = new THREE.BoxGeometry(0.84, 0.36, 0.035, 10, 4, 1);
    g.translate(0.42 + 0.27, 0, 0);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = (v.x - 0.27) / 0.84;               // 0 at hub → 1 at tip
      const chord = lerp(0.75, 1.2, k);
      let y = v.y * chord, z = v.z;
      const twist = lerp(1.05, 0.42, k);           // blade angle flattens toward the tip
      const yy = y * Math.cos(twist) - z * Math.sin(twist), zz = y * Math.sin(twist) + z * Math.cos(twist);
      p.setXYZ(i, v.x, yy - 0.05 * k * k, zz + 0.1 * k * k);
    }
    g.computeVertexNormals();
    return g;
  })();
  for (let i = 0; i < BLADES; i++) {
    const b = shadow(new THREE.Mesh(bladeGeo, M.blade));
    b.rotation.y = i / BLADES * Math.PI * 2;
    fan.add(b);
  }
  const hub = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.4, 32), M.spinner));
  fan.add(hub);
  const spinPts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; spinPts.push([0.32 * Math.sqrt(1 - t * t * 0.98) * (1 - t * 0.15), 0.18 + t * 0.78]); }
  spinPts.push([0, 0.97]);
  const spinner = lathe(spinPts, M.spinner, 48);
  fan.add(spinner);
  // swirl marks on the spinner so its rotation reads at low speed
  const markMat = new THREE.MeshBasicMaterial({ color: 0x8c9099 });
  for (let i = 0; i < 3; i++) {
    const mk = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.36, 0.11), markMat);
    const a = i / 3 * Math.PI * 2;
    mk.position.set(Math.cos(a) * 0.26, 0.42, Math.sin(a) * 0.26);
    mk.rotation.set(0.45, -a, 0);
    fan.add(mk);
  }
  // motion-blur disc that fades in as the fan spools up
  const blurMat = new THREE.MeshBasicMaterial({ color: 0x3a3d44, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const blurDisc = new THREE.Mesh(new THREE.RingGeometry(0.3, 1.11, 64), blurMat);
  blurDisc.rotation.x = Math.PI / 2;
  fan.add(blurDisc);
  // stator vanes behind the fan
  for (let i = 0; i < 30; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.12, 0.02), M.caseIn);
    const a = i / 30 * Math.PI * 2;
    s.position.set(Math.cos(a) * 0.66, 3.45, Math.sin(a) * 0.66);
    s.rotation.set(0.5, -a, 0);
    eng.add(s);
  }
  const coreFace = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 48), M.caseIn));
  coreFace.position.y = 3.3; eng.add(coreFace);

  // Core casing (compressor / combustor) with four radial pods
  eng.add(lathe([[1.18, 1.68], [1.02, 1.55], [1.05, 1.1], [1.0, 0.4], [0.95, -0.35], [1.02, -0.5]], M.core));
  const fl2 = shadow(new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 0.12, 64), M.core)); fl2.position.y = 1.28; eng.add(fl2);
  boltRing(1.28, 1.09, 30, 'light', 0.05);
  const fl3 = shadow(new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.06, 0.1, 64), M.core)); fl3.position.y = -0.45; eng.add(fl3);
  boltRing(-0.45, 1.07, 30, 'light');
  const podGeo = new THREE.CylinderGeometry(0.23, 0.25, 0.75, 24);
  const podRib = new THREE.CylinderGeometry(0.27, 0.27, 0.06, 24);
  const podFace = new THREE.CylinderGeometry(0.33, 0.33, 0.1, 32);
  const hexCap = new THREE.CylinderGeometry(0.12, 0.12, 0.1, 6);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const pod = new THREE.Group();
    pod.position.y = 0.55;
    pod.rotation.y = -a;
    eng.add(pod);
    const arm = new THREE.Group();           // local +Y of `arm` points radially outward
    arm.rotation.z = -Math.PI / 2;
    pod.add(arm);
    const body = shadow(new THREE.Mesh(podGeo, M.core)); body.position.y = 1.2; arm.add(body);
    for (let r = 0; r < 4; r++) { const rb = shadow(new THREE.Mesh(podRib, M.core)); rb.position.y = 0.98 + r * 0.15; arm.add(rb); }
    const face = shadow(new THREE.Mesh(podFace, M.core)); face.position.y = 1.6; arm.add(face);
    const cap = shadow(new THREE.Mesh(hexCap, M.boltDark)); cap.position.y = 1.69; arm.add(cap);
    // bolt circle on the pod face, as instanced bolts expressed in engine space
    pod.updateMatrix(); arm.updateMatrix();
    const toEng = new THREE.Matrix4().copy(pod.matrix).multiply(arm.matrix);
    for (let i = 0; i < 9; i++) {
      const b = i / 9 * Math.PI * 2;
      const m = new THREE.Matrix4().makeTranslation(Math.cos(b) * 0.25, 1.67, Math.sin(b) * 0.25);
      boltSets.light.push(toEng.clone().multiply(m));
    }
  }

  // Hot section: black turbine casing with bands, access panels and dark bolts
  eng.add(lathe([[1.02, -0.5], [1.16, -0.7], [1.2, -1.2], [1.21, -2.2], [1.24, -2.45]], M.hot));
  [-0.75, -1.55, -2.32].forEach(y => {
    const band = shadow(new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.13, 64), M.hot));
    band.position.y = y; eng.add(band);
    boltRing(y, 1.26, 26, 'dark');
  });
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.3;
    const pnl = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.34), M.boltDark));
    pnl.position.set(Math.cos(a) * 1.22, -1.15, Math.sin(a) * 1.22);
    pnl.rotation.y = -a;
    eng.add(pnl);
  }
  // glowing turbine face deep in the exhaust
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff5a1f, emissiveIntensity: 0, metalness: 0.3, roughness: 0.6 });
  const tFace = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.04, 48), glowMat);
  tFace.position.y = -2.0; eng.add(tFace);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 32), glowMat);
  cone.position.y = -2.45; cone.rotation.x = Math.PI; eng.add(cone);
  const duct = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.9, 48, 1, true), M.caseIn);
  duct.position.y = -2.65; eng.add(duct);

  // Convergent-divergent nozzle: hinged petals + actuator rods
  const PETALS = 26;
  const petals = [];
  const petalGeo = new THREE.BoxGeometry(2 * Math.PI * 1.24 / PETALS * 1.12, 2.15, 0.035);
  petalGeo.translate(0, -1.075, 0);
  const rodGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
  for (let i = 0; i < PETALS; i++) {
    const a = i / PETALS * Math.PI * 2;
    const hinge = new THREE.Group();
    hinge.position.set(Math.cos(a) * 1.22, -2.45, Math.sin(a) * 1.22);
    hinge.rotation.y = -a + Math.PI / 2;
    eng.add(hinge);
    const flap = shadow(new THREE.Mesh(petalGeo, M.petal));
    hinge.add(flap);
    petals.push(flap);
    // a raised stiffener on each petal
    const rib = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.1, 0.05), M.petal));
    rib.position.set(0, -1.05, 0.04); flap.add(rib);
    if (i % 2 === 0) {
      const rod = shadow(new THREE.Mesh(rodGeo, M.core));
      rod.userData = { a };
      eng.add(rod);
      flap.userData.rod = rod;
    }
  }
  function setNozzle(open) {          // open 0..1: petals splay outward
    const ang = lerp(0.05, 0.2, open);
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    for (const f of petals) {
      f.rotation.x = -ang;
      const rod = f.userData.rod;
      if (!rod) continue;
      const a = rod.userData.a;
      // rod from the turbine band to the middle of the petal
      p.set(Math.cos(a) * 1.3, -1.6, Math.sin(a) * 1.3);
      f.updateMatrixWorld(true);
      q.set(0, -1.1, 0.06).applyMatrix4(f.matrixWorld).applyMatrix4(new THREE.Matrix4().copy(eng.matrixWorld).invert());
      rod.position.copy(p).add(q).multiplyScalar(0.5);
      rod.scale.y = p.distanceTo(q);
      rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    }
  }

  // Instanced bolts
  for (const [kind, mat] of [['light', M.bolt], ['dark', M.boltDark]]) {
    const list = boltSets[kind];
    const im = new THREE.InstancedMesh(boltGeo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = true;
    eng.add(im);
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

  // ---------------- Test stand ----------------
  const stand = new THREE.Group();
  rig.add(stand);
  const base = shadow(new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.28, 2.6), M.steel)); base.position.y = 0.14; stand.add(base);
  [-1.29, 1.29].forEach(z => { const e = shadow(new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.05, 0.08), M.yellow)); e.position.set(0, 0.3, z); stand.add(e); });
  [-1.9, 1.6].forEach(x => {
    [-0.55, 0.55].forEach(z => {
      const post = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 0.16), M.steel));
      post.position.set(x, 0.8, z); post.rotation.x = z > 0 ? -0.25 : 0.25; stand.add(post);
    });
    const cradle = shadow(new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.07, 8, 32, Math.PI * 0.8), M.steel));
    cradle.position.set(x, 2.25, 0); cradle.rotation.set(0, Math.PI / 2, Math.PI * 1.1); stand.add(cradle);
  });

  // ---------------- Loose props the exhaust can push ----------------
  const props = [];
  const coneGeo = new THREE.ConeGeometry(0.28, 0.75, 20);
  coneGeo.translate(0, 0.375, 0);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a2b, roughness: 0.6 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.85 });
  const PROP_START = [
    ['cone', 9.5, -0.7], ['cone', 10.5, 0.8], ['cone', 12.5, -0.2], ['cone', 14, 1.4],
    ['crate', 11.5, -1.8], ['crate', 15.5, 0.2], ['cone', 17, -1.1],
  ];
  for (const [kind, x, z] of PROP_START) {
    const holder = new THREE.Group();
    const mesh = shadow(new THREE.Mesh(kind === 'cone' ? coneGeo : new THREE.BoxGeometry(0.8, 0.8, 0.8), kind === 'cone' ? coneMat : crateMat));
    if (kind === 'crate') mesh.position.y = 0.4;
    holder.add(mesh);
    scene.add(holder);
    props.push({ kind, holder, mesh, x0: x, z0: z, vel: new THREE.Vector3(), tilt: 0, spin: 0, r: kind === 'cone' ? 0.32 : 0.5, mass: kind === 'cone' ? 1 : 4 });
  }
  function resetProps() {
    for (const p of props) {
      p.holder.position.set(p.x0, 0, p.z0);
      p.holder.rotation.set(0, Math.random() * 3, 0);
      p.mesh.rotation.set(0, 0, 0);
      p.mesh.position.y = p.kind === 'crate' ? 0.4 : 0;
      p.vel.set(0, 0, 0); p.tilt = 0;
    }
  }
  resetProps();

  // ---------------- Engine state & HUD ----------------
  const thr = $('eng-throttle');
  const hud = { n1: $('eng-n1'), egt: $('eng-egt'), thrust: $('eng-thrust'), ab: $('eng-ab') };
  let n1 = 0, ab = 0, ang = 0, time = 0;
  const thrTarget = () => +thr.value;
  function updateEngine(dt) {
    const t = thrTarget();
    const dry = Math.min(t, AB_AT) / AB_AT;                // 0..1 of military power
    const abCmd = t > AB_AT ? (t - AB_AT) / (100 - AB_AT) : 0;
    const target = 22 + dry * 78;                           // idle N1 ≈ 22 %
    const tau = target > n1 ? 1.7 : 2.8;                    // spool-up is quicker than spool-down
    n1 += (target - n1) * (1 - Math.exp(-dt / tau));
    // afterburner lights only near military power, and lights/dies quickly
    const abGoal = n1 > 92 ? abCmd : 0;
    ab += (abGoal - ab) * (1 - Math.exp(-dt / (abGoal > ab ? 0.35 : 0.25)));
    ang += (n1 / 100) * 30 * dt;
    fan.rotation.y = ang;
    const spin = clamp((n1 - 30) / 50, 0, 1);
    M.blade.opacity = 1 - spin * 0.7;
    blurMat.opacity = spin * 0.55;

    setNozzle(clamp(ab * 1.1 + (n1 > 90 ? 0.1 : 0), 0, 1));
    glowMat.emissiveIntensity = clamp((n1 - 30) / 70, 0, 1) * 1.6 + ab * 2.5;

    const hot = clamp((n1 - 55) / 45, 0, 1);
    hazeMat.uniforms.uPower.value = hot * 0.12 * (1 - ab);
    hazeMat.uniforms.uTime.value = time;
    flames.forEach((f, i) => {
      const u = f.material.uniforms;
      u.uTime.value = time + i * 3.1;
      u.uPower.value = ab * (i === 2 ? 1.25 : i === 1 ? 0.95 : 0.7);
      u.uLen.value = f.userData.len / 8.5;
      const s = 0.55 + ab * 0.45 + Math.sin(time * 40 + i) * 0.015;
      f.scale.set(1, s, 1);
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

  // Exhaust pushes props: force along the jet axis, decaying with distance and off-axis offset.
  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _rel = new THREE.Vector3();
  function updateProps(dt, thrust) {
    plume.getWorldPosition(_o);
    _d.set(1, 0, 0).applyQuaternion(rig.quaternion);
    const L = 6 + thrust * 0.16;
    for (const p of props) {
      _rel.copy(p.holder.position).sub(_o); _rel.y = 0;
      const s = _rel.dot(_d);
      if (s > 0 && s < L) {
        const lat = Math.hypot(_rel.x - _d.x * s, _rel.z - _d.z * s);
        const w = 0.9 + s * 0.22;
        const f = thrust * 0.3 * (1 - s / L) * Math.exp(-((lat / w) ** 2)) / p.mass;
        if (f > (p.tilt > 1.4 ? 2 : 6)) {                     // static friction: weak exhaust can't move it
          p.vel.addScaledVector(_d, f * dt);
          const side = Math.sign((_rel.x - _d.x * s) * -_d.z + (_rel.z - _d.z * s) * _d.x) || 1;
          p.vel.addScaledVector(new THREE.Vector3(-_d.z, 0, _d.x), side * f * 0.15 * dt);
          if (p.kind === 'cone' && f > 9) p.tilt = Math.min(Math.PI / 2, p.tilt + dt * 6); // cones blow over
        }
      }
      p.vel.multiplyScalar(Math.exp(-(p.tilt > 1.4 ? 1.2 : 2.6) * dt)); // sliding friction
      p.holder.position.addScaledVector(p.vel, dt);
      const sp = p.vel.length();
      if (sp > 0.05) {
        p.holder.rotation.y = Math.atan2(-p.vel.z, p.vel.x);
        if (p.kind === 'cone' && p.tilt > 1.4) p.mesh.rotation.x += sp * dt * 2.2; // roll on its side
        if (p.kind === 'crate') p.mesh.rotation.y += sp * dt * 0.4;
      }
      if (p.kind === 'cone') { p.mesh.rotation.z = -p.tilt; p.mesh.position.y = Math.sin(p.tilt) * 0.28; }
    }
    // keep props from overlapping each other
    for (let i = 0; i < props.length; i++) for (let j = i + 1; j < props.length; j++) {
      const a = props[i].holder.position, b = props[j].holder.position;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = props[i].r + props[j].r;
      if (d > 0 && d < min) {
        const push = (min - d) / 2, nx = dx / d, nz = dz / d;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
      }
    }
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

  const keys = new Set();
  vp.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'shift'].includes(k)) { keys.add(k); e.preventDefault(); }
    if (k === 'r') { rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); resetProps(); }
  });
  vp.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  vp.addEventListener('blur', () => keys.clear());
  renderer.domElement.addEventListener('pointerdown', () => vp.focus({ preventScroll: true }));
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
    if (keys.has('arrowup')) { thr.value = Math.min(100, +thr.value + dt * 45); thr.dispatchEvent(new Event('input')); }
    if (keys.has('arrowdown')) { thr.value = Math.max(0, +thr.value - dt * 45); thr.dispatchEvent(new Event('input')); }
  }

  $('eng-reset').addEventListener('click', () => {
    rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); resetProps();
    frameStart();
  });
  const abBtn = $('eng-ab-btn');
  abBtn.addEventListener('click', () => { thr.value = +thr.value > AB_AT ? 70 : 100; thr.dispatchEvent(new Event('input')); });
  thr.addEventListener('input', () => { abBtn.classList.toggle('on', +thr.value > AB_AT); });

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
    camera.position.set(-6.5, 4.3, 11.5); controls.target.set(2.5, 1.9, 0);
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
    updateProps(dt, thrust);
    controls.update();
    renderer.render(scene, camera);
  });
  window.__engine = { scene, rig, props, camera, controls, get n1() { return n1; }, set n1(v) { n1 = v; }, get ab() { return ab; }, set ab(v) { ab = v; } };
}

main();
