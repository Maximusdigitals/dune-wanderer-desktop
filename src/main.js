import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import './style.css';
import { initMultiplayer } from './multiplayer.js';
import { initLobby } from './lobby.js';
import { AUDIO_CLIPS } from './audio-data.js';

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
  camp: { name: 'Wanderer Camp', x: 20, z: 72, r: 17, h: 3.2, color: '#ffd166' },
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
    // Keep the racing line clear: no scatter (rocks, cacti, grass) within
    // 5 m of any gate-to-gate leg, or of the starting grid behind gate 0.
    // Hazards can still sit 5-10 m off the line, inside the gate circle.
    for (let i = 0; i < TRACK_GATES.length && !blocked; i++) {
      const aGate = TRACK_GATES[i], bGate = TRACK_GATES[(i + 1) % TRACK_GATES.length];
      if (distanceToSegment(x, z, aGate.x, aGate.z, bGate.x, bGate.z) < 5) blocked = true;
    }
    if (!blocked) {
      const g0 = TRACK_GATES[0], g1 = TRACK_GATES[1];
      const startHeading = Math.atan2(g1.x - g0.x, g1.z - g0.z);
      const backX = -Math.sin(startHeading), backZ = -Math.cos(startHeading);
      if (distanceToSegment(x, z, g0.x, g0.z, g0.x + backX * 16, g0.z + backZ * 16) < 5) blocked = true;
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
    // Keep the gate centre clear: rubble on the racing line would pin the boat.
    if (Math.hypot(x - ruins.x, z - ruins.z) < 3.5) continue;
    const block = box(rand(0.8, 2.4), rand(0.45, 1.15), rand(0.8, 1.9), i % 3 ? materials.stone : materials.darkStone, x, groundY(x, z) + 0.36, z, scene);
    block.rotation.set(rand(-0.24, 0.24), random() * Math.PI, rand(-0.24, 0.24));
    if (i % 3 === 0) addCollider(x, z, 0.9, 'ruin');
  }

  // The tower stands just off the racing line: dead-centre on the gate it
  // would pin the boat, so it sits northwest of the ring, still at the gate.
  const tower = { x: PLACES.watchtower.x - 5.5, z: PLACES.watchtower.z + 3 };
  const towerY = groundY(tower.x, tower.z);
  cylinder(2.5, 3.3, 10.5, materials.darkStone, tower.x, towerY + 5.25, tower.z, scene, 10);
  cylinder(3.5, 3.5, 0.65, materials.wood, tower.x, towerY + 10.8, tower.z, scene, 10);
  cone(4.1, 3.2, materials.redCanvas, tower.x, towerY + 13.1, tower.z, scene, 8);
  box(1.1, 2.1, 0.16, materials.darkWood, tower.x, towerY + 7.8, tower.z + 2.72, scene);
  addCollider(tower.x, tower.z, 3.35, 'watchtower');

  // The skull sits just off the racing line, northwest of the gate centre:
  // dead-centre it would pin the boat on the ideal line through the gate.
  const boneX = PLACES.boneField.x - 4, boneZ = PLACES.boneField.z + 4;
  const skull = sphere(1.65, materials.bone, boneX, groundY(boneX, boneZ) + 1.25, boneZ, scene, 18, 13);
  skull.scale.set(1.25, 0.9, 1.55);
  for (const side of [-1, 1]) {
    sphere(0.34, new THREE.MeshBasicMaterial({ color: 0x2b1d12 }), boneX + side * 0.72, groundY(boneX, boneZ) + 1.45, boneZ + 2.25, scene, 10, 8).castShadow = false;
    const horn = cone(0.28, 2.5, materials.bone, boneX + side * 1.85, groundY(boneX, boneZ) + 2.0, boneZ + 0.4, scene, 8);
    horn.rotation.z = side * -0.95;
  }
  addCollider(boneX, boneZ, 2.2, 'bones');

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

  buildSandCaves();
}

function buildSandCaves() {
  const caveDefs = [
    { id: 'whisper', place: PLACES.whisperCave, color: 0xc9a7ff },
    { id: 'salt', place: PLACES.saltCave, color: 0xffffff },
    { id: 'hollow', place: PLACES.hollowCave, color: 0x8ee8ff },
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
    // No relic: caves are landmarks on the race circuit now, not loot rooms.
    // Their crystals still shimmer through the emissive material.
    // Side colliders leave the mouth open; the player can sail into the shallow entrance.
    const cos = Math.cos(group.rotation.y), sin = Math.sin(group.rotation.y);
    for (const side of [-1, 1]) {
      const lx = side * 3.6, lz = 2.8;
      addCollider(place.x + lx * cos + lz * sin, place.z - lx * sin + lz * cos, 1.25, 'cave rock');
    }
    addCollider(place.x - 4.8 * sin, place.z - 4.8 * cos, 3.4, 'cave back');
  }
}

const state = {
  mode: 'start',
  time: 0,
  discovered: new Set(),
  toastTimer: 0,
  locationTimer: 0,
  shake: 0,
  muted: false,
  startedAt: 0,
  windAngle: -0.65,
  windStrength: 0.65,
  gust: 0,
};
const player = {
  root: null, tilt: null, sail: null, scarf: null, armL: null, armR: null, legL: null, legR: null,
  pos: new THREE.Vector3(0, 0, 61),
  heading: Math.PI,
  speed: 0,
  vy: 0,
  airborne: false,
  airTime: 0,
  steer: 0,
  sailMul: 1,
  handlingMul: 1,
  inGustZone: false,
  dashCd: 0,
  dashT: 0,
  slowT: 0,
  crashCd: 0,
  // Linear runner state: distance along the route, lane across it.
  s: 10, lane: 0, lateral: 0, jumpY: 0, boosting: false,
  boostMeter: 50, stumbleT: 0, invulnT: 0, shards: 0, defeats: 0,
};
// Hostile cactus spikes only; the catapult and its ammo are gone.
const projectiles = [];
const burrowers = [];
const buzzards = [];
const tornadoes = [];
let objectiveMarker = null;

