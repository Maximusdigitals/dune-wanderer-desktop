import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const angleLerp = (a, b, t) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};
let seed = 246813579;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const rand = (min, max) => min + random() * (max - min);
function hash2(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function valueNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u), lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v);
}
const fbm = (x, z) => valueNoise(x, z) * 0.58 + valueNoise(x * 2.17 + 13, z * 2.17 - 9) * 0.28 + valueNoise(x * 4.9 - 7, z * 4.9 + 21) * 0.14;

const WORLD_RADIUS = 205;
const PLACES = {
  camp: { name: 'Wanderer Camp', x: 0, z: 72, r: 17, h: 3.2, color: '#ffd166' },
  sunOasis: { name: 'Sun Oasis', x: -58, z: -18, r: 20, h: 2.4, color: '#35c4e8' },
  mirageOasis: { name: 'Mirage Oasis', x: 58, z: -42, r: 21, h: 2.7, color: '#5ee7ff', trap: true },
  palmOasis: { name: 'Palm Oasis', x: -132, z: -38, r: 20, h: 2.5, color: '#35c4e8' },
  ruins: { name: 'Broken Crown Ruins', x: 4, z: -8, r: 23, h: 5.2, color: '#fff3cf' },
  boneField: { name: 'Bone Field', x: -38, z: 38, r: 22, h: 4.4, color: '#f4ead2' },
  watchtower: { name: 'Old Watchtower', x: 48, z: 34, r: 18, h: 7.2, color: '#ffb454' },
  emberOutpost: { name: 'Ember Outpost', x: 132, z: 96, r: 24, h: 4.6, color: '#ff8c42' },
  glassDunes: { name: 'Glass Dunes', x: -142, z: 66, r: 28, h: 5.4, color: '#b8f3ff' },
  whisperCave: { name: 'Whisper Cave', x: -118, z: -102, r: 24, h: 3.6, color: '#c9a7ff' },
  saltCave: { name: 'Salt Cave', x: 138, z: -108, r: 24, h: 3.8, color: '#ffffff' },
  hollowCave: { name: 'Hollow Cave', x: 16, z: -164, r: 25, h: 3.7, color: '#8ee8ff' },
  traveler: { name: 'Stranded Traveler', x: -104, z: 122, r: 18, h: 3.4, color: '#9dffb0' },
};
const OASES = [
  { id: 'sunOasis', place: PLACES.sunOasis, trap: false },
  { id: 'mirageOasis', place: PLACES.mirageOasis, trap: true },
  { id: 'palmOasis', place: PLACES.palmOasis, trap: false },
];
const oasisVisuals = new Map();
function terrainHeight(x, z) {
  const d = Math.hypot(x, z);
  const duneA = Math.sin(x * 0.055 + z * 0.021 + fbm(x * 0.018, z * 0.018) * 5.2) * 3.4;
  const duneB = Math.sin(z * 0.073 - x * 0.018 + 1.7) * 2.15;
  const ripples = Math.sin(x * 0.42 + z * 0.18) * 0.11;
  let h = 4.6 + duneA + duneB + (fbm(x * 0.032 + 4, z * 0.032 - 3) - 0.5) * 4.6 + ripples;
  for (const place of Object.values(PLACES)) {
    const dist = Math.hypot(x - place.x, z - place.z);
    const w = smoothstep(place.r, place.r * 0.36, dist);
    h = lerp(h, place.h, w * 0.94);
  }
  // A rising rim keeps the compact region readable and bounded without invisible walls doing all the work.
  h += smoothstep(184, 242, d) * 26;
  return h;
}
// Terrain height is sampled dozens of times per frame (aim march, wind sand,
// movement, camera). Cache it once at load on a 257x257 grid over the whole
// playfield and bilinear-sample it: same dunes to within a few centimetres,
// without the per-frame fbm/trig cost. Outside the grid, fall back to the
// exact function.
const HEIGHT_GRID = 257;
const HEIGHT_HALF = 270;
const HEIGHT_STEP = (HEIGHT_HALF * 2) / (HEIGHT_GRID - 1);
let heightGrid = null;
function buildHeightGrid() {
  heightGrid = new Float32Array(HEIGHT_GRID * HEIGHT_GRID);
  for (let j = 0; j < HEIGHT_GRID; j++) {
    for (let i = 0; i < HEIGHT_GRID; i++) {
      heightGrid[j * HEIGHT_GRID + i] = terrainHeight(-HEIGHT_HALF + i * HEIGHT_STEP, -HEIGHT_HALF + j * HEIGHT_STEP);
    }
  }
}
const groundY = (x, z) => {
  if (!heightGrid) return terrainHeight(x, z);
  const fx = (x + HEIGHT_HALF) / HEIGHT_STEP;
  const fz = (z + HEIGHT_HALF) / HEIGHT_STEP;
  if (fx < 0 || fz < 0 || fx > HEIGHT_GRID - 1 || fz > HEIGHT_GRID - 1) return terrainHeight(x, z);
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz;
  const i00 = heightGrid[iz * HEIGHT_GRID + ix];
  const i10 = heightGrid[iz * HEIGHT_GRID + Math.min(ix + 1, HEIGHT_GRID - 1)];
  const i01 = heightGrid[Math.min(iz + 1, HEIGHT_GRID - 1) * HEIGHT_GRID + ix];
  const i11 = heightGrid[Math.min(iz + 1, HEIGHT_GRID - 1) * HEIGHT_GRID + Math.min(ix + 1, HEIGHT_GRID - 1)];
  return lerp(lerp(i00, i10, tx), lerp(i01, i11, tx), tz);
};
function distanceToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

const container = $('game-canvas');
const viewportSize = () => ({
  width: Math.max(320, Math.round(window.visualViewport?.width || window.innerWidth)),
  height: Math.max(320, Math.round(window.visualViewport?.height || window.innerHeight)),
});
const initialViewport = viewportSize();
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(initialViewport.width, initialViewport.height, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd8edf2, 155, 560);
const camera = new THREE.PerspectiveCamera(58, initialViewport.width / initialViewport.height, 0.1, 900);
const hemi = new THREE.HemisphereLight(0xcdf3ff, 0xd9a35f, 1.75);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0bd, 3.6);
sun.position.set(72, 105, 38);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -78;
sun.shadow.camera.right = 78;
sun.shadow.camera.top = 78;
sun.shadow.camera.bottom = -78;
sun.shadow.camera.near = 15;
sun.shadow.camera.far = 300;
sun.shadow.bias = -0.0003;
scene.add(sun);
scene.add(sun.target);

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(680, 24, 14),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 vWorld; void main(){ vWorld=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vWorld;
      void main(){
        vec3 dir=normalize(vWorld);
        float h=clamp(dir.y*0.5+0.5,0.0,1.0);
        vec3 horizon=vec3(1.0,0.86,0.62);
        vec3 blue=vec3(0.22,0.68,0.94);
        vec3 deep=vec3(0.05,0.38,0.78);
        vec3 col=mix(horizon,blue,smoothstep(0.43,0.68,h));
        col=mix(col,deep,smoothstep(0.68,1.0,h));
        vec3 sunDir=normalize(vec3(0.55,0.72,0.29));
        float disc=smoothstep(0.9993,0.99975,dot(dir,sunDir));
        float glow=pow(max(dot(dir,sunDir),0.0),90.0);
        col += vec3(1.0,0.82,0.42)*glow*0.75 + vec3(1.0,0.96,0.78)*disc*1.8;
        gl_FragColor=vec4(col,1.0);
      }`,
  }),
);
scene.add(sky);

const animated = [];
const colliders = [];
const cacti = [];
const materials = {
  sandDark: new THREE.MeshStandardMaterial({ color: 0xc98d4e, roughness: 1 }),
  rock: new THREE.MeshStandardMaterial({ color: 0x9b6b4a, roughness: 0.96, flatShading: true }),
  mesa: new THREE.MeshStandardMaterial({ color: 0xb96f43, roughness: 1, flatShading: true }),
  stone: new THREE.MeshStandardMaterial({ color: 0xcbb58d, roughness: 0.94 }),
  darkStone: new THREE.MeshStandardMaterial({ color: 0x8d7357, roughness: 0.97 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x7a4a28, roughness: 0.9 }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x4a2d1b, roughness: 0.95 }),
  canvas: new THREE.MeshStandardMaterial({ color: 0xf2d492, roughness: 0.9 }),
  redCanvas: new THREE.MeshStandardMaterial({ color: 0xb84a39, roughness: 0.9 }),
  bone: new THREE.MeshStandardMaterial({ color: 0xf2e5c8, roughness: 0.88 }),
  palmTrunk: new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.95 }),
  palmLeaf: new THREE.MeshStandardMaterial({ color: 0x2e9e62, roughness: 0.85, side: THREE.DoubleSide }),
  cactus: new THREE.MeshStandardMaterial({ color: 0x2f9e5f, roughness: 0.82 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xffc15e, emissive: 0x7a3c00, emissiveIntensity: 0.28, roughness: 0.38, metalness: 0.45 }),
};
function mesh(geometry, material, x = 0, y = 0, z = 0, parent = scene) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
const box = (w, h, d, material, x, y, z, parent) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);
const cylinder = (rt, rb, h, material, x, y, z, parent, seg = 12) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material, x, y, z, parent);
const cone = (r, h, material, x, y, z, parent, seg = 10) => mesh(new THREE.ConeGeometry(r, h, seg), material, x, y, z, parent);
const sphere = (r, material, x, y, z, parent, w = 16, h = 12) => mesh(new THREE.SphereGeometry(r, w, h), material, x, y, z, parent);
const addCollider = (x, z, r, label = 'obstacle') => colliders.push({ x, z, r, label });

function buildTerrain() {
  const size = 540, segments = 152;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const low = new THREE.Color(0xc98a48), mid = new THREE.Color(0xe8b96f), high = new THREE.Color(0xffd894), shadow = new THREE.Color(0xa96a35);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    const slope = Math.abs(terrainHeight(x + 1.5, z) - h) + Math.abs(terrainHeight(x, z + 1.5) - h);
    const n = fbm(x * 0.09 + 8, z * 0.09 - 4);
    tmp.copy(low).lerp(mid, clamp((h - 1) / 9, 0, 1)).lerp(high, clamp((h - 8) / 10, 0, 0.75));
    if (slope > 0.72) tmp.lerp(shadow, clamp((slope - 0.72) * 0.55, 0, 0.58));
    tmp.offsetHSL(0, 0, (n - 0.5) * 0.055);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2 + rand(-0.12, 0.12);
    const d = rand(300, 430);
    const mesa = cylinder(rand(18, 34), rand(28, 48), rand(18, 42), materials.mesa, Math.cos(a) * d, rand(2, 9), Math.sin(a) * d, scene, 7);
    mesa.castShadow = false;
    mesa.receiveShadow = false;
  }
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, roughness: 1, depthWrite: false });
  const clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 7), cloudMat, 46);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 46; i++) {
    dummy.position.set(rand(-380, 380), rand(96, 140), rand(-380, 380));
    dummy.rotation.set(0, random() * Math.PI, 0);
    dummy.scale.set(rand(10, 26), rand(3.2, 6.2), rand(5, 11));
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  clouds.castShadow = false; clouds.receiveShadow = false;
  scene.add(clouds);
  animated.push((t) => { clouds.position.x = Math.sin(t * 0.014) * 7; });
}

function scatterPoint(margin = 0) {
  for (let tries = 0; tries < 90; tries++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * (WORLD_RADIUS - 5);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    let blocked = false;
    for (const place of Object.values(PLACES)) {
      if (Math.hypot(x - place.x, z - place.z) < place.r * 0.48 + margin) blocked = true;
    }
    if (!blocked) return { x, z, y: groundY(x, z) };
  }
  return null;
}

function buildNature() {
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const rockPoints = [];
  for (let i = 0; i < 900 && rockPoints.length < 330; i++) { const p = scatterPoint(); if (p) rockPoints.push(p); }
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97, flatShading: true }), rockPoints.length);
  rockPoints.forEach((p, i) => {
    const s = rand(0.35, 2.15);
    dummy.position.set(p.x, p.y + s * 0.28, p.z);
    dummy.rotation.set(random() * 3, random() * 3, random() * 3);
    dummy.scale.set(s, s * rand(0.55, 1.05), s * rand(0.7, 1.25));
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    rocks.setColorAt(i, color.setHSL(rand(0.055, 0.09), rand(0.32, 0.52), rand(0.34, 0.52)));
    if (s > 0.78) addCollider(p.x, p.z, s * 0.82, 'rock');
  });
  rocks.castShadow = true; rocks.receiveShadow = true; scene.add(rocks);

  // Cacti are instanced for performance, but every position is tracked so nearby ones can shoot spikes.
  const cactusPoints = [];
  for (let i = 0; i < 700 && cactusPoints.length < 155; i++) { const p = scatterPoint(1); if (p) cactusPoints.push(p); }
  const trunkGeo = new THREE.CapsuleGeometry(0.34, 1.85, 3, 7);
  trunkGeo.translate(0, 1.25, 0);
  const armGeo = new THREE.CapsuleGeometry(0.2, 0.82, 3, 6);
  armGeo.translate(0, 0.48, 0);
  const cactusTrunks = new THREE.InstancedMesh(trunkGeo, materials.cactus, cactusPoints.length);
  const cactusArmsL = new THREE.InstancedMesh(armGeo, materials.cactus, cactusPoints.length);
  const cactusArmsR = new THREE.InstancedMesh(armGeo, materials.cactus, cactusPoints.length);
  const flowerGeo = new THREE.OctahedronGeometry(0.16, 0);
  flowerGeo.translate(0, 2.48, 0);
  const flowers = new THREE.InstancedMesh(flowerGeo, new THREE.MeshStandardMaterial({ color: 0xff6b9a, emissive: 0x7a1235, emissiveIntensity: 0.35, roughness: 0.6 }), cactusPoints.length);
  cactusPoints.forEach((p, i) => {
    const s = rand(0.55, 1.02);
    const rot = random() * Math.PI * 2;
    dummy.position.set(p.x, p.y - 0.05, p.z);
    dummy.rotation.set(0, rot, rand(-0.04, 0.04));
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    cactusTrunks.setMatrixAt(i, dummy.matrix);
    flowers.setMatrixAt(i, dummy.matrix);
    for (const [inst, side] of [[cactusArmsL, -1], [cactusArmsR, 1]]) {
      dummy.position.set(p.x + Math.cos(rot) * side * 0.52 * s, p.y + 1.18 * s, p.z - Math.sin(rot) * side * 0.52 * s);
      dummy.rotation.set(0, rot, side * 0.28);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    const routeDist = distanceToSegment(p.x, p.z, 0, 61, PLACES.sunOasis.x, PLACES.sunOasis.z);
    const nearSafePlace = Math.hypot(p.x - PLACES.camp.x, p.z - PLACES.camp.z) < 24 || Math.hypot(p.x - PLACES.sunOasis.x, p.z - PLACES.sunOasis.z) < 24;
    cacti.push({ x: p.x, z: p.z, y: p.y, scale: s, cooldown: rand(0.8, 3.8), warnT: 0, shooter: !nearSafePlace && routeDist > 20 && random() < 0.3, range: 22 });
    addCollider(p.x, p.z, 0.55 * s, 'cactus');
  });
  [cactusTrunks, cactusArmsL, cactusArmsR, flowers].forEach((m) => { m.castShadow = m === cactusTrunks; m.receiveShadow = true; scene.add(m); });

  const grassCount = 1900;
  const grassGeo = new THREE.ConeGeometry(0.09, 0.72, 5);
  grassGeo.translate(0, 0.34, 0);
  const grass = new THREE.InstancedMesh(grassGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), grassCount);
  let placed = 0;
  for (let i = 0; i < grassCount * 2 && placed < grassCount; i++) {
    const p = scatterPoint(-4);
    if (!p) continue;
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(rand(-0.28, 0.28), random() * Math.PI, rand(-0.28, 0.28));
    dummy.scale.set(rand(0.8, 1.8), rand(0.7, 1.9), rand(0.8, 1.8));
    dummy.updateMatrix();
    grass.setMatrixAt(placed, dummy.matrix);
    grass.setColorAt(placed, color.setHSL(rand(0.09, 0.16), rand(0.48, 0.78), rand(0.3, 0.48)));
    placed++;
  }
  grass.count = placed;
  grass.receiveShadow = true;
  scene.add(grass);

  const boneCount = 96;
  const ribs = new THREE.InstancedMesh(new THREE.TorusGeometry(1.15, 0.09, 5, 14, Math.PI), materials.bone, boneCount);
  for (let i = 0; i < boneCount; i++) {
    const nearBones = i < 34;
    const x = nearBones ? PLACES.boneField.x + rand(-18, 18) : rand(-185, 185);
    const z = nearBones ? PLACES.boneField.z + rand(-18, 18) : rand(-185, 185);
    dummy.position.set(x, groundY(x, z) + 0.08, z);
    dummy.rotation.set(0, random() * Math.PI, rand(-0.16, 0.16));
    dummy.scale.setScalar(rand(0.65, 1.9));
    dummy.updateMatrix();
    ribs.setMatrixAt(i, dummy.matrix);
  }
  ribs.castShadow = false; ribs.receiveShadow = true; scene.add(ribs);
}

let palmTrunkGeometry = null;
let palmCrownGeometry = null;
function getPalmGeometries() {
  if (palmTrunkGeometry && palmCrownGeometry) return { trunk: palmTrunkGeometry, crown: palmCrownGeometry };
  const trunkParts = [];
  for (let i = 0; i < 5; i++) {
    const geo = new THREE.CylinderGeometry(0.2 - i * 0.018, 0.24 - i * 0.018, 1.25, 8);
    geo.applyMatrix4(new THREE.Matrix4().makeTranslation(i * 0.045, i * 1.13 + 0.6, 0));
    trunkParts.push(geo);
  }
  palmTrunkGeometry = mergeGeometries(trunkParts);
  const crownParts = [];
  for (let i = 0; i < 11; i++) {
    const yaw = new THREE.Matrix4().makeRotationY(-i / 11 * Math.PI * 2);
    for (const [w, h, d, x, y, tilt] of [[3.45, 0.07, 0.42, 1.62, 0.28, -0.34], [1.35, 0.06, 0.3, 3.18, -0.22, -0.72]]) {
      const geo = new THREE.BoxGeometry(w, h, d);
      const local = new THREE.Matrix4().makeTranslation(x, y, 0).multiply(new THREE.Matrix4().makeRotationZ(tilt));
      geo.applyMatrix4(yaw.clone().multiply(local));
      crownParts.push(geo);
    }
  }
  palmCrownGeometry = mergeGeometries(crownParts);
  return { trunk: palmTrunkGeometry, crown: palmCrownGeometry };
}
function makePalm(x, z, scale = 1, lean = rand(-0.16, 0.16)) {
  const y = groundY(x, z);
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.z = lean;
  group.scale.setScalar(scale);
  scene.add(group);
  const geometries = getPalmGeometries();
  mesh(geometries.trunk, materials.palmTrunk, 0, 0, 0, group);
  const crown = new THREE.Group();
  crown.position.set(0.18, 5.9, 0);
  group.add(crown);
  mesh(geometries.crown, materials.palmLeaf, 0, 0, 0, crown);
  sphere(0.28, materials.wood, 0.43, 5.6, 0.15, group, 10, 8);
  sphere(0.24, materials.wood, -0.04, 5.53, -0.12, group, 10, 8);
  animated.push((t) => { crown.rotation.y = Math.sin(t * 0.65 + x) * 0.08; crown.rotation.z = Math.sin(t * 0.9 + z) * 0.035; });
  addCollider(x, z, 0.48 * scale, 'palm');
  return group;
}
function makeTent(x, z, rotation, material = materials.canvas, scale = 1) {
  const y = groundY(x, z);
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = rotation;
  scene.add(group);
  const roof = cone(2.5 * scale, 2.8 * scale, material, 0, 1.4 * scale, 0, group, 4);
  roof.rotation.y = Math.PI / 4;
  roof.scale.z = 1.35;
  box(1.05 * scale, 1.55 * scale, 0.08, materials.darkWood, 0, 0.78 * scale, 1.82 * scale, group);
  cylinder(0.055 * scale, 0.055 * scale, 3.4 * scale, materials.wood, 0, 1.7 * scale, 0, group, 7);
  addCollider(x, z, 2.15 * scale, 'tent');
  return group;
}
function makeCrate(x, z, rotation = 0, scale = 1) {
  const y = groundY(x, z);
  const crate = box(1.05 * scale, 1.05 * scale, 1.05 * scale, materials.wood, x, y + 0.53 * scale, z, scene);
  crate.rotation.y = rotation;
  addCollider(x, z, 0.74 * scale, 'crate');
}
function makeBarrel(x, z, material = materials.wood) {
  const y = groundY(x, z);
  cylinder(0.48, 0.55, 1.18, material, x, y + 0.59, z, scene, 12);
  addCollider(x, z, 0.58, 'barrel');
}
function makeColumn(x, z, height, broken = false) {
  const y = groundY(x, z);
  const group = new THREE.Group();
  group.position.set(x, y, z);
  scene.add(group);
  box(1.65, 0.48, 1.65, materials.darkStone, 0, 0.24, 0, group);
  cylinder(0.6, 0.72, height, materials.stone, 0, height / 2 + 0.45, 0, group, 14);
  if (!broken) box(1.6, 0.44, 1.6, materials.darkStone, 0, height + 0.68, 0, group);
  addCollider(x, z, 0.86, 'ruin');
  return group;
}
function makePool(place, radius = 6.4) {
  const y = groundY(place.x, place.z);
  const pool = mesh(
    new THREE.CircleGeometry(radius, 42),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        varying vec2 vUv; uniform float time;
        void main(){
          vec2 p=vUv-0.5; float d=length(p)*2.0;
          float ripple=sin(d*28.0-time*2.6)*0.5+0.5;
          vec3 deep=vec3(0.02,0.42,0.68); vec3 bright=vec3(0.25,0.86,0.96);
          vec3 col=mix(bright,deep,smoothstep(0.1,1.0,d))+ripple*0.08;
          float alpha=(1.0-smoothstep(0.88,1.0,d))*0.9;
          gl_FragColor=vec4(col,alpha);
        }`,
    }),
    place.x, y + 0.16, place.z, scene,
  );
  pool.rotation.x = -Math.PI / 2;
  pool.castShadow = false;
  pool.receiveShadow = true;
  const rim = mesh(new THREE.TorusGeometry(radius + 0.25, 0.32, 8, 48), materials.sandDark, place.x, y + 0.12, place.z, scene);
  rim.rotation.x = Math.PI / 2;
  rim.scale.z = 0.45;
  animated.push((t) => { pool.material.uniforms.time.value = t; });
  oasisVisuals.set(place.name, { pool, rim, baseY: y + 0.16 });
  return pool;
}

