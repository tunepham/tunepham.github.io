# Jet engine mesh

`engine.json` + `engine.bin` are generated from the SOLIDWORKS assembly `JET ENGINE.STEP` (AP214, 745 bodies)
for the Purdue Flexi Lab sandbox in `assets/js/engine-demo.js`.

Pipeline: gmsh/OpenCascade surface tessellation (size max 40 mm, 5 elements per 2π of curvature), then
edge-preserving vertex clustering. Parts are merged per (motion, material): `static`, `rotor` (spins about +X),
and `petal` (each nozzle petal kept separate with its hinge point and axis).

Format: positions are Int16, dequantised as `q / 32767 * half + center` (millimetres, engine axis +X = intake);
indices are Uint16. Each entry in `meshes` gives byte offsets into `engine.bin`.