// Genuine recorded sound: CC0 field recordings and Kenney CC0 packs,
// embedded as base64 MP3 in src/audio-data.js (sources credited there
// and in the README). No oscillator beeps, no generated noise. Wind
// and sand-spray are real desert-wind recordings looped under the race,
// mixed by speed; event clips are real gusts, splashes, thuds and
// musical hits. A compressor on the master bus keeps the mix clean.
const audio = {
  ctx: null, master: null, buffers: {}, loaded: [], errors: [],
  loops: {}, lastPlayed: {}, playCounts: {}, splashCd: 0, tornadoCd: 0,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 24; comp.ratio.value = 8;
    comp.attack.value = 0.004; comp.release.value = 0.24;
    comp.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = state.muted ? 0 : 0.9;
    this.master.connect(comp);
    for (const [name, b64] of Object.entries(AUDIO_CLIPS)) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      this.ctx.decodeAudioData(bytes.buffer).then((buffer) => {
        this.buffers[name] = buffer;
        this.loaded.push(name);
        if (name === 'wind' || name === 'sand') this.startLoop(name);
      }).catch(() => { this.errors.push(name); });
    }
  },
  startLoop(name) {
    if (this.loops[name] || !this.buffers[name]) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.loop = true;
    // Trim MP3 encoder padding so the crossfaded loop stays seamless.
    src.loopStart = 0.06;
    src.loopEnd = Math.max(0.5, this.buffers[name].duration - 0.06);
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(this.master);
    src.start();
    this.loops[name] = { src, gain };
  },
  play(name, volume = 1, rate = 1) {
    this.lastPlayed[name] = performance.now();
    this.playCounts[name] = (this.playCounts[name] || 0) + 1;
    if (!this.ctx || state.muted || !this.buffers[name]) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(this.master);
    src.start();
    return true;
  },
  // Speed-linked mix, called every frame: desert wind under everything,
  // sand spray rising with board speed and steering load, tornado roar
  // swelling as one gets close, oasis splash when skimming the water.
  update(dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const speedFrac = clamp(Math.abs(player.speed) / 26, 0, 1);
    const playing = state.mode === 'playing' || state.mode === 'finished';
    if (this.loops.wind) {
      const target = playing ? 0.1 + speedFrac * 0.34 + state.gust * 0.08 : 0.05;
      this.loops.wind.gain.gain.setTargetAtTime(target, t, 0.35);
      this.loops.wind.src.playbackRate.setTargetAtTime(0.92 + speedFrac * 0.22, t, 0.5);
    }
    if (this.loops.sand) {
      const steerLoad = Math.abs(player.steer) * speedFrac * 0.16;
      const target = playing && !player.airborne ? speedFrac * speedFrac * 0.4 + steerLoad : 0;
      this.loops.sand.gain.gain.setTargetAtTime(target, t, 0.18);
    }
    this.splashCd = Math.max(0, this.splashCd - dt);
    this.tornadoCd = Math.max(0, this.tornadoCd - dt);
    if (state.mode !== 'playing' || race.phase !== 'racing') return;
    if (this.splashCd <= 0 && Math.abs(player.speed) > 7 && !player.airborne) {
      for (const oasis of OASES) {
        if (oasis.trap) continue;
        if (Math.hypot(player.pos.x - oasis.place.x, player.pos.z - oasis.place.z) < oasis.place.r * 0.72) {
          this.play('splash', 0.5);
          this.splashCd = 2.8;
          break;
        }
      }
    }
    if (this.tornadoCd <= 0) {
      let nearest = Infinity;
      for (const tornado of tornadoes) nearest = Math.min(nearest, Math.hypot(player.pos.x - tornado.pos.x, player.pos.z - tornado.pos.z));
      if (nearest < 26) {
        this.play('tornado', clamp(1.15 - nearest / 26, 0.25, 1));
        this.tornadoCd = 5.2;
      }
    }
  },
  hurt() { this.play(Math.random() < 0.5 ? 'thud' : 'thud2', 0.9, 0.94 + Math.random() * 0.12); },
  roar() { this.play('growl', 0.85, 0.92 + Math.random() * 0.16); },
  gate() { this.play('gate', 0.8); },
  beep() { this.play('beep', 0.75, 0.82); },
  go() { this.play('go', 0.95); },
  finish() { this.play('finish', 1); },
  boost(volume = 0.9) { this.play('boost', volume); },
  land(impact = 8) { this.play('land', clamp(0.35 + impact / 22, 0.35, 1), 0.92 + Math.random() * 0.14); },
  scratch() { this.play('scratch', 0.5); },
  jump() { this.play('boost', 0.42, 1.55); },
  collect(n = 0) { this.play('gate', 0.5, 1.25 + Math.min(n, 8) * 0.07); },
  defeat() { this.play('thud', 0.95, 1.35); this.play('gate', 0.55, 1.5); },
  stumble() { this.play('scratch', 0.75, 0.8); this.play('thud2', 0.7, 0.9); },
  stats() {
    return {
      loaded: [...this.loaded].sort(),
      errors: [...this.errors],
      loops: Object.keys(this.loops),
      windGain: this.loops.wind ? this.loops.wind.gain.gain.value : null,
      sandGain: this.loops.sand ? this.loops.sand.gain.gain.value : null,
      masterGain: this.master ? this.master.gain.value : null,
      muted: state.muted,
      lastPlayed: { ...this.lastPlayed },
      playCounts: { ...this.playCounts },
    };
  },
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
  // Third-person chase camera rides behind the sail, so the head meshes
  // stay visible in play and on the start screen.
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
  // Sand maws are racing hazards now: they slow the board on contact,
  // they cannot be killed and give no XP.
  const enemy = {
    type: 'burrower', name: 'Sand Maw', group, segments, mound,
    home: new THREE.Vector3(x, y, z), pos: group.position,
    speed: rand(6.8, 8.0), aggroRadius: 17, leashRadius: 34,
    state: 'dormant', stateT: rand(1, 5), attackCd: 0,
    heading: rand(0, Math.PI * 2), leapT: 0, vy: 0,
  };
  burrowers.push(enemy);
  return enemy;
}
function createBurrowers() {
  const spots = [[34, 18], [-44, -38], [22, -58], [66, 18], [-72, -48], [52, -68], [112, 42], [-128, -34], [86, -132], [-38, 132]];
  spots.forEach(([x, z]) => createBurrower(x, z));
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
  // Buzzards circle overhead and buffet the board on a dive: a slowdown,
  // never damage. No health bar, no death.
  const buzzard = {
    type: 'buzzard', name: 'Buzzard', group, wings,
    home: new THREE.Vector3(homeX, groundY(homeX, homeZ) + 16, homeZ),
    pos: group.position,
    state: 'roost', stateT: 0, angle: rand(0, Math.PI * 2), center: new THREE.Vector3(homeX, groundY(homeX, homeZ), homeZ),
    aggroRadius: 27, leashRadius: 48,
    attackCd: 0,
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
let cameraYaw = Math.PI;
// Third-person chase camera: smoothed heading and position behind and
// above the character and sail, zoomed out so the full board, the sail
// and the track ahead stay in view. The camera follows the boat on
// its own; there is no separate look control.
let chaseHeading = Math.PI;
const chasePos = new THREE.Vector3(0, 12, 78);
let chaseSnapped = false;
// Steering sensitivity for A/D steering. 0.75 is the gentle default;
// the start and pause sliders set 0.40 to 1.80 and the choice persists.
const SENSITIVITY_KEY = 'dune-wanderer-steering-sensitivity';
let steerSensitivity = 0.75;
try {
  const saved = parseFloat(localStorage.getItem(SENSITIVITY_KEY));
  if (Number.isFinite(saved)) steerSensitivity = clamp(saved, 0.4, 1.8);
} catch { /* storage unavailable: keep the gentle default */ }
function setSteerSensitivity(value, persist = true) {
  steerSensitivity = clamp(Number(value) || 0.75, 0.4, 1.8);
  const pct = Math.round(steerSensitivity * 100);
  for (const [sliderId, valueId] of [['sensitivity-slider', 'sensitivity-value'], ['pause-sensitivity-slider', 'pause-sensitivity-value']]) {
    const slider = $(sliderId);
    const label = $(valueId);
    if (slider) slider.value = String(pct);
    if (label) label.textContent = `${pct}%`;
  }
  if (persist) {
    try { localStorage.setItem(SENSITIVITY_KEY, String(steerSensitivity)); } catch { /* ignore */ }
  }
  return steerSensitivity;
}
function wireSensitivity() {
  for (const sliderId of ['sensitivity-slider', 'pause-sensitivity-slider']) {
    const slider = $(sliderId);
    if (slider) slider.addEventListener('input', () => setSteerSensitivity(parseFloat(slider.value) / 100));
  }
  setSteerSensitivity(steerSensitivity, false);
}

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
function segmentPointDistance(a, b, point) {
  const ab = b.clone().sub(a);
  const lenSq = ab.lengthSq();
  const t = lenSq ? clamp(point.clone().sub(a).dot(ab) / lenSq, 0, 1) : 0;
  return a.clone().addScaledVector(ab, t).distanceTo(point);
}
function fireSpike(from, targetPos) {
  const start = from.clone();
  const vel = targetPos.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(start).normalize().multiplyScalar(21);
  vel.y += 2.2;
  const spike = cone(0.11, 0.82, new THREE.MeshStandardMaterial({ color: 0xd8f3b0, roughness: 0.55 }), start.x, start.y, start.z, scene, 7);
  spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vel.clone().normalize());
  projectiles.push({ mesh: spike, pos: spike.position, vel, hostile: true, damage: 6, life: 2.4, radius: 0.75 });
  audio.scratch();
}
// Spikes only: the catapult is gone, so the only projectiles are hostile
// cactus spikes. A spike that reaches the board slows it, never damages it.
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    const prev = p.pos.clone();
    p.vel.y -= 7 * dt;
    p.pos.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 7;
    p.mesh.rotation.z += dt * 5;
    let remove = p.life <= 0;
    if (!remove && segmentPointDistance(prev, p.pos, player.pos.clone().add(new THREE.Vector3(0, 1.25, 0))) < 1.25) {
      slowPlayer(0.7, p.pos, 0.35);
      remove = true;
    }
    if (!remove) {
      const steps = Math.max(1, Math.ceil(prev.distanceTo(p.pos) / 1.4));
      for (let step = 1; step <= steps; step++) {
        const sample = prev.clone().lerp(p.pos, step / steps);
        if (sample.y <= groundY(sample.x, sample.z) + 0.18) {
          p.pos.copy(sample);
          spawnParticles(sample.clone(), 12, 0xd8f3b0, 3, 0.5, -5);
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

const hudCache = {};
function setHudText(id, value) {
  if (hudCache[id] !== value) { hudCache[id] = value; $(id).textContent = value; }
}
function setHudWidth(id, value) {
  if (hudCache[id] !== value) { hudCache[id] = value; $(id).style.width = value; }
}
function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

function updateHud() {
  const pct = routeLength ? clamp(player.s / routeLength, 0, 1) : 0;
  setHudText('race-lap', `Progress ${Math.round(pct * 100)}%`);
  setHudText('race-time', formatTime(race.raceTime));
  setHudText('race-best', `${player.shards} shards · ${player.defeats} defeated`);
  setHudText('race-position', `${ordinal(race.position)} / ${racers.length + 1}`);
  const remain = Math.max(0, Math.round(routeLength - 12 - player.s));
  setHudText('race-next-gate', remain > 0 ? `Finish · ${remain} m` : 'Finish!');
  setHudText('race-gate-count', `${currentTrack.name} · straight run, no laps`);
  const meter = $('boost-meter-fill');
  if (meter) meter.style.width = `${Math.round(player.boostMeter)}%`;
  const rows = [{ name: 'You', progress: playerProgress(), isPlayer: true, finished: race.finished }];
  for (const r of racers) rows.push({ name: r.name, progress: racerProgress(r), isPlayer: false, finished: r.finished });
  rows.sort((a, b) => b.progress - a.progress);
  const sig = rows.map((row) => `${row.name}:${row.progress.toFixed(0)}:${row.finished ? 1 : 0}`).join('|');
  if (sig !== race.standingsSig) {
    race.standingsSig = sig;
    $('standings').innerHTML = rows.map((row, i) => `<div class="standing-row${row.isPlayer ? ' you' : ''}"><span>${i + 1}. ${row.name}</span><span>${row.finished ? 'FINISHED' : `${Math.round(clamp(row.progress / Math.max(1, routeLength), 0, 1) * 100)}%`}</span></div>`).join('');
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
  const gate = TRACK_GATES[TRACK_GATES.length - 1];
  for (const mark of compassMarks) {
    let bearing = mark.bearing;
    if (mark.objective) {
      bearing = Math.atan2(gate.x - player.pos.x, -(gate.z - player.pos.z)) * 180 / Math.PI;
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
  // The linear route, start to finish, so it reads at a glance.
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  routeSamples.forEach((sample, i) => {
    const [x, y] = toMap(sample.x, sample.z);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  TRACK_GATES.forEach((gate, i) => {
    const [x, y] = toMap(gate.x, gate.z);
    const isFinish = i === TRACK_GATES.length - 1;
    ctx.fillStyle = i === 0 ? '#ffffff' : isFinish ? '#ffd166' : '#8ee8ff';
    ctx.beginPath(); ctx.arc(x, y, isFinish ? 6 + Math.sin(state.time * 5) * 2 : 3.5, 0, Math.PI * 2); ctx.fill();
  });
  for (const place of Object.values(PLACES)) {
    const [x, y] = toMap(place.x, place.z);
    ctx.fillStyle = place.color;
    ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  for (const tornado of tornadoes) {
    const [x, y] = toMap(tornado.pos.x, tornado.pos.z);
    ctx.strokeStyle = '#fff3cf'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 5, state.time * 4, state.time * 4 + 4.4); ctx.stroke();
  }
  for (const r of racers) {
    const [x, y] = toMap(r.pos.x, r.pos.z);
    ctx.fillStyle = r.colorCss;
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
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
let sprayAccumulator = 0;

const LANES = [-3.6, 0, 3.6];
function laneChange(dir) {
  if (state.mode !== 'playing' || race.phase !== 'racing') return false;
  const next = clamp(player.lane + dir, -1, 1);
  if (next === player.lane) return false;
  player.lane = next;
  spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 10, 0xffe2a8, 3, 0.45, -4);
  return true;
}
function playerJump() {
  if (state.mode !== 'playing' || race.phase !== 'racing' || player.airborne) return false;
  player.airborne = true;
  player.airTime = 0;
  player.vy = 10.8;
  audio.jump();
  spawnParticles(player.pos.clone(), 16, 0xffe2a8, 3.5, 0.5, -3);
  return true;
}
function playerSlam() {
  if (state.mode !== 'playing' || race.phase !== 'racing' || !player.airborne) return false;
  player.vy = Math.min(player.vy, -17);
  return true;
}
function updatePlayer(dt) {
  player.dashCd = Math.max(0, player.dashCd - dt);
  player.dashT = Math.max(0, player.dashT - dt);
  player.slowT = Math.max(0, player.slowT - dt);
  player.crashCd = Math.max(0, player.crashCd - dt);
  player.stumbleT = Math.max(0, player.stumbleT - dt);
  player.invulnT = Math.max(0, player.invulnT - dt);

  let boostHeld = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyW') || keys.has('ArrowUp');
  const racing = race.phase === 'racing';
  player.boosting = racing && boostHeld && player.boostMeter > 0.5;
  if (player.boosting) {
    player.boostMeter = Math.max(0, player.boostMeter - dt * 24);
    if (Math.random() < dt * 22) {
      const f = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
      spawnParticles(player.pos.clone().addScaledVector(f, -2).add(new THREE.Vector3(0, 0.8, 0)), 3, 0x8ee8ff, 5, 0.5, -1);
    }
  } else {
    player.boostMeter = Math.min(100, player.boostMeter + dt * 2.2);
  }

  // Auto-forward: speed builds on its own and rises gently through the
  // level. Boost raises the target hard; a stumble drops it briefly.
  const cruise = currentTrack.baseSpeed + clamp(player.s / Math.max(1, routeLength), 0, 1) * 5;
  let target = 0;
  if (racing) {
    target = cruise + (player.boosting ? 11 : 0) + (player.inGustZone ? 5 : 0);
    if (player.stumbleT > 0) target = Math.min(target, cruise * 0.42);
  }
  const response = player.boosting ? 2.6 : target > player.speed ? 1.15 : 3.2;
  player.speed += clamp((target - player.speed) * response, -26, 15) * dt;
  if (!racing) player.speed = Math.max(0, player.speed - dt * 20);
  player.s = clamp(player.s + player.speed * dt, 0, routeLength);

  // Lane movement: fast, smooth, readable tilt. No holding to steer.
  const targetLateral = LANES[player.lane + 1];
  const prevLateral = player.lateral;
  player.lateral = lerp(player.lateral, targetLateral, 1 - Math.pow(0.0000001, dt * (0.55 + steerSensitivity * 0.6)));
  const lateralVel = dt > 0 ? (player.lateral - prevLateral) / dt : 0;
  player.steer = clamp(-lateralVel / 9, -1.2, 1.2);

  // Jump and ramp airtime.
  if (player.airborne) {
    player.airTime += dt;
    player.vy -= 26 * dt;
    player.jumpY += player.vy * dt;
    if (player.jumpY <= 0) {
      const impact = -player.vy;
      player.jumpY = 0;
      player.airborne = false;
      player.vy = 0;
      spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), clamp(impact * 2.4, 14, 46), 0xe8c48a, clamp(impact * 0.45, 3, 7), 0.7, -5, 0.55);
      state.shake = Math.max(state.shake, clamp(impact * 0.014, 0.05, 0.26));
      audio.land(impact);
      player.airTime = 0;
    }
  }

  const sample = sampleRoute(player.s);
  const ground = groundY(sample.x + sample.px * player.lateral, sample.z + sample.pz * player.lateral) + 0.12;
  player.pos.set(sample.x + sample.px * player.lateral, ground + player.jumpY, sample.z + sample.pz * player.lateral);
  player.heading = sample.heading + clamp(lateralVel * 0.028, -0.42, 0.42);

  if (!player.airborne && player.speed > 4) {
    sprayAccumulator += dt * player.speed * 1.2;
    while (sprayAccumulator > 1) {
      sprayAccumulator -= 1;
      const back = player.pos.clone().add(new THREE.Vector3(-Math.sin(player.heading) * 2.05, 0.16, -Math.cos(player.heading) * 2.05));
      spawnParticles(back, 2, 0xf0c47c, 2 + player.speed * 0.07, 0.55, -4.5, 0.42);
    }
  }

  player.root.position.copy(player.pos);
  player.root.rotation.y = player.heading;
  const ahead = sampleRoute(Math.min(routeLength, player.s + 6));
  const slopePitch = clamp(Math.atan2(groundY(ahead.x, ahead.z) - ground, 6) * 0.6, -0.35, 0.35);
  player.tilt.rotation.z = lerp(player.tilt.rotation.z, clamp(lateralVel * 0.055, -0.55, 0.55), 1 - Math.pow(0.0005, dt));
  player.tilt.rotation.x = lerp(player.tilt.rotation.x, player.airborne ? clamp(-player.vy * 0.016, -0.3, 0.3) : slopePitch, 1 - Math.pow(0.001, dt));
  player.sail.rotation.y = Math.sin(state.time * (3.2 + state.gust * 3)) * (0.045 + state.gust * 0.05);
  player.sail.scale.x = 1 + Math.sin(state.time * 5.1) * 0.025;
  player.scarf.rotation.x = 0.55 + Math.sin(state.time * 6.2) * 0.16 + clamp(player.speed * 0.012, 0, 0.3);
  player.scarf.rotation.y = Math.sin(state.time * 4.4) * 0.22;
  player.armL.rotation.x = -0.55 + Math.sin(state.time * 2.2) * 0.08 - player.steer * 0.35;
  player.armR.rotation.x = -0.78 + Math.cos(state.time * 2.1) * 0.07 + player.steer * 0.35;
  player.armL.rotation.z = 0.38 - player.steer * 0.3;
  player.armR.rotation.z = -0.28 + player.steer * 0.3;
  player.legL.rotation.x = -0.28 + player.steer * 0.16;
  player.legR.rotation.x = 0.34 - player.steer * 0.16;

  // Third-person chase camera behind character and sail, zoomed out,
  // looking ahead down the straight so obstacles read early.
  player.sail.visible = true;
  for (const m of player.headMeshes || []) m.visible = true;
  if (!chaseSnapped) { chaseHeading = sample.heading; chaseSnapped = true; }
  chaseHeading = angleLerp(chaseHeading, sample.heading, 1 - Math.pow(0.02, dt));
  cameraYaw = chaseHeading;
  const chaseForward = new THREE.Vector3(Math.sin(chaseHeading), 0, Math.cos(chaseHeading));
  const portrait = camera.aspect < 1;
  const chaseDist = portrait ? 16.5 : 14.5;
  const chaseHeight = portrait ? 7.6 : 6.8;
  const desiredCam = player.pos.clone().addScaledVector(chaseForward, -chaseDist);
  desiredCam.y = player.pos.y - player.jumpY + chaseHeight;
  desiredCam.y = Math.max(desiredCam.y, groundY(desiredCam.x, desiredCam.z) + 2.4);
  if (chasePos.distanceTo(desiredCam) > 34) chasePos.copy(desiredCam);
  else chasePos.lerp(desiredCam, 1 - Math.pow(0.0015, dt));
  camera.position.copy(chasePos);
  if (state.shake > 0) {
    camera.position.x += rand(-state.shake, state.shake) * 0.12;
    camera.position.y += rand(-state.shake, state.shake) * 0.09;
    state.shake = Math.max(0, state.shake - dt * 1.8);
  }
  const lookSample = sampleRoute(Math.min(routeLength, player.s + 16));
  camera.lookAt(lookSample.x + lookSample.px * player.lateral * 0.55, player.pos.y - player.jumpY + 1.9, lookSample.z + lookSample.pz * player.lateral * 0.55);

  $('speed-value').textContent = Math.round(Math.abs(player.speed) * 3.6);
  const windNames = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const windDeg = (Math.atan2(Math.sin(state.windAngle), -Math.cos(state.windAngle)) * 180 / Math.PI + 360) % 360;
  $('wind-label').textContent = `Wind ${windNames[Math.round(windDeg / 45) % 8]} · ${state.gust > 0.62 ? 'gusting' : state.gust > 0.32 ? 'steady' : 'soft'}`;
  $('air-label').textContent = player.airborne ? `Airborne ${player.airTime.toFixed(1)}s` : player.boosting ? 'Boosting!' : player.boostMeter > 25 ? 'Boost ready: hold to boost' : 'Collect shards to boost';

  for (const place of Object.values(PLACES)) {
    if (!state.discovered.has(place.name) && Math.hypot(player.pos.x - place.x, player.pos.z - place.z) < place.r + 5) {
      state.discovered.add(place.name);
      showLocation(place.name);
    }
  }
}

function updateBurrowers(dt) {
  for (const enemy of burrowers) {
    enemy.attackCd = Math.max(0, enemy.attackCd - dt);
    const dist = enemy.pos.distanceTo(player.pos);
    const homeDist = Math.hypot(enemy.pos.x - enemy.home.x, enemy.pos.z - enemy.home.z);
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
          enemy.pos.copy(enemy.home); enemy.pos.y -= 2.6;
          enemy.mound.visible = true;
        }
      }
      continue;
    }
    const target = player.pos.clone().add(new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading)).multiplyScalar(clamp(player.speed * 0.28, 0, 6)));
    const desiredHeading = Math.atan2(target.x - enemy.pos.x, target.z - enemy.pos.z);
    enemy.heading = angleLerp(enemy.heading, desiredHeading, 1 - Math.pow(0.01, dt));
    const speed = enemy.speed;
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
        if (dist < 3.4) spawnParticles(enemy.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 18, 0xe8c48a, 4, 0.6, -5);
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
      }
    }
    enemy.group.rotation.y = enemy.heading;
    enemy.segments.forEach((seg, i) => { seg.position.y = 0.75 + Math.sin(state.time * 8 - i * 0.85 + enemy.home.x) * 0.13; });
  }
}

function updateBirds(dt) {
  for (const bird of buzzards) {
    bird.attackCd = Math.max(0, bird.attackCd - dt);
    bird.stateT += dt;
    const playerHomeDist = Math.hypot(player.pos.x - bird.home.x, player.pos.z - bird.home.z);
    const playerDist = bird.pos.distanceTo(player.pos);
    const flap = Math.sin(state.time * (bird.state === 'dive' ? 3 : 5.2) + bird.home.x) * (bird.state === 'dive' ? 0.1 : 0.34);
    bird.wings.forEach(({ wing, side }) => { wing.rotation.z = side * flap; });
    bird.group.rotation.z = 0;

    if (bird.state === 'roost') {
      bird.angle += dt * 0.42;
      const radius = 15;
      const target = new THREE.Vector3(bird.home.x + Math.cos(bird.angle) * radius, bird.home.y + Math.sin(state.time * 0.9 + bird.home.z) * 1.4, bird.home.z + Math.sin(bird.angle) * radius);
      bird.pos.lerp(target, 1 - Math.pow(0.01, dt));
      bird.group.rotation.y = Math.atan2(-Math.sin(bird.angle), Math.cos(bird.angle)) + Math.PI / 2;
      bird.group.rotation.x = 0;
      if (state.mode === 'playing' && race.phase === 'racing' && playerHomeDist < bird.aggroRadius && playerDist < bird.aggroRadius + 16) {
        bird.state = 'circle';
        bird.stateT = 0;
        showToast('<strong>Buzzards circle overhead.</strong> Leave their zone to calm them.', 3);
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
      bird.angle += dt * 0.58;
      const radius = 20;
      const target = new THREE.Vector3(bird.center.x + Math.cos(bird.angle) * radius, player.pos.y + 15, bird.center.z + Math.sin(bird.angle) * radius);
      bird.pos.lerp(target, 1 - Math.pow(0.001, dt));
      bird.group.rotation.y = Math.atan2(-Math.sin(bird.angle), Math.cos(bird.angle)) + Math.PI / 2;
      bird.group.rotation.x = 0;
      if (bird.stateT > 2.8 && bird.attackCd <= 0) {
        bird.state = 'dive';
        bird.stateT = 0;
        bird.diveTarget = player.pos.clone().add(new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading)).multiplyScalar(player.speed * 0.45));
        audio.roar();
      }
    } else if (bird.state === 'dive') {
      const target = bird.diveTarget.clone().add(new THREE.Vector3(0, 1.25, 0));
      const dir = target.clone().sub(bird.pos);
      const dist = dir.length();
      bird.pos.addScaledVector(dir.normalize(), dt * 26);
      bird.group.rotation.y = Math.atan2(dir.x, dir.z);
      bird.group.rotation.x = 0.48;
      if (dist < 2.2 || bird.stateT > 1.65) {
        
        bird.state = 'climb';
        bird.stateT = 0;
        bird.attackCd = 3.4;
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
// Boost: the old gust dash, now the race boost. Shift on desktop.
// 2.15 s recharge, short burst of speed.

function stumblePlayer(label) {
  if (state.mode !== 'playing' || race.phase !== 'racing' || player.invulnT > 0) return false;
  player.invulnT = 1.0;
  player.stumbleT = 0.95;
  player.speed *= 0.45;
  state.shake = Math.max(state.shake, 0.32);
  $('damage-flash').style.opacity = '1';
  setTimeout(() => { $('damage-flash').style.opacity = '0'; }, 120);
  spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), 22, 0xff8c5d, 4.2, 0.6, -4);
  audio.stumble();
  if (label) showToast(label, 1.9);
  return true;
}
// Instant boost burst, used by boost pads and debug hooks. Held boost
// is the main control and drains the boost meter.
function gustDash() {
  if (state.mode !== 'playing' || race.phase !== 'racing') return;
  player.boostMeter = Math.min(100, player.boostMeter + 35);
  player.speed = Math.min(player.speed + 7, 38);
  player.dashT = 0.5;
  spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 36, 0x8ee8ff, 6, 0.6, -2, 0.55);
  audio.boost(0.85);
}

function startGame(options = {}) {
  audio.init();
  resetRace();
  race.phase = 'countdown';
  // Online start: the host picks a start time and every client counts
  // down to it, so all racers launch together. Solo: 3.2 s from now.
  race.countdownT = options.startAt ? Math.max(0.6, (options.startAt - Date.now()) / 1000) : 3.2;
  race.lastBeep = null;
  state.mode = 'playing';
  state.startedAt = performance.now();
  // Third-person reset: chase camera snapped behind the sail.
  chaseHeading = player.heading;
  chaseSnapped = false;
  $('start-screen').classList.add('hidden');
  $('single-screen').classList.add('hidden');
  $('multi-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('finish-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('countdown').classList.remove('hidden');
  showToast('<strong>You run on your own.</strong> A/D change lane, Space jump, hold Shift or W to boost.', 5);
  showLocation(currentTrack.name);
  state.discovered.add('Wanderer Camp');
  updateHud();
}
function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  $('pause-screen').classList.remove('hidden');
}
function resumeGame() {
  if (state.mode !== 'paused') return;
  audio.init();
  state.mode = 'playing';
  $('pause-screen').classList.add('hidden');
}
function restartGame() {
  // In an online room a reload would kill the room: the host just starts
  // the next race for everyone, guests wait for the host. Solo: restart
  // the same level straight away, no reload, progress untouched.
  if (multiplayer?.connected) {
    if (multiplayer.isHost) multiplayer.startRace(currentTrack.id);
    else showToast('Waiting for the host to start the next race.', 3);
    return;
  }
  startGame();
}
// Minimal home navigation: home, Single Player zone, Multiplayer zone.
// Levels and the lobby only exist inside their zones.
let currentZone = 'home';
function showZone(zone) {
  currentZone = zone;
  state.mode = 'start';
  race.phase = 'lobby';
  $('hud').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('finish-screen').classList.add('hidden');
  $('countdown').classList.add('hidden');
  $('start-screen').classList.toggle('hidden', zone !== 'home');
  $('single-screen').classList.toggle('hidden', zone !== 'single');
  $('multi-screen').classList.toggle('hidden', zone !== 'multi');
  if (zone === 'single') renderLevels();
  if (zone === 'home') renderHomeProgress();
  resetRace();
  chaseHeading = player.heading;
  chaseSnapped = false;
}
function renderHomeProgress() {
  const el = $('home-progress');
  if (!el) return;
  el.textContent = unlockedLevel === 0
    ? 'New here? Single Player starts with the tutorial.'
    : unlockedLevel >= LEVELS.length - 1
      ? 'All levels unlocked. The Storm Final awaits.'
      : `Progress saved: ${LEVELS[unlockedLevel].name} unlocked.`;
  const single = $('open-single');
  if (single) single.textContent = unlockedLevel === 0 ? 'Single Player · Start tutorial' : 'Single Player';
}
function renderLevels() {
  const list = $('level-list');
  if (!list) return;
  list.innerHTML = LEVELS.map((lvl, i) => {
    const unlocked = isLevelUnlocked(i);
    const stateText = !unlocked
      ? `Locked · pass ${LEVELS[i - 1].name} first`
      : i === 0 && unlockedLevel === 0
        ? 'Start here'
        : i < unlockedLevel ? 'Passed · replay' : 'Unlocked';
    const label = lvl.level === 0 ? lvl.name : `Level ${lvl.level}: ${lvl.name}`;
    return `<button class="level-card${lvl.id === currentTrack.id ? ' selected' : ''}${unlocked ? '' : ' locked'}${i === 0 && unlockedLevel === 0 ? ' tutorial-next' : ''}" type="button" data-level="${lvl.id}" data-locked="${unlocked ? '0' : '1'}" aria-pressed="${lvl.id === currentTrack.id ? 'true' : 'false'}" ${unlocked ? '' : 'aria-disabled="true"'}>
      <span class="level-state">${stateText}</span>
      <strong>${label}</strong>
      <span>${lvl.terrain} · ${lvl.difficulty} · straight run, no laps</span>
      <span>${lvl.blurb}</span>
    </button>`;
  }).join('');
  list.querySelectorAll('[data-level]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = LEVELS.findIndex((l) => l.id === btn.dataset.level);
      if (!isLevelUnlocked(index)) {
        showToast(`<strong>Locked.</strong> Pass ${LEVELS[index - 1].name} first: finish that race to unlock this level.`, 3.5);
        return;
      }
      selectTrack(btn.dataset.level);
      startGame();
    });
  });
}
function renderMpTrackSelect() {
  const select = $('mp-track-select');
  if (!select) return;
  select.innerHTML = LEVELS.map((lvl) => `<option value="${lvl.id}">${lvl.level === 0 ? lvl.name : `Level ${lvl.level}: ${lvl.name}`} · ${lvl.terrain}</option>`).join('');
  select.value = currentTrack.id;
}
window.addEventListener('keydown', (event) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.repeat) return;
  keys.add(event.code);
  if (event.code === 'Escape') {
    if (state.mode === 'playing') pauseGame();
    else if (state.mode === 'paused') resumeGame();
  }
  if (event.code === 'KeyR' && (state.mode === 'finished' || state.mode === 'paused')) restartGame();
  if (state.mode !== 'playing') return;
  if (event.code === 'KeyA' || event.code === 'ArrowLeft') laneChange(-1);
  if (event.code === 'KeyD' || event.code === 'ArrowRight') laneChange(1);
  if (event.code === 'Space') playerJump();
  if (event.code === 'KeyS' || event.code === 'ArrowDown') playerSlam();
  if (event.code === 'KeyM') {
    state.muted = !state.muted;
    if (audio.master) audio.master.gain.value = state.muted ? 0 : 0.9;
    showToast(state.muted ? 'Sound muted.' : 'Sound on.', 1.8);
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); });
window.addEventListener('contextmenu', (event) => event.preventDefault());
$('open-single').addEventListener('click', () => showZone('single'));
$('open-multi').addEventListener('click', () => showZone('multi'));
document.querySelectorAll('[data-back-home]').forEach((btn) => btn.addEventListener('click', () => showZone('home')));
$('pause-home-button').addEventListener('click', () => showZone('home'));
$('finish-home-button').addEventListener('click', () => showZone('home'));
$('finish-levels-button').addEventListener('click', () => showZone(multiplayer?.connected ? 'multi' : 'single'));
$('finish-next-button').addEventListener('click', () => {
  const next = LEVELS[levelIndex(currentTrack) + 1];
  if (!next || multiplayer?.connected) return;
  selectTrack(next.id);
  startGame();
});
$('resume-button').addEventListener('click', resumeGame);
$('restart-button').addEventListener('click', restartGame);
$('finish-restart-button').addEventListener('click', restartGame);
function resizeRenderer() {
  const view = viewportSize();
  camera.aspect = view.width / view.height;
  camera.fov = camera.aspect < 1.05 ? 70 : camera.aspect < 1.35 ? 66 : camera.aspect > 2.05 ? 58 : 62;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(view.width, view.height, false);
}
window.addEventListener('resize', resizeRenderer);
window.addEventListener('orientationchange', () => setTimeout(resizeRenderer, 80));
window.visualViewport?.addEventListener('resize', resizeRenderer);

