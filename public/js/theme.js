// Farbschema: automatisch (wie das Gerät), hell oder dunkel. Gilt je Gerät.
import { lsGet, lsSet } from './util.js';

export const SCHEMATA = { auto: 'Automatisch', hell: 'Hell', dunkel: 'Dunkel' };
const dark = matchMedia('(prefers-color-scheme: dark)');

export const getSchema = () => { const s = lsGet('fd-schema', 'auto'); return s in SCHEMATA ? s : 'auto'; };

export function applySchema() {
  const s = getSchema();
  const ist = s === 'auto' ? (dark.matches ? 'dunkel' : 'hell') : s;
  document.documentElement.dataset.farbschema = ist;
  document.querySelector('meta[name="theme-color"]').content = ist === 'dunkel' ? '#121316' : '#f2f2f4';
}
export function setSchema(s) { lsSet('fd-schema', s); applySchema(); }

dark.addEventListener('change', applySchema);