function buildLandmarks() {
  const camp = PLACES.camp;
  makeTent(camp.x - 7, camp.z + 3, 0.65);
  makeTent(camp.x + 7.5, camp.z + 4, -0.55, materials.redCanvas, 0.94);
  makeTent(camp.x - 3, camp.z - 8, 2.75, materials.canvas, 0.84);
  makeCrate(camp.x + 4.8, camp.z + 1.4, 0.4); makeCrate(camp.x + 5.9, camp.z + 2.4, -0.2, 0.82);
  makeBarrel(camp.x - 4.8, camp.z + 1.2, new THREE.MeshStandardMaterial({ color: 0x2a9dcc, roughness: 0.65 }));
  makeBarrel(camp.x - 5.7, camp.z + 2.2);
  makePalm(camp.x - 10, camp.z - 4, 1.05); makePalm(camp.x + 11, camp.z - 5, 0.92);
  const campFlagPole = cylinder(0.06, 0.08, 5.4, materials.darkWood, camp.x + 3.5, groundY(camp.x + 3.5, camp.z - 4) + 2.7, camp.z - 4, scene, 8);
  const campFlag = mesh(new THREE.PlaneGeometry(1.7, 1.05, 5, 3), new THREE.MeshStandardMaterial({ color: 0x15917b, side: THREE.DoubleSide, roughness: 0.9 }), camp.x + 4.42, groundY(camp.x + 3.5, camp.z - 4) + 4.75, camp.z - 4, scene);
  animated.push((t) => { campFlag.rotation.y = Math.sin(t * 3.2) * 0.22; });
  const keeperY = groundY(camp.x + 4, camp.z - 6);
  const keeper = new THREE.Group(); keeper.position.set(camp.x + 4, keeperY, camp.z - 6); scene.add(keeper);
  mesh(new THREE.CylinderGeometry(0.34, 0.52, 1.05, 10), new THREE.MeshStandardMaterial({ color: 0x15917b, roughness: 0.9 }), 0, 1.0, 0, keeper);
  sphere(0.31, new THREE.MeshStandardMaterial({ color: 0x7a4a32, roughness: 0.75 }), 0, 1.82, 0, keeper, 14, 10);
  cone(0.68, 0.48, materials.canvas, 0, 2.14, 0, keeper, 12);
  const keeperStaff = cylinder(0.035, 0.045, 2.2, materials.darkWood, 0.55, 1.15, 0, keeper, 7);
  keeperStaff.rotation.z = -0.12;
  sphere(0.14, materials.gold, 0.68, 2.28, 0, keeper, 10, 8);
  // Gold marker over Keeper Sef: the first-minute teacher was missable, with
  // no sign he gives the trap warning and a heal. It hides after the first talk.
  const keeperMarker = mesh(new THREE.OctahedronGeometry(0.34, 0), new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xa85b00, emissiveIntensity: 1.6, roughness: 0.3 }), camp.x + 4, keeperY + 3.2, camp.z - 6, scene);
  keeperMarker.scale.y = 1.5;
  keeperMarker.castShadow = false;
  animated.push((t) => {
    keeperMarker.visible = state.npcTalks === 0;
    keeperMarker.rotation.y = t * 2;
    keeperMarker.position.y = keeperY + 3.2 + Math.sin(t * 2.4) * 0.18;
  });
  animated.push((t) => { keeper.position.y = keeperY + Math.abs(Math.sin(t * 1.8)) * 0.04; keeper.rotation.y = Math.sin(t * 0.7) * 0.18; });
  addCollider(camp.x + 4, camp.z - 6, 0.65, 'Keeper Sef');

  for (const { place, trap } of OASES) {
    makePool(place, trap ? 6.2 : 6.7);
    const palmCount = trap ? 7 : 9;
    for (let i = 0; i < palmCount; i++) {
      const a = (i / palmCount) * Math.PI * 2 + rand(-0.22, 0.22);
      const r = rand(8.2, 12.5);
      makePalm(place.x + Math.cos(a) * r, place.z + Math.sin(a) * r, rand(0.82, 1.22));
    }
    for (let i = 0; i < 8; i++) {
      const a = random() * Math.PI * 2, r = rand(7.4, 10.5);
      const x = place.x + Math.cos(a) * r, z = place.z + Math.sin(a) * r;
      const rock = mesh(new THREE.DodecahedronGeometry(rand(0.45, 1.05), 0), materials.rock, x, groundY(x, z) + 0.35, z, scene);
      rock.rotation.set(random() * 3, random() * 3, random() * 3);
      addCollider(x, z, 0.72, 'rock');
    }
  }

  const ruins = PLACES.ruins;
  makeColumn(ruins.x - 7, ruins.z - 5, 6.2); makeColumn(ruins.x + 7, ruins.z - 5, 4.4, true);
  makeColumn(ruins.x - 7, ruins.z + 6, 3.4, true); makeColumn(ruins.x + 7, ruins.z + 6, 6.8);
  makeColumn(ruins.x, ruins.z - 10, 5.1, true);
  const lintel = box(15.2, 0.9, 1.55, materials.stone, ruins.x, groundY(ruins.x, ruins.z - 5) + 7.05, ruins.z - 5, scene);
  lintel.rotation.z = -0.03;
  const arch = mesh(new THREE.TorusGeometry(5.4, 0.72, 9, 24, Math.PI), materials.stone, ruins.x, groundY(ruins.x, ruins.z + 1) + 4.7, ruins.z + 1, scene);
  arch.rotation.y = 0.35;
  for (let i = 0; i < 18; i++) {
    const x = ruins.x + rand(-12, 12), z = ruins.z + rand(-11, 11);
    const block = box(rand(0.8, 2.4), rand(0.45, 1.15), rand(0.8, 1.9), i % 3 ? materials.stone : materials.darkStone, x, groundY(x, z) + 0.36, z, scene);
    block.rotation.set(rand(-0.24, 0.24), random() * Math.PI, rand(-0.24, 0.24));
    if (i % 3 === 0) addCollider(x, z, 0.9, 'ruin');
  }

  const tower = PLACES.watchtower;
  const towerY = groundY(tower.x, tower.z);
  cylinder(2.5, 3.3, 10.5, materials.darkStone, tower.x, towerY + 5.25, tower.z, scene, 10);
  cylinder(3.5, 3.5, 0.65, materials.wood, tower.x, towerY + 10.8, tower.z, scene, 10);
  cone(4.1, 3.2, materials.redCanvas, tower.x, towerY + 13.1, tower.z, scene, 8);
  box(1.1, 2.1, 0.16, materials.darkWood, tower.x, towerY + 7.8, tower.z + 2.72, scene);
  addCollider(tower.x, tower.z, 3.35, 'watchtower');

  const skull = sphere(1.65, materials.bone, PLACES.boneField.x, groundY(PLACES.boneField.x, PLACES.boneField.z) + 1.25, PLACES.boneField.z, scene, 18, 13);
  skull.scale.set(1.25, 0.9, 1.55);
  for (const side of [-1, 1]) {
    sphere(0.34, new THREE.MeshBasicMaterial({ color: 0x2b1d12 }), PLACES.boneField.x + side * 0.72, groundY(PLACES.boneField.x, PLACES.boneField.z) + 1.45, PLACES.boneField.z + 2.25, scene, 10, 8).castShadow = false;
    const horn = cone(0.28, 2.5, materials.bone, PLACES.boneField.x + side * 1.85, groundY(PLACES.boneField.x, PLACES.boneField.z) + 2.0, PLACES.boneField.z + 0.4, scene, 8);
    horn.rotation.z = side * -0.95;
  }
  addCollider(PLACES.boneField.x, PLACES.boneField.z, 2.2, 'bones');

  // Wider-world landmarks so the expanded rim has destinations, not empty sand.
  const outpost = PLACES.emberOutpost;
  makeTent(outpost.x - 7, outpost.z + 4, 0.4, materials.redCanvas, 1.05);
  makeTent(outpost.x + 8, outpost.z - 3, -0.8, materials.canvas, 0.95);
  makeCrate(outpost.x + 3, outpost.z + 6, 0.3); makeCrate(outpost.x + 4.4, outpost.z + 7, -0.2, 0.85);
  makeBarrel(outpost.x - 3, outpost.z - 6); makeBarrel(outpost.x - 4.2, outpost.z - 5, materials.redCanvas);
  makePalm(outpost.x + 11, outpost.z + 7, 0.9); makePalm(outpost.x - 11, outpost.z - 7, 1.0);
  const beaconY = groundY(outpost.x, outpost.z);
  cylinder(0.18, 0.28, 7.5, materials.darkWood, outpost.x, beaconY + 3.75, outpost.z, scene, 9);
  const beacon = sphere(0.62, new THREE.MeshBasicMaterial({ color: 0xffb454 }), outpost.x, beaconY + 7.8, outpost.z, scene, 14, 10);
  beacon.castShadow = false;
  animated.push((t) => { beacon.scale.setScalar(1 + Math.sin(t * 4) * 0.12); });
  addCollider(outpost.x, outpost.z, 0.7, 'beacon');

  const glass = PLACES.glassDunes;
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xb8f3ff, emissive: 0x1d6f86, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.1, flatShading: true });
  for (let i = 0; i < 22; i++) {
    const x = glass.x + rand(-17, 17), z = glass.z + rand(-17, 17);
    const shard = cone(rand(0.35, 0.9), rand(1.6, 4.6), glassMat, x, groundY(x, z) + rand(0.7, 1.8), z, scene, 5);
    shard.rotation.set(rand(-0.28, 0.28), random() * Math.PI, rand(-0.28, 0.28));
    if (i % 4 === 0) addCollider(x, z, 0.65, 'glass shard');
  }

  const traveler = PLACES.traveler;
  makeTent(traveler.x + 4, traveler.z + 3, -0.5, materials.canvas, 0.82);
  makeCrate(traveler.x - 3, traveler.z + 2, 0.4, 0.85);
  const ty = groundY(traveler.x, traveler.z);
  const person = new THREE.Group(); person.position.set(traveler.x, ty, traveler.z); scene.add(person);
  mesh(new THREE.CylinderGeometry(0.32, 0.48, 0.95, 10), new THREE.MeshStandardMaterial({ color: 0xb84a39, roughness: 0.9 }), 0, 0.95, 0, person);
  sphere(0.3, new THREE.MeshStandardMaterial({ color: 0x7a4a32, roughness: 0.75 }), 0, 1.72, 0, person, 14, 10);
  const hat = cone(0.62, 0.42, materials.canvas, 0, 2.02, 0, person, 12);
  const waveArm = mesh(new THREE.CapsuleGeometry(0.11, 0.48, 4, 8), new THREE.MeshStandardMaterial({ color: 0xb84a39, roughness: 0.9 }), 0.48, 1.45, 0, person);
  waveArm.rotation.z = -0.9;
  animated.push((t) => { waveArm.rotation.z = -0.9 + Math.sin(t * 5) * 0.38; person.position.y = ty + Math.abs(Math.sin(t * 2.2)) * 0.05; });
  addCollider(traveler.x, traveler.z, 0.65, 'traveler');

  buildSandCaves();
}

function buildSandCaves() {
  const caveDefs = [
    { id: 'whisper', place: PLACES.whisperCave, color: 0xc9a7ff, relic: true },
    { id: 'salt', place: PLACES.saltCave, color: 0xffffff, relic: false },
    { id: 'hollow', place: PLACES.hollowCave, color: 0x8ee8ff, relic: false },
  ];
  for (const def of caveDefs) {
    const { place } = def;
    const y = groundY(place.x, place.z);
    const group = new THREE.Group();
    group.position.set(place.x, y, place.z);
    // Mouth faces the middle of the map so it is discoverable while exploring.
    group.rotation.y = Math.atan2(-place.x, -place.z);
    scene.add(group);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x9a6a42, roughness: 1, flatShading: true });
    const darkMat = new THREE.MeshBasicMaterial({ color: 0x140d18 });
    const shell = sphere(6.4, rockMat, 0, 2.2, -3.5, group, 18, 12);
    shell.scale.set(1.25, 0.72, 0.95);
    const mouth = mesh(new THREE.CircleGeometry(2.75, 28), darkMat, 0, 2.05, 2.72, group);
    mouth.scale.set(1, 1.18, 1); mouth.castShadow = false;
    const arch = mesh(new THREE.TorusGeometry(3.05, 0.55, 8, 24, Math.PI), rockMat, 0, 2.05, 2.9, group);
    arch.scale.y = 1.18;
    for (const side of [-1, 1]) {
      const pillar = mesh(new THREE.DodecahedronGeometry(1.55, 0), rockMat, side * 3.35, 1.15, 2.65, group);
      pillar.scale.set(0.85, 1.45, 0.9);
      const stal = cone(0.34, 1.7, materials.darkStone, side * 1.45, 4.15, 3.0, group, 7);
      stal.rotation.x = Math.PI;
    }
    const crystalMat = new THREE.MeshStandardMaterial({ color: def.color, emissive: def.color, emissiveIntensity: 0.75, roughness: 0.3, flatShading: true });
    const crystals = [];
    for (let i = 0; i < 7; i++) {
      const cx = rand(-2.1, 2.1), cz = rand(1.4, 2.55);
      const crystal = cone(rand(0.18, 0.38), rand(0.8, 1.9), crystalMat, cx, rand(0.45, 0.95), cz, group, 5);
      crystal.rotation.z = rand(-0.3, 0.3);
      crystals.push(crystal);
    }
    const relic = mesh(new THREE.OctahedronGeometry(0.55, 0), materials.gold, 0, 1.45, 2.35, group);
    relic.scale.y = 1.5;
    const glow = new THREE.PointLight(def.color, 18, 17, 1.8);
    glow.position.set(0, 2.4, 2.8);
    group.add(glow);
    animated.push((t) => {
      relic.rotation.y = t * 1.7;
      relic.position.y = 1.45 + Math.sin(t * 2.4 + place.x) * 0.14;
      glow.intensity = 15 + Math.sin(t * 3.1 + place.z) * 4;
    });
    // Side colliders leave the mouth open; the player can sail into the shallow entrance.
    const cos = Math.cos(group.rotation.y), sin = Math.sin(group.rotation.y);
    for (const side of [-1, 1]) {
      const lx = side * 3.6, lz = 2.8;
      addCollider(place.x + lx * cos + lz * sin, place.z - lx * sin + lz * cos, 1.25, 'cave rock');
    }
    addCollider(place.x - 4.8 * sin, place.z - 4.8 * cos, 3.4, 'cave back');
    caves.push({ ...def, group, relicMesh: relic, crystals, x: place.x, z: place.z, visited: false, rewarded: false });
  }
}

const state = {
  mode: 'start',
  time: 0,
  questStage: 0,
  questComplete: false,
  score: 0,
  kills: 0,
  discovered: new Set(),
  toastTimer: 0,
  locationTimer: 0,
  shake: 0,
  muted: false,
  startedAt: 0,
  windAngle: -0.65,
  windStrength: 0.65,
  gust: 0,
  encounterTimer: 9,
  raptorTimer: 24,
  ammoToastAt: -10,
  questLogOpen: false,
  npcTalks: 0,
  bossRewardClaimed: false,
};
const player = {
  root: null, tilt: null, sail: null, scarf: null, armL: null, armR: null, legL: null, legR: null,
  catapult: null, catapultArm: null, loadedStone: null,
  pos: new THREE.Vector3(0, 0, 61),
  heading: Math.PI,
  speed: 0,
  vy: 0,
  airborne: false,
  airTime: 0,
  steer: 0,
  hp: 110,
  maxHp: 110,
  water: 0,
  stones: 18,
  firePots: 4,
  level: 1,
  xp: 0,
  xpNext: 90,
  damageMul: 1,
  sailMul: 1,
  handlingMul: 1,
  waterCapacity: 100,
  dashCdMul: 1,
  upgrades: { sail: 0, board: 0, weapon: 0 },
  relics: [],
  reload: 0,
  fireAnim: 0,
  dashCd: 0,
  dashT: 0,
  invulnT: 0,
  hurtT: 0,
  crashCd: 0,
  deadT: 0,
};
const SHOT_SPEED = 92;
const FIRE_POT_SPEED = 72;
const STONE_RELOAD = 0.31;
const FIRE_POT_RELOAD = 0.72;
const projectiles = [];
const pickups = [];
const burrowers = [];
const raptors = [];
const buzzards = [];
const caves = [];
const miniMissions = {
  shards: { id: 'shards', title: 'Sun Shards', found: 0, needed: 3, complete: false, spots: [{ x: -28, z: 44 }, { x: -88, z: 6 }, { x: 74, z: 104 }], markers: [] },
  glassShards: { id: 'glassShards', title: 'Glass Shards', found: 0, needed: 3, complete: false, spots: [{ x: -152, z: 58 }, { x: -132, z: 78 }, { x: -146, z: 46 }], markers: [] },
  tornadoRides: { id: 'tornadoRides', title: 'Tornado Rides', found: 0, needed: 2, complete: false },
  caveRelic: { id: 'caveRelic', title: 'Whisper Cave Relic', complete: false },
  traveler: { id: 'traveler', title: 'Traveler Supplies', complete: false },
  windRings: { id: 'windRings', title: 'Wind Rings', found: 0, needed: 3, complete: false, spots: [{ x: -18, z: 18 }, { x: 58, z: 78 }, { x: -96, z: -58 }], markers: [] },
};
const tornadoes = [];
let mimic = null;
let objectiveMarker = null;

const audio = {
  ctx: null, master: null,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = state.muted ? 0 : 0.4;
    this.master.connect(this.ctx.destination);
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.32;
    const wind = this.ctx.createBufferSource(); wind.buffer = buffer; wind.loop = true;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = 620; filter.Q.value = 0.55;
    const gain = this.ctx.createGain(); gain.gain.value = 0.045;
    wind.connect(filter).connect(gain).connect(this.master);
    wind.start();
  },
  tone(freq, dur = 0.15, type = 'sine', volume = 0.14, slide = 0) {
    if (!this.ctx || state.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(28, freq + slide), t + dur);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  },
  noise(dur = 0.14, volume = 0.12, freq = 900) {
    if (!this.ctx || state.muted) return;
    const t = this.ctx.currentTime;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * dur, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = this.ctx.createBufferSource(); src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = freq;
    const gain = this.ctx.createGain(); gain.gain.value = volume;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
  },
  fire(firePot = false) { this.noise(0.18, 0.14, firePot ? 520 : 880); this.tone(firePot ? 150 : 210, 0.16, 'triangle', 0.12, -70); },
  hit() { this.tone(125, 0.13, 'triangle', 0.18, -45); this.noise(0.08, 0.1, 480); },
  hurt() { this.tone(185, 0.18, 'sawtooth', 0.1, -85); },
  splash() { this.noise(0.42, 0.13, 1250); this.tone(520, 0.25, 'sine', 0.08, 220); },
  roar() { this.tone(82, 0.75, 'sawtooth', 0.22, 55); this.noise(0.65, 0.16, 260); },
  quest() { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.24, 'triangle', 0.12), i * 95)); },
  level() { [392, 523, 659, 880].forEach((f, i) => setTimeout(() => this.tone(f, 0.3, 'triangle', 0.13), i * 105)); },
};

