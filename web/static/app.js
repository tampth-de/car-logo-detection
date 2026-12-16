import { setupCompare } from './compare.js';
import { $, api, showError } from './dom.js';
import { recognize, setupPhoto, showSamples } from './photo.js';
import { flashLights, openShowroom, updateShowroom } from './showroom.js';
import { state } from './state.js';
import { openTab, setupTabs } from './tabs.js';
import { analyzeVideo, setupVideo } from './video.js';

function openFile(file) {
  const isImage = file.type.startsWith('image/');
  const isVideo = file.type.startsWith('video/') || (!isImage && state.tab === 'video');
  openTab(isVideo ? 'video' : 'photo');
  if (isVideo) analyzeVideo(file);
  else recognize(file);
}

function setupDropping() {
  let depth = 0;
  const highlight = (on) => {
    document.body.classList.toggle('over', on);
    if (on) flashLights();
    else depth = 0;
  };
  addEventListener('dragenter', (e) => {
    e.preventDefault();
    if (!depth++) highlight(true);
  });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('dragleave', () => {
    if (--depth <= 0) highlight(false);
  });
  addEventListener('drop', (e) => {
    e.preventDefault();
    highlight(false);
    const [file] = e.dataTransfer.files;
    if (file) openFile(file);
  });
  addEventListener('paste', (e) => {
    const image = [...e.clipboardData.files].find((file) => file.type.startsWith('image/'));
    if (image) openFile(image);
  });
}

async function loadInfo() {
  try {
    [state.info, state.wall] = await Promise.all([api('/api/info'), api('/scene/kho.json')]);
  } catch (e) {
    showError('photo-err', e.message);
    updateShowroom();
    throw e;
  }
  $('n-class').textContent = state.info.classes;
  $('model').append(...Object.entries(state.info.models).map(([key, name]) => new Option(name, key)));
  setupCompare();
  showSamples(state.info.samples);
}

for (const button of document.querySelectorAll('[data-open]')) {
  button.onclick = () => $(button.dataset.open).click();
}
setupTabs();
setupPhoto();
setupVideo();
setupDropping();
openShowroom(loadInfo());
