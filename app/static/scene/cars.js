import * as THREE from 'three';
import { clamp } from './math.js';
import { glowTexture, reflectRoom } from './room.js';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';

export const SAMPLE_CAR = 'sieu_xe';

const POSITION_SCALE = 1 / 8000;
const PLATE_SIZE = [0.52, 0.11, 0.012];
const PLATE_POINTS = [-0.24, -0.12, 0, 0.12, 0.24].flatMap((x) => [-0.05, 0, 0.05].map((y) => [x, y]));
const HIDDEN_PARTS = /Wipers$|License|Pedal|Floormats|HoodInterior|Engine/;

const assetUrl = (name) => new URL(name, import.meta.url).href;
const clipPlane = () => new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e4);

async function plateTexture(text) {
  await document.fonts.load('700 80px "Barlow Condensed"').catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = 1040;
  canvas.height = 220;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#f4f5f2';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.strokeStyle = pen.fillStyle = '#15181c';
  pen.lineWidth = 9;
  pen.beginPath();
  pen.roundRect(13, 13, 1014, 194, 24);
  pen.stroke();
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = '700 172px "Barlow Condensed","Arial Narrow",sans-serif';
  pen.fillText(text, 520, 121, 930);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function carMaterials() {
  const painted = (options) => new THREE.MeshPhysicalMaterial(options);
  const plain = (options) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...options });
  const glassy = { metalness: 0, transparent: true, depthWrite: false };
  const coated = { clearcoat: 1, side: THREE.DoubleSide };
  const materials = {
    paint: painted({
      color: '#B8080F',
      metalness: 0.55,
      roughness: 0.4,
      clearcoatRoughness: 0.05,
      ...coated,
    }),
    gloss: painted({ color: '#08090a', metalness: 0.3, roughness: 0.3, clearcoatRoughness: 0.06, ...coated }),
    glass: painted({ color: '#05070a', roughness: 0.04, opacity: 0.86, ...glassy }),
    clear: painted({ color: '#dfe6ee', roughness: 0.05, opacity: 0.16, ...glassy }),
    chrome: plain({ color: '#c9ced3', metalness: 1, roughness: 0.2 }),
    rim: plain({ color: '#8d949b', metalness: 0.95, roughness: 0.34 }),
    dark: plain({ color: '#0c0d0f', metalness: 0, roughness: 0.72 }),
    tire: plain({ color: '#0a0a0b', metalness: 0, roughness: 0.92 }),
    baked: plain({ vertexColors: true, metalness: 0, roughness: 0.6 }),
    red: plain({ color: '#6d0508', emissive: '#ff1608', emissiveIntensity: 0, roughness: 0.3 }),
    head: plain({ color: '#e8eef5', emissive: '#d8e8ff', emissiveIntensity: 0, roughness: 0.2 }),
  };
  reflectRoom(materials.paint, { gain: 1.25, soft: 0.03, f0: 0.06 });
  reflectRoom(materials.gloss, { gain: 1.2, soft: 0.06, f0: 0.06 });
  reflectRoom(materials.chrome, { gain: 0.9, soft: 0.06, f0: 0.35 });
  for (const glass of [materials.glass, materials.clear]) {
    glass.defines = { ...glass.defines, CLEAR_GLASS: '' };
    reflectRoom(glass, { gain: 1.15, soft: 0.02, f0: 0.06 });
  }
  return materials;
}

async function readCarFile(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`không tải được ${url}`);
  const buffer = await response.arrayBuffer();
  const headLength = new DataView(buffer).getUint32(0, true);
  const base = 4 + headLength;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headLength)));
  const parts = head.groups.map((group) => {
    const geometry = new THREE.BufferGeometry();
    const packed = (Type, offset, normalized) => {
      const data = new THREE.InterleavedBuffer(new Type(buffer, base + offset, group.verts * 4), 4);
      return new THREE.InterleavedBufferAttribute(data, 3, 0, normalized);
    };
    geometry.setAttribute('position', packed(Int16Array, group.pos, false));
    geometry.setAttribute('normal', packed(group.fine ? Int16Array : Int8Array, group.nrm, true));
    if (group.col >= 0) geometry.setAttribute('color', packed(Uint8Array, group.col, true));
    if (group.uv >= 0) {
      const uv = new Uint16Array(buffer, base + group.uv, group.verts * 2);
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    }
    const Index = group.wide ? Uint32Array : Uint16Array;
    geometry.setIndex(new THREE.BufferAttribute(new Index(buffer, base + group.idx, group.count), 1));
    return { role: group.role, geometry };
  });
  return { size: head.size, lamps: head.lamps, parts };
}

