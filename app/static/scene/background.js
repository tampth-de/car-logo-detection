import { CENTERED, fitTo } from './fit.js';
import { clamp } from './math.js';

const POLL_MS = 150;
const BUSY_AFTER_POLLS = 2;
const VIEWS_WITH_SEARCH = ['photo', 'result', 'tile', 'video'];

const page = parent.document;
const canvas = document.getElementById('scene');
const visible = (selector) => [...page.querySelectorAll(selector)].find((node) => node.offsetParent);

let config = { view: 'photo', kind: 'sieu_xe', color: '#B8080F', moving: true };
let runningPolls = 0;
let shownState = '';
let shownWall = '';

function readConfig() {
  const text = visible('.scene-cfg')?.textContent;
  if (text) config = JSON.parse(text);
}

function placeFor(view) {
  const bay = view !== 'room' && visible('.carbay');
  if (!bay) return CENTERED;
  const place = fitTo(bay.getBoundingClientRect(), view);
  return { ...place, y: clamp(place.y, -0.8, 1.1) };
}

function moveWall(scene, busy) {
  const { find, sure, brands } = config;
  const key = busy ? 'busy' : JSON.stringify([find, sure, brands]);
  if (key === shownWall) return;
  shownWall = key;
  if (busy) scene.search();
  else if (brands) scene.brands(brands);
  else scene.find(find, sure);
  if (find && !busy) scene.flash();
}

function sync(scene) {
  const running = page.querySelector('.stApp')?.getAttribute('data-test-script-state') === 'running';
  runningPolls = running ? runningPolls + 1 : 0;
  const busy = runningPolls > BUSY_AFTER_POLLS && VIEWS_WITH_SEARCH.includes(config.view);
  if (!busy) readConfig();

  const view = busy ? 'room' : config.view;
  const place = placeFor(view);
  const next = JSON.stringify([view, place, config, busy]);
  if (next === shownState) return;
  shownState = next;
  scene.limit(busy ? 30 : 60);
  scene.set({ view, calm: !busy, ...place });
  scene.car(busy ? null : config.kind, config.color);
  scene.pause(!config.moving);
  moveWall(scene, busy);
}

function bindPointer(scene) {
  const stop = new AbortController();
  let held = false;
  const on = (type, handler) => page.addEventListener(type, handler, { signal: stop.signal, passive: true });
  addEventListener('pagehide', () => stop.abort());
  on('pointerdown', (e) => {
    held = Boolean(e.target.closest?.('.carbay'));
    if (held) scene.hold(true);
  });
  on('pointerup', () => {
    held = false;
    scene.hold(false);
  });
  on('pointermove', (e) => {
    if (held) scene.drag(e.movementX, e.movementY);
    else if (e.pointerType === 'mouse' && !scene.paused) {
      scene.aim((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    }
  });
}

try {
  const { createScene } = await import('./scene.js');
  const scene = await createScene(canvas);
  canvas.classList.add('on');
  bindPointer(scene);
  sync(scene);
  setInterval(() => sync(scene), POLL_MS);
} catch (e) {
  console.info('Could not open the 3D scene:', e.message);
  canvas.remove();
  document.body.classList.add('no3d');
}