const particleCapacity = 1600;
const particlePositions = new Float32Array(particleCapacity * 3);
const particleColors = new Float32Array(particleCapacity * 3);
const particleData = Array.from({ length: particleCapacity }, () => ({ life: 0, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 1 }));
let particleCursor = 0;
let particlePoints = null;
let windSand = null;
let windFrame = 0;
function buildParticles() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));
  for (let i = 0; i < particleCapacity; i++) particlePositions[i * 3 + 1] = -100;
  particlePoints = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.18, vertexColors: true, transparent: true, opacity: 0.94, depthWrite: false }));
  particlePoints.frustumCulled = false;
  scene.add(particlePoints);

  const count = 600;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rand(-75, 75);
    pos[i * 3 + 1] = rand(0.3, 15);
    pos[i * 3 + 2] = rand(-75, 75);
  }
  const windGeo = new THREE.BufferGeometry();
  windGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  windSand = new THREE.Points(windGeo, new THREE.PointsMaterial({ color: 0xffe2a8, size: 0.13, transparent: true, opacity: 0.58, depthWrite: false }));
  windSand.frustumCulled = false;
  scene.add(windSand);
}
const spawnColor = new THREE.Color();
function spawnParticles(pos, count, colorHex, speed = 4, life = 0.65, gravity = -5, up = 0.75) {
  const color = spawnColor.set(colorHex);
  for (let n = 0; n < count; n++) {
    const i = particleCursor;
    particleCursor = (particleCursor + 1) % particleCapacity;
    const p = particleData[i];
    const a = random() * Math.PI * 2;
    const horizontal = rand(0.12, 1) * speed;
    p.life = life * rand(0.55, 1.2);
    p.vx = Math.cos(a) * horizontal;
    p.vz = Math.sin(a) * horizontal;
    p.vy = rand(0.05, up) * speed;
    p.gravity = gravity;
    p.drag = rand(0.9, 0.986);
    particlePositions[i * 3] = pos.x + rand(-0.16, 0.16);
    particlePositions[i * 3 + 1] = pos.y + rand(-0.12, 0.18);
    particlePositions[i * 3 + 2] = pos.z + rand(-0.16, 0.16);
    const shade = rand(0.72, 1.22);
    particleColors[i * 3] = color.r * shade;
    particleColors[i * 3 + 1] = color.g * shade;
    particleColors[i * 3 + 2] = color.b * shade;
  }
}
function updateParticles(dt) {
  // Cheap linear drag approximation instead of Math.pow per particle.
  for (let i = 0; i < particleCapacity; i++) {
    const p = particleData[i];
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { particlePositions[i * 3 + 1] = -100; continue; }
    p.vy += p.gravity * dt;
    const drag = Math.max(0, 1 - (1 - p.drag) * dt * 60);
    p.vx *= drag; p.vy *= drag; p.vz *= drag;
    particlePositions[i * 3] += p.vx * dt;
    particlePositions[i * 3 + 1] += p.vy * dt;
    particlePositions[i * 3 + 2] += p.vz * dt;
  }
  particlePoints.geometry.attributes.position.needsUpdate = true;
  particlePoints.geometry.attributes.color.needsUpdate = true;
  if (windSand) {
    windFrame++;
    const arr = windSand.geometry.attributes.position.array;
    const wx = Math.sin(state.windAngle) * (7 + state.gust * 10);
    const wz = Math.cos(state.windAngle) * (7 + state.gust * 10);
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] += (wx + Math.sin(state.time * 2 + i) * 1.4) * dt;
      arr[i + 1] += Math.sin(state.time * 1.7 + i * 0.13) * dt * 0.7;
      arr[i + 2] += (wz + Math.cos(state.time * 1.8 + i) * 1.2) * dt;
      const dx = arr[i] - player.pos.x, dz = arr[i + 2] - player.pos.z;
      if (Math.abs(dx) > 82) arr[i] = player.pos.x - Math.sign(dx) * 78;
      if (Math.abs(dz) > 82) arr[i + 2] = player.pos.z - Math.sign(dz) * 78;
      // Ground check only one third of the grains per frame (staggered);
      // grains drift slowly, so a 3-frame-old floor is invisible.
      if ((i / 3) % 3 === windFrame % 3) {
        const ground = groundY(arr[i], arr[i + 2]);
        if (arr[i + 1] < ground + 0.25) arr[i + 1] = ground + rand(0.4, 5);
        if (arr[i + 1] > ground + 18) arr[i + 1] = ground + rand(0.5, 4);
      }
    }
    windSand.geometry.attributes.position.needsUpdate = true;
  }
}
const damageLayer = $('damage-numbers');
function spawnDamageNumber(worldPos, text, kind = '') {
  const el = document.createElement('div');
  el.className = `damage-number ${kind}`;
  el.textContent = text;
  damageLayer.appendChild(el);
  const projected = worldPos.clone().project(camera);
  const view = viewportSize();
  el.style.left = `${(projected.x * 0.5 + 0.5) * view.width + rand(-18, 18)}px`;
  el.style.top = `${(-projected.y * 0.5 + 0.5) * view.height + rand(-8, 8)}px`;
  setTimeout(() => el.remove(), 790);
}

function sailTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff1cf'; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#15917b'; ctx.fillRect(0, 0, 256, 42); ctx.fillRect(0, 214, 256, 42);
  ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.arc(128, 128, 52, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff1cf'; ctx.beginPath(); ctx.arc(128, 128, 34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(122,74,40,0.35)'; ctx.lineWidth = 3;
  for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(i * 42, 0); ctx.lineTo(i * 42, 256); ctx.stroke(); }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function createPlayer() {
  player.root = new THREE.Group();
  player.tilt = new THREE.Group();
  player.root.add(player.tilt);
  scene.add(player.root);

  const boardShape = new THREE.Shape();
  boardShape.moveTo(0, 2.35);
  boardShape.quadraticCurveTo(0.72, 1.45, 0.68, -0.4);
  boardShape.quadraticCurveTo(0.62, -1.85, 0, -2.25);
  boardShape.quadraticCurveTo(-0.62, -1.85, -0.68, -0.4);
  boardShape.quadraticCurveTo(-0.72, 1.45, 0, 2.35);
  const boardGeo = new THREE.ExtrudeGeometry(boardShape, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.06, bevelSegments: 2 });
  boardGeo.rotateX(Math.PI / 2);
  const board = mesh(boardGeo, new THREE.MeshStandardMaterial({ color: 0x8a542f, roughness: 0.72 }), 0, 0.28, 0, player.tilt);
  board.scale.set(1, 1, 1);
  box(0.16, 0.1, 3.7, materials.gold, 0, 0.43, 0, player.tilt);
  for (const z of [-1.45, 1.35]) box(1.05, 0.09, 0.18, materials.darkWood, 0, 0.45, z, player.tilt);

  const mast = cylinder(0.055, 0.075, 4.65, materials.darkWood, 0, 2.55, 0.55, player.tilt, 9);
  mast.rotation.x = -0.06;
  const boom = cylinder(0.045, 0.055, 3.05, materials.wood, -1.18, 1.04, 0.18, player.tilt, 8);
  boom.rotation.z = Math.PI / 2 - 0.08;
  boom.rotation.y = -0.22;
  const sailGeo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    0, 4.72, 0.48,  0, 1.02, 0.48,  -2.55, 1.08, -0.18,
    0, 4.72, 0.48,  -2.55, 1.08, -0.18,  -1.28, 3.05, 0.18,
  ]);
  const uvs = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0.58, 0.55]);
  sailGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  sailGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  sailGeo.computeVertexNormals();
  player.sail = mesh(sailGeo, new THREE.MeshStandardMaterial({ map: sailTexture(), side: THREE.DoubleSide, roughness: 0.86 }), 0, 0, 0, player.tilt);
  player.sail.castShadow = true;

  const skin = new THREE.MeshStandardMaterial({ color: 0x9a6544, roughness: 0.72 });
  const robe = new THREE.MeshStandardMaterial({ color: 0x15917b, roughness: 0.88 });
  const robe2 = new THREE.MeshStandardMaterial({ color: 0x24425a, roughness: 0.9 });
  const scarfMat = new THREE.MeshStandardMaterial({ color: 0xff8c42, roughness: 0.85, side: THREE.DoubleSide });
  const wanderer = new THREE.Group();
  wanderer.position.set(-0.28, 0.48, -0.48);
  player.tilt.add(wanderer);
  const torso = mesh(new THREE.CylinderGeometry(0.34, 0.5, 0.98, 10), robe, 0, 0.92, 0, wanderer);
  torso.scale.z = 0.78;
  const belt = mesh(new THREE.TorusGeometry(0.42, 0.07, 7, 18), materials.gold, 0, 0.52, 0, wanderer);
  belt.rotation.x = Math.PI / 2;
  const headMesh = sphere(0.31, skin, 0, 1.72, 0, wanderer, 18, 14);
  const turban = mesh(new THREE.TorusGeometry(0.31, 0.14, 8, 18), scarfMat, 0, 1.88, 0, wanderer);
  turban.rotation.x = Math.PI / 2;
  const topKnot = sphere(0.25, scarfMat, 0, 2.02, -0.03, wanderer, 14, 10);
  topKnot.scale.y = 0.72;
  // First-person camera sits inside the head, so the head meshes are hidden
  // while playing and shown again on the start-screen orbit view.
  player.headMeshes = [headMesh, turban, topKnot];
  player.scarf = mesh(new THREE.PlaneGeometry(0.34, 1.35, 1, 6), scarfMat, 0, 1.48, -0.42, wanderer);
  player.scarf.rotation.x = 0.55;
  function arm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.44, 1.28, 0);
    wanderer.add(shoulder);
    mesh(new THREE.CapsuleGeometry(0.13, 0.48, 5, 10), robe, 0, -0.34, 0, shoulder);
    sphere(0.14, skin, 0, -0.68, 0, shoulder, 10, 8);
    return shoulder;
  }
  function leg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.21, 0.48, 0);
    wanderer.add(hip);
    mesh(new THREE.CapsuleGeometry(0.15, 0.5, 5, 10), robe2, 0, -0.34, 0, hip);
    box(0.23, 0.15, 0.4, materials.darkWood, 0, -0.72, 0.08, hip);
    return hip;
  }
  player.armL = arm(-1); player.armR = arm(1); player.legL = leg(-1); player.legR = leg(1);
  player.armL.rotation.set(-0.55, 0, 0.38);
  player.armR.rotation.set(-0.78, 0, -0.28);
  player.legL.rotation.x = -0.28;
  player.legR.rotation.x = 0.34;

  player.catapult = new THREE.Group();
  player.catapult.position.set(0.62, 0.52, 1.58);
  player.catapult.scale.setScalar(1.14);
  player.tilt.add(player.catapult);
  box(0.95, 0.18, 0.95, materials.darkWood, 0, 0.08, 0, player.catapult);
  for (const side of [-1, 1]) {
    const support = box(0.13, 0.78, 0.13, materials.wood, side * 0.34, 0.48, 0, player.catapult);
    support.rotation.x = side * 0.08;
  }
  const axle = cylinder(0.055, 0.055, 0.82, materials.gold, 0, 0.78, 0, player.catapult, 8);
  axle.rotation.z = Math.PI / 2;
  player.catapultArm = new THREE.Group();
  player.catapultArm.position.set(0, 0.78, 0);
  player.catapult.add(player.catapultArm);
  box(0.13, 1.18, 0.13, materials.wood, 0, 0.48, 0, player.catapultArm);
  const bucket = mesh(new THREE.SphereGeometry(0.27, 12, 7, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), materials.darkWood, 0, 1.08, 0, player.catapultArm);
  bucket.rotation.x = Math.PI;
  player.loadedStone = sphere(0.2, materials.rock, 0, 1.18, 0, player.catapultArm, 10, 8);
  player.catapultArm.rotation.x = 0.72;

  const waterSkin = sphere(0.34, new THREE.MeshStandardMaterial({ color: 0x2a9dcc, roughness: 0.55 }), -0.58, 0.72, -1.35, player.tilt, 12, 9);
  waterSkin.scale.set(0.8, 1.05, 0.8);
  // Sail ropes the wanderer pulls to steer: right hand to the boom, left hand
  // to the mast. Two static thin cylinders in board space, no new geometry
  // per frame, so they cost two draw calls and read as the steering control.
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x5b3410, roughness: 0.95 });
  const makeRope = (ax, ay, az, bx, by, bz) => {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const len = a.distanceTo(b);
    const rope = mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 6), ropeMat, 0, 0, 0, player.tilt);
    rope.position.copy(a).lerp(b, 0.5);
    rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return rope;
  };
  makeRope(0.16, 1.08, -0.48, 0.42, 1.06, 0.22);
  makeRope(-0.72, 1.08, -0.48, -0.05, 1.7, 0.5);
  player.pos.y = groundY(player.pos.x, player.pos.z) + 0.12;
  player.root.position.copy(player.pos);
  player.root.rotation.y = player.heading;
}

function makeObjectiveMarker() {
  objectiveMarker = new THREE.Group();
  const diamond = mesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xa85b00, emissiveIntensity: 1.8, roughness: 0.3 }), 0, 0, 0, objectiveMarker);
  diamond.scale.y = 1.55;
  const beam = cylinder(0.09, 0.34, 13, new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false }), 0, -6.2, 0, objectiveMarker, 12);
  beam.castShadow = false;
  scene.add(objectiveMarker);
}

function createPickups() {
  const spots = [
    { x: -18, z: 42, type: 'stones' }, { x: 24, z: 18, type: 'fire' }, { x: -34, z: -34, type: 'stones' },
    { x: 18, z: -28, type: 'stones' }, { x: 66, z: -12, type: 'fire' }, { x: -68, z: 18, type: 'stones' },
    { x: 42, z: 58, type: 'stones' }, { x: -52, z: 62, type: 'fire' },
    { x: -30, z: 22, type: 'stones' }, { x: 104, z: 66, type: 'stones' }, { x: -116, z: 34, type: 'fire' },
    { x: 96, z: -72, type: 'stones' }, { x: -76, z: -118, type: 'stones' }, { x: 28, z: -128, type: 'fire' },
    { x: 142, z: -54, type: 'stones' }, { x: -154, z: 104, type: 'stones' }, { x: 74, z: -142, type: 'stones' },
  ];
  for (const spot of spots) {
    const y = groundY(spot.x, spot.z);
    const group = new THREE.Group();
    group.position.set(spot.x, y, spot.z);
    scene.add(group);
    if (spot.type === 'stones') {
      for (let i = 0; i < 6; i++) {
        const s = sphere(rand(0.22, 0.42), materials.rock, rand(-0.55, 0.55), rand(0.18, 0.55), rand(-0.55, 0.55), group, 9, 7);
        s.scale.y = 0.78;
      }
    } else {
      cylinder(0.42, 0.52, 0.82, new THREE.MeshStandardMaterial({ color: 0xb84a39, roughness: 0.7 }), 0, 0.44, 0, group, 12);
      const flame = cone(0.28, 0.72, new THREE.MeshBasicMaterial({ color: 0xff8c42, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 1.18, 0, group, 9);
      flame.castShadow = false;
      animated.push((t) => { flame.scale.y = 1 + Math.sin(t * 9 + spot.x) * 0.16; });
    }
    const marker = mesh(new THREE.OctahedronGeometry(0.24, 0), materials.gold, 0, 1.75, 0, group);
    marker.scale.y = 1.45;
    pickups.push({ ...spot, group, marker, taken: false, respawn: 0, phase: random() * 10 });
  }
}

function createMiniMissions() {
  for (const spot of miniMissions.shards.spots) {
    const y = groundY(spot.x, spot.z);
    const marker = mesh(new THREE.OctahedronGeometry(0.62, 0), new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xa85b00, emissiveIntensity: 1.5, roughness: 0.3, flatShading: true }), spot.x, y + 1.7, spot.z, scene);
    marker.scale.y = 1.6;
    const beam = cylinder(0.05, 0.24, 7, new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }), spot.x, y + 4.8, spot.z, scene, 10);
    beam.castShadow = false;
    miniMissions.shards.markers.push({ ...spot, marker, beam, taken: false });
  }
  for (const spot of miniMissions.glassShards.spots) {
    const y = groundY(spot.x, spot.z);
    const marker = mesh(new THREE.OctahedronGeometry(0.62, 0), new THREE.MeshStandardMaterial({ color: 0x8ee8ff, emissive: 0x147a99, emissiveIntensity: 1.5, roughness: 0.3, flatShading: true }), spot.x, y + 1.7, spot.z, scene);
    marker.scale.y = 1.6;
    marker.castShadow = false;
    const beam = cylinder(0.05, 0.24, 7, new THREE.MeshBasicMaterial({ color: 0x8ee8ff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }), spot.x, y + 4.8, spot.z, scene, 10);
    beam.castShadow = false;
    miniMissions.glassShards.markers.push({ ...spot, marker, beam, taken: false });
  }
  for (const spot of miniMissions.windRings.spots) {
    const y = groundY(spot.x, spot.z);
    const ring = mesh(new THREE.TorusGeometry(2.7, 0.16, 10, 36), new THREE.MeshStandardMaterial({ color: 0x8ee8ff, emissive: 0x147a99, emissiveIntensity: 1.1, roughness: 0.35 }), spot.x, y + 2.8, spot.z, scene);
    ring.rotation.y = rand(0, Math.PI);
    miniMissions.windRings.markers.push({ ...spot, marker: ring, taken: false });
  }
}
function completeMiniMission(mission, rewardText, xp) {
  if (mission.complete) return;
  mission.complete = true;
  showToast(`<strong>Mini mission complete: ${mission.title}.</strong> ${rewardText}`, 5);
  audio.quest();
  gainXp(xp, mission.title);
  updateHud();
}
function updateMiniMissions(dt) {
  for (const shard of miniMissions.shards.markers) {
    if (shard.taken) continue;
    shard.marker.rotation.y += dt * 2.6;
    shard.marker.position.y = groundY(shard.x, shard.z) + 1.7 + Math.sin(state.time * 2.8 + shard.x) * 0.22;
    if (Math.hypot(player.pos.x - shard.x, player.pos.z - shard.z) < 3.4) {
      shard.taken = true;
      shard.marker.visible = false;
      shard.beam.visible = false;
      miniMissions.shards.found++;
      player.stones += 4;
      spawnParticles(shard.marker.position.clone(), 36, 0xffd166, 4.5, 0.75, -3);
      if (miniMissions.shards.found >= miniMissions.shards.needed) { grantRelic('sunspun-charm', 'Sunspun Charm', 'Handling +8%.', () => { player.handlingMul += 0.08; }); completeMiniMission(miniMissions.shards, 'Sunspun Charm gained.', 45); }
      else showToast(`<strong>Sun shard ${miniMissions.shards.found}/3.</strong> +4 stones.`, 3.2);
      healPlayer(8);
      updateHud();
    }
  }
  for (const shard of miniMissions.glassShards.markers) {
    if (shard.taken) continue;
    shard.marker.rotation.y += dt * 2.6;
    shard.marker.position.y = groundY(shard.x, shard.z) + 1.7 + Math.sin(state.time * 2.8 + shard.x) * 0.22;
    if (Math.hypot(player.pos.x - shard.x, player.pos.z - shard.z) < 3.4) {
      shard.taken = true;
      shard.marker.visible = false;
      shard.beam.visible = false;
      miniMissions.glassShards.found++;
      player.stones += 4;
      spawnParticles(shard.marker.position.clone(), 36, 0x8ee8ff, 4.5, 0.75, -3);
      if (miniMissions.glassShards.found >= miniMissions.glassShards.needed) { grantRelic('glassheart-charm', 'Glassheart Charm', 'Health +15.', () => { player.maxHp += 15; healPlayer(15); }); completeMiniMission(miniMissions.glassShards, 'Glassheart Charm gained.', 40); }
      else showToast(`<strong>Glass shard ${miniMissions.glassShards.found}/3.</strong> +4 stones.`, 3.2);
      healPlayer(8);
      updateHud();
    }
  }
  for (const ring of miniMissions.windRings.markers) {
    if (ring.taken) continue;
    ring.marker.rotation.z += dt * 0.8;
    ring.marker.position.y = groundY(ring.x, ring.z) + 2.8 + Math.sin(state.time * 2 + ring.z) * 0.18;
    if (Math.hypot(player.pos.x - ring.x, player.pos.z - ring.z) < 3.6 && Math.abs(player.speed) > 5) {
      ring.taken = true;
      ring.marker.visible = false;
      miniMissions.windRings.found++;
      player.speed = Math.min(30, player.speed + 7);
      player.dashCd = 0;
      spawnParticles(ring.marker.position.clone(), 42, 0x8ee8ff, 5, 0.7, -2);
      if (miniMissions.windRings.found >= miniMissions.windRings.needed) { grantRelic('zephyr-loop', 'Zephyr Loop', 'Gust dash recharges 25% faster.', () => { player.dashCdMul *= 0.75; }); completeMiniMission(miniMissions.windRings, 'Zephyr Loop gained.', 40); }
      else showToast(`<strong>Wind ring ${miniMissions.windRings.found}/3.</strong> Dash refreshed.`, 3.2);
      updateHud();
    }
  }
}
function miniMissionSummary() {
  const done = [miniMissions.shards, miniMissions.glassShards, miniMissions.caveRelic, miniMissions.traveler, miniMissions.windRings, miniMissions.tornadoRides].filter((m) => m.complete).length;
  return `Side ${done}/6 · Shards ${miniMissions.shards.found}/3 · Glass ${miniMissions.glassShards.found}/3 · Rings ${miniMissions.windRings.found}/3 · Rides ${miniMissions.tornadoRides.found}/2`;
}
function getStats() {
  return {
    level: player.level, xp: player.xp, xpNext: player.xpNext,
    hp: Math.ceil(player.hp), maxHp: player.maxHp,
    sailSpeed: Math.round(24 * player.sailMul),
    handling: Math.round(player.handlingMul * 100),
    weaponDamage: Math.round(30 * player.damageMul),
    firePotDamage: Math.round(58 * player.damageMul),
    water: Math.round(player.water), waterCapacity: player.waterCapacity,
    upgrades: { ...player.upgrades },
    relics: player.relics.map((relic) => ({ ...relic })),
  };
}
function grantRelic(id, name, effect, apply) {
  if (player.relics.some((relic) => relic.id === id)) return false;
  apply?.();
  player.relics.push({ id, name, effect });
  showToast(`<strong>Relic gained: ${name}.</strong> ${effect}`, 5);
  audio.quest();
  updateHud();
  return true;
}
let questLogSignature = '';
function renderQuestLog(force = false) {
  if (!state.questLogOpen && !force) return;
  const stats = getStats();
  const mainQuests = [
    'Fetch water from Sun Oasis',
    'Return water to Wanderer Camp',
    'Investigate Mirage Oasis',
    'Defeat the giant sandworm',
    'Fetch clean water from the revealed pool',
    'Deliver final water to camp',
  ];
  const sideQuests = [
    { title: 'Sun Shards', detail: `${miniMissions.shards.found}/3 found. Reward: Sunspun Charm`, complete: miniMissions.shards.complete },
    { title: 'Glass Shards', detail: `${miniMissions.glassShards.found}/3 found at Glass Dunes. Reward: Glassheart Charm`, complete: miniMissions.glassShards.complete },
    { title: 'Whisper Cave Relic', detail: 'Reward: Whisper Relic, weapon damage up', complete: miniMissions.caveRelic.complete },
    { title: 'Traveler Supplies', detail: 'Reward: Route Map, handling up', complete: miniMissions.traveler.complete },
    { title: 'Wind Rings', detail: `${miniMissions.windRings.found}/3 passed. Reward: Zephyr Loop`, complete: miniMissions.windRings.complete },
    { title: 'Tornado Rides', detail: `${miniMissions.tornadoRides.found}/2 rides. Reward: Storm Sail`, complete: miniMissions.tornadoRides.complete },
  ];
  const signature = JSON.stringify([state.questStage, state.questComplete, stats, sideQuests]);
  if (!force && signature === questLogSignature) return;
  questLogSignature = signature;
  $('quest-log-stats').innerHTML = `Level ${stats.level} · XP ${stats.xp}/${stats.xpNext}<br>Health ${stats.hp}/${stats.maxHp} · Sail ${stats.sailSpeed} · Handling ${stats.handling}%<br>Weapon ${stats.weaponDamage} · Fire pot ${stats.firePotDamage} · Water ${stats.water}/${stats.waterCapacity}<br>Upgrades: Sail ${stats.upgrades.sail} · Board ${stats.upgrades.board} · Weapon ${stats.upgrades.weapon}`;
  $('quest-log-main').innerHTML = mainQuests.map((title, index) => {
    const done = state.questComplete || index < state.questStage;
    const active = !state.questComplete && index === state.questStage;
    return `<div class="quest-entry ${done ? 'done' : active ? 'active' : ''}"><span class="quest-mark">${done ? '✓' : active ? '◆' : '○'}</span><span><strong>${title}</strong>${active ? `<br>${questInfo().text}` : ''}</span></div>`;
  }).join('');
  $('quest-log-side').innerHTML = sideQuests.map((quest) => `<div class="quest-entry ${quest.complete ? 'done' : ''}"><span class="quest-mark">${quest.complete ? '✓' : '○'}</span><span><strong>${quest.title}</strong><br>${quest.detail}</span></div>`).join('');
  $('quest-log-relics').innerHTML = player.relics.length
    ? player.relics.map((relic) => `<div class="quest-entry done"><span class="quest-mark">◆</span><span><strong>${relic.name}</strong><br>${relic.effect}</span></div>`).join('')
    : '<div class="quest-entry"><span class="quest-mark">○</span><span>No relics yet. Explore caves and finish side missions.</span></div>';
}
function toggleQuestLog(force) {
  state.questLogOpen = typeof force === 'boolean' ? force : !state.questLogOpen;
  $('quest-log').classList.toggle('hidden', !state.questLogOpen);
  if (state.questLogOpen) { renderQuestLog(true); $('toast').classList.add('hidden'); $('location-label').classList.remove('show'); }
  return state.questLogOpen;
}