async function skinMaterials(kind, end, light) {
  const [map, lightMap] = await Promise.all(
    ['', '_glow'].map((suffix) =>
      new THREE.TextureLoader().loadAsync(assetUrl(`./cars/${kind}_${end}${suffix}.webp`)),
    ),
  );
  for (const texture of [map, lightMap]) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;
    texture.anisotropy = 8;
  }
  const overlay = (offset) => ({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset,
  });
  const skin = new THREE.MeshPhysicalMaterial({
    map,
    metalness: 0.25,
    roughness: 0.32,
    clearcoat: 0.8,
    clearcoatRoughness: 0.08,
    ...overlay(-2),
  });
  reflectRoom(skin, { gain: 1, soft: 0.08, f0: 0.05 });
  const glow = new THREE.MeshBasicMaterial({
    map: lightMap,
    color: '#000',
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    ...overlay(-3),
  });
  glow.userData.light = light;
  return [skin, glow];
}

function lampCenter(geometry, side, carLength) {
  const position = geometry.attributes.position;
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) * POSITION_SCALE * side <= carLength * 0.3) continue;
    sum[0] += Math.abs(position.getX(i));
    sum[1] += position.getY(i);
    sum[2] += position.getZ(i);
    count++;
  }
  if (!count) return null;
  const [x, y, z] = sum.map((total) => (total / count) * POSITION_SCALE);
  return [x, y, z + side * 0.04];
}

async function loadVinFast(kind) {
  const { size, parts, lamps } = await readCarFile(assetUrl(`./cars/${kind}.bin`));
  const [width, height, length] = size;
  const materials = carMaterials();
  const body = new THREE.Group();
  const lights = { head: [materials.head], red: [materials.red] };
  const found = {};

  const addPart = (geometry, material, renderOrder = 0, name = '') => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(POSITION_SCALE);
    mesh.renderOrder = renderOrder;
    mesh.name = name;
    body.add(mesh);
  };
  for (const { role, geometry } of parts) {
    if (role === 'face' || role === 'tail') {
      const front = role === 'face';
      const [skin, glow] = await skinMaterials(kind, front ? 'front' : 'rear', front ? 1 : 0.9);
      addPart(geometry, materials.paint, 0, role);
      addPart(geometry, skin, 2.1, role);
      addPart(geometry, glow, 2.2, role);
      lights[front ? 'head' : 'red'].push(glow);
      continue;
    }
    addPart(geometry, materials[role], role === 'glass' || role === 'clear' ? 2 : 0);
    if (role === 'head') found.front = lampCenter(geometry, 1, length);
    if (role === 'red') found.rear = lampCenter(geometry, -1, length);
  }
  return {
    body,
    size,
    paint: materials.paint,
    ...lights,
    lamps: lamps || {
      front: found.front || [width * 0.34, height * 0.5, length * 0.455],
      rear: found.rear || [width * 0.36, height * 0.56, -length * 0.46],
    },
  };
}

async function loadSampleCar() {
  const { scene: model } = await new GLTFLoader().loadAsync(assetUrl('./car.glb'));
  const materials = {};
  const hidden = [];
  model.updateMatrixWorld(true);
  model.traverse((part) => {
    if (HIDDEN_PARTS.test(part.name)) hidden.push(part);
    if (/^WheelFront[LR]$/.test(part.name)) part.quaternion.identity();
    if (part.isMesh) materials[part.material.name] = part.material;
  });
  for (const part of hidden) part.removeFromParent();

  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3()).toArray();
  model.position.set(-center.x, -bounds.min.y, -center.z);

  const paint = materials['Paint 1 Carmine'];
  paint.envMapIntensity = 1.1;
  paint.color.set('#B8080F');
  reflectRoom(paint, { gain: 1.25, soft: 0.03, f0: 0.06 });
  reflectRoom(materials['Paint 2 Carmine'], { gain: 1.1, soft: 0.12 });
  reflectRoom(materials.Mirror, { gain: 1, soft: 0.05, f0: 0.5 });
  const { glass } = carMaterials();
  glass.opacity = 0.62;
  model.traverse((part) => {
    if (!part.isMesh || part.material.name !== 'Glass') return;
    part.material = glass;
    part.renderOrder = 2;
  });

  const half = size[2] / 2;
  return {
    body: new THREE.Group().add(model),
    size,
    paint,
    head: [materials.Headlight],
    red: [materials.Brakelight],
    lamps: { front: [0.66, 0.64, half - 0.2], rear: [0.4, 0.93, -half + 0.2] },
  };
}

