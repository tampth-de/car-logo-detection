import { compareWith } from './compare.js';
import { $, announce, capitalize, el, fullName, percent, showError, upload } from './dom.js';
import { flashLights, updateShowroom } from './showroom.js';
import { resultCar, state } from './state.js';
import { openTab } from './tabs.js';

const GALLERY_COUNT = 3;
const carCount = (n) => `${n} car${n === 1 ? '' : 's'}`;

let result = null;
let latestRun = 0;

const details = (title, open, ...content) =>
  el('details', { open }, el('summary', { textContent: title }), ...content);

const row = (title, ...value) => el('div', {}, el('dt', { textContent: title }), el('dd', {}, ...value));

function setBusy(busy) {
  $('photo-stage').classList.toggle('busy', busy);
  $('photo-lane').hidden = !busy;
}

function setPhase(phase, car = null) {
  Object.assign(state.photo, { phase, car });
  updateShowroom();
}

function clearMatch() {
  $('cap').hidden = true;
  $('more').replaceChildren();
}

function showMatch(car, certain) {
  clearMatch();
  $('cap').hidden = certain;
  $('cap').replaceChildren(`${fullName(car)} `, el('b', { textContent: percent(car.prob) }));
  if (car.brand === 'VinFast') return;
  const src = `/scene/photos/${state.wall.names.indexOf(car.name)}.webp`;
  const alt = `Another photo of the ${fullName(car)}`;
  $('more').append(...Array.from({ length: GALLERY_COUNT }, () => el('img', { src, alt })));
}

function clearBoxes() {
  for (const box of $('frame').querySelectorAll('.box')) box.remove();
}

export async function recognize(file) {
  if (!file.type.startsWith('image/')) {
    showError('photo-err', 'This file is not an image. Use JPG, PNG or WebP.');
    updateShowroom();
    return;
  }
  const run = ++latestRun;
  showError('photo-err');
  showWaiting(file);
  try {
    const data = await upload('/api/recognize', file);
    if (run !== latestRun) return;
    result = data;
    setBusy(false);
    drawResult(0, true);
    flashLights();
    const found = data.found ? carCount(data.vehicles.length) : 'No car found, used the whole photo';
    $('photo-info').textContent = `${found}, ${data.seconds.toLocaleString('en')} s`;
  } catch (e) {
    if (run !== latestRun) return;
    showError('photo-err', e.message);
    resetPhoto();
  }
}

function showWaiting(file) {
  const img = $('photo-img');
  URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(file);
  img.onload = () => $('frame').style.setProperty('--ratio', img.naturalWidth / img.naturalHeight);
  clearBoxes();
  $('photo-drop').hidden = true;
  $('photo-view').hidden = false;
  $('photo-info').textContent = 'Recognising';
  $('photo-result').replaceChildren(
    el(
      'div',
      { className: 'panel wait busy' },
      el('p', { textContent: 'Looking at the car' }),
      el('div', { className: 'lane' }),
    ),
  );
  clearMatch();
  setBusy(true);
  announce('Recognising');
  scrollTo(0, 0);
  setPhase('busy');
}

function resetPhoto() {
  latestRun++;
  result = null;
  setBusy(false);
  $('photo-view').hidden = true;
  $('photo-drop').hidden = false;
  $('photo-result').replaceChildren();
  setPhase('idle');
}

function drawBoxes(chosen, fresh) {
  clearBoxes();
  $('frame').classList.toggle('fresh', fresh);
  if (!result.found) return;
  result.vehicles.forEach((vehicle, i) => {
    const [left, top, width, height] = vehicle.box.map((value) => `${value * 100}%`);
    $('frame').append(
      el('button', {
        className: 'box',
        style: `left:${left};top:${top};width:${width};height:${height}`,
        'data-n': i + 1,
        'aria-label': `Xe ${i + 1}: ${fullName(vehicle.top[0])}`,
        'aria-pressed': i === chosen,
        onclick: () => drawResult(i),
      }),
    );
  });
}

function vehiclePicker(chosen) {
  const buttons = result.vehicles.map((vehicle, i) =>
    el(
      'button',
      { 'aria-pressed': i === chosen, onclick: () => drawResult(i) },
      el('img', { src: vehicle.thumb, alt: '' }),
      `Xe ${i + 1}`,
    ),
  );
  return el('div', { className: 'who' }, ...buttons);
}

function headline(best) {
  return [
    el(
      'div',
      { className: 'name' },
      el(
        'div',
        {},
        el('p', { textContent: best.brand }),
        el('h2', { className: best.model.length > 11 ? 'long' : '', textContent: best.model }),
      ),
      el('div', { className: 'score' }, el('b', { textContent: percent(best.prob) }), 'confidence'),
    ),
    el('div', { className: 'track', style: `--p:${best.prob * 100}%` }, el('div', { className: 'lane' })),
  ];
}

