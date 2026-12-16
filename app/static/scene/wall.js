import * as THREE from 'three';
import { ease } from './math.js';
import { COLUMNS, FULL_TURN, RADIUS, ROWS, shared, TILE_ANGLE, TILE_HEIGHT, WALL_FOOT } from './room.js';

const SLOTS = COLUMNS * ROWS;
const CARD_SIZE = [1.78, 1.17];
const SEARCH_SPEED = 2.1;
const IDLE_SPEED = 0.012;
const INSTANT = 1e3;
const COLOR = 0;
const FRAME = 1;
const HAS_PHOTO = 2;
const PHOTO = 3;

const assetUrl = (name) => new URL(name, import.meta.url).href;
const cellOf = (slot) => [Math.floor(slot / ROWS), slot % ROWS];
const heatIndex = (slot) => {
  const [column, row] = cellOf(slot);
  return (row * COLUMNS + column) * 4;
};

function cardMesh() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: shared.uAtlas,
      uGrid: shared.uGrid,
      uSlot: { value: 0 },
      uOn: { value: 0 },
      uSure: { value: 1 },
    },
    transparent: true,
    vertexShader: `
      varying vec2 vU;
      void main() {
        vU = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D uAtlas;
      uniform vec2 uGrid;
      uniform float uSlot, uOn, uSure;
      varying vec2 vU;
      void main() {
        vec2 size = vec2(${CARD_SIZE}), corner = abs(vU - .5) * size - size * .5 + .07;
        float edge = length(max(corner, 0.)) + min(max(corner.x, corner.y), 0.) - .07, aa = fwidth(edge);
        vec2 q = clamp((vU - .5) * 1.04 + .5, .008, .992);
        vec2 slot = vec2(mod(uSlot, uGrid.x), floor(uSlot / uGrid.x));
        vec3 photo = textureLod(uAtlas, (slot + vec2(q.x, 1. - q.y)) / uGrid, 0.).rgb;
        vec3 faded = mix(vec3(dot(photo, vec3(.3, .6, .1))), photo, .55);
        vec3 rimColor = mix(vec3(.80, .82, .84), vec3(1., .57, .025), uSure);
        float rim = smoothstep(-.040 - aa, -.040 + aa, edge);
        vec3 color = mix(mix(faded, photo, uSure), rimColor, rim);
        gl_FragColor = vec4(color, (1. - smoothstep(-aa, aa, edge)) * uOn);
        #include <colorspace_fragment>
      }`,
  });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(...CARD_SIZE), material);
  card.renderOrder = 4;
  card.visible = false;
  return card;
}

async function loadAtlas() {
  const [layout, atlas] = await Promise.all([
    fetch(assetUrl('./kho.json')).then((response) => response.json()),
    new THREE.TextureLoader().loadAsync(assetUrl('./kho.webp')),
  ]);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.flipY = false;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.anisotropy = 4;
  shared.uAtlas.value = atlas;
  shared.uGrid.value.set(layout.cols, layout.rows);
  return layout;
}

