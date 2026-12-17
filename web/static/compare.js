import { $, capitalize, el } from './dom.js';
import { updateShowroom } from './showroom.js';
import { state } from './state.js';
import { openTab } from './tabs.js';

const FIRST_BRANDS = { 'cmp-a': 'VinFast', 'cmp-b': 'Toyota' };

const plate = (brand) =>
  el(
    'div',
    { className: brand.length > 11 ? 'plate long' : 'plate' },
    el('span', { className: 'm', textContent: brand }),
  );

function drawComparison() {
  const { info, wall } = state;
  const [a, b] = [$('cmp-a').value, $('cmp-b').value];
  const [factsA, factsB] = [info.brands[a], info.brands[b]];
  const count = (brand) => wall.brands.filter((name) => name === brand).length;

  $('cmp-plate-a').replaceChildren(plate(a));
  $('cmp-plate-b').replaceChildren(plate(b));
  $('cmp-count').textContent =
    `The wall lights up the ${count(a)} ${a} and ${count(b)} ${b} cars CarVision knows.`;

  const rows = Object.entries(info.rows)
    .filter(([key]) => factsA[key] || factsB[key])
    .map(([key, title]) =>
      el(
        'tr',
        {},
        el('th', { scope: 'row', textContent: title }),
        el('td', { textContent: capitalize(factsA[key]) || 'No data' }),
        el('td', { textContent: capitalize(factsB[key]) || 'No data' }),
      ),
    );
  $('cmp-table').replaceChildren(el('tbody', {}, ...rows));
  updateShowroom();
}

export function compareWith(brand) {
  $('cmp-a').value = brand;
  if ($('cmp-b').value === brand) $('cmp-b').value = brand === 'Toyota' ? 'Honda' : 'Toyota';
  drawComparison();
  openTab('compare', true);
}

export function setupCompare() {
  for (const [id, first] of Object.entries(FIRST_BRANDS)) {
    $(id).append(...Object.keys(state.info.brands).map((brand) => new Option(brand, brand)));
    $(id).value = first;
    $(id).onchange = drawComparison;
  }
  drawComparison();
}