function addPlates(body, size, texture) {
  const half = size[2] / 2;
  const ray = new THREE.Raycaster();
  const face = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.45,
    metalness: 0,
    envMapIntensity: 0.6,
  });
  const edge = new THREE.MeshStandardMaterial({ color: '#222' });
  const plates = [
    [1, size[1] * 0.27],
    [-1, size[1] * 0.44],
  ].map(([side, y]) => {
    const reach = PLATE_POINTS.map(([dx, dy]) => {
      ray.set(new THREE.Vector3(dx, y + dy, side * (half + 1)), new THREE.Vector3(0, 0, -side));
      const [hit] = ray.intersectObject(body, true);
      return hit ? hit.point.z * side : -half;
    });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(...PLATE_SIZE), [edge, edge, edge, edge, face, face]);
    plate.position.set(0, y, side * (Math.max(...reach) + 0.012));
    if (side < 0) plate.rotation.y = Math.PI;
    return plate;
  });
  body.add(...plates);
}

function mirrorOf(body) {
  const mirror = body.clone(true);
  mirror.scale.y = -1;
  mirror.traverse((part) => {
    if (part.isMesh && part.renderOrder >= 2) part.renderOrder -= 2;
    if (part.isMesh && part.name.startsWith('Interior')) part.visible = false;
  });
  return mirror;
}

function flaresFor({ front, rear }, texture) {
  const flare = (color, [x, y, z], size, side, strength) => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        color,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    sprite.position.set(x, y, z);
    sprite.renderOrder = 3;
    sprite.userData = { side, strength, size };
    return sprite;
  };
  return [-1, 1].flatMap((side) => [
    flare('#cfe4ff', [side * front[0], front[1], front[2]], 0.95, 1, 0.85),
    flare('#ff1c08', [side * rear[0], rear[1], rear[2]], 0.8, -1, 0.6),
  ]);
}

const emptyStage = () => ({
  empty: true,
  group: new THREE.Group(),
  flares: [],
  ends: [],
  head: [],
  red: [],
  plane: clipPlane(),
  paint: { color: new THREE.Color() },
  tint: new THREE.Color(),
  size: [1.9, 1.5, 4.4],
});

export async function createGarage({ scene, camera, renderer }) {
  const plate = await plateTexture('CARVISION');
  const glow = glowTexture();
  const cars = new Map([[null, Promise.resolve(emptyStage())]]);

  async function load(kind) {
    const car = await (kind === SAMPLE_CAR ? loadSampleCar() : loadVinFast(kind));
    const { body, size, paint, head, red, lamps } = car;
    const plane = clipPlane();
    const flares = flaresFor(lamps, glow);
    body.updateMatrixWorld(true);
    addPlates(body, size, plate);
    body.traverse((part) => {
      if (part.isMesh) for (const material of [part.material].flat()) material.clippingPlanes = [plane];
    });
    const group = new THREE.Group().add(body, mirrorOf(body), ...flares);
    const ends = [];
    group.visible = false;
    group.traverse((part) => {
      if (part.name === 'face') ends.push({ part, side: 1 });
      if (part.name === 'tail') ends.push({ part, side: -1 });
    });
    scene.add(group);
    await renderer.compileAsync(group, camera, scene);
    return { group, flares, ends, plane, paint, head, red, size, tint: paint.color.clone() };
  }

  return (kind) => {
    if (!cars.has(kind)) cars.set(kind, load(kind));
    return cars.get(kind);
  };
}

export function lightCar(car, lit, flash) {
  const shine = (material, emissive, boost) => {
    const { light } = material.userData;
    if (light) material.color.setScalar(lit * light * boost);
    else material.emissiveIntensity = lit * emissive;
  };
  for (const material of car.head) shine(material, 4 + flash * 12, 1 + flash * 0.6);
  for (const material of car.red) shine(material, 2.2, 1);
}

export function aimFlares(car, towardCamera, strength, flash) {
  for (const { part, side } of car.ends) part.visible = towardCamera.z * side > -0.45;
  for (const flare of car.flares) {
    const facing = clamp(towardCamera.z * flare.userData.side, 0, 1) ** 1.6;
    flare.material.opacity = 0.55 * strength * flare.userData.strength * facing * (1 + flash);
    flare.scale.setScalar(flare.userData.size * (0.7 + 0.5 * facing + flash * 0.9));
  }
}
