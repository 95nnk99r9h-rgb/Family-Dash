// Family Dash – App-Shell: Router, Seitenleiste, Synchronisierung, Service Worker.
import { icon } from './icons.js';
import { api, LOCAL } from './api.js';
import { applySchema } from './theme.js';
import { initKeyboard } from './keyboard.js';
import { setFamily, toast, sheet } from './ui.js';
import { ymd, lsGet, lsSet } from './util.js';

import home from './views/home.js';
import calendar from './views/calendar.js';
import weather from './views/weather.js';
import todo from './views/todo.js';
import meals from './views/meals.js';
import shopping from './views/shopping.js';
import packing from './views/packing.js';
import settings from './views/settings.js';

const ROUTES = [
  { path: '', label: 'Start', icon: 'home', view: home },
  { path: 'kalender', label: 'Kalender', icon: 'calendar', view: calendar },
  { path: 'wetter', label: 'Wetter', icon: 'weather', view: weather },
  { path: 'todo', label: 'To-dos', icon: 'todo', view: todo },
  { path: 'essen', label: 'Essen', icon: 'meals', view: meals },
  { path: 'einkauf', label: 'Einkauf', icon: 'cart', view: shopping },
  { path: 'packen', label: 'Packen', icon: 'pack', view: packing },
  { path: 'einstellungen', label: 'Einstellungen', kurz: 'Mehr', icon: 'settings', view: settings },
];

let viewEl = document.getElementById('view');
const leiste = document.getElementById('leiste');
const griff = document.getElementById('griff');
const indicator = leiste.querySelector('.nav-aktiv');
let cleanup = [];
let remoteHandlers = [];
let currentPath = null;
let lastRev = null;
let lastDay = ymd(new Date());

// ---------- Seitenleiste (schmal: Leiste am unteren Rand) ----------

leiste.querySelector('.leiste-fuss').insertAdjacentHTML('beforebegin', ROUTES.map(r =>
  `<a class="nav-item" href="#/${r.path}" data-path="${r.path}" title="${r.label}" aria-label="${r.label}">${icon(r.icon)}<span class="lang">${r.label}</span><span class="kurz">${r.kurz || r.label}</span></a>`).join(''));
const navItems = [...leiste.querySelectorAll('.nav-item')];
leiste.querySelector('[data-speicher]').hidden = !LOCAL;

function moveIndicator(path, animate = true) {
  const item = navItems.find(i => i.dataset.path === path);
  for (const i of navItems) {
    i.classList.toggle('on', i === item);
    if (i === item) i.setAttribute('aria-current', 'page'); else i.removeAttribute('aria-current');
  }
  if (!item) return;
  if (!animate) indicator.style.transition = 'none';
  indicator.style.setProperty('--x', `${item.offsetLeft}px`);
  indicator.style.setProperty('--y', `${item.offsetTop}px`);
  indicator.style.width = `${item.offsetWidth}px`;
  indicator.style.height = `${item.offsetHeight}px`;
  if (!animate) { void indicator.offsetWidth; indicator.style.transition = ''; }
}
// Größe der Leiste ändert sich: Fenster, Drehen des iPads, Ein-/Ausklappen, Schrift geladen
new ResizeObserver(() => moveIndicator(currentPath, false)).observe(leiste);
document.fonts?.ready.then(() => moveIndicator(currentPath, false));

function renderGriff() {
  const zu = document.documentElement.dataset.leiste === 'zu';
  griff.innerHTML = icon('chevronLeft');
  griff.setAttribute('aria-label', zu ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen');
  griff.setAttribute('aria-expanded', String(!zu));
}
griff.addEventListener('click', () => {
  const zu = document.documentElement.dataset.leiste !== 'zu';
  if (zu) document.documentElement.dataset.leiste = 'zu'; else delete document.documentElement.dataset.leiste;
  lsSet('fd-leiste-zu', zu);
  renderGriff();
});
renderGriff();

// ---------- Router ----------

const parse = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || '');

function ctxFor() {
  return {
    navigate,
    toast,
    sheet,
    onRemote(fn) { remoteHandlers.push(fn); },
    every(ms, fn) {
      const id = setInterval(() => { if (document.visibilityState === 'visible') fn(); }, ms);
      cleanup.push(() => clearInterval(id));
    },
    onCleanup(fn) { cleanup.push(fn); },
  };
}

async function render(path) {
  const route = ROUTES.find(r => r.path === path) || ROUTES[0];
  cleanup.forEach(fn => { try { fn(); } catch { /* egal */ } });
  cleanup = []; remoteHandlers = [];
  const first = currentPath === null;
  currentPath = route.path;
  document.title = route.path ? `${route.label} · Family Dash` : 'Family Dash';
  // Frisches Element je Ansicht: sonst blieben die Ereignis-Handler der vorherigen Ansichten aktiv
  const fresh = viewEl.cloneNode(false);
  viewEl.replaceWith(fresh);
  viewEl = fresh;
  viewEl.className = 'view';
  viewEl.dataset.route = route.path || 'home';
  moveIndicator(route.path, !first);
  window.scrollTo({ top: 0 });
  try {
    const r = await route.view.mount(viewEl, ctxFor());
    if (typeof r === 'function') cleanup.push(r);
  } catch (e) {
    console.error(e);
    viewEl.innerHTML = `<div class="card"><div class="err">${icon('info')}<span>Diese Seite konnte nicht geladen werden: ${e.message}</span></div></div>`;
  }
}

export function navigate(path) { location.hash = '#/' + path; }

function route() {
  const path = parse();
  if (path !== currentPath) render(path);
}
addEventListener('hashchange', route);

// Karten auf der Startseite sind Links
document.addEventListener('click', e => {
  const card = e.target.closest('[data-go]');
  if (!card || e.target.closest('button, input, a, label, select, textarea')) return;
  navigate(card.dataset.go);
});
document.addEventListener('keydown', e => {
  const card = e.target.closest?.('[data-go]');
  if (card && (e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); navigate(card.dataset.go); }
});

// ---------- Synchronisierung zwischen Geräten ----------

async function checkRev() {
  try {
    const { rev } = await api('/rev');
    if (lastRev !== null && rev !== lastRev) remoteHandlers.forEach(fn => fn());
    lastRev = rev;
  } catch { /* offline */ }
  const today = ymd(new Date());
  if (today !== lastDay) { lastDay = today; render(currentPath); }
}
setInterval(() => { if (document.visibilityState === 'visible') checkRev(); }, 15000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { checkRev(); remoteHandlers.forEach(fn => fn({ visible: true })); }
});

// ---------- Start ----------

applySchema();
initKeyboard();
setFamily(lsGet('fd-family', 'Familie'));
render(parse());
checkRev();

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

addEventListener('offline', () => toast('Offline – zeige zuletzt geladene Daten', { error: true }));
addEventListener('online', () => { toast('Wieder online'); remoteHandlers.forEach(fn => fn()); });
