// Packlisten-Logik, gemeinsam genutzt von Server und App (keine DOM-Zugriffe).

export const MAX_COUNT = 999;

export const toCount = (v, min = 0) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MAX_COUNT, Math.max(min, n)) : min;
};

/** Gepackt-Anzahl setzen; bei erreichter Soll-Anzahl ist der Eintrag automatisch erledigt. */
export function setPacked(item, packed) {
  item.packed = Math.min(toCount(packed), item.target);
  item.done = item.packed >= item.target;
}

/** Soll-Anzahl ändern. Ein bewusst vorzeitig abgehakter Eintrag bleibt abgehakt, solange das Soll nicht steigt. */
export function setTarget(item, target) {
  const t = toCount(target, 1);
  const raised = t > item.target;
  item.target = t;
  item.packed = Math.min(item.packed, t);
  if (item.packed >= t) item.done = true;
  else if (raised) item.done = false;
}

/**
 * Abhaken von Hand. Eine Teilmenge (z. B. 6 von 7) bleibt stehen – „reicht so“.
 * Ohne Teilmenge gilt alles als gepackt.
 */
export function setDone(item, done) {
  if (done && !item.packed) item.packed = item.target;
  if (!done && item.packed >= item.target) item.packed = 0;
  item.done = done;
}

export function progress(items) {
  const done = items.filter(i => i.done).length;
  return { done, total: items.length, open: items.length - done, pct: items.length ? Math.round(done / items.length * 100) : 0 };
}

/** „7 Socken 2“ → { name: 'Socken', target: 7, packed: 2 }. Ohne Zahl vorne gilt Soll = 1. */
export function parseEntry(text) {
  let name = String(text ?? '').replace(/\s+/g, ' ').trim();
  let target = 1, packed = 0;
  const front = /^(\d{1,3})\s*[x×]?\s+(.+)$/i.exec(name);
  if (front && +front[1] > 0) {
    target = +front[1]; name = front[2];
    // Zahl am Ende nur dann als „schon gepackt“ werten, wenn sie zum Soll passt (sonst z. B. „Größe 52“)
    const back = /^(.+?)\s+(\d{1,3})$/.exec(name);
    if (back && +back[2] <= target) { name = back[1]; packed = +back[2]; }
  }
  return { name: name.slice(0, 120), target, packed };
}

const BULLET = /^\s*(?:[-*•◦‣]\s*(?:\[([ xX✓]?)\])?|\[([ xX✓]?)\]|([☐☑☒✓✔✅]))\s*/u;

/**
 * Liest eine Packliste aus Text (z. B. aus Apple Notizen).
 * Zeilen mit Aufzählungszeichen sind Einträge, Zeilen ohne sind Überschriften (= Listen).
 * Enthält der Text gar keine Aufzählungszeichen, zählen nur Zeilen mit „:“ am Ende als Überschrift.
 */
export function parseList(text) {
  const lines = String(text ?? '').split(/\r?\n/).filter(l => l.trim());
  const bulleted = lines.some(l => BULLET.test(l));
  const lists = [];
  let title = '', cur = null;
  const open = name => { cur = { name, items: [] }; lists.push(cur); };

  const colon = l => /:\s*$/.test(l || '');
  for (const [i, line] of lines.entries()) {
    const b = BULLET.exec(line);
    const isHead = bulleted ? !b : colon(line) || (i === 0 && colon(lines[1]));
    if (isHead) { open(line.replace(/^#+\s*/, '').replace(/[:\s]+$/, '').trim().slice(0, 60)); continue; }
    const entry = parseEntry(b ? line.slice(b[0].length) : line);
    if (!entry.name) continue;
    const mark = b ? (b[1] || b[2] || b[3] || '').trim() : '';
    const item = { ...entry, done: false };
    if (mark && mark !== '☐') setDone(item, true);
    else if (item.packed >= item.target) item.done = true;
    if (!cur) open('Allgemein');
    cur.items.push(item);
  }
  // Überschrift ganz oben ohne eigene Einträge ist der Titel („Packliste Skiurlaub“)
  if (lists.length > 1 && !lists[0].items.length) title = lists.shift().name;
  return { title, lists: lists.filter(l => l.name) };
}