export async function createWall(scene) {
  const { names, brands } = await loadAtlas();
  const heat = new Float32Array(SLOTS * 4);
  const heatMap = new THREE.DataTexture(heat, COLUMNS, ROWS, THREE.RGBAFormat, THREE.FloatType);
  const colorGoal = new Float32Array(SLOTS);
  const frameGoal = new Float32Array(SLOTS);
  shared.uHeat.value = heatMap;
  for (let slot = 0; slot < SLOTS; slot++) {
    heat[heatIndex(slot) + HAS_PHOTO] = 1;
    heat[heatIndex(slot) + PHOTO] = slot % names.length;
  }

  const card = cardMesh();
  const cardOn = card.material.uniforms.uOn;
  scene.add(card);

  let angle = 0;
  let goal = 0;
  let speed = 0;
  let searching = false;
  let chosen = -1;
  let nextTwinkle = 0;

  const tileAngle = (slot) => (cellOf(slot)[0] + 0.5) * TILE_ANGLE;

  function tilePosition() {
    const direction = tileAngle(chosen) - angle;
    return {
      direction,
      x: Math.sin(direction),
      y: WALL_FOOT + (ROWS - cellOf(chosen)[1] - 0.5) * TILE_HEIGHT,
      z: Math.cos(direction),
    };
  }

  function turn(dt, snap) {
    if (searching) {
      speed = ease(speed, SEARCH_SPEED, 3, dt);
      angle += speed * dt;
      goal = angle + speed * 0.35;
    } else {
      if (chosen < 0) goal += dt * IDLE_SPEED;
      const before = angle;
      angle = snap ? goal : ease(angle, goal, 2.3, dt);
      speed = dt ? Math.abs(angle - before) / dt : 0;
    }
    shared.uSpin.value = angle;
    shared.uBlur.value = Math.min(1, Math.max(0, speed - 0.25) * 0.42);
  }

  function twinkle(dt) {
    nextTwinkle -= dt;
    if (nextTwinkle >= 0) return;
    nextTwinkle = searching ? 0.03 : 1.1;
    for (let i = searching ? 7 : 1; i > 0; i--) {
      const slot = Math.floor(Math.random() * names.length);
      if (colorGoal[slot] < 0.5) heat[heatIndex(slot) + COLOR] = searching ? 0.85 : 0.75;
    }
  }

  function fadeTiles(dt, snap) {
    for (let slot = 0; slot < SLOTS; slot++) {
      const i = heatIndex(slot);
      const fade = colorGoal[slot] > heat[i + COLOR] ? 3.2 : searching ? 5 : 0.75;
      heat[i + COLOR] = ease(heat[i + COLOR], colorGoal[slot], snap ? INSTANT : fade, dt);
      heat[i + FRAME] = ease(heat[i + FRAME], frameGoal[slot], snap ? INSTANT : 5, dt);
    }
    heatMap.needsUpdate = true;
  }

  function moveCard(dt, snap, wanted, tilt) {
    const show = wanted && chosen >= 0 && speed < 0.5;
    cardOn.value = ease(cardOn.value, show ? 1 : 0, snap ? INSTANT : 5, dt);
    card.visible = cardOn.value > 0.01;
    if (chosen < 0) return;
    const { direction, x, y, z } = tilePosition();
    const distance = RADIUS - 0.05 - 0.75 * cardOn.value;
    card.position.set(x * distance, y, z * distance);
    card.rotation.set(0, direction + Math.PI + tilt * 0.1, 0);
    card.scale.setScalar(1 + 0.06 * cardOn.value);
  }

  function clear() {
    searching = false;
    chosen = -1;
    colorGoal.fill(0);
    frameGoal.fill(0);
  }

  return {
    get searching() {
      return searching;
    },
    get turning() {
      return !searching && speed > 0.2;
    },
    get tile() {
      return chosen >= 0 ? tilePosition() : null;
    },
    update(dt, { snap, showCard, tilt }) {
      turn(dt, snap);
      twinkle(dt);
      fadeTiles(dt, snap);
      moveCard(dt, snap, showCard, tilt);
    },
    search() {
      clear();
      searching = true;
    },
    find(name, sure, stopAt) {
      clear();
      const slot = names.indexOf(name);
      if (slot < 0) {
        goal = angle;
        return;
      }
      chosen = slot;
      card.material.uniforms.uSlot.value = slot;
      card.material.uniforms.uSure.value = sure ? 1 : 0;
      brands.forEach((brand, i) => {
        if (brand === brands[slot]) colorGoal[i] = sure ? 0.55 : 0.25;
      });
      colorGoal[slot] = 1;
      frameGoal[slot] = sure ? 1 : 0;
      const target = tileAngle(slot) - stopAt;
      goal = target + Math.ceil((angle + 0.5 - target) / FULL_TURN) * FULL_TURN;
    },
    light(chosenBrands, stopAt) {
      clear();
      brands.forEach((brand, i) => {
        if (chosenBrands.includes(brand)) colorGoal[i] = 1;
      });
      const first = brands.indexOf(chosenBrands[0]);
      if (first < 0) return;
      const last = brands.lastIndexOf(chosenBrands[0]);
      const target = (tileAngle(first) + tileAngle(last)) / 2 - stopAt;
      goal = target + Math.round((angle - target) / FULL_TURN) * FULL_TURN;
    },
  };
}