function updateObjectiveMarker() {
  const gate = TRACK_GATES[TRACK_GATES.length - 1];
  if (state.mode === 'start' || race.phase === 'finished') {
    objectiveMarker.visible = false;
    return;
  }
  objectiveMarker.visible = true;
  objectiveMarker.position.set(gate.x, groundY(gate.x, gate.z) + 7.2 + Math.sin(state.time * 2.4) * 0.45, gate.z);
  objectiveMarker.rotation.y = state.time * 1.8;
}
let minimapTimer = 0;
let mpTimer = 0;
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  state.time += dt;
  audio.update(dt);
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
    // Start screen: slow orbit behind and around the sail, zoomed out
    // so the whole character, sail and board read at once.
    player.sail.visible = true;
    for (const m of player.headMeshes || []) m.visible = true;
    const a = state.time * 0.12;
    camera.position.set(player.pos.x + Math.sin(a) * 19, player.pos.y + 8, player.pos.z + Math.cos(a) * 19);
    camera.lookAt(player.pos.x, player.pos.y + 2.2, player.pos.z - 6);
    chaseHeading = player.heading;
    chasePos.copy(camera.position);
    player.sail.rotation.y = Math.sin(state.time * 3.2) * 0.06;
    player.scarf.rotation.x = 0.55 + Math.sin(state.time * 5.4) * 0.16;
    updateTornadoes(dt);
    updateParticles(dt);
  } else if (state.mode === 'playing') {
    updatePlayer(dt);
    updateProjectiles(dt);
    updateBurrowers(dt);
    updateBirds(dt);
    updateTornadoes(dt);
    updateCacti(dt);
    updateRace(dt);
    updateRacers(dt);
    updateGustZones();
    updateObstacles(dt);
    updateParticles(dt);
    updateObjectiveMarker();
    updateCompass();
    mpTimer -= dt;
    if (mpTimer <= 0) {
      mpTimer = 0.1;
      if (multiplayer?.connected) multiplayer.sendState();
    }
    minimapTimer -= dt;
    if (minimapTimer <= 0) {
      minimapTimer = 0.12;
      drawMinimap();
    }
  } else {
    updateParticles(dt);
    updateObjectiveMarker();
    if (state.mode === 'finished') {
      // Gentle orbit around the board behind the finish screen.
      player.sail.visible = true;
      for (const m of player.headMeshes || []) m.visible = true;
      const a = state.time * 0.1;
      camera.position.lerp(player.pos.clone().add(new THREE.Vector3(Math.sin(a) * 17, 7.5, Math.cos(a) * 17)), 1 - Math.pow(0.01, dt));
      camera.lookAt(player.pos.x, player.pos.y + 2, player.pos.z);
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


// ================================================================ RACE
// Leveling sand-sail desert racing: tutorial plus 10 levels, obstacle
// courses, laps, AI rivals, boost, tailwind zones, and racing-only
// hazards. No health: hazards cost speed, never a life.
// Leveling game: a tutorial first, then 10 levels of increasing
// difficulty. Every level is a genuinely different dune circuit on the
// shared desert: different landmark route, elevation, gate width, laps,
// AI speed and obstacle course. Levels are data only, so 11 circuits
// cost no extra terrain or prop geometry. Pass a level by finishing
// the race (any rank); that unlocks the next level. Progress is saved
// on the device. The home screen does not list levels: they live in
// the Single Player zone, locked levels shown locked.
// Linear runner levels: each is one forward route from start to finish
// through the landmarks, mostly straight with gentle bends. No laps,
// no circuits. Finishing unlocks the next level.
const LEVELS = [
  { id: 'tutorial-camp-run', level: 0, name: 'Tutorial: Camp Run', terrain: 'Camp flats', difficulty: 'Tutorial', baseSpeed: 16.5, aiScale: 0.8, obstacleDensity: 0.45, enemyEvery: 105,
    blurb: 'Learn the run: flick to change lane, flick up to jump, hold to boost.',
    route: [[34,152],[12,112],[20,72],[-8,50],[-38,38],[-56,6],[-58,-18],[-34,-50]] },
  { id: 'oasis-loop', level: 1, name: 'Oasis Run', terrain: 'Oasis water run', difficulty: 'Easy', baseSpeed: 17.5, aiScale: 0.86, obstacleDensity: 0.7, enemyEvery: 120,
    blurb: 'Skim Sun Oasis, cross the flats and finish past Mirage Oasis.',
    route: [[-104,122],[-72,86],[-38,38],[-58,-18],[-24,-46],[24,-50],[58,-42],[98,-64]] },
  { id: 'bone-field-slalom', level: 2, name: 'Bone Field Dash', terrain: 'Bone field', difficulty: 'Easy', baseSpeed: 18, aiScale: 0.88, obstacleDensity: 0.95, enemyEvery: 110,
    blurb: 'Weave the giant ribs and dive to Palm Oasis.',
    route: [[86,128],[48,92],[8,66],[-38,38],[-70,20],[-104,44],[-128,2],[-132,-38]] },
  { id: 'ruins-tight-turns', level: 3, name: 'Ruins Sprint', terrain: 'Ruins', difficulty: 'Medium', baseSpeed: 18.5, aiScale: 0.9, obstacleDensity: 1.0, enemyEvery: 100,
    blurb: 'Thread the broken columns, then sprint east.',
    route: [[-96,96],[-52,64],[-12,34],[4,-8],[34,-30],[58,-42],[92,-24],[132,10]] },
  { id: 'cave-mouth-run', level: 4, name: 'Cave Mouth Run', terrain: 'Sand caves', difficulty: 'Medium', baseSpeed: 19, aiScale: 0.91, obstacleDensity: 1.05, enemyEvery: 95,
    blurb: 'Salt, Hollow and Whisper cave mouths in one long run.',
    route: [[150,40],[138,-108],[80,-128],[16,-164],[-52,-140],[-118,-102],[-150,-60]] },
  { id: 'glass-dunes-sprint', level: 5, name: 'Glass Dunes Sprint', terrain: 'Glass dunes', difficulty: 'Medium', baseSpeed: 20, aiScale: 0.92, obstacleDensity: 1.0, enemyEvery: 90,
    blurb: 'Fast straights, big ramps, shard lines over the glass.',
    route: [[-168,118],[-142,66],[-108,86],[-70,52],[-38,38],[-58,-18],[-30,-64]] },
  { id: 'watchtower-spiral', level: 6, name: 'Watchtower Run', terrain: 'Watchtower', difficulty: 'Hard', baseSpeed: 20.5, aiScale: 0.94, obstacleDensity: 1.15, enemyEvery: 85,
    blurb: 'Past the tower, through the outskirts, down to Mirage.',
    route: [[-70,140],[-20,108],[20,72],[48,34],[78,58],[96,20],[70,-30],[58,-42],[96,-80]] },
  { id: 'tornado-plain', level: 7, name: 'Tornado Plain', terrain: 'Tornado plain', difficulty: 'Hard', baseSpeed: 21, aiScale: 0.95, obstacleDensity: 1.1, enemyEvery: 80,
    blurb: 'Cross the plain where tornadoes cut the track.',
    route: [[-150,-20],[-104,30],[-52,66],[0,88],[52,70],[96,96],[132,96],[160,52]] },
  { id: 'ridge-climb', level: 8, name: 'Ridge Descent', terrain: 'East ridge', difficulty: 'Hard', baseSpeed: 21.5, aiScale: 0.96, obstacleDensity: 1.2, enemyEvery: 75,
    blurb: 'Down from Ember Outpost, over the ridge, home to Sun Oasis.',
    route: [[160,140],[132,96],[96,60],[48,34],[20,72],[-8,40],[-38,38],[-70,0],[-58,-18]] },
  { id: 'cave-and-crown', level: 9, name: 'Cave and Crown', terrain: 'Caves and ruins', difficulty: 'Expert', baseSpeed: 22.5, aiScale: 0.98, obstacleDensity: 1.35, enemyEvery: 68,
    blurb: 'Every cave mouth, then the ruins crown.',
    route: [[-150,-60],[-118,-102],[-60,-128],[16,-164],[70,-132],[138,-108],[110,-52],[58,-42],[4,-8],[40,30]] },
  { id: 'storm-grand-prix', level: 10, name: 'Storm Final', terrain: 'Full desert', difficulty: 'Expert', baseSpeed: 23.5, aiScale: 1.0, obstacleDensity: 1.5, enemyEvery: 60,
    blurb: 'The whole desert in one run. Everything you have learned.',
    route: [[-168,118],[-142,66],[-104,122],[-38,38],[20,72],[48,34],[96,20],[58,-42],[4,-8],[-58,-18],[-118,-102],[-60,-150],[16,-164]] },
];
const TRACKS = LEVELS;
const PROGRESS_KEY = 'dune-wanderer-unlocked-level';
let unlockedLevel = 0; // index into LEVELS; 0 = tutorial only
try {
  const saved = parseInt(localStorage.getItem(PROGRESS_KEY), 10);
  if (Number.isFinite(saved)) unlockedLevel = clamp(saved, 0, LEVELS.length - 1);
} catch { /* storage unavailable: tutorial first */ }
function saveProgress() {
  try { localStorage.setItem(PROGRESS_KEY, String(unlockedLevel)); } catch { /* ignore */ }
}
function levelIndex(track) {
  return LEVELS.findIndex((l) => l.id === track.id);
}
function isLevelUnlocked(index) {
  return index <= unlockedLevel;
}
let currentTrack = TRACKS[0];
let TRACK_GATES = currentTrack.route.map(([x, z]) => ({ x, z }));
let GUST_ZONES = [];
let routeSamples = [];
let routeLength = 0;
let trackVisualStats = null;
let trackObstacles = [];
let trackGroup = null;
const race = {
  phase: 'lobby', // lobby | countdown | racing | finished
  countdownT: 0,
  raceTime: 0,
  position: 1,
  finished: false,
  finishTime: null,
  results: [],
  standingsSig: '',
  hintIndex: 0,
};
const RIVAL_DEFS = [
  { name: 'Amber', sail: 0xff8c42, robe: 0xb84a39, css: '#ff8c42', baseSpeed: 20.5 },
  { name: 'Teal', sail: 0x35c4e8, robe: 0x15917b, css: '#35c4e8', baseSpeed: 19.6 },
  { name: 'Violet', sail: 0xc9a7ff, robe: 0x6d4c9f, css: '#c9a7ff', baseSpeed: 19.0 },
  { name: 'Rose', sail: 0xff6b9a, robe: 0x8e3b4f, css: '#ff6b9a', baseSpeed: 18.4 },
];
const racers = [];
let multiplayer = null;
let gustZoneActive = null;

// Racing has no health: hazards cost speed, never a life.

function slowPlayer(factor, sourcePos = null, knock = 0) {
  return stumblePlayer(null);
}

function makeRacerMesh(sailColor, robeColor) {
  const group = new THREE.Group();
  const board = mesh(new THREE.BoxGeometry(1.35, 0.16, 4.3), new THREE.MeshStandardMaterial({ color: 0x8a542f, roughness: 0.72 }), 0, 0.35, 0, group);
  board.castShadow = false;
  const mast = cylinder(0.05, 0.07, 4.4, materials.darkWood, 0, 2.5, 0.5, group, 8);
  mast.castShadow = false;
  const sailGeo = new THREE.BufferGeometry();
  sailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0, 4.6, 0.45, 0, 1.0, 0.45, -2.4, 1.05, -0.15,
    0, 4.6, 0.45, -2.4, 1.05, -0.15, -1.2, 2.95, 0.15,
  ]), 3));
  sailGeo.computeVertexNormals();
  const sail = mesh(sailGeo, new THREE.MeshStandardMaterial({ color: sailColor, side: THREE.DoubleSide, roughness: 0.85 }), 0, 0, 0, group);
  sail.castShadow = false;
  const rider = mesh(new THREE.CapsuleGeometry(0.3, 0.7, 4, 10), new THREE.MeshStandardMaterial({ color: robeColor, roughness: 0.88 }), -0.25, 1.15, -0.45, group);
  rider.castShadow = false;
  sphere(0.28, new THREE.MeshStandardMaterial({ color: 0x9a6544, roughness: 0.72 }), -0.25, 1.95, -0.45, group, 12, 9).castShadow = false;
  return group;
}