function createBurrower(x, z) {
  const group = new THREE.Group();
  const y = groundY(x, z);
  group.position.set(x, y - 2.6, z);
  // Dormant maws stay buried and hidden: ~31 meshes each that the GPU
  // never needs to draw until one wakes. Visibility is toggled in updateBurrowers.
  group.visible = false;
  scene.add(group);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, roughness: 0.92 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0xd9b77c, roughness: 0.9 });
  const segments = [];
  for (let i = 0; i < 5; i++) {
    const seg = sphere(0.78 - i * 0.09, i % 2 ? bellyMat : bodyMat, 0, 0.75 + Math.sin(i * 0.7) * 0.18, -i * 0.72, group, 14, 10);
    seg.scale.set(1, 0.82, 1.12);
    segments.push(seg);
  }
  const head = sphere(0.82, bodyMat, 0, 0.92, 0.72, group, 16, 12);
  head.scale.set(1.05, 0.82, 1.12);
  const jaw = box(1.05, 0.28, 0.95, bellyMat, 0, 0.48, 1.05, group);
  jaw.rotation.x = 0.28;
  for (let i = -3; i <= 3; i++) {
    cone(0.09, 0.42, materials.bone, i * 0.18, 0.72, 1.48, group, 6).rotation.x = Math.PI;
    cone(0.08, 0.36, materials.bone, i * 0.18, 0.48, 1.42, group, 6);
  }
  for (const side of [-1, 1]) {
    sphere(0.13, new THREE.MeshBasicMaterial({ color: 0xffd166 }), side * 0.38, 1.28, 1.28, group, 9, 7).castShadow = false;
    const claw = cone(0.16, 0.82, materials.bone, side * 0.82, 0.42, 0.62, group, 7);
    claw.rotation.z = side * 0.85;
    claw.rotation.x = 0.55;
  }
  for (let i = 0; i < 7; i++) cone(0.16, 0.62, materials.darkStone, 0, 1.55 - i * 0.06, 0.25 - i * 0.48, group, 6).rotation.x = -0.35;
  const mound = cone(1.55, 0.72, materials.sandDark, x, y + 0.18, z, scene, 18);
  mound.scale.z = 0.78;
  const bar = document.createElement('div');
  bar.className = 'enemy-bar';
  bar.innerHTML = `<div class="enemy-name">Sand Maw</div><div class="track"><div class="fill"></div></div>`;
  $('enemy-bars').appendChild(bar);
  const enemy = {
    type: 'burrower', name: 'Sand Maw', group, segments, mound, bar, barFill: bar.querySelector('.fill'),
    home: new THREE.Vector3(x, y, z), pos: group.position,
    hp: 82, maxHp: 82, damage: 10, xp: 46, speed: rand(6.8, 8.0), aggroRadius: 17, leashRadius: 34,
    state: 'dormant', stateT: rand(1, 5), attackCd: 0, flashT: 0, stunT: 0, dead: false, deathT: 0,
    heading: rand(0, Math.PI * 2), leapT: 0, vy: 0,
  };
  burrowers.push(enemy);
  return enemy;
}
function createBurrowers() {
  const spots = [[34, 18], [-44, -38], [22, -58], [66, 18], [-72, -48], [52, -68], [112, 42], [-128, -34], [86, -132], [-38, 132]];
  spots.forEach(([x, z]) => createBurrower(x, z));
}

function createRaptor(homeX = PLACES.ruins.x, homeZ = PLACES.ruins.z) {
  const group = new THREE.Group();
  scene.add(group);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6d4c9f, roughness: 0.82 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x3d2a63, roughness: 0.88, side: THREE.DoubleSide });
  const body = sphere(0.62, bodyMat, 0, 0, 0, group, 14, 10);
  body.scale.set(0.82, 0.72, 1.55);
  sphere(0.38, bodyMat, 0, 0.22, 0.92, group, 12, 9);
  cone(0.22, 0.78, materials.gold, 0, 0.16, 1.48, group, 8).rotation.x = Math.PI / 2;
  for (const side of [-1, 1]) sphere(0.075, new THREE.MeshBasicMaterial({ color: 0xffd166 }), side * 0.2, 0.38, 1.18, group, 8, 6).castShadow = false;
  const wings = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.42, 0.22, 0.05);
    group.add(wing);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(side * 2.8, 0.55); shape.lineTo(side * 3.5, -0.45); shape.lineTo(side * 1.35, -0.72); shape.lineTo(0, -0.42);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    mesh(geo, wingMat, 0, 0, 0, wing);
    wings.push({ wing, side });
  }
  const tail = cone(0.42, 1.35, wingMat, 0, 0, -1.25, group, 7);
  tail.rotation.x = -Math.PI / 2;
  tail.scale.x = 1.5;
  const bar = document.createElement('div');
  bar.className = 'enemy-bar';
  bar.innerHTML = `<div class="enemy-name">Dune Raptor</div><div class="track"><div class="fill"></div></div>`;
  $('enemy-bars').appendChild(bar);
  const raptor = {
    type: 'raptor', name: 'Dune Raptor', group, wings, bar, barFill: bar.querySelector('.fill'),
    home: new THREE.Vector3(homeX, groundY(homeX, homeZ) + 17, homeZ),
    pos: group.position, hp: 58, maxHp: 58, damage: 9, xp: 52,
    state: 'roost', stateT: 0, angle: rand(0, Math.PI * 2), center: new THREE.Vector3(homeX, groundY(homeX, homeZ), homeZ),
    aggroRadius: 30, leashRadius: 52,
    flashT: 0, stunT: 0, dead: false, deathT: 0, attackCd: 0,
  };
  group.position.copy(raptor.home);
  raptors.push(raptor);
  return raptor;
}

function createBuzzard(homeX, homeZ) {
  const group = new THREE.Group();
  scene.add(group);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4a3428, roughness: 0.92 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x241a16, roughness: 0.95, side: THREE.DoubleSide });
  const body = sphere(0.58, bodyMat, 0, 0, 0, group, 14, 10);
  body.scale.set(0.9, 0.78, 1.45);
  // Bare pink head and hooked pale beak make buzzards read differently from purple raptors.
  sphere(0.3, new THREE.MeshStandardMaterial({ color: 0xd98a8a, roughness: 0.75 }), 0, 0.28, 0.88, group, 12, 9);
  cone(0.16, 0.55, materials.bone, 0, 0.18, 1.32, group, 8).rotation.x = Math.PI / 2 + 0.35;
  for (const side of [-1, 1]) sphere(0.065, new THREE.MeshBasicMaterial({ color: 0x1b1020 }), side * 0.17, 0.4, 1.08, group, 8, 6).castShadow = false;
  const wings = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.4, 0.24, 0.02);
    group.add(wing);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(side * 3.4, 0.35); shape.lineTo(side * 3.9, -0.25); shape.lineTo(side * 2.7, -0.55); shape.lineTo(side * 1.2, -0.78); shape.lineTo(0, -0.45);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    mesh(geo, wingMat, 0, 0, 0, wing);
    wings.push({ wing, side });
  }
  const tail = box(1.15, 0.08, 0.95, wingMat, 0, 0, -1.25, group);
  tail.rotation.x = 0.12;
  const bar = document.createElement('div');
  bar.className = 'enemy-bar';
  bar.innerHTML = `<div class="enemy-name">Buzzard</div><div class="track"><div class="fill"></div></div>`;
  $('enemy-bars').appendChild(bar);
  const buzzard = {
    type: 'buzzard', name: 'Buzzard', group, wings, bar, barFill: bar.querySelector('.fill'),
    home: new THREE.Vector3(homeX, groundY(homeX, homeZ) + 16, homeZ),
    pos: group.position, hp: 46, maxHp: 46, damage: 7, xp: 42,
    state: 'roost', stateT: 0, angle: rand(0, Math.PI * 2), center: new THREE.Vector3(homeX, groundY(homeX, homeZ), homeZ),
    aggroRadius: 27, leashRadius: 48,
    flashT: 0, stunT: 0, dead: false, deathT: 0, attackCd: 0,
  };
  group.position.copy(buzzard.home);
  buzzards.push(buzzard);
  return buzzard;
}
function createBuzzards() {
  createBuzzard(PLACES.boneField.x - 8, PLACES.boneField.z - 6);
  createBuzzard(PLACES.watchtower.x + 10, PLACES.watchtower.z - 8);
  createBuzzard(PLACES.emberOutpost.x - 12, PLACES.emberOutpost.z + 10);
  createBuzzard(PLACES.glassDunes.x + 12, PLACES.glassDunes.z - 10);
  createBuzzard(PLACES.hollowCave.x - 12, PLACES.hollowCave.z + 10);
  createBuzzard(PLACES.ruins.x - 16, PLACES.ruins.z + 12);
}

function createMimic() {
  const place = PLACES.mirageOasis;
  const y = groundY(place.x, place.z);

  // Trap oasis jaws: a ring of sand slabs and teeth that visibly closes
  // over the pool before the worm erupts.
  const trapGroup = new THREE.Group();
  trapGroup.position.set(place.x, y, place.z);
  scene.add(trapGroup);
  const jawMat = new THREE.MeshStandardMaterial({ color: 0x9a6a42, roughness: 1, flatShading: true });
  const trapJaws = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const jaw = new THREE.Group();
    jaw.position.set(Math.cos(a) * 6.4, 0.18, Math.sin(a) * 6.4);
    jaw.rotation.y = -a + Math.PI / 2;
    trapGroup.add(jaw);
    const slab = mesh(new THREE.DodecahedronGeometry(1.55, 0), jawMat, 0, 0.25, 0, jaw);
    slab.scale.set(1.15, 0.42, 1.65);
    const tooth = cone(0.34, 1.7, materials.bone, 0, 0.75, -1.15, jaw, 7);
    tooth.rotation.x = -0.9;
    trapJaws.push({ jaw, angle: a });
  }
  trapGroup.visible = false;

  const group = new THREE.Group();
  group.position.set(place.x, y - 24, place.z);
  scene.add(group);
  const flesh = new THREE.MeshStandardMaterial({ color: 0x8e3b4f, roughness: 0.78, flatShading: true });
  const darkFlesh = new THREE.MeshStandardMaterial({ color: 0x552338, roughness: 0.86, flatShading: true });
  const belly = new THREE.MeshStandardMaterial({ color: 0xd9a06b, roughness: 0.9, flatShading: true });
  const segments = [];
  // Towering segmented spine: about 19 units tall and 25 long, dwarfing the boat.
  const spine = [
    [0, 2.2, -11.5, 2.0], [0, 3.4, -8.6, 2.7], [0, 5.2, -5.8, 3.3],
    [0, 7.6, -3.4, 3.8], [0, 10.4, -1.4, 4.15], [0, 13.2, 0.4, 4.35],
    [0, 15.7, 2.2, 4.25],
  ];
  spine.forEach(([x, sy, z, r], i) => {
    const seg = sphere(r, i % 2 ? belly : flesh, x, sy, z, group, 22, 15);
    seg.scale.set(1, 0.92, 1.08);
    segments.push(seg);
    const ridge = cone(r * 0.24, r * 0.85, darkFlesh, x, sy + r * 0.92, z - r * 0.18, group, 7);
    ridge.rotation.x = -0.35;
  });
  const head = sphere(4.35, flesh, 0, 16.4, 4.4, group, 26, 18);
  head.scale.set(1, 0.94, 1.05);
  const mouth = mesh(
    new THREE.CircleGeometry(3.15, 36),
    new THREE.MeshBasicMaterial({ color: 0x1b0712, side: THREE.DoubleSide }),
    0, 16.35, 8.55, group,
  );
  mouth.castShadow = false;
  const lip = mesh(new THREE.TorusGeometry(3.25, 0.52, 10, 40), darkFlesh, 0, 16.35, 8.62, group);
  lip.castShadow = true;
  const tongue = sphere(1.65, new THREE.MeshStandardMaterial({ color: 0xd95d7a, roughness: 0.55 }), 0, 15.45, 8.15, group, 18, 12);
  tongue.scale.set(1.15, 0.34, 0.8);
  const teeth = [];
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    const tooth = cone(0.34, 1.75, materials.bone, Math.cos(a) * 2.95, 16.35 + Math.sin(a) * 2.95, 8.95, group, 7);
    tooth.rotation.z = a + Math.PI / 2;
    tooth.rotation.x = 0.18;
    teeth.push(tooth);
  }
  const eyes = [];
  for (const side of [-1, 1]) {
    const eye = sphere(0.52, new THREE.MeshStandardMaterial({ color: 0xfff3cf, roughness: 0.35 }), side * 2.65, 19.15, 6.7, group, 16, 12);
    const pupil = sphere(0.22, new THREE.MeshBasicMaterial({ color: 0x1b1020 }), side * 2.65, 19.2, 7.18, group, 10, 8);
    pupil.castShadow = false;
    eyes.push({ eye, pupil, side });
  }
  mimic = {
    type: 'mimic', name: 'Giant Sandworm', group, body: head, segments, mouth, tongue, teeth, eyes,
    trapGroup, trapJaws,
    pos: group.position, home: new THREE.Vector3(place.x, y, place.z),
    hp: 480, maxHp: 480, damage: 20, xp: 260, speed: 9.2, aggroRadius: 24, leashRadius: 68,
    state: 'dormant', stateT: 0, attackCd: 1.2, flashT: 0, stunT: 0, dead: false, deathT: 0,
    heading: 0, lungeT: 0, revealed: false,
  };
  group.visible = false;
  return mimic;
}

function createTornado(x, z) {
  const group = new THREE.Group();
  group.position.set(x, groundY(x, z), z);
  scene.add(group);
  const mat = new THREE.MeshBasicMaterial({ color: 0xf7d9a0, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide });
  const funnel = cone(3.6, 17, mat, 0, 8.5, 0, group, 28);
  funnel.rotation.x = Math.PI;
  funnel.castShadow = false;
  const rings = [];
  for (let i = 0; i < 5; i++) {
    const ring = mesh(new THREE.TorusGeometry(0.75 + i * 0.55, 0.09, 6, 32), new THREE.MeshBasicMaterial({ color: 0xfff0bd, transparent: true, opacity: 0.42, depthWrite: false }), 0, 1.2 + i * 2.9, 0, group);
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = false;
    rings.push(ring);
  }
  const tornado = { group, funnel, rings, pos: group.position, angle: rand(0, Math.PI * 2), speed: rand(2.2, 3.8), turn: rand(-0.16, 0.16), throwCd: 0 };
  tornadoes.push(tornado);
  return tornado;
}
function createTornadoes() {
  createTornado(-18, -42);
  createTornado(38, 52);
  createTornado(72, -70);
  createTornado(-132, 112);
  createTornado(148, -28);
}

const keys = new Set();
const mouse = { x: initialViewport.width / 2, y: initialViewport.height / 2, down: false };
let cameraYaw = Math.PI;
let cameraPitch = 0.34;
// First-person view: fpLookYaw/fpPitch are the desktop mouse-look offsets
// from the board heading. Mobile swipe-to-look writes into the touch
// adapter's look offsets instead (see updatePlayer).
let fpLookYaw = 0;
let fpPitch = -0.04;
let fpBobPhase = 0;
let aimPoint = new THREE.Vector3(0, 5, 35);
const raycaster = new THREE.Raycaster();
let aimMarker = null;
let heldFire = null;

