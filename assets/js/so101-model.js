/* Builds the LeRobot SO-101 arm from its URDF (exported to JSON) and decimated STL meshes.
   Source model: TheRobotStudio/SO-ARM100, Simulation/SO101/so101_new_calib.urdf (Apache-2.0). */
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

const BASE = new URL('../so101/', import.meta.url);

export async function buildSO101({ scale = 10 } = {}) {
  const spec = await fetch(new URL('so101.json', BASE)).then(r => r.json());
  const loader = new STLLoader();
  const names = [...new Set(Object.values(spec.links).flat().map(v => v.mesh))];
  const geos = {};
  await Promise.all(names.map(n => loader.loadAsync(new URL('meshes/' + n, BASE).href).then(g => { geos[n] = g; })));

  const MAT = {
    '3d_printed': new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.62, metalness: 0 }),
    sts3215: new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.4, metalness: 0.15 }),
  };
  const euler = rpy => new THREE.Euler(rpy[0], rpy[1], rpy[2], 'ZYX'); // URDF rpy = Rz(y)·Ry(p)·Rx(r)

  // URDF is z-up; the scene is y-up.
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  root.scale.setScalar(scale);
  const links = { base_link: new THREE.Group() };
  root.add(links.base_link);
  const joints = {};
  const pending = [...spec.joints];
  while (pending.length) {
    const i = pending.findIndex(j => links[j.parent]);
    if (i < 0) throw new Error('URDF tree is disconnected');
    const j = pending.splice(i, 1)[0];
    const frame = new THREE.Group();
    frame.position.fromArray(j.xyz);
    frame.quaternion.setFromEuler(euler(j.rpy));
    const mover = new THREE.Group();
    frame.add(mover);
    links[j.parent].add(frame);
    links[j.child] = mover;
    joints[j.name] = { ...j, frame, mover, axisV: new THREE.Vector3().fromArray(j.axis).normalize(), value: 0 };
  }
  for (const [name, visuals] of Object.entries(spec.links)) {
    for (const v of visuals) {
      const m = new THREE.Mesh(geos[v.mesh], MAT[v.material] || MAT['3d_printed']);
      m.position.fromArray(v.xyz);
      m.quaternion.setFromEuler(euler(v.rpy));
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.part = v.mesh;
      links[name].add(m);
    }
  }
  function setJoint(name, value) {
    const j = joints[name];
    if (j.type !== 'revolute') return;
    j.value = value;
    j.mover.quaternion.setFromAxisAngle(j.axisV, value);
  }
  return { root, links, joints, setJoint, tip: links.gripper_frame_link };
}
