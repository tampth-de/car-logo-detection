import { $ } from './dom.js';
import { updateShowroom } from './showroom.js';
import { state } from './state.js';

const tabs = [...document.querySelectorAll('[role=tab]')];
const nameOf = (tab) => tab.id.slice(2);

export function openTab(name, focus = false) {
  for (const tab of tabs) {
    const open = nameOf(tab) === name;
    tab.setAttribute('aria-selected', open);
    tab.tabIndex = open ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = !open;
    if (open && focus) tab.focus();
  }
  state.tab = name;
  $('pick').style.visibility = name === 'compare' ? 'hidden' : '';
  if (name !== 'video') $('video-el').pause();
  scrollTo(0, 0);
  updateShowroom();
}

export function setupTabs() {
  tabs.forEach((tab, i) => {
    tab.onclick = () => openTab(nameOf(tab));
    tab.onkeydown = (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      openTab(nameOf(tabs[(i + step + tabs.length) % tabs.length]), true);
    };
  });
}
