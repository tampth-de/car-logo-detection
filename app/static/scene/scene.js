import * as THREE from 'three';
import { aimFlares, createGarage, lightCar, SAMPLE_CAR } from './cars.js';
import { clamp, ease, lerp, radians } from './math.js';
import { addRoom, RADIUS, shared, studioLight } from './room.js';
import { createWall } from './wall.js';

const VIEWS = {
  photo: { az: -30, el: 7, dist: 7.2, y: 0.78, fov: 36 },
  result: { az: -32, el: 8, dist: 7.6, y: 0.74, fov: 36 },
  video: { az: 205, el: 9, dist: 7.8, y: 0.8, fov: 40 },
  compare: { az: 84, el: 5, dist: 8.4, y: 0.8, fov: 36 },
  room: { az: -12, el: 5, dist: 8.6, y: 1.9, fov: 42 },
  tile: { az: -12, el: 0, dist: 5.6, y: 0, fov: 34 },
};
const TILE_STOPS_AT = radians(168);
const TILE_STOPS_BESIDE_CAR = radians(143);
const CAMERA_LIMIT = RADIUS - 0.8;
const SWAP_SECONDS = 1.3;
const IDLE_MS = 15000;
const INSTANT = 1e3;
const UNCLIPPED = 1e4;

function lightBlade() {
  const material = new THREE.ShaderMaterial({
    uniforms: { uOn: { value: 0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vU;
      void main() {
        vU = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 vU;
      uniform float uOn;
      void main() {
        float x = abs(vU.x), fade = 1. - smoothstep(.5, 1., abs(vU.y));
        vec3 light = vec3(1., .62, .08) * exp(-x * 7.) * .6 + vec3(1., .92, .68) * exp(-x * 60.) * 1.5;
        gl_FragColor = vec4(light * fade * uOn, 1.);
      }`,
  });
  const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 3.8), material);
  blade.renderOrder = 6;
  blade.visible = false;
  return blade;
}

export async function createScene(canvas) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x000000, 1);
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
  const keyLight = new THREE.DirectionalLight('#fff6ea', 1);
  const rimLight = new THREE.DirectionalLight('#dfe8ff', 1);
  const blade = lightBlade();
  keyLight.position.set(1.5, 7, 2);
  rimLight.position.set(-6, 3, -3);
  scene.environment = studioLight(renderer);
  scene.add(keyLight, rimLight, blade);
  addRoom(scene);

  const wall = await createWall(scene);
  const getCar = await createGarage({ scene, camera, renderer });

  let car = await getCar(SAMPLE_CAR);
  let leaving = null;
  let swap = 1;
  let wantedKind = SAMPLE_CAR;
  car.group.visible = true;

  const want = { view: 'photo', calm: true, x: 0.5, y: 0.5, zoom: 1 };
  const shot = { az: -78, el: 4, dist: 5.4, fov: VIEWS.photo.fov, targetX: 0, targetY: 0.6, targetZ: 0 };
  const frame = { x: want.x, y: want.y, zoom: want.zoom };
  const orbit = { az: 0, el: 0, held: false };
  const aim = { x: 0, y: 0 };
  const cameraRight = new THREE.Vector3();
  const towardCamera = new THREE.Vector3();
  const load = { quality: Math.min(devicePixelRatio || 1, 1.5), frames: 0, average: 0 };

  let width = 0;
  let height = 0;
  let time = 0;
  let flash = 0;
  let fps = 60;
  let previousFrame = 0;
  let lastTouch = 0;
  let animation = 0;
  let paused = false;

  const measureAgain = () => {
    load.frames = load.average = 0;
  };
  const carsOnStage = () => (leaving ? [car, leaving] : [car]);

  function resize() {
    width = canvas.clientWidth || innerWidth;
    height = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(load.quality);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
  }

  function cameraGoal() {
    const view = VIEWS[want.view];
    const { tile } = wall;
    if (want.view === 'tile' && tile) {
      return {
        targetX: tile.x * CAMERA_LIMIT,
        targetY: tile.y,
        targetZ: tile.z * CAMERA_LIMIT,
        dist: view.dist,
      };
    }
    const [, carHeight, carLength] = car.size;
    return {
      targetX: 0,
      targetY: view.y * Math.max(1, carHeight / 1.5),
      targetZ: 0,
      dist: view.dist * Math.max(carLength / 4.4, carHeight / 1.55, 1),
    };
  }

  function moveCamera(dt, snap) {
    const view = VIEWS[want.view];
    const nearestAz = view.az + Math.round((shot.az - view.az) / 360) * 360;
    const goal = { ...cameraGoal(), el: view.el, fov: view.fov, az: nearestAz };
    for (const key in goal) shot[key] = ease(shot[key], goal[key], snap ? INSTANT : 1.9, dt);
    for (const key in frame) frame[key] = ease(frame[key], want[key], snap ? INSTANT : 2.6, dt);
    if (!orbit.held) {
      orbit.az = ease(orbit.az, 0, 0.22, dt);
      orbit.el = ease(orbit.el, 0, 0.22, dt);
    }

    const drift = still || want.view === 'tile' ? 0 : Math.sin(time * 0.16) * 5;
    const az = radians(shot.az + orbit.az + drift + aim.x * 4);
    const el = radians(clamp(shot.el + orbit.el + aim.y * 2, 1.6, 38));
    const distance = shot.dist / frame.zoom;
    const target = new THREE.Vector3(shot.targetX, shot.targetY, shot.targetZ);
    camera.position
      .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
      .multiplyScalar(distance)
      .add(target);
    camera.fov = shot.fov;

    const outside = Math.hypot(camera.position.x, camera.position.z) / CAMERA_LIMIT;
    if (outside > 1) {
      camera.position.x /= outside;
      camera.position.z /= outside;
      const widen = distance / camera.position.distanceTo(target);
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(radians(shot.fov / 2)) * widen));
    }
    camera.lookAt(target);
    camera.setViewOffset(width, height, (0.5 - frame.x) * width, (0.5 - frame.y) * height, width, height);
    camera.updateMatrixWorld();
  }

  function setLights(dt, snap) {
    const t = snap ? 9 : time;
    const lit = t < 0.25 ? 0 : t < 0.4 ? 0.5 : t < 0.5 ? 0.12 : Math.min(1, 0.12 + (t - 0.5) * 1.4);
    shared.uLit.value = lit;
    shared.uReveal.value = Math.max(0, t - 0.7) * 2.6;
    keyLight.intensity = lit * 2.3;
    rimLight.intensity = lit * 0.9;
    scene.environmentIntensity = 0.05 + lit * 0.95;
    flash = ease(flash, 0, 2.6, dt);
    for (const each of carsOnStage()) {
      lightCar(each, lit, flash);
      each.paint.color.lerp(each.tint, 1 - Math.exp(-(snap ? INSTANT : 4) * dt));
    }
  }

  function swapCars(dt, snap) {
    if (swap < 1) swap = snap ? 1 : Math.min(1, swap + dt / SWAP_SECONDS);
    const moving = swap < 1;
    const eased = swap * swap * (3 - 2 * swap);
    const edge = lerp(-3.5, 3.5, eased);
    const from = leaving || car;
    cameraRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    car.plane.normal.copy(cameraRight).negate();
    car.plane.constant = moving ? edge : UNCLIPPED;
    if (leaving) {
      leaving.plane.normal.copy(cameraRight);
      leaving.plane.constant = moving ? -edge : UNCLIPPED;
      if (!moving) {
        leaving.group.visible = false;
        leaving = null;
      }
    }
    shared.uHalf.value.set(
      lerp(from.size[0], car.size[0], eased) / 2 - 0.14,
      lerp(from.size[2], car.size[2], eased) / 2 - 0.16,
    );
    shared.uCar.value = lerp(from.empty ? 0 : 1, car.empty ? 0 : 1, eased);
    blade.visible = moving && !(from.empty && car.empty);
    blade.material.uniforms.uOn.value = Math.sin(Math.PI * Math.min(1, swap * 1.02)) ** 0.5;
    blade.position.copy(cameraRight).multiplyScalar(edge).setY(1.2);
    blade.quaternion.copy(camera.quaternion);
  }

  function setFlares() {
    towardCamera.copy(camera.position).normalize();
    const lit = shared.uLit.value;
    aimFlares(car, towardCamera, leaving ? lit * swap : lit, flash);
    if (leaving) aimFlares(leaving, towardCamera, lit * (1 - swap), flash);
  }

  function render(dt, snap = false) {
    time += dt;
    wall.update(dt, { snap, showCard: want.view === 'tile', tilt: aim.x });
    moveCamera(dt, snap);
    setLights(dt, snap);
    swapCars(dt, snap);
    setFlares();
    renderer.render(scene, camera);
  }

  function lowerQualityIfSlow(seconds, rate) {
    if (!want.calm || swap < 1 || wall.searching) {
      measureAgain();
      return;
    }
    if (++load.frames <= 20 || seconds >= 0.5) return;
    load.average = load.average * 0.95 + seconds * 0.05;
    if (load.frames > 70 && load.average > 1 / rate + 0.012 && load.quality > 0.6) {
      load.quality = Math.max(0.6, load.quality * 0.8);
      measureAgain();
      resize();
    }
  }

  function loop(now) {
    animation = requestAnimationFrame(loop);
    const idle = now - lastTouch > IDLE_MS;
    const rate = swap < 1 || wall.turning ? 60 : idle ? Math.min(fps, 30) : fps;
    if (now - previousFrame < 1000 / rate - 2) return;
    const seconds = (now - previousFrame) / 1000;
    previousFrame = now;
    lowerQualityIfSlow(seconds, rate);
    render(Math.min(seconds, 0.05));
  }

  function refresh() {
    if (performance.now() - lastTouch > IDLE_MS) measureAgain();
    lastTouch = performance.now();
    if (!animation) render(0.016, true);
  }

  function wake() {
    const run = !paused && !still && !document.hidden;
    if (run && !animation) {
      previousFrame = performance.now();
      measureAgain();
      animation = requestAnimationFrame(loop);
    }
    if (!run && animation) {
      cancelAnimationFrame(animation);
      animation = 0;
    }
    if (!run && !document.hidden) render(0.016, true);
  }

  resize();
  await renderer.compileAsync(scene, camera);
  new ResizeObserver(() => {
    resize();
    refresh();
  }).observe(canvas);
  document.addEventListener('visibilitychange', wake);
  wake();

  return {
    get paused() {
      return paused || still;
    },
    set(changes) {
      Object.assign(want, changes);
      refresh();
    },
    async car(kind, color) {
      wantedKind = kind;
      let next;
      try {
        next = await getCar(kind);
      } catch (e) {
        console.info(e.message);
        return;
      }
      if (wantedKind !== kind) return;
      if (color) next.tint.set(color);
      if (next !== car) {
        if (leaving) leaving.group.visible = false;
        leaving = car;
        car = next;
        car.paint.color.copy(car.tint);
        car.group.visible = true;
        swap = 0;
        measureAgain();
      }
      refresh();
    },
    search() {
      wall.search();
      refresh();
    },
    find(name, sure = true) {
      wall.find(name, sure, want.view === 'result' ? TILE_STOPS_BESIDE_CAR : TILE_STOPS_AT);
      refresh();
    },
    brands(names) {
      wall.light(names, radians(VIEWS[want.view].az + 180));
      refresh();
    },
    follow(y) {
      want.y = frame.y = y;
      refresh();
    },
    aim(x, y) {
      aim.x = x;
      aim.y = y;
      refresh();
    },
    hold(held) {
      orbit.held = held;
    },
    drag(dx, dy) {
      orbit.az -= dx * 0.35;
      orbit.el = clamp(orbit.el + dy * 0.18, -10, 30);
      refresh();
    },
    flash() {
      flash = 1;
    },
    limit(framesPerSecond) {
      if (framesPerSecond !== fps) measureAgain();
      fps = framesPerSecond;
    },
    pause(on) {
      paused = on;
      wake();
    },
  };
}