function unsureNote() {
  return [
    el(
      'div',
      { className: 'note' },
      el('b', { textContent: 'Not sure what this car is' }),
      'It may not be one of the cars CarVision knows, or the photo may be unclear. Try a sharper photo taken from the front at an angle.',
    ),
  ];
}

function tileStyle(name) {
  const { names, cols, rows } = state.wall;
  const slot = names.indexOf(name);
  const x = ((slot % cols) / (cols - 1)) * 100;
  const y = (Math.floor(slot / cols) / (rows - 1)) * 100;
  return `--cols:${cols};--rows:${rows};background-position:${x}% ${y}%`;
}

function tilePicture(car, onPick) {
  const props = { className: 'pic', style: tileStyle(car.name) };
  if (!onPick) return el('span', props);
  return el('button', { ...props, 'aria-label': `Show the ${fullName(car)} on the wall`, onclick: onPick });
}

function candidateList(candidates, onPick) {
  const pick = (chosen) => {
    pictures.forEach((picture, i) => picture.setAttribute('aria-pressed', i === chosen));
    onPick(candidates[chosen]);
  };
  const pictures = candidates.map((car, i) => tilePicture(car, onPick && (() => pick(i))));
  if (onPick) pictures[0].setAttribute('aria-pressed', true);
  const items = candidates.map((car, i) =>
    el(
      'li',
      { style: `--p:${car.prob * 100}%` },
      pictures[i],
      el('span', { textContent: fullName(car) }),
      el('span', { className: 'n', textContent: percent(car.prob) }),
      el('i', { 'aria-hidden': 'true' }),
    ),
  );
  return el('ol', { className: 'alts' }, ...items);
}

function brandFacts(brand) {
  const facts = state.info.brands[brand];
  const rows = Object.entries(state.info.rows)
    .filter(([key]) => facts[key])
    .map(([key, title]) => row(title, capitalize(facts[key])));
  const compare = el('button', {
    className: 'btn dark wide',
    textContent: `Compare ${brand} with another brand`,
    onclick: () => compareWith(brand),
  });
  return details(`About ${brand}`, false, el('dl', { className: 'facts' }, ...rows), compare);
}

function drawResult(index, fresh = false) {
  const { vehicles } = result;
  const { top, kind, color, confident: sure } = vehicles[index];
  const best = top[0];
  const hasModel3d = resultCar(best.name, kind, color, sure).exact;

  const showOnWall = (car) => {
    const isBest = car === best;
    showMatch(car, sure && isBest);
    setPhase('done', resultCar(car.name, kind, color, sure && isBest));
  };
  const spec = [
    row('Colour', el('i', { className: 'chip', style: `--c:${color.hex}` }), color.name),
    row('Body', state.info.bodies[kind]),
  ];
  if (sure && best.year) spec.push(row('Year', best.year));

  const record = el(
    'div',
    { className: 'panel rec' },
    ...(sure ? headline(best) : unsureNote()),
    el('dl', { className: 'spec' }, ...spec),
    details(
      sure ? 'Other matches' : 'Closest matches',
      !sure,
      candidateList(top, hasModel3d ? null : showOnWall),
    ),
  );
  if (sure && state.info.brands[best.brand]) record.append(brandFacts(best.brand));

  drawBoxes(index, fresh);
  $('photo-result').replaceChildren(...(vehicles.length > 1 ? [vehiclePicker(index)] : []), record);
  showOnWall(best);
  announce(sure ? `${fullName(best)}, ${percent(best.prob)} confidence` : 'Not sure what this car is');
}

function sampleButton(i) {
  const url = `/api/sample/${i}`;
  const onclick = async () => {
    const blob = await (await fetch(url)).blob();
    recognize(new File([blob], 'mau.jpg', { type: 'image/jpeg' }));
  };
  return el(
    'button',
    { 'aria-label': `Use sample photo ${i + 1}`, onclick },
    el('img', { src: url, alt: '' }),
  );
}

export function showSamples(count) {
  $('samples').hidden = !count;
  $('samples').lastElementChild.append(...Array.from({ length: count }, (_, i) => sampleButton(i)));
}

export function setupPhoto() {
  $('photo-file').onchange = ({ target }) => {
    const [file] = target.files;
    if (file) {
      openTab('photo');
      recognize(file);
    }
    target.value = '';
  };
  $('photo-reset').onclick = resetPhoto;
}
