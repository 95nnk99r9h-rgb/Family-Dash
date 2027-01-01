// Datenlogik für To-dos, Essensplan und Packlisten.
// Läuft auf dem Server und – ohne Server, z. B. auf GitHub Pages – direkt im Browser (local.js).
import { parseEntry, parseList, setDone, setPacked, setTarget, toCount } from './packing.js';

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

export const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);

// randomUUID fehlt auf Seiten ohne HTTPS und im globalen Scope von Node 18
const uid = () => globalThis.crypto?.randomUUID?.()
  ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);

const ok = (body, { status = 200, changed = true } = {}) => ({ status, body, changed });
const read = body => ok(body, { changed: false });
const sameName = (a, b) => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');

export const emptyPacking = () => ({ title: '', lists: [] });

/** Übernimmt gelesene Listen; gleichnamige Listen und Einträge werden aktualisiert statt doppelt angelegt. */
export function importPacking(pk, { title, lists }) {
  if (title) pk.title = title;
  for (const src of lists) {
    let list = pk.lists.find(l => sameName(l.name, src.name));
    if (!list) pk.lists.push(list = { id: uid(), name: src.name, items: [] });
    for (const it of src.items) {
      const old = list.items.find(x => sameName(x.name, it.name));
      if (old) Object.assign(old, it);
      else list.items.push({ id: uid(), ...it });
    }
  }
}

function todos(db, m, p, b) {
  if (p === '/todos') {
    if (m === 'GET') return read({ todos: db.todos, rev: db.rev });
    if (m === 'POST') {
      const text = str(b.text, 300);
      if (!text) throw new HttpError(400, 'Text fehlt');
      const todo = { id: uid(), text, done: false, createdAt: Date.now(), doneAt: null };
      db.todos.unshift(todo);
      return ok(todo, { status: 201 });
    }
  }
  if (p === '/todos/clear-done' && m === 'POST') {
    db.todos = db.todos.filter(t => !t.done);
    return ok({ todos: db.todos });
  }
  const mm = /^\/todos\/([\w-]+)$/.exec(p);
  if (!mm) return null;
  const t = db.todos.find(x => x.id === mm[1]);
  if (!t) throw new HttpError(404, 'To-do nicht gefunden');
  if (m === 'PATCH') {
    if (typeof b.done === 'boolean') { t.done = b.done; t.doneAt = b.done ? Date.now() : null; }
    if (b.text !== undefined && str(b.text, 300)) t.text = str(b.text, 300);
    return ok(t);
  }
  if (m === 'DELETE') {
    db.todos = db.todos.filter(x => x !== t);
    return ok({ ok: true });
  }
  return null;
}

function meals(db, m, p, b, query) {
  if (p === '/meals' && m === 'GET') {
    const from = query.get('from'), to = query.get('to');
    const out = {};
    for (const [k, v] of Object.entries(db.meals)) if ((!from || k >= from) && (!to || k <= to)) out[k] = v;
    const suggestions = [...new Set(Object.values(db.meals).flatMap(v => [v.lunch, v.dinner]).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'de'));
    return read({ meals: out, suggestions });
  }
  const mm = /^\/meals\/(\d{4}-\d{2}-\d{2})$/.exec(p);
  if (!mm || m !== 'PUT') return null;
  const cur = db.meals[mm[1]] || {};
  for (const k of ['lunch', 'dinner', 'note']) if (b[k] !== undefined) cur[k] = str(b[k], 200);
  if (!cur.lunch && !cur.dinner && !cur.note) delete db.meals[mm[1]];
  else db.meals[mm[1]] = cur;
  return ok({ date: mm[1], meal: db.meals[mm[1]] || {} });
}

function packing(db, m, p, b) {
  const pk = db.packing ||= emptyPacking();

  if (p === '/packing') {
    if (m === 'GET') return read(pk);
    if (m === 'PUT') { pk.title = str(b.title, 60); return ok(pk); }
    if (m === 'DELETE') { Object.assign(pk, emptyPacking()); return ok(pk); }
  }
  if (p === '/packing/import' && m === 'POST') {
    const parsed = parseList(b.text);
    if (!parsed.lists.length) throw new HttpError(400, 'Im Text wurden keine Einträge gefunden');
    importPacking(pk, parsed);
    return ok(pk);
  }
  // Alles wieder auf „nicht gepackt“ – für eine Liste (listId) oder alle
  if (p === '/packing/reset' && m === 'POST') {
    for (const l of pk.lists) if (!b.listId || l.id === b.listId) for (const i of l.items) { i.packed = 0; i.done = false; }
    return ok(pk);
  }
  if (p === '/packing/lists' && m === 'POST') {
    const name = str(b.name, 60);
    if (!name) throw new HttpError(400, 'Name fehlt');
    const list = { id: uid(), name, items: [] };
    pk.lists.push(list);
    return ok(list, { status: 201 });
  }

  let mm = /^\/packing\/lists\/([\w-]+)(\/items)?$/.exec(p);
  if (mm) {
    const list = pk.lists.find(l => l.id === mm[1]);
    if (!list) throw new HttpError(404, 'Liste nicht gefunden');
    if (mm[2] && m === 'POST') {
      const item = { id: uid(), ...parseEntry(str(b.name, 200)), done: false };
      if (!item.name) throw new HttpError(400, 'Name fehlt');
      if (b.target !== undefined) item.target = toCount(b.target, 1);
      setPacked(item, item.packed);
      list.items.push(item);
      return ok(item, { status: 201 });
    }
    if (!mm[2] && m === 'PATCH') {
      const name = str(b.name, 60);
      if (!name) throw new HttpError(400, 'Name fehlt');
      list.name = name;
      return ok(list);
    }
    if (!mm[2] && m === 'DELETE') {
      pk.lists = pk.lists.filter(l => l !== list);
      return ok({ ok: true });
    }
  }

  mm = /^\/packing\/items\/([\w-]+)$/.exec(p);
  if (!mm) return null;
  const list = pk.lists.find(l => l.items.some(i => i.id === mm[1]));
  if (!list) throw new HttpError(404, 'Eintrag nicht gefunden');
  const item = list.items.find(i => i.id === mm[1]);
  if (m === 'PATCH') {
    const dest = b.listId === undefined ? list : pk.lists.find(l => l.id === b.listId);
    if (!dest) throw new HttpError(404, 'Liste nicht gefunden');
    if (str(b.name, 120)) item.name = str(b.name, 120);
    if (b.target !== undefined) setTarget(item, b.target);
    if (b.packed !== undefined) setPacked(item, b.packed);
    // „delta“ statt fester Zahl: gleichzeitiges Packen auf zwei Geräten geht nicht verloren
    if (b.delta !== undefined) setPacked(item, item.packed + (Number(b.delta) || 0));
    if (typeof b.done === 'boolean') setDone(item, b.done);
    if (dest !== list) { list.items = list.items.filter(i => i !== item); dest.items.push(item); }
    return ok(item);
  }
  if (m === 'DELETE') {
    list.items = list.items.filter(i => i !== item);
    return ok({ ok: true });
  }
  return null;
}

export const handles = p => /^\/(todos|meals|packing)(\/|$)/.test(p);

/** Bearbeitet eine Anfrage direkt auf db. Ergebnis: { status, body, changed } oder null (unbekannter Endpunkt). */
export function handleData(db, method, path, query, body = {}) {
  const fn = { todos, meals, packing }[path.split('/')[1]];
  return fn ? fn(db, method, path, body || {}, query) : null;
}