function showToast(html, seconds = 4.2) {
  const toast = $('toast');
  toast.innerHTML = html;
  toast.classList.remove('hidden');
  state.toastTimer = seconds;
}
function showLocation(name) {
  const el = $('location-label');
  el.textContent = name;
  el.classList.add('show');
  state.locationTimer = 2.6;
}
function questInfo() {
  switch (state.questStage) {
    case 0: return { title: 'The First Fetch', text: 'Sail to Sun Oasis, slow down, and fetch water.', target: PLACES.sunOasis, progress: `Water ${Math.round(player.water / player.waterCapacity * 100)}%` };
    case 1: return { title: 'Return to Camp', text: 'Carry the water back to Wanderer Camp.', target: PLACES.camp, progress: `Water ${Math.round(player.water / player.waterCapacity * 100)}%` };
    case 2: return { title: 'The Second Oasis', text: 'Fetch more water from Mirage Oasis. Watch the pool closely.', target: PLACES.mirageOasis, progress: 'Something feels wrong' };
    case 3: return { title: 'Giant Sandworm', text: 'The trap oasis closed shut. Outrun the giant sandworm and shoot it down.', target: mimic?.pos || PLACES.mirageOasis, progress: mimic ? `Sandworm health ${Math.max(0, Math.ceil(mimic.hp))}` : '' };
    case 4: return { title: 'Real Water', text: 'The sandworm is dead. Fetch clean water from the revealed pool.', target: PLACES.mirageOasis, progress: `Water ${Math.round(player.water / player.waterCapacity * 100)}%` };
    case 5: return { title: 'Bring It Home', text: 'Deliver the final water to Wanderer Camp.', target: PLACES.camp, progress: `Water ${Math.round(player.water / player.waterCapacity * 100)}%` };
    default: return { title: 'Free Wanderer', text: 'The camp is safe. Roam the dunes, hunt monsters, and chase tornado shortcuts.', target: null, progress: `Score ${state.score}` };
  }
}
function setQuest(stage) {
  state.questStage = stage;
  updateHud();
}
function gainXp(amount, label = '') {
  player.xp += amount;
  state.score += amount * 10;
  if (label) showToast(`<strong>+${amount} XP</strong> ${label}`, 2.6);
  if (player.xp >= player.xpNext && state.mode === 'playing') {
    player.xp -= player.xpNext;
    player.level++;
    player.xpNext = Math.round(player.xpNext * 1.45);
    state.mode = 'levelup';
    const stats = getStats();
    $('choice-sail-text').textContent = `Sail ${stats.sailSpeed} to ${Math.round(24 * (player.sailMul + 0.14))}, handling ${stats.handling}% to ${stats.handling + 6}%`;
    $('choice-hull-text').textContent = `Health ${stats.maxHp} to ${stats.maxHp + 30}, water cap ${stats.waterCapacity} to ${stats.waterCapacity + 20}, handling +8%`;
    $('choice-weapon-text').textContent = `Stone damage ${stats.weaponDamage} to ${Math.round(30 * (player.damageMul + 0.3))}, fire pot ${stats.firePotDamage} to ${Math.round(58 * (player.damageMul + 0.3))}`;
    $('level-screen').classList.remove('hidden');
    audio.level();
  }
  updateHud();
}
function healPlayer(amount) {
  player.hp = clamp(player.hp + amount, 0, player.maxHp);
  spawnDamageNumber(player.pos.clone().add(new THREE.Vector3(0, 2.4, 0)), `+${Math.round(amount)}`, 'heal');
  updateHud();
}
function damagePlayer(amount, sourcePos = null, knock = 0) {
  if (state.mode !== 'playing' || player.invulnT > 0 || player.hp <= 0) return;
  player.hp = Math.max(0, player.hp - amount);
  player.hurtT = 0.32;
  player.invulnT = 0.75;
  state.shake = Math.max(state.shake, 0.32);
  $('damage-flash').style.opacity = '1';
  setTimeout(() => { $('damage-flash').style.opacity = '0'; }, 120);
  spawnDamageNumber(player.pos.clone().add(new THREE.Vector3(0, 2.5, 0)), `-${Math.round(amount)}`, 'player');
  spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 16, 0xff5d5d, 3.4, 0.5, -4);
  if (sourcePos && knock) {
    const dir = player.pos.clone().sub(sourcePos).setY(0).normalize();
    player.pos.addScaledVector(dir, knock);
    player.speed *= 0.72;
  }
  audio.hurt();
  if (player.hp <= 0) die();
  updateHud();
}
function die() {
  state.mode = 'dead';
  player.deadT = 0;
  player.water = 0;
  $('death-screen').classList.remove('hidden');
  $('crosshair').classList.add('hidden');
  audio.roar();
}
function respawn() {
  player.hp = player.maxHp;
  player.pos.set(0, groundY(0, 61) + 0.12, 61);
  player.heading = Math.PI;
  cameraYaw = Math.PI;
  fpLookYaw = 0;
  fpPitch = -0.04;
  player.speed = 0;
  player.vy = 0;
  player.airborne = false;
  player.invulnT = 2;
  // Dying mid-fight used to leave the worm frozen far away; park it back
  // under Mirage Oasis so the rematch starts clean instead of healing off-screen.
  if (mimic && !mimic.dead && !['dormant', 'calm'].includes(mimic.state)) {
    mimic.state = 'calm';
    mimic.stateT = 0;
    mimic.pos.set(mimic.home.x, mimic.home.y - 24, mimic.home.z);
    mimic.group.visible = false;
    $('mimic-card').classList.add('hidden');
  }
  if (state.questStage === 1) setQuest(0);
  if (state.questStage === 5) setQuest(mimic?.dead ? 4 : 2);
  state.mode = 'playing';
  $('death-screen').classList.add('hidden');
  $('crosshair').classList.remove('hidden');
  showToast('You wake at camp. The sail is patched and ready.', 3.5);
  updateHud();
}

function allMonsters() {
  return [...burrowers, ...raptors, ...buzzards, ...(mimic ? [mimic] : [])];
}
function damageMonster(monster, amount, hitPos, firePot = false) {
  if (!monster || monster.dead || monster.state === 'dormant' || monster.state === 'hidden') return;
  monster.hp -= amount;
  monster.flashT = 0.16;
  monster.stunT = Math.max(monster.stunT || 0, firePot ? 1.15 : 0.42);
  // Crosshair hit flash: the only hit feedback that is always in view in
  // first person, on top of the damage number and particles.
  const crosshairEl = $('crosshair');
  crosshairEl.classList.add('hit');
  setTimeout(() => crosshairEl.classList.remove('hit'), 130);
  spawnDamageNumber(hitPos.clone().add(new THREE.Vector3(0, 1.2, 0)), `${Math.round(amount)}`);
  spawnParticles(hitPos, firePot ? 42 : 24, firePot ? 0xff7a36 : 0xffd166, firePot ? 6.5 : 4.5, 0.72, -5);
  if (monster.type === 'burrower') {
    const away = monster.pos.clone().sub(player.pos).setY(0).normalize();
    monster.pos.addScaledVector(away, firePot ? 2.4 : 1.1);
  }
  if (monster.type === 'mimic') {
    monster.speed = Math.max(5.4, monster.speed - (firePot ? 0.55 : 0.22));
    state.shake = Math.max(state.shake, firePot ? 0.34 : 0.18);
  }
  audio.hit();
  if (monster.hp <= 0) killMonster(monster);
  updateHud();
}
function killMonster(monster) {
  monster.dead = true;
  monster.deathT = 0;
  monster.state = 'dead';
  state.kills++;
  spawnParticles(monster.pos.clone().add(new THREE.Vector3(0, monster.type === 'mimic' ? 8 : 1.5, 0)), monster.type === 'mimic' ? 220 : 55, monster.type === 'mimic' ? 0xff8c42 : 0xffd166, monster.type === 'mimic' ? 13 : 6, 1.25, -4.5);
  if (monster.bar) monster.bar.style.display = 'none';
  if (monster.type === 'mimic') {
    $('mimic-card').classList.add('hidden');
    resetTrapOasis();
    if (!state.bossRewardClaimed) {
      state.bossRewardClaimed = true;
      state.score += 500;
      player.stones += 12;
      player.firePots += 3;
      grantRelic('wormheart-sigil', 'Wormheart Sigil', 'Health +25, weapon damage +20%, sail speed +10%.', () => {
        player.maxHp += 25;
        player.damageMul += 0.2;
        player.sailMul += 0.1;
      });
      player.hp = player.maxHp;
    }
    showToast('<strong>The giant sandworm collapses.</strong> Wormheart Sigil claimed. Clean water bubbles up.', 6);
    audio.roar();
    if (state.questStage <= 3) setQuest(4);
  } else {
    const lootStones = monster.type === 'buzzard' ? 4 : 6;
    player.stones += lootStones;
    if (state.kills % 4 === 0) player.firePots += 1;
    showToast(`<strong>${monster.name} defeated.</strong> Loot: +${lootStones} stones${state.kills % 4 === 0 ? ', +1 fire pot' : ''}.`, 3.2);
  }
  gainXp(monster.xp, monster.name);
}

function updateAim() {
  // First-person aim: the crosshair is fixed at screen centre, so aim is the
  // ray straight out of the camera (the wanderer's eyes), not the mouse
  // position. March it to the ground the same way as before so the catapult
  // still fires at the point under the crosshair, clamped to 7..68 m.
  const ndc = new THREE.Vector2(0, 0);
  raycaster.setFromCamera(ndc, camera);
  const origin = raycaster.ray.origin;
  const dir = raycaster.ray.direction;
  let prevT = 0;
  let found = null;
  for (let t = 2; t <= 125; t += 2) {
    const p = origin.clone().addScaledVector(dir, t);
    if (p.y <= groundY(p.x, p.z) + 0.4) {
      let lo = prevT, hi = t;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        const mp = origin.clone().addScaledVector(dir, mid);
        if (mp.y <= groundY(mp.x, mp.z) + 0.4) hi = mid; else lo = mid;
      }
      found = origin.clone().addScaledVector(dir, hi);
      break;
    }
    prevT = t;
  }
  if (!found) found = origin.clone().addScaledVector(dir, 68);
  const fromPlayer = found.clone().sub(player.pos).setY(0);
  const dist = fromPlayer.length();
  if (dist > 68) found.copy(player.pos).addScaledVector(fromPlayer.normalize(), 68);
  if (dist < 7 && dist > 0.01) found.copy(player.pos).addScaledVector(fromPlayer.normalize(), 7);
  found.y = Math.max(found.y, groundY(found.x, found.z) + 0.7);
  aimPoint.copy(found);
}
function getCatapultShot(firePot = false) {
  const start = new THREE.Vector3();
  player.catapultArm.getWorldPosition(start);
  start.y += 1.15;
  const target = aimPoint.clone();
  target.y = Math.max(target.y, groundY(target.x, target.z) + 1.05);
  const speed = firePot ? FIRE_POT_SPEED : SHOT_SPEED;
  const vel = target.clone().sub(start);
  if (vel.lengthSq() < 0.001) vel.set(Math.sin(player.heading), 0, Math.cos(player.heading));
  vel.normalize().multiplyScalar(speed);
  return { start, target, vel, speed, gravity: 0 };
}

function createAimMarker() {
  aimMarker = new THREE.Group();
  const ring = mesh(
    new THREE.TorusGeometry(1.05, 0.07, 8, 36),
    new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95, depthWrite: false }),
    0, 0, 0, aimMarker,
  );
  ring.rotation.x = Math.PI / 2;
  ring.castShadow = false;
  const dot = sphere(0.16, new THREE.MeshBasicMaterial({ color: 0xff8c42, transparent: true, opacity: 0.95, depthWrite: false }), 0, 0.05, 0, aimMarker, 10, 8);
  dot.castShadow = false;
  aimMarker.visible = false;
  scene.add(aimMarker);
}
function updateAimMarker() {
  if (!aimMarker) return;
  const visible = state.mode === 'playing';
  aimMarker.visible = visible;
  if (!visible) return;
  aimMarker.position.copy(aimPoint);
  aimMarker.position.y = groundY(aimPoint.x, aimPoint.z) + 0.22;
  const pulse = 1 + Math.sin(state.time * 6) * 0.08;
  aimMarker.scale.setScalar(pulse);
}

function fireCatapult(firePot = false) {
  if (state.mode !== 'playing' || player.reload > 0) return false;
  if (firePot && player.firePots <= 0) {
    if (state.time - state.ammoToastAt > 2.5) { showToast('No fire pots left. Find a red pot in the dunes.', 2.4); state.ammoToastAt = state.time; }
    return false;
  }
  if (!firePot && player.stones <= 0) {
    if (state.time - state.ammoToastAt > 2.5) { showToast('No stones left. Sail over a stone pile to reload.', 2.4); state.ammoToastAt = state.time; }
    return false;
  }
  updateAim();
  if (firePot) player.firePots--; else player.stones--;
  player.reload = firePot ? FIRE_POT_RELOAD : STONE_RELOAD;
  player.fireAnim = 0.22;
  const { start, vel } = getCatapultShot(firePot);
  const meshObj = firePot
    ? cylinder(0.28, 0.38, 0.58, new THREE.MeshStandardMaterial({ color: 0xb84a39, emissive: 0xff5d1f, emissiveIntensity: 0.65, roughness: 0.65 }), start.x, start.y, start.z, scene, 11)
    : sphere(0.31, materials.rock, start.x, start.y, start.z, scene, 11, 8);
  if (firePot) {
    const flame = cone(0.24, 0.62, new THREE.MeshBasicMaterial({ color: 0xff8c42, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0.58, 0, meshObj, 9);
    flame.castShadow = false;
  }
  projectiles.push({
    mesh: meshObj, pos: meshObj.position, vel, hostile: false, firePot,
    damage: (firePot ? 58 : 30) * player.damageMul, life: 1.25, radius: firePot ? 2.6 : 1.15, straight: true,
  });
  spawnParticles(start, 12, 0xffe2a8, 2.4, 0.42, -2);
  audio.fire(firePot);
  updateHud();
  return true;
}
function fireSpike(from, targetPos) {
  const start = from.clone();
  const vel = targetPos.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(start).normalize().multiplyScalar(21);
  vel.y += 2.2;
  const spike = cone(0.11, 0.82, new THREE.MeshStandardMaterial({ color: 0xd8f3b0, roughness: 0.55 }), start.x, start.y, start.z, scene, 7);
  spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vel.clone().normalize());
  projectiles.push({ mesh: spike, pos: spike.position, vel, hostile: true, firePot: false, damage: 6, life: 2.4, radius: 0.75 });
  audio.noise(0.08, 0.05, 1500);
}
function explodeProjectile(projectile, hitPos) {
  if (projectile.firePot) {
    spawnParticles(hitPos, 58, 0xff7a36, 7.5, 0.85, -4);
    spawnParticles(hitPos, 30, 0xffd166, 5, 0.65, -3);
    state.shake = Math.max(state.shake, 0.22);
    audio.noise(0.34, 0.2, 360);
    audio.tone(92, 0.34, 'triangle', 0.2, -35);
    for (const monster of allMonsters()) {
      if (monster.dead || monster.state === 'dormant' || monster.state === 'hidden') continue;
      const centers = monster.type === 'mimic'
        ? [monster.pos.clone().add(new THREE.Vector3(0, 7.5, 0)), monster.pos.clone().add(new THREE.Vector3(0, 16.4, 0))]
        : [monster.pos.clone().add(new THREE.Vector3(0, 1, 0))];
      const center = centers[0];
      if (centers.some((candidate) => candidate.distanceTo(hitPos) < projectile.radius + (monster.type === 'mimic' ? 8.6 : 1.2))) {
        damageMonster(monster, projectile.damage, center, true);
      }
    }
  } else {
    spawnParticles(hitPos, 18, 0xe8c48a, 3.6, 0.55, -5);
  }
}
function segmentPointDistance(a, b, point) {
  const ab = b.clone().sub(a);
  const lenSq = ab.lengthSq();
  const t = lenSq ? clamp(point.clone().sub(a).dot(ab) / lenSq, 0, 1) : 0;
  return a.clone().addScaledVector(ab, t).distanceTo(point);
}
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    const prev = p.pos.clone();
    if (p.hostile) p.vel.y -= 7 * dt; // Player shots are straight: no gravity.
    p.pos.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 7;
    p.mesh.rotation.z += dt * 5;
    let remove = p.life <= 0;
    if (!p.hostile) {
      for (const monster of allMonsters()) {
        if (monster.dead || monster.state === 'dormant' || monster.state === 'hidden' || monster.state === 'closing') continue;
        const centers = monster.type === 'mimic'
          ? [monster.pos.clone().add(new THREE.Vector3(0, 7.5, 0)), monster.pos.clone().add(new THREE.Vector3(0, 16.4, 0))]
          : [monster.pos.clone().add(new THREE.Vector3(0, (monster.type === 'raptor' || monster.type === 'buzzard') ? 0 : 1.05, 0))];
        const hitRadius = monster.type === 'mimic' ? 8.6 : (monster.type === 'raptor' || monster.type === 'buzzard') ? 1.65 : 1.55;
        if (centers.some((center) => segmentPointDistance(prev, p.pos, center) < hitRadius)) {
          if (p.firePot) explodeProjectile(p, p.pos.clone());
          else damageMonster(monster, p.damage, p.pos.clone(), false);
          remove = true;
          break;
        }
      }
    } else if (segmentPointDistance(prev, p.pos, player.pos.clone().add(new THREE.Vector3(0, 1.25, 0))) < 1.25) {
      damagePlayer(p.damage, p.pos, 0.35);
      remove = true;
    }
    if (!remove) {
      const steps = Math.max(1, Math.ceil(prev.distanceTo(p.pos) / 1.4));
      for (let step = 1; step <= steps; step++) {
        const sample = prev.clone().lerp(p.pos, step / steps);
        if (sample.y <= groundY(sample.x, sample.z) + 0.18) {
          p.pos.copy(sample);
          explodeProjectile(p, sample.clone());
          remove = true;
          break;
        }
      }
    }
    if (remove) {
      scene.remove(p.mesh);
      p.mesh.traverse?.((obj) => { obj.geometry?.dispose?.(); });
      projectiles.splice(i, 1);
    }
  }
}

function nearestInteract() {
  const candidates = [];
  const campDist = Math.hypot(player.pos.x - PLACES.camp.x, player.pos.z - PLACES.camp.z);
  if (campDist < 10) candidates.push({ id: 'camp', dist: player.water > player.waterCapacity * 0.35 ? campDist - 20 : campDist, label: player.water > player.waterCapacity * 0.35 ? 'Deliver water' : 'Rest and resupply' });
  const keeperDist = Math.hypot(player.pos.x - (PLACES.camp.x + 4), player.pos.z - (PLACES.camp.z - 6));
  if (keeperDist < 6.5) candidates.push({ id: 'keeper', dist: keeperDist - 1, label: 'Talk to Keeper Sef' });
  for (const oasis of OASES) {
    const dist = Math.hypot(player.pos.x - oasis.place.x, player.pos.z - oasis.place.z);
    if (dist >= 11.5) continue;
    if (oasis.trap && mimic && !mimic.dead && !['dormant', 'calm'].includes(mimic.state)) continue;
    const label = player.speed > 8 ? 'Slow down to fetch water' : oasis.trap && mimic?.dead ? 'Fetch clean water' : 'Fetch water';
    candidates.push({ id: oasis.id, dist, label });
  }
  for (const cave of caves) {
    const dist = Math.hypot(player.pos.x - cave.x, player.pos.z - cave.z);
    if (dist < 11) candidates.push({ id: `cave:${cave.id}`, dist, label: cave.rewarded ? `Explore ${cave.place.name}` : cave.relic ? 'Recover cave relic' : `Explore ${cave.place.name}` });
  }
  const travelerDist = Math.hypot(player.pos.x - PLACES.traveler.x, player.pos.z - PLACES.traveler.z);
  if (travelerDist < 10) candidates.push({ id: 'traveler', dist: travelerDist, label: miniMissions.traveler.complete ? 'Talk to traveler' : 'Give traveler supplies' });
  return candidates.sort((a, b) => a.dist - b.dist)[0] || null;
}
function setTrapOasisClosed(amount) {
  const visual = oasisVisuals.get(PLACES.mirageOasis.name);
  if (visual) {
    const scale = Math.max(0.04, 1 - amount * 0.96);
    visual.pool.scale.set(scale, scale, 1);
    visual.pool.position.y = visual.baseY - amount * 0.55;
    visual.rim.scale.set(1 - amount * 0.18, 1 - amount * 0.18, 0.45 + amount * 0.8);
  }
  if (mimic?.trapGroup) {
    mimic.trapGroup.visible = amount > 0.01;
    for (const { jaw, angle } of mimic.trapJaws) {
      const radius = lerp(6.4, 1.15, amount);
      jaw.position.set(Math.cos(angle) * radius, 0.18 + amount * 1.65, Math.sin(angle) * radius);
      jaw.rotation.x = -amount * 0.72;
    }
  }
}
function resetTrapOasis() {
  setTrapOasisClosed(0);
  if (mimic?.trapGroup) mimic.trapGroup.visible = false;
}
function triggerMimic() {
  if (!mimic || (mimic.state !== 'dormant' && mimic.state !== 'calm')) return false;
  mimic.state = 'closing';
  mimic.stateT = 0;
  mimic.revealed = true;
  mimic.group.visible = false;
  mimic.pos.set(mimic.home.x, mimic.home.y - 24, mimic.home.z);
  audio.roar();
  state.shake = Math.max(state.shake, 0.3);
  setTrapOasisClosed(0.02);
  $('mimic-card').classList.remove('hidden');
  showToast('<strong>The oasis closes shut.</strong> Something huge is under the pool.', 4.5);
  showLocation('Trap Oasis');
  spawnParticles(mimic.home.clone().add(new THREE.Vector3(0, 1, 0)), 130, 0xe8c48a, 9, 1, -5, 1);
  spawnParticles(mimic.home.clone().add(new THREE.Vector3(0, 2, 0)), 70, 0x5ee7ff, 7, 0.9, -7, 1);
  state.shake = 0.85;
  audio.roar();
  audio.splash();
  if (state.questStage <= 2) setQuest(3);
  updateHud();
  return true;
}