function disposeGroup(group) {
  group.traverse((obj) => { obj.geometry?.dispose?.(); if (obj.material?.map) obj.material.map.dispose(); });
  scene.remove(group);
}

// Obstacle course for the current track, laid out along each gate leg:
// alternating rock/cactus slalom, launch ramps, boost pads and narrow
// post pairs. Deterministic per track so every racer sees the same
// course. Hazards slow or push, never kill.

function buildRoute() {
  const points = currentTrack.route.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.08);
  routeLength = curve.getLength();
  const count = Math.max(24, Math.round(routeLength / 2));
  const spaced = curve.getSpacedPoints(count);
  routeSamples = spaced.map((pt, i) => {
    const prev = spaced[Math.max(0, i - 1)], next = spaced[Math.min(count, i + 1)];
    const dx = next.x - prev.x, dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x: pt.x, z: pt.z, tx: dx / len, tz: dz / len, px: -dz / len, pz: dx / len, heading: Math.atan2(dx, dz), s: (i / count) * routeLength };
  });
  TRACK_GATES = currentTrack.route.map(([x, z]) => ({ x, z }));
  return routeLength;
}
function sampleRoute(sDist) {
  const clamped = clamp(sDist, 0, routeLength);
  const f = routeSamples.length > 1 ? (clamped / routeLength) * (routeSamples.length - 1) : 0;
  const i = Math.min(routeSamples.length - 2, Math.floor(f));
  const a = routeSamples[Math.max(0, i)], b = routeSamples[Math.max(0, i) + 1] || a;
  const t = f - i;
  return {
    x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t),
    tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t),
    px: lerp(a.px, b.px, t), pz: lerp(a.pz, b.pz, t),
    heading: angleLerp(a.heading, b.heading, t), s: clamped,
  };
}
function routePoint(sDist, lateral) {
  const sm = sampleRoute(sDist);
  return { x: sm.x + sm.px * lateral, z: sm.z + sm.pz * lateral, heading: sm.heading, sample: sm };
}
function seededRng(seedText) {
  let h = 2166136261;
  for (const ch of seedText) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; return ((h >>> 0) % 100000) / 100000; };
}

