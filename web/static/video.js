import { $, announce, api, el, fullName, percent, showError, upload } from './dom.js';
import { updateShowroom } from './showroom.js';
import { resultCar, state } from './state.js';

const PHASES = ['idle', 'busy', 'done'];
const POLL_MS = 700;

let latestRun = 0;

function setPhase(phase, car = null) {
  for (const name of PHASES) $(`video-${name}`).hidden = name !== phase;
  Object.assign(state.video, { phase, car: car && resultCar(car.full_name, car.kind, car.color, true) });
  updateShowroom();
}

function showProgress(done, text) {
  $('video-pct').textContent = `${Math.round(done * 100)}%`;
  $('video-step').textContent = text;
}

async function waitForCars(job, run) {
  while (true) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const { state: status, progress, cars, error } = await api(`/api/video/${job}`);
    if (run !== latestRun) return null;
    if (status === 'error') throw new Error(error);
    if (status === 'done') return cars;
    showProgress(progress, 'Finding and recognising cars');
  }
}

export async function analyzeVideo(file) {
  const run = ++latestRun;
  showError('video-err');
  showProgress(0, 'Uploading video');
  $('video-el').pause();
  setPhase('busy');
  announce('Processing video');
  try {
    const onSending = (done) => run === latestRun && showProgress(done, 'Uploading video');
    const { job } = await upload('/api/video', file, onSending);
    const cars = await waitForCars(job, run);
    if (!cars) return;
    $('video-el').src = `/api/video/${job}/result.mp4`;
    $('video-info').textContent = file.name;
    $('video-result').replaceChildren(el('div', { className: 'panel card' }, ...carList(cars)));
    setPhase('done', cars[0]);
    announce(`Done, found ${cars.length} car${cars.length === 1 ? '' : 's'}`);
  } catch (e) {
    if (run !== latestRun) return;
    showError('video-err', e.message);
    setPhase('idle');
  }
}

function carList(cars) {
  if (!cars.length) {
    return [
      el('h2', { textContent: 'No cars recognised' }),
      el('p', {
        className: 'muted',
        textContent:
          'The cars may be too small, too fast, or not among the cars CarVision knows. Close, clear footage gives better results.',
      }),
    ];
  }
  const buttons = cars.map((car) => carButton(car, () => select(car)));
  const mark = (car) => buttons.forEach((button, i) => button.setAttribute('aria-pressed', cars[i] === car));
  const select = (car) => {
    const [minutes, seconds] = car.time.split(':').map(Number);
    $('video-el').currentTime = minutes * 60 + seconds;
    $('video-el').play();
    mark(car);
    setPhase('done', car);
  };
  mark(cars[0]);
  return [
    el('h2', { textContent: `Found ${cars.length} car${cars.length === 1 ? '' : 's'}` }),
    el('p', { className: 'muted', textContent: 'Click a car to jump to that moment.' }),
    el('div', { className: 'cars' }, ...buttons),
  ];
}

function carButton(car, onclick) {
  return el(
    'button',
    { 'aria-label': `${fullName(car)}, jump to ${car.time}`, onclick },
    el('img', { src: car.thumb, alt: '' }),
    el(
      'span',
      {},
      el('h3', { textContent: fullName(car) }),
      el(
        'span',
        { className: 't' },
        el('i', { className: 'chip', style: `--c:${car.color.hex}` }),
        `${car.time}, ${car.color.name}`,
      ),
    ),
    el('span', { className: 'c', textContent: percent(car.confidence) }),
  );
}

export function setupVideo() {
  $('video-file').onchange = ({ target }) => {
    const [file] = target.files;
    if (file) analyzeVideo(file);
    target.value = '';
  };
}