function interact() {
  const target = nearestInteract();
  if (!target) return;
  if (target.id === 'camp') {
    if (player.water > player.waterCapacity * 0.35) {
      const delivered = Math.round(player.water);
      player.water = 0;
      player.stones = Math.max(player.stones, 18);
      player.firePots = Math.max(player.firePots, 3);
      healPlayer(40);
      audio.splash();
      audio.quest();
      if (state.questStage === 1) {
        setQuest(2);
        showToast(`<strong>Water delivered.</strong> The camp needs one more run, from Mirage Oasis.`, 5);
        gainXp(55, 'First delivery');
      } else if (state.questStage === 5) {
        state.questComplete = true;
        setQuest(6);
        $('complete-reward').textContent = state.bossRewardClaimed ? 'Boss reward: Wormheart Sigil. The camp names you Dune Warden.' : 'The camp is safe for another season.';
        $('complete-stats').textContent = `Score ${state.score} · Monsters defeated ${state.kills} · Level ${player.level} · Relics ${player.relics.length}`;
        $('complete-screen').classList.remove('hidden');
        state.mode = 'complete';
        $('crosshair').classList.add('hidden');
        gainXp(90, 'Final delivery');
      } else {
        showToast(`Delivered ${delivered}% water. Supplies restored.`, 3.5);
        gainXp(25, 'Water delivered');
      }
    } else {
      healPlayer(48);
      player.stones = Math.max(player.stones, 16);
      player.firePots = Math.max(player.firePots, 3);
      showToast('You rest, patch the sail, and resupply the catapult.', 3.5);
      audio.quest();
    }
  }
  if (target.id === 'keeper') {
    state.npcTalks++;
    healPlayer(35);
    player.stones = Math.max(player.stones, 16);
    player.firePots = Math.max(player.firePots, 3);
    const lines = [
      'Keeper Sef: Sun Oasis is safe. Follow the gold marker, brake at the pool, then fetch.',
      'Keeper Sef: Relics change your build. Check the quest log with Q after every cave or side mission.',
      'Keeper Sef: One oasis in three is a trap. If the pool closes, keep moving and shoot straight.',
      'Keeper Sef: Level choices are real build choices. Sail for speed, board for survival, weapon for boss damage.',
    ];
    showToast(`<strong>${lines[Math.min(state.npcTalks - 1, lines.length - 1)]}</strong> Healed and resupplied.`, 5.5);
    audio.quest();
    if (state.npcTalks === 1) gainXp(20, 'Met Keeper Sef');
  }
  const oasis = OASES.find((entry) => entry.id === target.id);
  if (oasis) {
    if (player.speed > 8) { showToast('Too fast. Hold S to brake, then press E at the water edge.', 3); return; }
    if (oasis.trap && !mimic?.dead) { triggerMimic(); return; }
    player.water = player.waterCapacity;
    healPlayer(oasis.id === 'sunOasis' ? 32 : 24);
    spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 1, 0)), 60, 0x5ee7ff, 4.5, 0.85, -6, 1);
    audio.splash();
    if (oasis.id === 'sunOasis' && state.questStage === 0) setQuest(1);
    if (oasis.trap && state.questStage === 4) setQuest(5);
    showToast(oasis.trap ? '<strong>Clean water secured.</strong> Bring it home.' : `<strong>Water skins full at ${oasis.place.name}.</strong>`, 4);
  }
  if (target.id.startsWith('cave:')) {
    const cave = caves.find((c) => `cave:${c.id}` === target.id);
    if (cave) {
      cave.visited = true;
      spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 46, 0xc9a7ff, 4.5, 0.8, -3);
      audio.quest();
      if (!cave.rewarded) {
        cave.rewarded = true;
        cave.relicMesh.visible = false;
        player.firePots += 2;
        healPlayer(24);
        if (cave.id === 'whisper') {
          grantRelic('whisper-relic', 'Whisper Relic', 'Weapon damage +15%.', () => { player.damageMul += 0.15; });
          completeMiniMission(miniMissions.caveRelic, 'Whisper Relic gained.', 55);
        } else if (cave.id === 'salt') {
          grantRelic('saltglass-charm', 'Saltglass Charm', 'Water capacity +25.', () => { player.waterCapacity += 25; });
          showToast(`<strong>${cave.place.name} explored.</strong> Saltglass Charm gained.`, 4.5);
          gainXp(35, cave.place.name);
        } else {
          grantRelic('hollow-pearl', 'Hollow Pearl', 'Max health +20.', () => { player.maxHp += 20; healPlayer(20); });
          showToast(`<strong>${cave.place.name} explored.</strong> Hollow Pearl gained.`, 4.5);
          gainXp(35, cave.place.name);
        }
      } else {
        healPlayer(10);
        showToast(`The ${cave.place.name} is quiet now. You rest in the shade.`, 3);
      }
    }
  }
  if (target.id === 'traveler') {
    if (!miniMissions.traveler.complete) {
      player.stones += 8;
      healPlayer(20);
      grantRelic('route-map', 'Route Map', 'Handling +6%.', () => { player.handlingMul += 0.06; });
      completeMiniMission(miniMissions.traveler, 'Route Map gained.', 45);
    } else {
      showToast('The traveler says: monsters guard zones. Run far enough and they go home.', 4);
    }
  }
  updateHud();
}

const hudCache = {};
function setHudText(id, value) {
  if (hudCache[id] !== value) { hudCache[id] = value; $(id).textContent = value; }
}
function setHudWidth(id, value) {
  if (hudCache[id] !== value) { hudCache[id] = value; $(id).style.width = value; }
}
function updateHud() {
  setHudWidth('health-fill', `${clamp(player.hp / player.maxHp * 100, 0, 100)}%`);
  setHudText('health-text', `${Math.ceil(player.hp)} / ${player.maxHp}`);
  setHudWidth('water-fill', `${clamp(player.water / player.waterCapacity * 100, 0, 100)}%`);
  setHudText('water-text', `${Math.round(player.water)} / ${player.waterCapacity}`);
  setHudWidth('xp-fill', `${clamp(player.xp / player.xpNext * 100, 0, 100)}%`);
  setHudText('player-level', `Level ${player.level} · XP ${player.xp}/${player.xpNext}`);
  const stats = getStats();
  setHudText('stat-sail', stats.sailSpeed);
  setHudText('stat-handling', `${stats.handling}%`);
  setHudText('stat-weapon', stats.weaponDamage);
  setHudText('stat-water-cap', stats.waterCapacity);
  setHudText('score', state.score);
  setHudText('stone-count', player.stones);
  setHudText('fire-count', player.firePots);
  const quest = questInfo();
  setHudText('quest-title', quest.title);
  setHudText('quest-text', quest.text);
  const questDistance = quest.target ? Math.round(Math.hypot(quest.target.x - player.pos.x, quest.target.z - player.pos.z)) : null;
  setHudText('quest-progress', `${quest.progress || ''}${questDistance !== null ? ` · ${questDistance} m` : ''} · ${miniMissionSummary()}`);
  renderQuestLog();
  if (mimic && mimic.revealed && !mimic.dead && mimic.state !== 'calm') {
    $('mimic-card').classList.remove('hidden');
    setHudWidth('mimic-fill', `${clamp(mimic.hp / mimic.maxHp * 100, 0, 100)}%`);
  } else {
    $('mimic-card').classList.add('hidden');
  }
}
const compassMarks = [];
function buildCompass() {
  const track = $('compass-track');
  for (const [label, bearing] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
    const el = document.createElement('div');
    el.className = 'compass-mark';
    el.textContent = label;
    track.appendChild(el);
    compassMarks.push({ el, bearing });
  }
  const objective = document.createElement('div');
  objective.className = 'compass-mark objective';
  objective.textContent = '◆';
  track.appendChild(objective);
  compassMarks.push({ el: objective, objective: true });
}
function updateCompass() {
  const forward = new THREE.Vector3(Math.sin(cameraYaw), 0, Math.cos(cameraYaw));
  const headingDeg = Math.atan2(forward.x, -forward.z) * 180 / Math.PI;
  const quest = questInfo();
  for (const mark of compassMarks) {
    let bearing = mark.bearing;
    if (mark.objective) {
      if (!quest.target) { mark.el.style.display = 'none'; continue; }
      bearing = Math.atan2(quest.target.x - player.pos.x, -(quest.target.z - player.pos.z)) * 180 / Math.PI;
    }
    const offset = ((bearing - headingDeg + 540) % 360) - 180;
    if (Math.abs(offset) > 68) { mark.el.style.display = 'none'; continue; }
    mark.el.style.display = 'block';
    mark.el.style.left = `${50 + offset / 1.55}%`;
  }
}
function drawMinimap() {
  const canvas = $('minimap');
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const center = size / 2;
  const scale = center / (WORLD_RADIUS + 8);
  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(center, center, 8, center, center, center);
  grad.addColorStop(0, 'rgba(240,196,124,0.92)');
  grad.addColorStop(0.72, 'rgba(217,164,95,0.9)');
  grad.addColorStop(1, 'rgba(166,103,52,0.94)');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(center, center, center - 3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,200,0.35)';
  for (const r of [55, 110, 165]) { ctx.beginPath(); ctx.arc(center, center, r * scale, 0, Math.PI * 2); ctx.stroke(); }
  const toMap = (x, z) => [center + x * scale, center + z * scale];
  for (const place of Object.values(PLACES)) {
    const [x, y] = toMap(place.x, place.z);
    ctx.fillStyle = place.color;
    ctx.strokeStyle = 'rgba(70,38,8,0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, place.name.includes('Oasis') ? 6 : 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  for (const tornado of tornadoes) {
    const [x, y] = toMap(tornado.pos.x, tornado.pos.z);
    ctx.strokeStyle = '#fff3cf'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 6, state.time * 4, state.time * 4 + 4.4); ctx.stroke();
  }
  for (const monster of allMonsters()) {
    if (monster.dead || monster.state === 'dormant' || monster.state === 'hidden') continue;
    const [x, y] = toMap(monster.pos.x, monster.pos.z);
    ctx.fillStyle = monster.type === 'mimic' ? '#ff416c' : '#e8453c';
    ctx.beginPath(); ctx.arc(x, y, monster.type === 'mimic' ? 7 : 4, 0, Math.PI * 2); ctx.fill();
  }
  for (const shard of miniMissions.shards.markers) {
    if (shard.taken) continue;
    const [x, y] = toMap(shard.x, shard.z);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  for (const shard of miniMissions.glassShards.markers) {
    if (shard.taken) continue;
    const [x, y] = toMap(shard.x, shard.z);
    ctx.fillStyle = '#8ee8ff';
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  for (const cave of caves) {
    const [x, y] = toMap(cave.x, cave.z);
    ctx.fillStyle = cave.rewarded ? '#8d7357' : '#c9a7ff';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
  }
  const quest = questInfo();
  if (quest.target) {
    const [x, y] = toMap(quest.target.x, quest.target.z);
    const pulse = 8 + Math.sin(state.time * 5) * 2.5;
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, pulse, 0, Math.PI * 2); ctx.stroke();
  }
  const [px, py] = toMap(player.pos.x, player.pos.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(Math.atan2(Math.sin(player.heading), -Math.cos(player.heading)));
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#5b3410'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(70,38,8,0.88)';
  ctx.font = '900 13px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', center, 18);
}
function updateEnemyBars() {
  for (const monster of allMonsters()) {
    if (!monster.bar) continue;
    const active = !monster.dead && monster.state !== 'dormant' && monster.state !== 'hidden';
    const dist = monster.pos.distanceTo(player.pos);
    if (!active || dist > 58) { monster.bar.style.display = 'none'; continue; }
    const projected = monster.pos.clone().add(new THREE.Vector3(0, monster.type === 'mimic' ? 20.5 : monster.type === 'raptor' || monster.type === 'buzzard' ? 1.4 : 3.1, 0)).project(camera);
    if (projected.z > 1 || projected.x < -1.05 || projected.x > 1.05 || projected.y < -1.05 || projected.y > 1.05) {
      monster.bar.style.display = 'none'; continue;
    }
    monster.bar.style.display = 'block';
    const view = viewportSize();
    monster.bar.style.left = `${(projected.x * 0.5 + 0.5) * view.width}px`;
    monster.bar.style.top = `${(-projected.y * 0.5 + 0.5) * view.height}px`;
    monster.barFill.style.width = `${clamp(monster.hp / monster.maxHp * 100, 0, 100)}%`;
  }
}

let sprayAccumulator = 0;
function updatePlayer(dt) {
  player.reload = Math.max(0, player.reload - dt);
  if (heldFire !== null) fireCatapult(heldFire === 'pot');
  else if (keys.has('Space')) fireCatapult(false);
  player.dashCd = Math.max(0, player.dashCd - dt);
  player.dashT = Math.max(0, player.dashT - dt);
  player.invulnT = Math.max(0, player.invulnT - dt);
  player.hurtT = Math.max(0, player.hurtT - dt);
  player.crashCd = Math.max(0, player.crashCd - dt);
  player.fireAnim = Math.max(0, player.fireAnim - dt);

  const steerInput = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + (keys.has('KeyD') || keys.has('ArrowRight') ? -1 : 0);
  const throttleInput = keys.has('KeyW') || keys.has('ArrowUp');
  const brakeInput = keys.has('KeyS') || keys.has('ArrowDown');
  player.steer = lerp(player.steer, steerInput, 1 - Math.pow(0.000001, dt));
  const turnRate = (player.airborne ? 0.62 : 0.92 + clamp(Math.abs(player.speed) / 18, 0, 1) * 0.72) * player.handlingMul;
  player.heading += player.steer * turnRate * dt * (player.speed < -0.5 ? -1 : 1);
  const forward = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
  const windDir = new THREE.Vector3(Math.sin(state.windAngle), 0, Math.cos(state.windAngle));
  const windAlignment = forward.dot(windDir);
  const aheadH = groundY(player.pos.x + forward.x * 4.2, player.pos.z + forward.z * 4.2);
  const behindH = groundY(player.pos.x - forward.x * 4.2, player.pos.z - forward.z * 4.2);
  const slope = (aheadH - behindH) / 8.4;
  let accel = 0;
  if (!player.airborne) {
    // Clear desktop sailing model: hold W to reach sail speed, release to coast,
    // hold S to brake. Wind and slope only nudge the result, they do not take over.
    const cruiseSpeed = Math.max(0, windAlignment) * (3.5 + state.gust * 2.5) * player.sailMul;
    const targetSpeed = brakeInput ? (player.speed > 0.6 ? 0 : -3.2) : throttleInput ? 24 * player.sailMul : cruiseSpeed;
    const response = brakeInput ? 3.4 : throttleInput ? 1.55 : 0.55;
    accel += clamp((targetSpeed - player.speed) * response, brakeInput ? -19 : -7, throttleInput ? 11.5 : 5);
    accel += clamp(-slope * 6.5, -3.6, 3.6);
    accel += windAlignment * state.gust * 0.8;
    if (player.dashT > 0) accel += 24 * player.sailMul;
  } else {
    accel += Math.max(0, windAlignment) * 0.8;
    accel -= player.speed * 0.014;
  }
  player.speed = clamp(player.speed + accel * dt, -4.5, 30 * player.sailMul);
  if (!throttleInput && !brakeInput && Math.abs(player.speed) < 0.18 && Math.abs(slope) < 0.08) player.speed = 0;

  const prevGround = groundY(player.pos.x, player.pos.z) + 0.12;
  player.pos.addScaledVector(forward, player.speed * dt);
  const radius = Math.hypot(player.pos.x, player.pos.z);
  if (radius > WORLD_RADIUS) {
    const inward = player.pos.clone().setY(0).normalize().multiplyScalar(-1);
    player.pos.x = player.pos.x / radius * WORLD_RADIUS;
    player.pos.z = player.pos.z / radius * WORLD_RADIUS;
    player.heading = angleLerp(player.heading, Math.atan2(inward.x, inward.z), 0.55);
    player.speed *= 0.72;
    if (state.time % 4 < dt) showToast('The rim dunes push you back into the crossing.', 2.4);
  }

  if (!player.airborne && player.pos.y < groundY(player.pos.x, player.pos.z) + 2.1) {
    for (const collider of colliders) {
      const dx = player.pos.x - collider.x;
      const dz = player.pos.z - collider.z;
      const dist = Math.hypot(dx, dz);
      const minDist = collider.r + 0.78;
      if (dist > 0.001 && dist < minDist) {
        player.pos.x = collider.x + dx / dist * minDist;
        player.pos.z = collider.z + dz / dist * minDist;
        if (Math.abs(player.speed) > 9 && player.crashCd <= 0) {
          damagePlayer(clamp(Math.abs(player.speed) * 0.48, 5, 15), new THREE.Vector3(collider.x, player.pos.y, collider.z), 0.25);
          showToast(`You clipped a ${collider.label}.`, 2.2);
          player.crashCd = 1;
        }
        player.speed *= 0.58;
        player.heading += (dx * forward.z - dz * forward.x > 0 ? -0.08 : 0.08);
        spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 24, 0xe8c48a, 4.5, 0.6, -5);
      }
    }
  }

  const ground = groundY(player.pos.x, player.pos.z) + 0.12;
  if (!player.airborne) {
    const groundVel = dt > 0 ? (ground - prevGround) / dt : 0;
    if (player.speed > 13 && groundVel < -7.2) {
      player.airborne = true;
      player.airTime = 0;
      player.vy = clamp(groundVel * 0.28 + 3.4, 1.2, 7.5);
      showToast('<strong>Airborne.</strong> Land clean to keep your speed.', 1.8);
      spawnParticles(player.pos.clone(), 28, 0xffe2a8, 4, 0.65, -3);
    } else {
      player.pos.y = ground;
      player.vy = groundVel;
    }
  }
  if (player.airborne) {
    player.airTime += dt;
    player.vy -= 24 * dt;
    player.pos.y += player.vy * dt;
    if (player.pos.y <= ground) {
      const impact = -player.vy;
      player.pos.y = ground;
      player.airborne = false;
      spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), clamp(impact * 3, 18, 58), 0xe8c48a, clamp(impact * 0.55, 3, 8), 0.75, -5, 0.55);
      state.shake = Math.max(state.shake, clamp(impact * 0.018, 0.08, 0.34));
      if (impact > 15) damagePlayer((impact - 15) * 0.8, null, 0);
      if (impact > 11) player.speed *= 0.82;
      else if (player.airTime > 0.55) {
        state.score += 35;
        showToast('<strong>Clean landing</strong> +35', 1.7);
      }
      player.vy = 0;
      player.airTime = 0;
    }
  }

  if (!player.airborne && Math.abs(player.speed) > 4) {
    sprayAccumulator += dt * Math.abs(player.speed) * 1.35;
    while (sprayAccumulator > 1) {
      sprayAccumulator -= 1;
      const back = player.pos.clone().addScaledVector(forward, -2.05);
      back.y = groundY(back.x, back.z) + 0.28;
      spawnParticles(back, 2, 0xf0c47c, 2.2 + Math.abs(player.speed) * 0.08, 0.58, -4.5, 0.42);
    }
  }

  player.root.position.copy(player.pos);
  player.root.rotation.y = player.heading;
  const terrainPitch = player.airborne ? clamp(-player.vy * 0.018, -0.28, 0.34) : clamp(Math.atan(slope) * 0.72, -0.42, 0.42);
  player.tilt.rotation.z = lerp(player.tilt.rotation.z, -player.steer * clamp(Math.abs(player.speed) / 18, 0.25, 1) * 0.52, 1 - Math.pow(0.0005, dt));
  player.tilt.rotation.x = lerp(player.tilt.rotation.x, terrainPitch + (player.hurtT > 0 ? Math.sin(state.time * 42) * 0.05 : 0), 1 - Math.pow(0.001, dt));
  player.sail.rotation.y = Math.sin(state.time * (3.2 + state.gust * 3)) * (0.045 + state.gust * 0.05);
  player.sail.scale.x = 1 + Math.sin(state.time * 5.1) * 0.025;
  player.scarf.rotation.x = 0.55 + Math.sin(state.time * 6.2) * 0.16 + clamp(player.speed * 0.012, 0, 0.3);
  player.scarf.rotation.y = Math.sin(state.time * 4.4) * 0.22;
  // Rope-pull steering: the arms pull in opposite directions when the
  // board turns, so steering reads as hauling on the sail ropes.
  player.armL.rotation.x = -0.55 + Math.sin(state.time * 2.2) * 0.08 - player.steer * 0.35;
  player.armR.rotation.x = -0.78 + Math.cos(state.time * 2.1) * 0.07 + player.steer * 0.35;
  player.armL.rotation.z = 0.38 - player.steer * 0.3;
  player.armR.rotation.z = -0.28 + player.steer * 0.3;
  player.legL.rotation.x = -0.28 + player.steer * 0.16;
  player.legR.rotation.x = 0.34 - player.steer * 0.16;

  updateAim();
  updateAimMarker();
  const aimLocal = Math.atan2(aimPoint.x - player.pos.x, aimPoint.z - player.pos.z) - player.heading;
  player.catapult.rotation.y = angleLerp(player.catapult.rotation.y, aimLocal, 1 - Math.pow(0.0001, dt));
  const armTarget = player.fireAnim > 0 ? -0.72 + (0.32 - player.fireAnim) * 4.2 : 0.72;
  player.catapultArm.rotation.x = lerp(player.catapultArm.rotation.x, armTarget, 1 - Math.pow(0.000001, dt));
  player.loadedStone.visible = player.reload <= 0.08 && player.stones > 0;

  // FIRST-PERSON CAMERA. The camera sits at the wanderer's eye height on
  // the board and looks along the board heading plus the free-look offset
  // (desktop mouse or mobile swipe). The eye is offset to the open side of
  // the mast (board +x, screen-left) so the sail stays right of the aim
  // line and the crosshair looks over open desert; the mast, sail, ropes
  // and board edges stay in the frame. The head meshes are hidden because
  // the camera is at head height. Roll leans with steering, bob is subtle.
  for (const m of player.headMeshes || []) m.visible = false;
  const lookOffset = fpLookYaw;
  const lookPitch = clamp(fpPitch, -0.55, 0.5);
  cameraYaw = Math.atan2(Math.sin(player.heading + lookOffset), Math.cos(player.heading + lookOffset));
  const eyeLocal = { x: 0.35, y: 2.32, z: -0.3 };
  // The eye rides on the tilting board: apply the bank and terrain pitch
  // to the eye offset before the heading rotation, so the rider leans
  // with the board and the sail stays fixed relative to the eyes during
  // a turn. Without this the bank swings the sail across the crosshair.
  const tiltZ = player.tilt.rotation.z;
  const tiltX = player.tilt.rotation.x;
  // Tilt Euler XYZ applies Z first, then X.
  const yAfterZ = eyeLocal.x * Math.sin(tiltZ) + eyeLocal.y * Math.cos(tiltZ);
  const xAfterZ = eyeLocal.x * Math.cos(tiltZ) - eyeLocal.y * Math.sin(tiltZ);
  const yAfterX = yAfterZ * Math.cos(tiltX) - eyeLocal.z * Math.sin(tiltX);
  const zAfterX = yAfterZ * Math.sin(tiltX) + eyeLocal.z * Math.cos(tiltX);
  const eye = new THREE.Vector3(
    player.pos.x + xAfterZ * Math.cos(player.heading) + zAfterX * Math.sin(player.heading),
    player.pos.y + yAfterX,
    player.pos.z - xAfterZ * Math.sin(player.heading) + zAfterX * Math.cos(player.heading),
  );
  fpBobPhase += dt * Math.abs(player.speed) * 0.55;
  const bobAmp = clamp(Math.abs(player.speed) / 24, 0, 1) * 0.035;
  eye.y += Math.sin(fpBobPhase * 2) * bobAmp;
  eye.x += Math.cos(fpBobPhase) * bobAmp * 0.4 * Math.cos(player.heading);
  eye.z -= Math.cos(fpBobPhase) * bobAmp * 0.4 * Math.sin(player.heading);
  camera.position.copy(eye);
  if (state.shake > 0) {
    camera.position.x += rand(-state.shake, state.shake) * 0.08;
    camera.position.y += rand(-state.shake, state.shake) * 0.06;
    state.shake = Math.max(0, state.shake - dt * 1.8);
  }
  const viewDir = new THREE.Vector3(
    Math.sin(cameraYaw) * Math.cos(lookPitch),
    Math.sin(lookPitch),
    Math.cos(cameraYaw) * Math.cos(lookPitch),
  );
  camera.lookAt(eye.clone().addScaledVector(viewDir, 10));
  // Roll with the board's bank: your head is on the board, so the mast and
  // sail stay fixed in the frame and the horizon rolls instead. Without
  // this, a hard turn swings the sail across the crosshair. The old small
  // steer-only lean is replaced by the real bank angle.
  camera.rotateZ(player.tilt.rotation.z);

  $('speed-value').textContent = Math.round(Math.abs(player.speed) * 3.6);
  const windNames = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const windDeg = (Math.atan2(Math.sin(state.windAngle), -Math.cos(state.windAngle)) * 180 / Math.PI + 360) % 360;
  $('wind-label').textContent = `Wind ${windNames[Math.round(windDeg / 45) % 8]} · ${state.gust > 0.62 ? 'gusting' : state.gust > 0.32 ? 'steady' : 'soft'}`;
  $('air-label').textContent = player.airborne ? `Airborne ${player.airTime.toFixed(1)}s` : player.dashCd <= 0 ? 'Gust dash ready' : 'On the sand';

  const interactTarget = nearestInteract();
  if (interactTarget) {
    $('interact-prompt').classList.remove('hidden');
    $('interact-text').textContent = interactTarget.label;
  } else $('interact-prompt').classList.add('hidden');

  for (const place of Object.values(PLACES)) {
    if (!state.discovered.has(place.name) && Math.hypot(player.pos.x - place.x, player.pos.z - place.z) < place.r + 5) {
      state.discovered.add(place.name);
      showLocation(place.name);
      if (place.name === 'Mirage Oasis' && mimic?.state === 'dormant') showToast('The water is perfectly still. About one oasis in three is a trap.', 4);
    }
  }
}

