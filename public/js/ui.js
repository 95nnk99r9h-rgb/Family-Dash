// UI-Bausteine: Toasts, Sheets (Dialoge), Seitenkopf, Kennzahlen.
import { icon } from './icons.js';
import { esc, h, lsSet, reducedMotion } from './util.js';

export function toast(msg, { error = false, ms = 2600 } = {}) {
  const el = h(`<div class="toast ${error ? 'err' : ''}">${icon(error ? 'info' : 'check')}<span>${esc(msg)}</span></div>`);
  document.getElementById('toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}

/** Öffnet einen Dialog. content: HTML-String. Gibt { el, close } zurück. */
export function sheet(content, { onClose } = {}) {
  const root = document.getElementById('sheet-root');
  const bd = h(`<div class="sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true">${content}</div></div>`);
  root.append(bd);
  const close = () => {
    if (bd.classList.contains('out')) return;
    bd.classList.add('out');
    setTimeout(() => bd.remove(), 260);
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  bd.addEventListener('click', e => { if (e.target === bd || e.target.closest('[data-close]')) close(); });
  setTimeout(() => bd.querySelector('[autofocus]')?.focus(), 60);
  return { el: bd.querySelector('.sheet'), close };
}

export function confirmSheet(title, text, okLabel = 'OK') {
  return new Promise(resolve => {
    let ok = false;
    const s = sheet(`<h2>${esc(title)}</h2><p class="hint" style="font-size:15px">${esc(text)}</p>
      <div class="foot"><button class="btn" data-close>Abbrechen</button><button class="btn primary rot" data-ok>${esc(okLabel)}</button></div>`,
    { onClose: () => resolve(ok) });
    s.el.querySelector('[data-ok]').onclick = () => { ok = true; s.close(); };
  });
}

export function pageHead({ title, sub = '', actions = '' }) {
  return `<header class="page-head">
    <div class="titel">${sub ? `<div class="sub">${sub}</div>` : ''}<h1>${esc(title)}</h1></div>
    <div class="actions">${actions}</div>
  </header>`;
}

export function busy(btn, on) {
  if (!btn) return;
  btn.disabled = on;
  btn.classList.toggle('spin', on);
}

/** Zeigt den Familiennamen überall an (Begrüßung, Seitenleiste) und merkt ihn sich. */
export function setFamily(name) {
  lsSet('fd-family', name);
  document.querySelectorAll('[data-family]').forEach(el => { el.textContent = name; });
  const words = name.split(/[\s&+-]+/).filter(w => w && !/^(familie|und)$/i.test(w));
  const kz = (words.length > 1 ? words.slice(0, 2).map(w => [...w][0]).join('') : [...(words[0] || name)].slice(0, 2).join('')).toUpperCase();
  document.querySelectorAll('[data-family-kz]').forEach(el => { el.textContent = kz; });
}

/** Zahl, die beim Erscheinen und bei jeder Änderung zum neuen Wert zählt. */
export function countTo(el, value) {
  const from = +el.dataset.wert || 0;
  el.dataset.wert = value;
  if (from === value || reducedMotion()) { el.textContent = value; return; }
  const t0 = performance.now();
  const step = t => {
    if (+el.dataset.wert !== value) return; // inzwischen gibt es einen neueren Wert
    const p = Math.min(1, Math.max(0, (t - t0) / 800));
    el.textContent = Math.round(from + (value - from) * (1 - (1 - p) ** 3));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const EMOJI = [
  [/milch|sahne|kakao/, '🥛'], [/brot|brötchen|toast|baguette|semmel/, '🍞'], [/brezel/, '🥨'], [/apfel|äpfel/, '🍎'], [/birne/, '🍐'],
  [/banane/, '🍌'], [/orange|mandarine|clementine/, '🍊'], [/zitrone|limette/, '🍋'], [/traube/, '🍇'], [/erdbeer/, '🍓'], [/kirsch/, '🍒'],
  [/melone/, '🍉'], [/ananas/, '🍍'], [/kiwi/, '🥝'], [/pfirsich|nektarine/, '🍑'], [/beere/, '🫐'],
  [/tomate/, '🍅'], [/gurke/, '🥒'], [/karotte|möhre/, '🥕'], [/kartoffel/, '🥔'], [/zwiebel/, '🧅'], [/knoblauch/, '🧄'],
  [/paprika|chili/, '🫑'], [/salat|rucola|spinat/, '🥬'], [/brokkoli/, '🥦'], [/mais/, '🌽'], [/pilz|champignon/, '🍄'], [/avocado/, '🥑'], [/aubergine/, '🍆'],
  [/ei(er)?$|^eier/, '🥚'], [/käse|gouda|mozzarella|parmesan|feta/, '🧀'], [/butter/, '🧈'], [/joghurt|quark|skyr/, '🥣'],
  [/fleisch|steak|hack|rind|schwein/, '🥩'], [/hähnchen|huhn|geflügel|pute/, '🍗'], [/wurst|würstchen|schinken|salami/, '🥓'], [/fisch|lachs|thunfisch/, '🐟'], [/garnele|shrimp/, '🦐'],
  [/nudel|spaghetti|pasta|penne|lasagne/, '🍝'], [/reis/, '🍚'], [/pizza/, '🍕'], [/mehl|backpulver|hefe/, '🌾'], [/zucker|honig/, '🍯'], [/salz|pfeffer|gewürz/, '🧂'],
  [/öl|essig/, '🫒'], [/müsli|cornflakes|haferflocken/, '🥣'], [/kaffee/, '☕'], [/tee/, '🍵'], [/saft/, '🧃'], [/wasser|sprudel/, '💧'], [/bier/, '🍺'], [/wein|sekt/, '🍷'],
  [/limo|cola|fanta|sprite/, '🥤'], [/schoko|nutella/, '🍫'], [/keks|kekse|plätzchen/, '🍪'], [/kuchen|torte/, '🍰'], [/eis$|^eis/, '🍦'], [/chips|snack/, '🥨'], [/bonbon|gummi/, '🍬'],
  [/nuss|nüsse|mandel/, '🥜'], [/dose|konserve|bohnen|linsen|erbsen/, '🥫'], [/tiefkühl|pommes/, '🍟'],
  [/klopapier|toilettenpapier|küchenrolle|taschentuch/, '🧻'], [/spül|reiniger|putz|waschmittel/, '🧴'], [/seife|duschgel|shampoo/, '🧼'], [/zahnpasta|zahnbürste/, '🪥'],
  [/windel/, '👶'], [/batterie/, '🔋'], [/müllbeutel|müllsack/, '🗑️'], [/blume/, '💐'], [/hund|katze|tierfutter/, '🐾'], [/kerze/, '🕯️'],
];
export function itemEmoji(name = '') {
  const n = name.toLowerCase().trim();
  for (const [re, em] of EMOJI) if (re.test(n)) return em;
  return '🛒';
}
