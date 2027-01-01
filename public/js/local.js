// Betrieb ohne Server (GitHub Pages): Daten liegen im Browser dieses Geräts.
import { handles, handleData, str, HttpError } from './data-api.js';

const KEY = 'fd-local-db';
const NO_SERVER = 'Dafür wird der Family-Dash-Server gebraucht';

function load() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* leer oder beschädigt */ }
  return { rev: 1, todos: [], meals: {}, packing: null, familyName: 'Familie', ...raw };
}
function save(db) {
  db.rev++;
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch { throw new HttpError(507, 'Der Speicher auf diesem Gerät ist voll oder gesperrt'); }
  navigator.storage?.persist?.().catch(() => {}); // Browser bitten, die Daten nicht automatisch zu löschen
}

export function localApi(path, method, body) {
  const url = new URL(path, 'http://local');
  const p = url.pathname;
  const db = load();

  if (handles(p)) {
    const r = handleData(db, method, p, url.searchParams, body);
    if (!r) throw new HttpError(404, 'Unbekannter Endpunkt');
    if (r.changed) save(db);
    return structuredClone(r.body);
  }
  if (p === '/rev') return { rev: db.rev };
  if (p === '/calendar') return { configured: false, calendars: [], events: [], errors: [] };
  if (p === '/bring') return { configured: false, purchase: [], recently: [] };
  if (p === '/settings') {
    if (method === 'PUT' && body?.familyName !== undefined) { db.familyName = str(body.familyName, 60) || 'Familie'; save(db); return { ok: true }; }
    if (method === 'GET') {
      return { familyName: db.familyName, calendars: [], envCalendars: false, bring: { email: '', hasPassword: false, listUuid: '' }, envBring: false, pinRequired: false, demo: false };
    }
  }
  throw new HttpError(501, NO_SERVER);
}