function updateBurrowers(dt) {
  for (const enemy of burrowers) {
    enemy.flashT = Math.max(0, enemy.flashT - dt);
    enemy.stunT = Math.max(0, enemy.stunT - dt);
    enemy.attackCd = Math.max(0, enemy.attackCd - dt);
    const dist = enemy.pos.distanceTo(player.pos);
    const homeDist = Math.hypot(enemy.pos.x - enemy.home.x, enemy.pos.z - enemy.home.z);
    enemy.group.scale.setScalar(enemy.flashT > 0 ? 1.12 : 1);
    if (enemy.dead) {
      enemy.deathT += dt;
      enemy.group.rotation.z = Math.min(Math.PI / 2, enemy.deathT * 2.4);
      enemy.pos.y -= dt * 0.55;
      if (enemy.deathT > 2.4) enemy.group.visible = false;
      continue;
    }
    if (enemy.state === 'dormant') {
      enemy.mound.scale.y = 1 + Math.sin(state.time * 2.4 + enemy.home.x) * 0.08;
      // Only close approach wakes a sand maw. No remote/random aggro.
      if (state.mode === 'playing' && dist < enemy.aggroRadius) {
        enemy.state = 'emerging';
        enemy.stateT = 0;
        enemy.group.visible = true;
        enemy.mound.visible = false;
        spawnParticles(enemy.home.clone().add(new THREE.Vector3(0, 0.6, 0)), 60, 0xe8c48a, 6.5, 0.85, -5, 1);
        showToast('<strong>Something bursts from the sand.</strong> Leave its zone and it will calm down.', 2.8);
        audio.roar();
      }
      continue;
    }
    if (enemy.state === 'emerging') {
      enemy.stateT += dt;
      const ground = groundY(enemy.pos.x, enemy.pos.z);
      enemy.pos.y = lerp(ground - 2.6, ground + 0.05, smoothstep(0, 0.72, enemy.stateT));
      if (enemy.stateT >= 0.72) enemy.state = dist <= enemy.leashRadius ? 'chase' : 'return';
      continue;
    }
    if ((dist > enemy.leashRadius || homeDist > enemy.leashRadius) && enemy.state !== 'return') {
      enemy.state = 'return';
      showToast('<strong>The sand maw gives up</strong> and heads back to its zone.', 2.2);
    }
    if (enemy.state === 'return') {
      const desired = Math.atan2(enemy.home.x - enemy.pos.x, enemy.home.z - enemy.pos.z);
      enemy.heading = angleLerp(enemy.heading, desired, 1 - Math.pow(0.01, dt));
      if (homeDist >= 2.2) {
        enemy.pos.x += Math.sin(enemy.heading) * enemy.speed * 0.82 * dt;
        enemy.pos.z += Math.cos(enemy.heading) * enemy.speed * 0.82 * dt;
        enemy.pos.y = groundY(enemy.pos.x, enemy.pos.z) + 0.05;
      }
      enemy.group.rotation.y = enemy.heading;
      if (homeDist < 2.2) {
        enemy.pos.y -= dt * 2.8;
        if (enemy.pos.y < groundY(enemy.pos.x, enemy.pos.z) - 2.55) {
          enemy.state = 'dormant';
          enemy.group.visible = false;
          enemy.hp = Math.min(enemy.maxHp, enemy.hp + 30);
          enemy.pos.copy(enemy.home); enemy.pos.y -= 2.6;
          enemy.mound.visible = true;
        }
      }
      continue;
    }
    const target = player.pos.clone().add(new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading)).multiplyScalar(clamp(player.speed * 0.28, 0, 6)));
    const desiredHeading = Math.atan2(target.x - enemy.pos.x, target.z - enemy.pos.z);
    enemy.heading = angleLerp(enemy.heading, desiredHeading, 1 - Math.pow(0.01, dt));
    const speed = enemy.speed * (enemy.stunT > 0 ? 0.28 : 1);
    if (enemy.state === 'leap') {
      enemy.leapT += dt;
      enemy.vy -= 24 * dt;
      enemy.pos.y += enemy.vy * dt;
      enemy.pos.x += Math.sin(enemy.heading) * speed * 1.35 * dt;
      enemy.pos.z += Math.cos(enemy.heading) * speed * 1.35 * dt;
      if (enemy.pos.y <= groundY(enemy.pos.x, enemy.pos.z) + 0.05) {
        enemy.pos.y = groundY(enemy.pos.x, enemy.pos.z) + 0.05;
        enemy.state = 'chase';
        enemy.attackCd = 1.6;
        spawnParticles(enemy.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 30, 0xe8c48a, 5, 0.65, -5);
        if (dist < 3.4) damagePlayer(enemy.damage, enemy.pos, 1.0);
      }
    } else {
      enemy.pos.x += Math.sin(enemy.heading) * speed * dt;
      enemy.pos.z += Math.cos(enemy.heading) * speed * dt;
      enemy.pos.y = groundY(enemy.pos.x, enemy.pos.z) + 0.05 + Math.abs(Math.sin(state.time * 7 + enemy.home.x)) * 0.14;
      if (dist < 9.5 && dist > 3.2 && enemy.attackCd <= 0 && Math.random() < dt * 0.55) {
        enemy.state = 'leap';
        enemy.leapT = 0;
        enemy.vy = 7.0;
        audio.roar();
      } else if (dist < 3.0 && enemy.attackCd <= 0) {
        enemy.attackCd = 1.7;
        damagePlayer(enemy.damage, enemy.pos, 0.85);
      }
    }
    enemy.group.rotation.y = enemy.heading;
    enemy.segments.forEach((seg, i) => { seg.position.y = 0.75 + Math.sin(state.time * 8 - i * 0.85 + enemy.home.x) * 0.13; });
  }
}

function updateBirds(dt) {
  for (const bird of [...raptors, ...buzzards]) {
    bird.flashT = Math.max(0, bird.flashT - dt);
    bird.stunT = Math.max(0, bird.stunT - dt);
    bird.attackCd = Math.max(0, bird.attackCd - dt);
    if (bird.dead) {
      bird.deathT += dt;
      bird.pos.y -= dt * 7;
      bird.group.rotation.z += dt * 4;
      if (bird.pos.y < groundY(bird.pos.x, bird.pos.z) + 0.5 || bird.deathT > 3) bird.group.visible = false;
      continue;
    }
    bird.stateT += dt;
    const playerHomeDist = Math.hypot(player.pos.x - bird.home.x, player.pos.z - bird.home.z);
    const playerDist = bird.pos.distanceTo(player.pos);
    const flapSpeed = bird.type === 'buzzard' ? 5.2 : 9;
    const flap = Math.sin(state.time * (bird.state === 'dive' ? 3 : flapSpeed) + bird.home.x) * (bird.state === 'dive' ? 0.1 : bird.type === 'buzzard' ? 0.34 : 0.62);
    bird.wings.forEach(({ wing, side }) => { wing.rotation.z = side * flap; });
    bird.group.scale.setScalar(bird.flashT > 0 ? 1.12 : 1);
    if (bird.stunT > 0) {
      bird.pos.y -= dt * 3.0;
      bird.group.rotation.z = Math.sin(state.time * 9) * 0.32;
      continue;
    }
    bird.group.rotation.z = 0;

    if (bird.state === 'roost') {
      bird.angle += dt * (bird.type === 'buzzard' ? 0.42 : 0.58);
      const radius = bird.type === 'buzzard' ? 15 : 18;
      const target = new THREE.Vector3(bird.home.x + Math.cos(bird.angle) * radius, bird.home.y + Math.sin(state.time * 0.9 + bird.home.z) * 1.4, bird.home.z + Math.sin(bird.angle) * radius);
      bird.pos.lerp(target, 1 - Math.pow(0.01, dt));
      bird.group.rotation.y = Math.atan2(-Math.sin(bird.angle), Math.cos(bird.angle)) + Math.PI / 2;
      bird.group.rotation.x = 0;
      bird.hp = Math.min(bird.maxHp, bird.hp + dt * 2.5);
      if (state.mode === 'playing' && playerHomeDist < bird.aggroRadius && playerDist < bird.aggroRadius + 16) {
        bird.state = 'circle';
        bird.stateT = 0;
        bird.center.copy(player.pos);
        showToast(bird.type === 'buzzard' ? '<strong>Buzzards circle overhead.</strong> Leave their zone to calm them.' : '<strong>A shadow crosses the sail.</strong> Dune raptor incoming.', 3);
        audio.roar();
      }
      continue;
    }

    if ((playerHomeDist > bird.leashRadius || playerDist > bird.leashRadius + 18) && bird.state !== 'return') {
      bird.state = 'return';
      bird.stateT = 0;
      showToast(`<strong>The ${bird.name.toLowerCase()} gives up</strong> and returns to its zone.`, 2.2);
    }
    if (bird.state === 'return') {
      bird.angle += dt * 0.5;
      const target = new THREE.Vector3(bird.home.x + Math.cos(bird.angle) * 15, bird.home.y, bird.home.z + Math.sin(bird.angle) * 15);
      const dir = target.clone().sub(bird.pos);
      if (dir.length() > 0.1) bird.pos.addScaledVector(dir.normalize(), Math.min(dir.length(), dt * 24));
      bird.group.rotation.y = Math.atan2(dir.x, dir.z);
      bird.group.rotation.x = -0.08;
      if (Math.hypot(bird.pos.x - bird.home.x, bird.pos.z - bird.home.z) < 19 && Math.abs(bird.pos.y - bird.home.y) < 3) {
        bird.state = 'roost';
        bird.stateT = 0;
      }
      continue;
    }

    if (bird.state === 'circle') {
      bird.center.lerp(player.pos, 1 - Math.pow(0.08, dt));
      bird.angle += dt * (bird.type === 'buzzard' ? 0.58 : 0.72);
      const radius = bird.type === 'buzzard' ? 20 : 24;
      const target = new THREE.Vector3(bird.center.x + Math.cos(bird.angle) * radius, player.pos.y + (bird.type === 'buzzard' ? 15 : 17), bird.center.z + Math.sin(bird.angle) * radius);
      bird.pos.lerp(target, 1 - Math.pow(0.001, dt));
      bird.group.rotation.y = Math.atan2(-Math.sin(bird.angle), Math.cos(bird.angle)) + Math.PI / 2;
      bird.group.rotation.x = 0;
      if (bird.stateT > (bird.type === 'buzzard' ? 2.8 : 3.4) && bird.attackCd <= 0) {
        bird.state = 'dive';
        bird.stateT = 0;
        bird.diveTarget = player.pos.clone().add(new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading)).multiplyScalar(player.speed * 0.45));
        audio.roar();
      }
    } else if (bird.state === 'dive') {
      const target = bird.diveTarget.clone().add(new THREE.Vector3(0, 1.25, 0));
      const dir = target.clone().sub(bird.pos);
      const dist = dir.length();
      bird.pos.addScaledVector(dir.normalize(), dt * (bird.type === 'buzzard' ? 26 : 31));
      bird.group.rotation.y = Math.atan2(dir.x, dir.z);
      bird.group.rotation.x = 0.48;
      if (dist < 2.2 || bird.stateT > 1.65) {
        if (bird.pos.distanceTo(player.pos.clone().add(new THREE.Vector3(0, 1.2, 0))) < 3.1) damagePlayer(bird.damage, bird.pos, 0.65);
        bird.state = 'climb';
        bird.stateT = 0;
        bird.attackCd = bird.type === 'buzzard' ? 3.4 : 2.8;
      }
    } else if (bird.state === 'climb') {
      bird.group.rotation.x = -0.32;
      bird.pos.y += dt * 12;
      bird.pos.x += Math.sin(bird.group.rotation.y) * dt * 14;
      bird.pos.z += Math.cos(bird.group.rotation.y) * dt * 14;
      if (bird.stateT > 1.7) {
        bird.state = 'circle';
        bird.stateT = 0;
        bird.group.rotation.x = 0;
      }
    }
  }
}
function updateRaptors(dt) { updateBirds(dt); }

function updateMimic(dt) {
  if (!mimic) return;
  mimic.flashT = Math.max(0, mimic.flashT - dt);
  mimic.stunT = Math.max(0, mimic.stunT - dt);
  mimic.attackCd = Math.max(0, mimic.attackCd - dt);
  mimic.lungeT = Math.max(0, mimic.lungeT - dt);
  if (mimic.dead) {
    mimic.deathT += dt;
    mimic.pos.y -= dt * 2.2;
    mimic.group.rotation.z = Math.sin(mimic.deathT * 2) * 0.06;
    if (mimic.deathT > 3.2) mimic.group.visible = false;
    return;
  }
  if (mimic.state === 'dormant') return;
  mimic.stateT += dt;
  const ground = groundY(mimic.pos.x, mimic.pos.z);
  if (mimic.state === 'closing') {
    const amount = smoothstep(0, 0.9, mimic.stateT);
    setTrapOasisClosed(amount);
    state.shake = Math.max(state.shake, 0.28 + amount * 0.45);
    if (Math.random() < dt * 30) spawnParticles(mimic.home.clone().add(new THREE.Vector3(rand(-6, 6), 1, rand(-6, 6))), 9, 0xe8c48a, 6, 0.75, -5);
    if (mimic.stateT >= 0.9) {
      mimic.state = 'erupting';
      mimic.stateT = 0;
      mimic.group.visible = true;
      mimic.heading = Math.atan2(player.pos.x - mimic.home.x, player.pos.z - mimic.home.z);
      // Eruption is the set piece: roar, shake, and a sand burst, not just a toast.
      audio.roar();
      state.shake = Math.max(state.shake, 0.55);
      spawnParticles(mimic.home.clone().add(new THREE.Vector3(0, 2, 0)), 160, 0xe8c48a, 11, 1.1, -5, 1.4);
      spawnParticles(mimic.home.clone().add(new THREE.Vector3(0, 3, 0)), 60, 0x5ee7ff, 8, 1, -7, 1.4);
      showToast('<strong>Giant sandworm.</strong> Sail. Dodge. Shoot it straight.', 5);
      showLocation('Giant Sandworm');
      audio.roar();
    }
  } else if (mimic.state === 'erupting') {
    const amount = smoothstep(0, 1.45, mimic.stateT);
    mimic.pos.y = lerp(mimic.home.y - 24, ground + 0.12, amount);
    state.shake = Math.max(state.shake, 0.55);
    if (Math.random() < dt * 42) spawnParticles(mimic.pos.clone().add(new THREE.Vector3(rand(-6, 6), 2, rand(-6, 6))), 12, 0xe8c48a, 8, 0.9, -5);
    if (mimic.stateT >= 1.45) mimic.state = 'chase';
  } else if (mimic.state === 'return') {
    const desired = Math.atan2(mimic.home.x - mimic.pos.x, mimic.home.z - mimic.pos.z);
    mimic.heading = angleLerp(mimic.heading, desired, 1 - Math.pow(0.025, dt));
    mimic.pos.x += Math.sin(mimic.heading) * mimic.speed * 0.82 * dt;
    mimic.pos.z += Math.cos(mimic.heading) * mimic.speed * 0.82 * dt;
    mimic.pos.y = groundY(mimic.pos.x, mimic.pos.z) + 0.12;
    if (Math.hypot(mimic.pos.x - mimic.home.x, mimic.pos.z - mimic.home.z) < 3) {
      mimic.state = 'calm';
      mimic.stateT = 0;
      mimic.hp = Math.min(mimic.maxHp, mimic.hp + 60);
      mimic.group.visible = false;
      resetTrapOasis();
      showToast('<strong>The sandworm sinks back under Mirage Oasis.</strong>', 3);
    }
  } else if (mimic.state === 'calm') {
    mimic.pos.set(mimic.home.x, mimic.home.y - 24, mimic.home.z);
    mimic.group.visible = false;
    mimic.hp = Math.min(mimic.maxHp, mimic.hp + dt * 3);
  } else if (mimic.state === 'chase') {
    const dist = mimic.pos.distanceTo(player.pos);
    const homeDist = Math.hypot(mimic.pos.x - mimic.home.x, mimic.pos.z - mimic.home.z);
    if (dist > mimic.leashRadius || homeDist > 62) {
      mimic.state = 'return';
      mimic.stateT = 0;
      showToast('<strong>You escaped the sandworm zone.</strong> It is returning to Mirage Oasis.', 3.4);
    }
    const target = player.pos.clone().add(new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading)).multiplyScalar(clamp(player.speed * 0.28, 0, 6)));
    const desired = Math.atan2(target.x - mimic.pos.x, target.z - mimic.pos.z);
    mimic.heading = angleLerp(mimic.heading, desired, 1 - Math.pow(0.025, dt));
    let speed = mimic.speed * (mimic.stunT > 0 ? 0.32 : 1);
    if (mimic.lungeT > 0) speed *= 1.72;
    mimic.pos.x += Math.sin(mimic.heading) * speed * dt;
    mimic.pos.z += Math.cos(mimic.heading) * speed * dt;
    mimic.pos.y = groundY(mimic.pos.x, mimic.pos.z) + 0.12 + Math.abs(Math.sin(state.time * 4.6)) * 0.45;
    if (dist > 13 && dist < 24 && mimic.attackCd <= 0 && Math.random() < dt * 0.65) {
      mimic.lungeT = 0.72;
      mimic.attackCd = 2.7;
      audio.roar();
      // Lunge telegraph beyond the toast: shake plus eyes flashing red.
      state.shake = Math.max(state.shake, 0.28);
      mimic.eyes.forEach(({ eye }) => eye.material.emissive.setHex(0xdd1122));
      showToast('<strong>The sandworm lunges.</strong> Dash sideways.', 2.2);
    }
    if (dist < 9.5 && mimic.attackCd <= 0.4) {
      mimic.attackCd = 1.65;
      damagePlayer(mimic.damage, mimic.pos, 2.4);
      spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 1, 0)), 55, 0xe8c48a, 7, 0.8, -5);
    }
    if (Math.random() < dt * 24) {
      const back = mimic.pos.clone().add(new THREE.Vector3(rand(-6, 6), 0.5, rand(-6, 6)));
      spawnParticles(back, 7, 0xe8c48a, 5, 0.7, -4);
    }
  }
  mimic.group.rotation.y = mimic.heading;
  mimic.group.scale.setScalar(mimic.flashT > 0 ? 1.025 : 1);
  // Eyes cool back down once the lunge ends.
  if (mimic.lungeT <= 0) mimic.eyes.forEach(({ eye }) => eye.material.emissive.setHex(0x000000));
  // Ground tremor while the worm is close: the fight should feel huge even
  // when the head is off-screen.
  if (mimic.state === 'chase' && mimic.pos.distanceTo(player.pos) < 16) state.shake = Math.max(state.shake, 0.1);
  const chomp = 0.5 + Math.sin(state.time * (mimic.lungeT > 0 ? 13 : 6.5)) * 0.5;
  mimic.mouth.scale.setScalar(0.92 + chomp * 0.16);
  mimic.tongue.position.z = 7.85 + chomp * 0.55;
  mimic.teeth.forEach((tooth, i) => {
    const a = (i / mimic.teeth.length) * Math.PI * 2;
    const radius = 2.78 + chomp * 0.28;
    tooth.position.x = Math.cos(a) * radius;
    tooth.position.y = 16.35 + Math.sin(a) * radius;
  });
  mimic.segments.forEach((seg, i) => {
    seg.position.x = Math.sin(state.time * 3.4 - i * 0.75) * 0.22;
  });
  mimic.eyes.forEach(({ pupil, side }) => {
    const local = player.pos.clone().sub(mimic.pos);
    pupil.position.x = side * 2.65 + clamp(local.x * 0.012, -0.22, 0.22);
    pupil.position.y = 19.2 + clamp((player.pos.y - mimic.pos.y) * 0.01, -0.16, 0.22);
  });
  updateHud();
}

