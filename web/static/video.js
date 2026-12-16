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
    showProgress(progress, 'Đang tìm và nhận diện xe');
  }
}

export async function analyzeVideo(file) {
  const run = ++latestRun;
  showError('video-err');
  showProgress(0, 'Đang gửi video');
  $('video-el').pause();
  setPhase('busy');
  announce('Đang xử lý video');
  try {
    const onSending = (done) => run === latestRun && showProgress(done, 'Đang gửi video');
    const { job } = await upload('/api/video', file, $('model').value, onSending);
    const cars = await waitForCars(job, run);
    if (!cars) return;
    $('video-el').src = `/api/video/${job}/result.mp4`;
    $('video-info').textContent = file.name;
    $('video-result').replaceChildren(el('div', { className: 'panel card' }, ...carList(cars)));
    setPhase('done', cars[0]);
    announce(`Xong, nhận ra ${cars.length} xe`);
  } catch (e) {
    if (run !== latestRun) return;
    showError('video-err', e.message);
    setPhase('idle');
  }
}

function carList(cars) {
  if (!cars.length) {
    return [
      el('h2', { textContent: 'Chưa nhận ra xe nào' }),
      el('p', {
        className: 'muted',
        textContent:
          'Xe có thể quá nhỏ, quá nhanh, hoặc không nằm trong các loại đã học. Video quay gần và rõ xe sẽ cho kết quả tốt hơn.',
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
    el('h2', { textContent: `Nhận ra ${cars.length} xe` }),
    el('p', { className: 'muted', textContent: 'Bấm vào một xe để tua tới đoạn đó.' }),
    el('div', { className: 'cars' }, ...buttons),
  ];
}

function carButton(car, onclick) {
  return el(
    'button',
    { 'aria-label': `${fullName(car)}, tua tới ${car.time}`, onclick },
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