// Obstacles, enemies and collectibles laid out by distance along the
// linear route. Deterministic per level. Hazards stumble, never kill;
// enemies fall to a boost hit or a landing from above.
function buildTrackObstacles() {
  trackObstacles = [];
  const rng = seededRng(currentTrack.id);
  const density = currentTrack.obstacleDensity;
  const finishS = routeLength - 12;
  const add = (type, sDist, lane, extra = {}) => {
    const lateral = LANES[lane + 1] + (extra.lateralJitter || 0);
    const pt = routePoint(sDist, lateral);
    trackObstacles.push({ type, s: sDist, lane, lateral, x: pt.x, z: pt.z, heading: pt.heading, r: extra.r || 1.6, cd: 0, active: true, y: extra.y || 0, phase: rng() * Math.PI * 2 });
  };
  // Obstacle patterns. Barrier rows are jumpable or leave a lane open,
  // so the run never walls the player in.
  let sDist = 62;
  let pattern = 0;
  const cycle = [0.34, 0.5, 0.76, 0.64, 0.1, 0.34, 0.96, 0.86, 0.5, 0.76];
  const offset = currentTrack.level % 2;
  while (sDist < finishS - 40) {
    const lane = Math.floor(rng() * 3) - 1;
    const pick = cycle[(pattern + offset) % cycle.length];
    if (pick < 0.24) {
      add(rng() < 0.5 ? 'rock' : 'cactus', sDist, lane);
      if (density > 0.9 && rng() < 0.6) add(rng() < 0.5 ? 'post' : 'rock', sDist + 7, lane === 1 ? -1 : lane + 1);
    } else if (pick < 0.44) {
      // Barrier row: two lanes blocked, one open, all jumpable.
      const open = Math.floor(rng() * 3) - 1;
      for (const l of [-1, 0, 1]) if (l !== open) add('barrier', sDist, l);
      // Shard arc rewards jumping the blocked lane.
      for (let k = -2; k <= 2; k++) add('shard', sDist + k * 3.4, open === 0 ? 1 : 0, { y: 2.1 - Math.abs(k) * 0.45, r: 2 });
    } else if (pick < 0.58) {
      add('ramp', sDist, lane, { r: 2.6 });
      for (let k = 0; k < 5; k++) add('shard', sDist + 9 + k * 4, lane, { y: 2.6 - Math.abs(k - 2) * 0.55, r: 2 });
    } else if (pick < 0.7) {
      add('gap', sDist, 0, { r: 3.2 });
      for (let k = -1; k <= 1; k++) add('shard', sDist + k * 4, lane, { y: 2.2 - Math.abs(k) * 0.5, r: 2 });
    } else if (pick < 0.82) {
      add('boost', sDist, lane, { r: 3 });
    } else if (pick < 0.92 && currentTrack.level >= 4) {
      add('tornado', sDist, lane, { r: 2.8 });
    } else {
      add('post', sDist, lane);
      add('post', sDist + 8, -lane);
    }
    pattern++;
    sDist += clamp(42 / density, 25, 52) * (0.85 + rng() * 0.3);
  }
  // Enemies on the line: sand maws, swooping buzzards, spike cacti
  // that walk the track. Boost through them or land on them.
  const enemyTypes = ['maw', 'buzzard', 'spiker'];
  let e = 0;
  for (let es = 82; es < finishS - 35; es += currentTrack.enemyEvery * (0.85 + rng() * 0.35)) {
    const lane = Math.floor(rng() * 3) - 1;
    add(enemyTypes[e++ % enemyTypes.length], es, lane, { r: 1.8 });
  }
  // Shard lines reward the racing line between patterns.
  for (let ss = 48; ss < finishS - 25; ss += 54 + rng() * 26) {
    const lane = Math.floor(rng() * 3) - 1;
    for (let k = 0; k < 5; k++) add('shard', ss + k * 3.6, lane, { y: 0.95, r: 2 });
  }
  trackObstacles.sort((a, b) => a.s - b.s);
}


function buildTrackSurface(dummy) {
  // Packed darker-sand ribbon along the open linear route: carved
  // banks, cream edge lines, stone edging, marker posts with pennants
  // and rope, gold direction chevrons. Merged/instanced, few draws.
  const halfWidth = 7.6;
  const step = 2; // routeSamples are ~2 m apart; use every other one
  const frames = routeSamples.filter((_, i) => i % step === 0 || i === routeSamples.length - 1);
  const columns = [
    { lat: -halfWidth - 1.7, lift: 0.5, color: [0.62, 0.42, 0.24] },
    { lat: -halfWidth - 0.35, lift: 0.16, color: [0.95, 0.87, 0.66] },
    { lat: -halfWidth + 0.7, lift: 0.1, color: [0.55, 0.36, 0.2] },
    { lat: 0, lift: 0.09, color: [0.6, 0.4, 0.22] },
    { lat: halfWidth - 0.7, lift: 0.1, color: [0.55, 0.36, 0.2] },
    { lat: halfWidth + 0.35, lift: 0.16, color: [0.95, 0.87, 0.66] },
    { lat: halfWidth + 1.7, lift: 0.5, color: [0.62, 0.42, 0.24] },
  ];
  const positions = [], colors = [], indices = [];
  frames.forEach((f, i) => {
    for (const col of columns) {
      const x = f.x + f.px * col.lat, z = f.z + f.pz * col.lat;
      positions.push(x, groundY(x, z) + col.lift, z);
      colors.push(...col.color);
    }
    if (i > 0) {
      const a = (i - 1) * columns.length, b = i * columns.length;
      for (let c = 0; c < columns.length - 1; c++) {
        indices.push(a + c, b + c, a + c + 1, b + c, b + c + 1, a + c + 1);
      }
    }
  });
  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  ribbonGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  ribbonGeo.setIndex(indices);
  ribbonGeo.computeVertexNormals();
  const ribbon = new THREE.Mesh(ribbonGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
  ribbon.receiveShadow = true;
  trackGroup.add(ribbon);

  const place = (list, geo, mat, fn) => {
    if (!list.length) { geo.dispose(); return null; }
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((item, i) => { fn(item); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); });
    inst.castShadow = false; inst.receiveShadow = true;
    trackGroup.add(inst);
    return inst;
  };
  const every = (meters) => routeSamples.filter((f, i) => i % Math.max(1, Math.round(meters / 2)) === 0);
  const stones = [];
  for (const f of every(9)) for (const side of [-1, 1]) stones.push({ f, side });
  place(stones, new THREE.DodecahedronGeometry(0.55, 0),
    new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 1, flatShading: true }),
    ({ f, side }) => {
      const x = f.x + f.px * side * (halfWidth + 1.1), z = f.z + f.pz * side * (halfWidth + 1.1);
      dummy.position.set(x, groundY(x, z) + 0.32, z);
      dummy.rotation.set(0.3, f.s, 0.2); dummy.scale.setScalar(1);
    });
  const posts = [];
  for (const f of every(26)) for (const side of [-1, 1]) posts.push({ f, side });
  place(posts, new THREE.CylinderGeometry(0.09, 0.12, 2.6, 7), materials.darkWood,
    ({ f, side }) => {
      const x = f.x + f.px * side * (halfWidth + 1.5), z = f.z + f.pz * side * (halfWidth + 1.5);
      dummy.position.set(x, groundY(x, z) + 1.3, z);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1);
    });
  place(posts, new THREE.PlaneGeometry(1.25, 0.62),
    new THREE.MeshStandardMaterial({ color: 0xff8c42, side: THREE.DoubleSide, roughness: 0.85, emissive: 0x5a2400, emissiveIntensity: 0.3 }),
    ({ f, side }) => {
      const x = f.x + f.px * side * (halfWidth + 1.5), z = f.z + f.pz * side * (halfWidth + 1.5);
      dummy.position.set(x, groundY(x, z) + 2.35, z);
      dummy.rotation.set(0, f.heading, 0); dummy.scale.setScalar(1);
    });
  const ropePts = [];
  for (const side of [-1, 1]) {
    const sidePosts = posts.filter((p) => p.side === side);
    for (let i = 0; i + 1 < sidePosts.length; i++) {
      const a = sidePosts[i].f, b = sidePosts[i + 1].f;
      const ax = a.x + a.px * side * (halfWidth + 1.5), az = a.z + a.pz * side * (halfWidth + 1.5);
      const bx = b.x + b.px * side * (halfWidth + 1.5), bz = b.z + b.pz * side * (halfWidth + 1.5);
      ropePts.push(new THREE.Vector3(ax, groundY(ax, az) + 2.2, az),
        new THREE.Vector3((ax + bx) / 2, groundY((ax + bx) / 2, (az + bz) / 2) + 1.85, (az + bz) / 2),
        new THREE.Vector3(bx, groundY(bx, bz) + 2.2, bz));
    }
  }
  const rope = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(ropePts),
    new THREE.LineBasicMaterial({ color: 0x6a4a2a }));
  trackGroup.add(rope);
  const chevrons = every(30);
  const chevGeo = new THREE.ConeGeometry(1.5, 3.4, 3);
  chevGeo.rotateX(Math.PI / 2);
  chevGeo.scale(1, 0.08, 1);
  place(chevrons, chevGeo, new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.75, depthWrite: false }),
    (f) => {
      dummy.position.set(f.x, groundY(f.x, f.z) + 0.24, f.z);
      dummy.rotation.set(0, f.heading, 0); dummy.scale.setScalar(1);
    });
  trackVisualStats = {
    levelId: currentTrack.id, trackLength: Math.round(routeLength),
    ribbonSamples: frames.length, ribbonVertices: positions.length / 3,
    borderStones: stones.length, markerPosts: posts.length,
    pennants: posts.length, ropeSegments: ropePts.length / 2,
    chevrons: chevrons.length, halfWidth, linear: true, laps: 0,
  };
}