function updateTornadoes(dt) {
  for (const tornado of tornadoes) {
    tornado.throwCd = Math.max(0, tornado.throwCd - dt);
    tornado.angle += tornado.turn * dt + Math.sin(state.time * 0.23 + tornado.pos.x) * dt * 0.08;
    tornado.pos.x += Math.sin(tornado.angle) * tornado.speed * dt;
    tornado.pos.z += Math.cos(tornado.angle) * tornado.speed * dt;
    const radius = Math.hypot(tornado.pos.x, tornado.pos.z);
    if (radius > WORLD_RADIUS - 8) tornado.angle = Math.atan2(-tornado.pos.x, -tornado.pos.z) + rand(-0.5, 0.5);
    tornado.pos.y = groundY(tornado.pos.x, tornado.pos.z);
    tornado.group.rotation.y += dt * 5.5;
    tornado.rings.forEach((ring, i) => {
      ring.rotation.z += dt * (2.4 + i * 0.35);
      ring.position.x = Math.sin(state.time * 2.2 + i) * 0.22;
      ring.position.z = Math.cos(state.time * 1.9 + i) * 0.22;
    });
    const toCenter = tornado.pos.clone().sub(player.pos).setY(0);
    const dist = toCenter.length();
    if (state.mode === 'playing' && dist < 20 && dist > 0.1) {
      const inward = toCenter.clone().normalize();
      const tangent = new THREE.Vector3(-inward.z, 0, inward.x);
      const pull = (1 - dist / 20) * 15;
      player.pos.addScaledVector(inward, pull * dt * 0.42);
      player.pos.addScaledVector(tangent, pull * dt * 0.72);
      player.heading += dt * (1 - dist / 20) * 1.15;
      player.speed += dt * (1 - dist / 20) * 7;
      if (Math.random() < dt * 20) spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 5, 0xffe2a8, 4, 0.55, 1.5, 1);
      if (dist < 4.6 && tornado.throwCd <= 0) {
        tornado.throwCd = 4;
        player.airborne = true;
        player.airTime = 0;
        player.vy = 13.5;
        player.speed = Math.max(player.speed, 24);
        player.heading += rand(-0.55, 0.55);
        state.score += 60;
        miniMissions.tornadoRides.found++;
        if (!miniMissions.tornadoRides.complete && miniMissions.tornadoRides.found >= miniMissions.tornadoRides.needed) {
          grantRelic('storm-sail', 'Storm Sail', 'Sail speed +8%.', () => { player.sailMul += 0.08; });
          completeMiniMission(miniMissions.tornadoRides, 'Storm Sail gained.', 45);
        } else showToast('<strong>Tornado shortcut.</strong> +60', 2.4);
        audio.roar();
        spawnParticles(player.pos.clone(), 70, 0xffe2a8, 8, 0.9, 1.5, 1.2);
      }
    }
  }
}
function updateCacti(dt) {
  for (const cactus of cacti) {
    cactus.cooldown -= dt;
    if (!cactus.shooter) continue;
    const dist = Math.hypot(player.pos.x - cactus.x, player.pos.z - cactus.z);
    if (state.mode !== 'playing' || dist < 6 || dist > cactus.range || cactus.cooldown > 0) continue;
    cactus.cooldown = rand(3.4, 5.6);
    const from = new THREE.Vector3(cactus.x, cactus.y + 2.25 * cactus.scale, cactus.z);
    spawnParticles(from, 7, 0xd8f3b0, 1.6, 0.35, 0);
    setTimeout(() => {
      const stillInRange = Math.hypot(player.pos.x - cactus.x, player.pos.z - cactus.z) <= cactus.range + 2;
      if (state.mode === 'playing' && stillInRange) fireSpike(from, player.pos.clone());
    }, 320);
  }
}
function updatePickups(dt) {
  for (const pickup of pickups) {
    if (pickup.taken) {
      pickup.respawn -= dt;
      if (pickup.respawn <= 0) { pickup.taken = false; pickup.group.visible = true; }
      continue;
    }
    pickup.marker.rotation.y += dt * 2.4;
    pickup.marker.position.y = 1.75 + Math.sin(state.time * 2.6 + pickup.phase) * 0.16;
    const dist = Math.hypot(player.pos.x - pickup.x, player.pos.z - pickup.z);
    if (dist < 2.9 && player.pos.y < groundY(pickup.x, pickup.z) + 3.2) {
      pickup.taken = true;
      pickup.respawn = 26;
      pickup.group.visible = false;
      if (pickup.type === 'stones') {
        player.stones += 10;
        showToast('<strong>+10 stones</strong>', 2);
      } else {
        player.firePots += 2;
        showToast('<strong>+2 fire pots</strong>', 2);
      }
      spawnParticles(pickup.group.position.clone().add(new THREE.Vector3(0, 1, 0)), 28, 0xffd166, 3.6, 0.6, -3);
      audio.pickup?.();
      audio.tone(740, 0.16, 'sine', 0.12, 320);
      updateHud();
    }
  }
}
function updateEncounters(dt) {
  // Encounters are territorial now: nothing spawns onto the player from far away.
  state.encounterTimer -= dt;
  state.raptorTimer -= dt;
}
function gustDash() {
  if (state.mode !== 'playing' || player.dashCd > 0) return;
  player.dashCd = 2.15 * player.dashCdMul;
  player.dashT = 0.42;
  player.invulnT = Math.max(player.invulnT, 0.48);
  player.speed = Math.max(player.speed + 9 * player.sailMul, 17 * player.sailMul);
  spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 42, 0xffe2a8, 6, 0.65, -2, 0.55);
  audio.noise(0.32, 0.16, 720);
  showToast('<strong>Gust dash</strong>', 1.15);
}
function startGame() {
  audio.init();
  state.mode = 'playing';
  state.startedAt = performance.now();
  // First-person reset: eyes forward, slight downward pitch so the board
  // nose and ropes read in the lower frame.
  fpLookYaw = 0;
  fpPitch = -0.04;
  cameraYaw = player.heading;
  // Pointer lock is the COD-style mouse look, desktop only. Never request
  // it on touch devices: a touch browser that grants it zeroes pointer
  // coordinates, which breaks tap hit-testing on the mobile buttons.
  // It needs a user gesture, so request it here and again on the first
  // canvas click; if the browser refuses it, drag-look is the fallback
  // and the game still plays.
  // requestPointerLock returns a promise in modern browsers: an unhandled
  // rejection (autostart with no gesture) surfaces as a page error, so
  // swallow it explicitly.
  try { renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); } catch { /* fallback drag look */ }
  $('start-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('crosshair').classList.remove('hidden');
  showToast('<strong>Click to lock the mouse.</strong> Hold mouse or Space to fire, move mouse to look. Hold W to sail, A/D steer, S brake.', 5);
  showLocation('Wanderer Camp');
  state.discovered.add('Wanderer Camp');
  updateHud();
}
function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  $('pause-screen').classList.remove('hidden');
  $('crosshair').classList.add('hidden');
}
function resumeGame() {
  if (state.mode !== 'paused') return;
  audio.init();
  state.mode = 'playing';
  $('pause-screen').classList.add('hidden');
  $('crosshair').classList.remove('hidden');
}
function restartGame() {
  sessionStorage.setItem('dune-wanderer-autostart', '1');
  location.reload();
}
function chooseUpgrade(choice) {
  const before = getStats();
  if (choice === 'sail') {
    player.upgrades.sail++;
    player.sailMul += 0.14;
    player.handlingMul += 0.06;
    showToast(`<strong>Broader Sail ${player.upgrades.sail}:</strong> sail ${before.sailSpeed} to ${getStats().sailSpeed}, handling ${before.handling}% to ${getStats().handling}%.`, 4);
  } else if (choice === 'hull') {
    player.upgrades.board++;
    player.maxHp += 30;
    player.handlingMul += 0.08;
    player.waterCapacity += 20;
    healPlayer(55);
    showToast(`<strong>Ironwood Board ${player.upgrades.board}:</strong> health ${before.maxHp} to ${player.maxHp}, water cap ${before.waterCapacity} to ${player.waterCapacity}.`, 4);
  } else {
    player.upgrades.weapon++;
    player.damageMul += 0.3;
    showToast(`<strong>Heavy Counterweight ${player.upgrades.weapon}:</strong> stone damage ${before.weaponDamage} to ${getStats().weaponDamage}.`, 4);
  }
  $('level-screen').classList.add('hidden');
  state.mode = 'playing';
  updateHud();
}

window.addEventListener('keydown', (event) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.repeat) return;
  keys.add(event.code);
  if (event.code === 'Escape') {
    if (state.mode === 'playing') pauseGame();
    else if (state.mode === 'paused') resumeGame();
  }
  if (state.mode === 'levelup') {
    if (event.code === 'Digit1') chooseUpgrade('sail');
    if (event.code === 'Digit2') chooseUpgrade('hull');
    if (event.code === 'Digit3') chooseUpgrade('catapult');
    return;
  }
  if (state.mode !== 'playing') return;
  if (event.code === 'Space') fireCatapult(false);
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') gustDash();
  if (event.code === 'KeyE') interact();
  if (event.code === 'KeyQ') toggleQuestLog();
  if (event.code === 'KeyM') {
    state.muted = !state.muted;
    if (audio.master) audio.master.gain.value = state.muted ? 0 : 0.4;
    showToast(state.muted ? 'Sound muted.' : 'Sound on.', 1.8);
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); heldFire = null; });
window.addEventListener('mousemove', (event) => {
  // First-person mouse look. Pointer lock gives raw movement deltas; without
  // it, dragging while firing looks around. The crosshair stays centred.
  if (document.pointerLockElement === renderer.domElement) {
    fpLookYaw = clamp(fpLookYaw - (event.movementX || 0) * 0.0023, -1.35, 1.35);
    fpPitch = clamp(fpPitch - (event.movementY || 0) * 0.0023, -0.55, 0.5);
  } else if (heldFire !== null) {
    fpLookYaw = clamp(fpLookYaw - (event.movementX || 0) * 0.003, -1.35, 1.35);
    fpPitch = clamp(fpPitch - (event.movementY || 0) * 0.003, -0.55, 0.5);
  }
});
window.addEventListener('mousedown', (event) => {
  if (state.mode !== 'playing') return;
  if (event.target.closest('button')) return;
  if (document.pointerLockElement !== renderer.domElement) {
    try { renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); } catch { /* fallback drag look */ }
  }
  if (event.button === 0) { heldFire = 'stone'; fireCatapult(false); }
  if (event.button === 2) { heldFire = 'pot'; fireCatapult(true); }
});
window.addEventListener('mouseup', (event) => {
  if ((event.button === 0 && heldFire === 'stone') || (event.button === 2 && heldFire === 'pot')) heldFire = null;
});
window.addEventListener('contextmenu', (event) => event.preventDefault());
$('start-button').addEventListener('click', startGame);
$('resume-button').addEventListener('click', resumeGame);
$('restart-button').addEventListener('click', restartGame);
$('complete-restart-button').addEventListener('click', restartGame);
$('respawn-button').addEventListener('click', respawn);
$('continue-button').addEventListener('click', () => {
  $('complete-screen').classList.add('hidden');
  state.mode = 'playing';
  $('crosshair').classList.remove('hidden');
});
document.querySelectorAll('.choice').forEach((button) => {
  button.addEventListener('click', () => chooseUpgrade(button.dataset.choice));
});
function resizeRenderer() {
  const view = viewportSize();
  camera.aspect = view.width / view.height;
  camera.fov = camera.aspect < 1.05 ? 78 : camera.aspect < 1.35 ? 74 : camera.aspect > 2.05 ? 66 : 72;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(view.width, view.height, false);
}
window.addEventListener('resize', resizeRenderer);
window.addEventListener('orientationchange', () => setTimeout(resizeRenderer, 80));
window.visualViewport?.addEventListener('resize', resizeRenderer);

function updateObjectiveMarker() {
  const quest = questInfo();
  if (!quest.target || state.mode === 'start') {
    objectiveMarker.visible = false;
    return;
  }
  objectiveMarker.visible = true;
  const tx = quest.target.x;
  const tz = quest.target.z;
  objectiveMarker.position.set(tx, groundY(tx, tz) + 7.2 + Math.sin(state.time * 2.4) * 0.45, tz);
  objectiveMarker.rotation.y = state.time * 1.8;
}
let minimapTimer = 0;
let playTime = 0;
let campHintShown = false;
let brakeHintShown = false;
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  state.time += dt;
  state.windAngle = -0.72 + Math.sin(state.time * 0.055) * 0.42;
  state.gust = clamp(0.48 + Math.sin(state.time * 0.42) * 0.28 + Math.sin(state.time * 1.37) * 0.16, 0.08, 1);
  for (const fn of animated) fn(state.time, dt);

  if (state.toastTimer > 0) {
    state.toastTimer -= dt;
    if (state.toastTimer <= 0) $('toast').classList.add('hidden');
  }
  if (state.locationTimer > 0) {
    state.locationTimer -= dt;
    if (state.locationTimer <= 0) $('location-label').classList.remove('show');
  }

  if (state.mode === 'start') {
    // Start screen is the only third-person orbit view, so the head is shown.
    for (const m of player.headMeshes || []) m.visible = true;
    const a = state.time * 0.12;
    camera.position.set(player.pos.x + Math.sin(a) * 17, player.pos.y + 7.2, player.pos.z + Math.cos(a) * 17);
    camera.lookAt(player.pos.x, player.pos.y + 2.2, player.pos.z - 8);
    player.sail.rotation.y = Math.sin(state.time * 3.2) * 0.06;
    player.scarf.rotation.x = 0.55 + Math.sin(state.time * 5.4) * 0.16;
    updateTornadoes(dt);
    updateParticles(dt);
  } else if (state.mode === 'playing') {
    playTime += dt;
    // First-minute staged prompts: the start screen alone was not enough.
    if (!campHintShown && playTime > 14 && Math.abs(player.speed) < 3 && Math.hypot(player.pos.x - PLACES.camp.x, player.pos.z - PLACES.camp.z) < 16) {
      campHintShown = true;
      showToast('<strong>Still at camp?</strong> Hold W to catch the wind, then follow the gold marker to Sun Oasis.', 5);
    }
    if (!brakeHintShown && state.questStage === 0 && Math.abs(player.speed) > 12 && Math.hypot(player.pos.x - PLACES.sunOasis.x, player.pos.z - PLACES.sunOasis.z) < 42) {
      brakeHintShown = true;
      showToast('<strong>Water ahead.</strong> Hold S to brake, then press E at the water edge.', 5);
    }
    updatePlayer(dt);
    updateProjectiles(dt);
    updateBurrowers(dt);
    updateRaptors(dt);
    updateMimic(dt);
    updateTornadoes(dt);
    updateCacti(dt);
    updatePickups(dt);
    updateMiniMissions(dt);
    updateEncounters(dt);
    updateParticles(dt);
    updateObjectiveMarker();
    updateCompass();
    minimapTimer -= dt;
    if (minimapTimer <= 0) {
      minimapTimer = 0.12;
      drawMinimap();
      updateEnemyBars();
    }
  } else {
    updateParticles(dt);
    updateObjectiveMarker();
    if (state.mode === 'dead') {
      player.tilt.rotation.z = lerp(player.tilt.rotation.z, 1.25, 1 - Math.pow(0.01, dt));
      camera.position.lerp(player.pos.clone().add(new THREE.Vector3(8, 6, 10)), 1 - Math.pow(0.01, dt));
      camera.lookAt(player.pos.x, player.pos.y + 1.4, player.pos.z);
    }
  }
  sun.position.set(player.pos.x + 72, player.pos.y + 105, player.pos.z + 38);
  sun.target.position.copy(player.pos);
  renderer.render(scene, camera);
}

// Small decor does not need to cast shadows: the shadow pass was drawing
// hundreds of tiny meshes twice. Keep shadows on the big shapes (palms,
// tents, columns, tower, cave shells, oasis rims) and turn them off for
// anything smaller than ~0.9 units. Runs after landmarks are built, before
// the player and enemies exist, so hero/enemy shadows are untouched.
function pruneSmallShadows() {
  scene.traverse((obj) => {
    if (!obj.isMesh || !obj.castShadow || !obj.geometry) return;
    if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
    if (obj.geometry.boundingSphere.radius < 0.9) obj.castShadow = false;
  });
}

function init() {
  buildHeightGrid();
  buildTerrain();
  buildNature();
  buildLandmarks();
  pruneSmallShadows();
  buildParticles();
  createPlayer();
  createAimMarker();
  resizeRenderer();
  makeObjectiveMarker();
  createPickups();
  createMiniMissions();
  createBurrowers();
  createRaptor(PLACES.ruins.x + 6, PLACES.ruins.z - 8);
  createRaptor(PLACES.hollowCave.x + 14, PLACES.hollowCave.z + 12);
  createBuzzards();
  createMimic();
  createTornadoes();
  buildCompass();
  camera.position.set(player.pos.x + 13, player.pos.y + 7, player.pos.z + 15);
  camera.lookAt(player.pos.x, player.pos.y + 2, player.pos.z - 8);
  updateHud();
  drawMinimap();
  const params = new URLSearchParams(location.search);
  if (params.has('autostart') || sessionStorage.getItem('dune-wanderer-autostart') === '1') {
    sessionStorage.removeItem('dune-wanderer-autostart');
    startGame();
    if (params.has('screenshot')) {
      player.pos.set(-3, groundY(-3, 50) + 0.12, 50);
      player.heading = Math.PI + 0.22;
      cameraYaw = player.heading;
      fpLookYaw = 0;
      fpPitch = -0.04;
    }
  }
  const simulate = (seconds = 1) => {
    const steps = Math.max(1, Math.round(seconds * 30));
    for (let i = 0; i < steps; i++) {
      const dt = 1 / 30;
      state.time += dt;
      if (state.mode === 'playing') {
        updatePlayer(dt); updateProjectiles(dt); updateBurrowers(dt); updateBirds(dt); updateMimic(dt);
        updateTornadoes(dt); updateCacti(dt); updatePickups(dt); updateMiniMissions(dt); updateParticles(dt);
      }
    }
    updateHud(); drawMinimap();
  };
  window.__DUNE_WANDERER__ = {
    state, player, mimic, projectiles, burrowers, raptors, buzzards, caves, cacti, miniMissions, tornadoes,
    worldRadius: WORLD_RADIUS, places: PLACES,
    startGame, fireCatapult, triggerMimic, questInfo, interact, simulate, getStats, toggleQuestLog, chooseUpgrade, grantRelic,
    getPerformance: () => ({ pixelRatio: renderer.getPixelRatio(), drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
    getAim: () => ({ point: aimPoint.toArray(), guideVisible: false, markerVisible: !!aimMarker?.visible }),
    shooting: { stoneSpeed: SHOT_SPEED, firePotSpeed: FIRE_POT_SPEED, stoneReload: STONE_RELOAD, firePotReload: FIRE_POT_RELOAD, gravity: 0 },
    oases: OASES.map((oasis) => ({ id: oasis.id, name: oasis.place.name, trap: oasis.trap, x: oasis.place.x, z: oasis.place.z })),
    getCameraYaw: () => cameraYaw,
    getCameraPitch: () => clamp(fpPitch, -0.55, 0.5),
    getView: () => ({ mode: 'first-person', yaw: cameraYaw, pitch: clamp(fpPitch, -0.55, 0.5), eyeHeight: 2.32 }),
    cactusSummary: () => ({ total: cacti.length, shooters: cacti.filter((c) => c.shooter).length, range: 22 }),
  };
  animate();
}
init();
