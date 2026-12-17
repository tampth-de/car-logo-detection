import { CENTERED, fitTo } from '/scene/fit.js';
import { $, announce, el } from './dom.js';
import { state } from './state.js';

const COMPARE_CAR = { kind: 'vf7', color: '#B8080F' };
const ICONS = {
  previous: '<path d="M12.5 4l-6 6 6 6"/>',
  next: '<path d="M7.5 4l6 6-6 6"/>',
  play: '<path d="M6 4l10 6-10 6z" fill="currentColor"/>',
  pause: '<path d="M6 4v12M14 4v12"/>',
};

const wide = matchMedia('(min-width: 1001px)');
let scene = null;
let wallKey = '';
let refreshKit = () => {};

const visibleBay = () =>
  [...document.querySelectorAll('[data-car]')].find((bay) => bay.offsetParent && bay.offsetHeight > 110);

function currentShot() {
  const { phase, car } = state[state.tab] ?? {};
  if (phase === 'busy') {
    return { view: 'room', car: null, focus: true, wallKey: 'busy', moveWall: () => scene.search() };
  }
  if (phase === 'done' && car) {
    return {
      view: car.exact ? 'result' : 'tile',
      car: car.exact ? car : null,
      focus: true,
      wallKey: `${car.label}|${car.sure}`,
      moveWall: () => scene.find(car.label, car.sure),
    };
  }
  if (state.tab === 'compare') {
    const brands = [$('cmp-a').value, $('cmp-b').value];
    const withCar = brands.includes('VinFast');
    return {
      view: withCar ? 'compare' : 'room',
      car: withCar ? COMPARE_CAR : null,
      wallKey: brands.join('|'),
      moveWall: () => scene.brands(brands),
    };
  }
  return { view: state.tab, car: state.sample, wallKey: '', moveWall: () => scene.find(null) };
}

function placeFor(view) {
  const bay = visibleBay();
  if (!bay) return CENTERED;
  const place = fitTo(bay.getBoundingClientRect(), view);
  if (wide.matches) place.y += scrollY / innerHeight;
  return place;
}

export function updateShowroom() {
  const { tab, photo } = state;
  const busy = state[tab]?.phase === 'busy';
  const shot = currentShot();
  $('photo-view').classList.toggle('solo', photo.phase !== 'idle' && !photo.car?.exact);
  $('shade').style.opacity = shot.focus ? 0.12 : tab === 'compare' && wide.matches ? 0.3 : 1;
  if (!scene) return;

  scene.limit(busy ? 30 : 60);
  scene.set({ view: shot.view, calm: !busy, ...(busy ? CENTERED : placeFor(shot.view)) });
  scene.car(shot.car?.kind ?? null, shot.car?.color);
  if (shot.wallKey !== wallKey) {
    wallKey = shot.wallKey;
    shot.moveWall();
  }
  refreshKit();
}

export const flashLights = () => scene?.flash();

const drawIcon = (name) =>
  `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const kitButton = (label, props, onclick) =>
  el('button', { title: label, 'aria-label': label, ...props, onclick });

function buildKit() {
  const { info, sample } = state;
  const kinds = Object.keys(info.garage);
  const name = el('b');

  const turn = (step) => {
    sample.kind = kinds[(kinds.indexOf(sample.kind) + step + kinds.length) % kinds.length];
    announce(info.garage[sample.kind]);
    updateShowroom();
  };
  const arrow = (label, icon, step) =>
    kitButton(label, { className: 'swap', innerHTML: drawIcon(icon) }, () => turn(step));
  const dots = Object.entries(info.paints).map(([paint, hex]) => {
    const dot = kitButton(`Paint it ${paint.toLowerCase()}`, { value: hex }, () => {
      sample.color = hex;
      updateShowroom();
    });
    dot.append(el('i', { style: `--c:${hex}` }));
    return dot;
  });
  const stop = kitButton('', { className: 'stop' }, () => {
    scene.pause(!scene.paused);
    refreshKit();
  });

  $('kit').append(
    arrow('Previous car', 'previous', -1),
    name,
    arrow('Next car', 'next', 1),
    el('span', { className: 'sep' }),
    ...dots,
    stop,
  );
  refreshKit = () => {
    name.textContent = info.garage[sample.kind];
    for (const dot of dots) dot.setAttribute('aria-pressed', dot.value === sample.color);
    stop.innerHTML = drawIcon(scene.paused ? 'play' : 'pause');
    stop.title = scene.paused ? 'Resume background motion' : 'Pause background motion';
    stop.setAttribute('aria-label', stop.title);
  };
}

function bindPointer() {
  for (const bay of document.querySelectorAll('[data-car]')) {
    bay.onpointerdown = (e) => {
      if (e.target.closest('.kit')) return;
      bay.setPointerCapture(e.pointerId);
      scene.hold(true);
      for (const hint of document.querySelectorAll('.hint')) hint.classList.add('off');
    };
    bay.onpointermove = (e) => {
      if (bay.hasPointerCapture(e.pointerId)) scene.drag(e.movementX, e.movementY);
    };
    bay.onpointerup = bay.onpointercancel = () => scene.hold(false);
  }
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || scene.paused) return;
    scene.aim((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  });
}

function followScroll() {
  const bay = !wide.matches && visibleBay();
  if (!bay) return;
  const { top, height } = bay.getBoundingClientRect();
  scene.follow(Math.max(-0.8, (top + height * 0.5) / innerHeight));
}

export async function openShowroom(ready) {
  const canvas = $('scene');
  try {
    const opening = import('/scene/scene.js').then(({ createScene }) => createScene(canvas));
    [scene] = await Promise.all([opening, ready]);
    canvas.classList.add('on');
    document.body.classList.add('has3d');
    buildKit();
    bindPointer();
    addEventListener('scroll', followScroll, { passive: true });
    updateShowroom();
  } catch (e) {
    console.info('Could not open the 3D scene:', e.message);
    document.body.classList.add('no3d');
    canvas.remove();
  }
}

addEventListener('resize', updateShowroom);