function createRaceTrack() {
  if (trackGroup) disposeGroup(trackGroup);
  trackGroup = new THREE.Group();
  scene.add(trackGroup);
  const dummy = new THREE.Object3D();
  buildTrackSurface(dummy);
  // Start and finish arches: tall poles, flags, checkered lines.
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 32;
  const ctx = canvas.getContext('2d');
  for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#111111' : '#ffffff';
    ctx.fillRect(x * 8, y * 8, 8, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.17, 8.5, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a2d1b, roughness: 0.9 });
  const flagGeo = new THREE.PlaneGeometry(2.6, 1.5);
  for (const [sDist, color] of [[10, 0x8ee8ff], [routeLength - 12, 0xffd166]]) {
    const sm = sampleRoute(sDist);
    for (const side of [-1, 1]) {
      const x = sm.x + sm.px * side * 7.4, z = sm.z + sm.pz * side * 7.4;
      const pole = mesh(poleGeo, poleMat, x, groundY(x, z) + 4.25, z, trackGroup);
      pole.castShadow = false;
      const flag = mesh(flagGeo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.85, emissive: color, emissiveIntensity: 0.18 }),
        x + sm.px * side * 1.1, groundY(x, z) + 7.6, z + sm.pz * side * 1.1, trackGroup);
      flag.rotation.y = sm.heading;
      flag.castShadow = false;
    }
    const lineGeo = new THREE.PlaneGeometry(14.6, 2.8);
    lineGeo.rotateX(-Math.PI / 2);
    const line = mesh(lineGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }),
      sm.x, groundY(sm.x, sm.z) + 0.26, sm.z, trackGroup);
    line.rotation.y = sm.heading;
    line.castShadow = false;
  }
  createObstacleMeshes(dummy);
}


function createObstacleMeshes(dummy) {
  buildTrackObstacles();
  const byType = (type) => trackObstacles.filter((o) => o.type === type);
  const addInstanced = (geo, mat, list, place) => {
    if (!list.length) { geo.dispose(); return; }
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((o, i) => {
      place(o); dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      o.inst = inst; o.instIndex = i;
      o.baseMatrix = dummy.matrix.clone();
      o.basePos = dummy.position.clone();
      o.baseScale = dummy.scale.clone();
      o.baseRotY = dummy.rotation.y;
    });
    inst.castShadow = false; inst.receiveShadow = true;
    trackGroup.add(inst);
  };
  addInstanced(new THREE.DodecahedronGeometry(1.25, 0),
    new THREE.MeshStandardMaterial({ color: 0x9a6a44, roughness: 0.97, flatShading: true }),
    byType('rock'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 0.55, o.z);
      dummy.rotation.set(0.4, o.heading, 0.2); dummy.scale.set(1.25, 0.95, 1.1);
    });
  const cactusGeo = new THREE.CapsuleGeometry(0.42, 2.0, 3, 7);
  cactusGeo.translate(0, 1.35, 0);
  addInstanced(cactusGeo, materials.cactus, byType('cactus'), (o) => {
    dummy.position.set(o.x, groundY(o.x, o.z), o.z);
    dummy.rotation.set(0, o.heading, 0); dummy.scale.setScalar(1.15);
  });
  // Wooden barrier with red stripes: jump it or take the open lane.
  addInstanced(new THREE.BoxGeometry(3.4, 1.5, 0.4),
    new THREE.MeshStandardMaterial({ color: 0xb84a39, roughness: 0.85, emissive: 0x3a0d08, emissiveIntensity: 0.35 }),
    byType('barrier'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 0.95, o.z);
      dummy.rotation.set(0, o.heading, 0); dummy.scale.setScalar(1);
    });
  // Sand pit gap across the track: jump it or bog down.
  const gapGeo = new THREE.PlaneGeometry(15, 6);
  gapGeo.rotateX(-Math.PI / 2);
  addInstanced(gapGeo, new THREE.MeshStandardMaterial({ color: 0x2e1c0e, roughness: 1 }),
    byType('gap'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 0.3, o.z);
      dummy.rotation.set(0, o.heading, 0); dummy.scale.setScalar(1);
    });
  const rampGeo = new THREE.BoxGeometry(4.6, 0.5, 5.2);
  addInstanced(rampGeo, new THREE.MeshStandardMaterial({ color: 0xe8a34c, roughness: 0.85, emissive: 0x6a3400, emissiveIntensity: 0.35 }),
    byType('ramp'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 0.85, o.z);
      dummy.rotation.set(-0.34, o.heading, 0); dummy.scale.setScalar(1);
    });
  const boostGeo = new THREE.TorusGeometry(3.0, 0.22, 8, 36);
  boostGeo.rotateX(Math.PI / 2);
  addInstanced(boostGeo, new THREE.MeshBasicMaterial({ color: 0x35e0ff, transparent: true, opacity: 0.8, depthWrite: false }),
    byType('boost'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 0.35, o.z);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1);
    });
  addInstanced(new THREE.CylinderGeometry(0.32, 0.38, 3.6, 8),
    new THREE.MeshStandardMaterial({ color: 0xff5d5d, roughness: 0.8, emissive: 0x5a0d0d, emissiveIntensity: 0.4 }),
    byType('post'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 1.8, o.z);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1);
    });
  const tornadoGeo = new THREE.ConeGeometry(2.3, 7.5, 12, 1, true);
  tornadoGeo.translate(0, 3.75, 0);
  addInstanced(tornadoGeo, new THREE.MeshStandardMaterial({ color: 0xe8d9b8, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
    byType('tornado'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z), o.z);
      dummy.rotation.set(Math.PI, o.heading, 0); dummy.scale.setScalar(1);
    });
  // Gold sun shards.
  addInstanced(new THREE.OctahedronGeometry(0.62, 0),
    new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xa86a00, emissiveIntensity: 0.85, roughness: 0.3, flatShading: true }),
    byType('shard'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + o.y + 0.6, o.z);
      dummy.rotation.set(0, o.phase, 0); dummy.scale.set(1, 1.5, 1);
    });
  // Enemies: sand maw mound, swooping buzzard, walking spike cactus.
  const mawGeo = new THREE.SphereGeometry(1.5, 12, 8);
  mawGeo.scale(1, 0.62, 1.25);
  addInstanced(mawGeo, new THREE.MeshStandardMaterial({ color: 0x7a4a2e, roughness: 0.95, flatShading: true }),
    byType('maw'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 0.55, o.z);
      dummy.rotation.set(0, o.heading + Math.PI, 0); dummy.scale.setScalar(1);
    });
  const buzzGeo = new THREE.ConeGeometry(0.85, 2.6, 8);
  buzzGeo.rotateX(-Math.PI / 2);
  buzzGeo.scale(1.9, 0.55, 1);
  addInstanced(buzzGeo, new THREE.MeshStandardMaterial({ color: 0x4a3428, roughness: 0.9, flatShading: true }),
    byType('buzzard'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z) + 2.1, o.z);
      dummy.rotation.set(0, o.heading + Math.PI, 0); dummy.scale.setScalar(1);
    });
  const spikerGeo = new THREE.CapsuleGeometry(0.62, 1.7, 3, 8);
  spikerGeo.translate(0, 1.5, 0);
  addInstanced(spikerGeo, new THREE.MeshStandardMaterial({ color: 0x2e7a3e, roughness: 0.9, emissive: 0x0d2e14, emissiveIntensity: 0.4 }),
    byType('spiker'), (o) => {
      dummy.position.set(o.x, groundY(o.x, o.z), o.z);
      dummy.rotation.set(0, o.heading + Math.PI, 0); dummy.scale.setScalar(1.15);
    });
}
function hideObstacle(o) {
  if (!o.inst) return;
  const dummy = new THREE.Object3D();
  dummy.position.copy(o.basePos);
  dummy.scale.setScalar(0.0001);
  dummy.updateMatrix();
  o.inst.setMatrixAt(o.instIndex, dummy.matrix);
  o.inst.instanceMatrix.needsUpdate = true;
}
function restoreObstacles() {
  for (const o of trackObstacles) {
    o.active = true; o.cd = 0;
    if (o.inst && o.baseMatrix) {
      o.inst.setMatrixAt(o.instIndex, o.baseMatrix);
      o.inst.instanceMatrix.needsUpdate = true;
    }
  }
}


const ENEMY_TYPES = new Set(['maw', 'buzzard', 'spiker']);
function updateObstacles(dt) {
  // Idle animation for nearby shards and buzzards, cheap and local.
  const dummy = updateObstacles.dummy || (updateObstacles.dummy = new THREE.Object3D());
  for (const o of trackObstacles) {
    if (!o.active || !o.inst) continue;
    const ds = o.s - player.s;
    if (ds < -14 || ds > 90) continue;
    if (o.type === 'shard' || o.type === 'buzzard' || o.type === 'maw' || o.type === 'tornado') {
      dummy.position.copy(o.basePos);
      if (o.type === 'shard') dummy.position.y += Math.sin(state.time * 3 + o.phase) * 0.18;
      if (o.type === 'buzzard') dummy.position.y += Math.sin(state.time * 2.6 + o.phase) * 0.55;
      if (o.type === 'maw') dummy.position.y += Math.max(0, Math.sin(state.time * 2.2 + o.phase)) * 0.4;
      dummy.rotation.set(o.type === 'tornado' ? Math.PI : 0, o.baseRotY + (o.type === 'shard' || o.type === 'tornado' ? state.time * 2.4 : 0), 0);
      dummy.scale.copy(o.baseScale);
      dummy.updateMatrix();
      o.inst.setMatrixAt(o.instIndex, dummy.matrix);
      o.inst.instanceMatrix.needsUpdate = true;
    }
  }
  if (state.mode !== 'playing' || race.phase !== 'racing') return;
  for (const o of trackObstacles) {
    if (!o.active) continue;
    o.cd = Math.max(0, o.cd - dt);
    const ds = o.s - player.s;
    if (ds < -6 || ds > 6) continue;
    const dLat = Math.abs(player.lateral - o.lateral);
    if (o.type === 'shard') {
      if (Math.abs(ds) < 2.1 && dLat < 1.9 && Math.abs(player.jumpY + 0.6 - o.y) < 1.9) {
        o.active = false;
        hideObstacle(o);
        player.shards++;
        player.boostMeter = Math.min(100, player.boostMeter + 6);
        audio.collect(player.shards);
        spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 12, 0xffd166, 3.5, 0.5, -1);
      }
      continue;
    }
    if (Math.abs(ds) > 1.8) continue;
    if (ENEMY_TYPES.has(o.type)) {
      const height = o.type === 'buzzard' ? 2.7 : 1.8;
      if (dLat > 1.6 || player.jumpY > height || o.cd > 0) continue;
      const landingOn = player.airborne && player.vy < 1.5 && player.jumpY > 0.3;
      if (player.boosting || landingOn || player.speed > currentTrack.baseSpeed + 12) {
        o.active = false;
        hideObstacle(o);
        player.defeats++;
        player.boostMeter = Math.min(100, player.boostMeter + 16);
        if (landingOn) { player.vy = 8.5; player.jumpY = Math.max(player.jumpY, 0.6); }
        audio.defeat();
        spawnParticles(new THREE.Vector3(o.x, groundY(o.x, o.z) + 1.2, o.z), 34, 0xffd166, 6, 0.7, -4);
        showToast(`<strong>Enemy defeated!</strong> ${player.defeats} down. Boost meter up.`, 1.8);
      } else if (stumblePlayer('<strong>It got you!</strong> Boost through enemies, or land on them.')) {
        o.cd = 1.4;
      }
      continue;
    }
    if (o.cd > 0) continue;
    if (o.type === 'ramp') {
      if (dLat > 2.4 || player.airborne || player.speed < 8) continue;
      o.cd = 2;
      player.airborne = true;
      player.airTime = 0;
      player.vy = 9 + player.speed * 0.24;
      player.speed = Math.min(player.speed + 3, 40);
      spawnParticles(player.pos.clone(), 30, 0xffe2a8, 5, 0.7, -3);
      showToast('<strong>Ramp launch!</strong> Grab the shard arc.', 1.6);
      audio.jump();
    } else if (o.type === 'boost') {
      if (dLat > 3) continue;
      o.cd = 3;
      gustDash();
      showToast('<strong>Boost pad!</strong>', 1.3);
    } else if (o.type === 'gap') {
      if (player.jumpY > 0.7) continue;
      o.cd = 1.6;
      if (stumblePlayer('<strong>Sand pit!</strong> Jump the dark gaps.')) player.speed *= 0.7;
    } else if (o.type === 'tornado') {
      if (dLat > 2.6 || player.jumpY > 3) continue;
      o.cd = 1.8;
      const dir = player.lane >= 0 ? -1 : 1;
      laneChange(dir);
      player.speed = Math.min(player.speed + 4, 38);
      audio.roar();
      spawnParticles(player.pos.clone().add(new THREE.Vector3(0, 1, 0)), 40, 0xffe2a8, 6, 0.8, 1);
      showToast('<strong>Tornado crossing!</strong> Thrown to the next lane.', 1.8);
    } else { // rock, cactus, barrier, post
      const clearHeight = o.type === 'barrier' ? 1.45 : o.type === 'cactus' ? 1.9 : o.type === 'post' ? 2.3 : 1.05;
      if (dLat > 1.55 || player.jumpY > clearHeight) continue;
      o.cd = 1.4;
      stumblePlayer(o.type === 'barrier' ? '<strong>Barrier!</strong> Jump it or take the open lane.'
        : o.type === 'cactus' ? '<strong>Spike cactus!</strong> Speed lost.'
        : '<strong>Clipped it!</strong> Speed lost.');
    }
  }
}


function selectTrack(id, { reset = true } = {}) {
  const track = TRACKS.find((t) => t.id === id) || TRACKS[0];
  currentTrack = track;
  buildRoute();
  try { sessionStorage.setItem('dune-wanderer-track', track.id); } catch { /* private mode */ }
  createRaceTrack();
  document.querySelectorAll('[data-level]').forEach((el) => {
    el.classList.toggle('selected', el.dataset.level === track.id);
    el.setAttribute('aria-pressed', el.dataset.level === track.id ? 'true' : 'false');
  });
  const mpSelect = $('mp-track-select');
  if (mpSelect && mpSelect.value !== track.id) mpSelect.value = track.id;
  const note = $('track-note');
  if (note) note.textContent = `${track.level === 0 ? track.name : `Level ${track.level}: ${track.name}`} · ${track.terrain} · ${track.difficulty} · ${Math.round(routeLength)} m straight run, no laps. ${track.blurb}`;
  if (reset && racers.length && race.phase !== 'countdown' && race.phase !== 'racing') resetRace();
  drawMinimap();
  return track;
}

function createRacers() {
  for (let i = 0; i < RIVAL_DEFS.length; i++) {
    const def = RIVAL_DEFS[i];
    const group = makeRacerMesh(def.sail, def.robe);
    scene.add(group);
    racers.push({
      slot: i, kind: 'ai', name: def.name, colorCss: def.css,
      group, pos: group.position, heading: 0, speed: 0,
      s: 4, lane: 0, lateral: 0, laneTimer: rand(2, 5), jumpY: 0, vy: 0,
      finished: false, finishTime: null,
      baseSpeed: def.baseSpeed, wobble: rand(0, Math.PI * 2),
      peerId: null, targetX: null, targetZ: null, targetHeading: 0, lastUpdate: 0,
    });
  }
}

function createGustZones() { /* Boost pads replaced tailwind rings. */ }

function updateGustZones() { player.inGustZone = false; }


function resetRace() {
  restoreObstacles();
  player.s = 10; player.lane = 0; player.lateral = 0;
  player.jumpY = 0; player.vy = 0; player.airborne = false; player.airTime = 0;
  player.speed = 0; player.steer = 0; player.boosting = false;
  player.boostMeter = 50; player.stumbleT = 0; player.invulnT = 0;
  player.shards = 0; player.defeats = 0;
  player.dashCd = 0; player.dashT = 0; player.slowT = 0; player.crashCd = 0;
  const sm = sampleRoute(player.s);
  player.pos.set(sm.x, groundY(sm.x, sm.z) + 0.12, sm.z);
  player.heading = sm.heading;
  chaseSnapped = false;
  race.phase = 'lobby';
  race.raceTime = 0; race.position = 1; race.hintIndex = 0;
  race.finished = false; race.finishTime = null; race.results = [];
  racers.forEach((r, i) => {
    r.s = i < 2 ? 7 : 3.5;
    r.lane = i % 2 === 0 ? -1 : 1;
    r.lateral = LANES[r.lane + 1];
    r.laneTimer = 2 + i;
    r.jumpY = 0; r.vy = 0;
    r.speed = 0; r.finished = false; r.finishTime = null;
    r.targetX = null; r.targetZ = null; r.lastUpdate = 0;
    const pt = routePoint(r.s, r.lateral);
    r.pos.set(pt.x, groundY(pt.x, pt.z) + 0.12, pt.z);
    r.heading = pt.heading;
    r.group.visible = true;
    r.group.position.copy(r.pos); r.group.rotation.y = r.heading;
  });
  $('countdown').classList.add('hidden');
  $('wrong-way').classList.add('hidden');
  $('finish-screen').classList.add('hidden');
  updateHud();
}

function racerProgress(r) { return r.finished ? routeLength + 1 : (r.s ?? 0); }

function playerProgress() { return race.finished ? routeLength + 1 : player.s; }

function advanceRacerGate(r) { /* Linear run: no gates to advance. */ }


function updateRacers(dt) {
  for (const r of racers) {
    if (r.kind === 'remote') {
      if (r.targetX !== null) {
        const k = 1 - Math.pow(0.002, dt);
        r.pos.x = lerp(r.pos.x, r.targetX, k);
        r.pos.z = lerp(r.pos.z, r.targetZ, k);
        r.heading = angleLerp(r.heading, r.targetHeading, 1 - Math.pow(0.01, dt));
        r.pos.y = groundY(r.pos.x, r.pos.z) + 0.12 + (r.jumpY || 0);
      }
    } else if (race.phase === 'racing' && !r.finished) {
      // AI rivals run the same linear route. Gentle rubber-banding by
      // distance: far ahead eases off, far behind pushes harder.
      let target = (currentTrack.baseSpeed + 2.5) * currentTrack.aiScale * (r.baseSpeed / 19.6);
      const gap = r.s - player.s;
      if (gap > 55) target *= 0.9;
      else if (gap < -55) target *= 1.1;
      r.speed = lerp(r.speed, target, 1 - Math.pow(0.05, dt));
      r.s += r.speed * dt;
      r.laneTimer -= dt;
      if (r.laneTimer <= 0) {
        r.laneTimer = rand(2.2, 4.5);
        r.lane = clamp(r.lane + (Math.random() < 0.5 ? -1 : 1), -1, 1);
      }
      r.lateral = lerp(r.lateral, LANES[r.lane + 1], 1 - Math.pow(0.001, dt));
      if (r.jumpY > 0 || r.vy > 0) {
        r.vy -= 26 * dt;
        r.jumpY = Math.max(0, r.jumpY + r.vy * dt);
        if (r.jumpY === 0) r.vy = 0;
      } else if (Math.random() < dt * 0.08) {
        r.vy = 9.5; r.jumpY = 0.01;
      }
      if (r.s >= routeLength - 12) {
        r.s = routeLength - 12;
        r.finished = true;
        r.finishTime = race.raceTime;
      }
      const pt = routePoint(r.s, r.lateral);
      r.pos.set(pt.x, groundY(pt.x, pt.z) + 0.12 + r.jumpY, pt.z);
      r.heading = pt.heading;
    }
    r.group.position.copy(r.pos);
    r.group.rotation.y = r.heading;
  }
}

function updateCountdownHud() {
  const el = $('countdown');
  const n = Math.ceil(race.countdownT);
  el.textContent = n > 0 ? String(n) : 'GO!';
}


const TUTORIAL_HINTS = [
  { s: 16, text: '<strong>You run on your own.</strong> Change lane left or right to dodge.' },
  { s: 72, text: '<strong>Jump</strong> barriers, sand pits and enemies.' },
  { s: 132, text: '<strong>Hold boost.</strong> Boosting smashes through enemies.' },
  { s: 192, text: '<strong>Gold shards refill boost.</strong> Land on enemies to bounce off them.' },
];
function updateRace(dt) {
  if (race.phase === 'countdown') {
    race.countdownT -= dt;
    updateCountdownHud();
    const countN = Math.ceil(race.countdownT);
    if (countN >= 1 && countN <= 3 && race.lastBeep !== countN) {
      race.lastBeep = countN;
      audio.beep();
    }
    if (race.countdownT <= 0) {
      race.phase = 'racing';
      race.raceTime = 0;
      $('countdown').classList.add('hidden');
      showToast('<strong>GO!</strong> Run to the finish line.', 2);
      audio.go();
    }
    return;
  }
  if (race.phase !== 'racing') return;
  race.raceTime += dt;
  if (currentTrack.level === 0 && race.hintIndex < TUTORIAL_HINTS.length
      && player.s >= TUTORIAL_HINTS[race.hintIndex].s) {
    showToast(TUTORIAL_HINTS[race.hintIndex].text, 3.6);
    race.hintIndex++;
  }
  if (player.s >= routeLength - 12) { finishRace(); return; }
  race.position = 1 + racers.filter((r) => racerProgress(r) > playerProgress()).length;
  updateHud();
}

function finishRace() {
  race.phase = 'finished';
  race.finished = true;
  race.finishTime = race.raceTime;
  if (multiplayer) multiplayer.sendFinish(race.finishTime);
  const entries = racers.map((r) => ({ name: r.name, time: r.finished ? r.finishTime : null, progress: racerProgress(r), isPlayer: false }));
  entries.push({ name: 'You', time: race.finishTime, progress: playerProgress(), isPlayer: true });
  entries.sort((a, b) => {
    if (a.time !== null && b.time !== null) return a.time - b.time;
    if (a.time !== null) return -1;
    if (b.time !== null) return 1;
    return b.progress - a.progress;
  });
  const rank = entries.findIndex((e) => e.isPlayer) + 1;
  race.results = entries;
  state.mode = 'finished';
  // Pass rule: finishing a single-player race passes the level, any
  // rank, and unlocks the next level. Online races do not change
  // single-player progress. Replays of passed levels change nothing.
  const finishedIndex = levelIndex(currentTrack);
  let newlyUnlocked = null;
  if (!multiplayer?.connected && finishedIndex === unlockedLevel && unlockedLevel < LEVELS.length - 1) {
    unlockedLevel++;
    saveProgress();
    newlyUnlocked = LEVELS[unlockedLevel];
  }
  const unlockEl = $('finish-unlock');
  if (unlockEl) {
    unlockEl.textContent = newlyUnlocked
      ? `Level passed! ${newlyUnlocked.level === 0 ? newlyUnlocked.name : `Level ${newlyUnlocked.level}: ${newlyUnlocked.name}`} unlocked.`
      : !multiplayer?.connected && finishedIndex >= LEVELS.length - 1
        ? 'Final level passed. You have beaten the desert.'
        : '';
  }
  const nextButton = $('finish-next-button');
  if (nextButton) {
    const next = LEVELS[finishedIndex + 1];
    const showNext = !!next && !multiplayer?.connected && isLevelUnlocked(finishedIndex + 1);
    nextButton.classList.toggle('hidden', !showNext);
    if (showNext) nextButton.textContent = `Next: ${next.level === 0 ? next.name : `Level ${next.level}: ${next.name}`}`;
  }
  $('finish-title').textContent = rank === 1 ? `You win ${currentTrack.name}!` : `Finished ${ordinal(rank)} of ${entries.length}`;
  const par = routeLength / (currentTrack.baseSpeed + 4);
  const score = player.shards * 100 + player.defeats * 250 + Math.max(0, Math.round((par - race.finishTime) * 40));
  const grade = race.finishTime <= par * 0.92 && player.defeats >= 2 ? 'S' : race.finishTime <= par ? 'A' : race.finishTime <= par * 1.18 ? 'B' : 'C';
  race.score = score; race.grade = grade;
  $('finish-time').textContent = `Time ${formatTime(race.finishTime)} · Rank ${ordinal(rank)} · Grade ${grade}`;
  $('finish-laps').textContent = `Score ${score} · ${player.shards} sun shards · ${player.defeats} enemies defeated · ${Math.round(routeLength)} m run`;
  $('finish-standings').innerHTML = entries.map((e, i) => `<div class="standing-row${e.isPlayer ? ' you' : ''}"><span>${i + 1}. ${e.name}</span><span>${e.time !== null ? formatTime(e.time) : 'racing…'}</span></div>`).join('');
  $('finish-screen').classList.remove('hidden');
  $('finish-restart-button').textContent = multiplayer?.connected
    ? (multiplayer.isHost ? 'Race again (everyone)' : 'Wait for host to restart')
    : 'Race again';
  $('countdown').classList.add('hidden');
  $('wrong-way').classList.add('hidden');
  audio.finish();
  updateHud();
}

// ---------------------------------------------------------------- multiplayer wiring
function syncRacerSlots(players) {
  // players: [{id, name, slot}] — remote racers occupy slots, the rest stay AI.
  for (const r of racers) {
    const p = players.find((pl) => pl.slot === r.slot);
    if (p) {
      if (r.kind !== 'remote' || r.peerId !== p.id) {
        r.kind = 'remote'; r.peerId = p.id; r.name = p.name;
        r.targetX = null; r.targetZ = null;
      }
    } else if (r.kind === 'remote') {
      r.kind = 'ai'; r.peerId = null; r.name = RIVAL_DEFS[r.slot].name;
      r.targetX = null; r.targetZ = null;
    }
  }
}
function updateLobbyUI(players, isHost) {
  const list = $('mp-lobby');
  const aiCount = Math.max(0, RIVAL_DEFS.length - (players.length - 1));
  list.innerHTML = players.map((p) => `<div class="lobby-row"><span>${p.name}${p.isHost ? ' (host)' : ''}</span><span>ready</span></div>`).join('')
    + `<div class="lobby-row ai"><span>AI rivals fill the grid</span><span>${aiCount}</span></div>`;
  $('mp-start').classList.toggle('hidden', !isHost);
  $('mp-status').textContent = isHost
    ? `Room ${multiplayer.roomCode}: share the code, then start when everyone is in.`
    : `Joined room ${multiplayer.roomCode}. Waiting for the host to start…`;
}
function wireMultiplayer() {
  multiplayer = initMultiplayer({
    getName: () => ($('mp-name').value || '').trim() || 'Wanderer',
    getLocalState: () => ({ x: player.pos.x, z: player.pos.z, heading: player.heading, speed: player.speed, s: player.s, lane: player.lane, jumpY: player.jumpY, finished: race.finished, finishTime: race.finishTime }),
    onRemoteState: (id, s) => {
      const r = racers.find((rr) => rr.peerId === id);
      if (!r) return;
      r.targetX = s.x; r.targetZ = s.z; r.targetHeading = s.heading;
      r.speed = s.speed; r.s = s.s ?? r.s; r.lane = s.lane ?? r.lane; r.jumpY = s.jumpY || 0;
      if (s.finished && !r.finished) { r.finished = true; r.finishTime = s.finishTime; }
      r.lastUpdate = performance.now();
    },
    onLobby: (players, isHost) => {
      const prev = new Set(wireMultiplayer._ids || []);
      const now = players.map((p) => p.id);
      for (const id of prev) {
        if (!now.includes(id)) {
          const gone = (wireMultiplayer._names || {})[id];
          if (gone) showToast(`<strong>${gone} left the race.</strong> AI took over their sail.`, 3.5);
        }
      }
      wireMultiplayer._ids = now;
      wireMultiplayer._names = Object.fromEntries(players.map((p) => [p.id, p.name]));
      syncRacerSlots(players);
      updateLobbyUI(players, isHost);
    },
    onStart: (startAt, trackId) => { if (trackId && trackId !== currentTrack.id) selectTrack(trackId); startGame({ startAt }); },
    raceStarted: () => race.phase === 'countdown' || race.phase === 'racing',
    onError: (msg) => {
      $('mp-status').textContent = msg;
      showToast(msg, 4);
    },
  });
  window.__DUNE_WANDERER__.multiplayer = multiplayer;
  $('mp-create').addEventListener('click', async () => {
    $('mp-status').textContent = 'Creating room…';
    try {
      const code = await multiplayer.createRoom();
      $('mp-status').textContent = `Room ${code} created. Share the code with the other player.`;
      $('mp-leave').classList.remove('hidden');
    } catch { /* the error is shown through onError */ }
  });
  $('mp-join').addEventListener('click', async () => {
    const code = $('mp-code').value.trim();
    $('mp-status').textContent = 'Joining room…';
    try {
      await multiplayer.joinRoom(code);
      $('mp-leave').classList.remove('hidden');
    } catch { /* the error is shown through onError */ }
  });
  $('mp-start').addEventListener('click', () => multiplayer.startRace(currentTrack.id));
  $('mp-leave').addEventListener('click', () => {
    multiplayer.leave();
    $('mp-leave').classList.add('hidden');
    $('mp-start').classList.add('hidden');
    $('mp-lobby').innerHTML = '';
    $('mp-status').textContent = 'Left the room. Solo race still works.';
  });
}


// ---------------------------------------------------------------- online lobby wiring
let lobby = null;
function wireLobby() {
  const onlineList = $('online-list');
  const renderOnline = (list) => {
    if (!list.length) {
      onlineList.innerHTML = '<div class="lobby-row ai"><span>No other racers online yet</span><span>invite a friend</span></div>';
      return;
    }
    onlineList.innerHTML = list.map((pl) => {
      const trackName = TRACKS.find((t) => t.id === pl.track)?.name || '';
      const busy = pl.status === 'racing';
      return `<div class="lobby-row"><span>● ${pl.displayName}${trackName ? ` · ${trackName}` : ''}${busy ? ' · racing' : ''}</span>`
        + `<button class="secondary-button challenge-button" type="button" data-challenge="${pl.id}" ${busy ? 'disabled' : ''}>Request match</button></div>`;
    }).join('');
    onlineList.querySelectorAll('[data-challenge]').forEach((btn) => {
      btn.addEventListener('click', () => requestMatch([btn.dataset.challenge]));
    });
  };
  lobby = initLobby({
    getName: () => ($('mp-name').value || '').trim() || 'Wanderer',
    getTrack: () => currentTrack.id,
    getStatus: () => (state.mode === 'playing' ? 'racing' : 'online'),
    busy: () => state.mode === 'playing' || multiplayer?.connected,
    onOnline: renderOnline,
    onStatus: (msg) => { $('online-status').textContent = msg; },
    onConnected: () => renderOnline(lobby ? lobby.online.map((pl) => ({ ...pl, displayName: pl.name })) : []),
    onIncomingRequest: (req) => {
      const banner = $('match-request');
      if (!req) { banner.classList.add('hidden'); return; }
      const trackName = TRACKS.find((t) => t.id === req.track)?.name || 'a dune track';
      $('match-request-text').textContent = `${req.fromName} wants to race you on ${trackName}. Accept?`;
      banner.classList.remove('hidden');
      audio.gate();
    },
    onRequestAccepted: (msg) => {
      $('mp-status').textContent = `${msg.fromName} accepted! Room ${msg.code}. Press Start race when ready.`;
      showToast(`<strong>${msg.fromName} accepted your match.</strong> Start the race when ready.`, 4);
    },
    onRequestDeclined: (msg) => {
      $('mp-status').textContent = `${msg.fromName} declined the match request.`;
    },
    onRequestExpired: (why) => {
      $('mp-status').textContent = why === 'timeout'
        ? 'Match request timed out. The room is still open if they join with the code.'
        : 'Match request declined by everyone asked.';
    },
  });
  window.__DUNE_WANDERER__.lobby = lobby;
  renderOnline([]);

  async function requestMatch(targetIds) {
    if (!targetIds.length) { $('mp-status').textContent = 'Nobody else is online yet. Share the game link and they will show up here.'; return; }
    if (!lobby.connected) { $('mp-status').textContent = 'Online lobby is not connected. Use a room code instead.'; return; }
    $('mp-status').textContent = 'Creating your room and sending the match request…';
    try {
      const code = multiplayer.connected && multiplayer.isHost ? multiplayer.roomCode : await multiplayer.createRoom();
      $('mp-leave').classList.remove('hidden');
      lobby.sendRequest(targetIds, code, currentTrack.id);
      $('mp-status').textContent = `Match request sent. Room ${code} on ${currentTrack.name}. Waiting for them to accept…`;
    } catch { /* error shown through multiplayer onError */ }
  }
  $('online-request-all').addEventListener('click', () => {
    requestMatch(lobby.online.filter((pl) => pl.status !== 'racing').map((pl) => pl.id));
  });
  $('match-accept').addEventListener('click', async () => {
    $('mp-status').textContent = 'Joining their room…';
    try {
      await lobby.acceptIncoming(async (code, trackId) => {
        if (trackId && trackId !== currentTrack.id) selectTrack(trackId);
        await multiplayer.joinRoom(code);
        $('mp-leave').classList.remove('hidden');
      });
    } catch { /* error shown through multiplayer onError */ }
  });
  $('match-decline').addEventListener('click', () => lobby.declineIncoming());
  $('mp-name').addEventListener('input', () => lobby.refreshName());
  return lobby;
}

function wireTrackSelect() {
  renderMpTrackSelect();
  renderLevels();
  renderHomeProgress();
  const select = $('mp-track-select');
  if (select) {
    select.addEventListener('change', () => {
      selectTrack(select.value);
      lobby?.refreshName();
      showToast(`<strong>${currentTrack.name}</strong> · ${currentTrack.terrain} · ${Math.round(routeLength)} m straight run.`, 2.5);
    });
  }
}

function init() {
  buildHeightGrid();
  buildTerrain();
  buildNature();
  buildLandmarks();
  pruneSmallShadows();
  buildParticles();
  createPlayer();
  resizeRenderer();
  makeObjectiveMarker();
  buildRoute();
  createBurrowers();
  createBuzzards();
  createTornadoes();
  createRaceTrack();
  createRacers();
  buildCompass();
  camera.position.set(player.pos.x + 15, player.pos.y + 8, player.pos.z + 17);
  camera.lookAt(player.pos.x, player.pos.y + 2.2, player.pos.z - 6);
  // Home background sits at the highest unlocked level start; a first
  // play therefore opens on the tutorial.
  selectTrack(LEVELS[unlockedLevel].id);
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
      chaseHeading = player.heading;
      chaseSnapped = false;
    }
  }
  const simulate = (seconds = 1) => {
    const steps = Math.max(1, Math.round(seconds * 30));
    for (let i = 0; i < steps; i++) {
      const dt = 1 / 30;
      state.time += dt;
      if (state.mode === 'playing') {
        updatePlayer(dt); updateProjectiles(dt); updateBurrowers(dt); updateBirds(dt);
        updateTornadoes(dt); updateCacti(dt); updateRace(dt); updateRacers(dt); updateGustZones(); updateObstacles(dt); updateParticles(dt);
      }
    }
    updateHud(); drawMinimap();
  };
  window.__DUNE_WANDERER__ = {
    state, player, race, racers, get gates() { return TRACK_GATES; }, get gustZones() { return GUST_ZONES; },
    burrowers, buzzards, cacti, tornadoes, projectiles, colliders,
    worldRadius: WORLD_RADIUS, places: PLACES,
    startGame, restartGame, gustDash, resetRace, finishRace, racerProgress, playerProgress,
    laneChange, playerJump, playerSlam, sampleRoute, getRouteLength: () => routeLength,
    getRoute: () => ({ length: routeLength, points: currentTrack.route, samples: routeSamples.length, linear: true, laps: 0 }),
    tracks: TRACKS, levels: LEVELS, selectTrack, getTrack: () => currentTrack, getObstacles: () => trackObstacles, lobby: null,
    showZone, getZone: () => currentZone, renderLevels,
    getUnlockedLevel: () => unlockedLevel,
    setUnlockedLevel: (value) => { unlockedLevel = clamp(Math.round(value) || 0, 0, LEVELS.length - 1); saveProgress(); renderLevels(); renderHomeProgress(); return unlockedLevel; },
    isLevelUnlocked,
    simulate,
    getPerformance: () => ({ pixelRatio: renderer.getPixelRatio(), drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
    getCameraYaw: () => cameraYaw,
    resetView: () => { chaseHeading = player.heading; chaseSnapped = false; },
    getSensitivity: () => steerSensitivity,
    getTrackVisual: () => trackVisualStats,
    getAudioStats: () => audio.stats(),
    audio,
    setSensitivity: (value) => setSteerSensitivity(value),
    getCameraPitch: () => Math.atan2(camera.position.y - (player.pos.y + 1.7), Math.hypot(camera.position.x - player.pos.x, camera.position.z - player.pos.z)),
    getView: () => ({
      mode: 'third-person',
      yaw: cameraYaw,
      heading: player.heading,
      sailVisible: !!player.sail?.visible,
      headVisible: (player.headMeshes || []).every((m) => m.visible),
      cameraPos: camera.position.toArray(),
      playerPos: player.pos.toArray(),
      distance: camera.position.distanceTo(player.pos),
      behind: (() => { const f = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading)); const toCam = camera.position.clone().sub(player.pos).setY(0).normalize(); return -f.dot(toCam); })(),
    }),
    cactusSummary: () => ({ total: cacti.length, shooters: cacti.filter((c) => c.shooter).length, range: 22 }),
    multiplayer: null,
  };
  wireMultiplayer();
  wireTrackSelect();
  wireSensitivity();
  selectTrack(currentTrack.id);
  wireLobby();
  animate();
}
init();
