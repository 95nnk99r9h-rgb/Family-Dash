// Bildschirmtastatur: iPhone und iPad verschieben beim Tippen den unteren Bildschirmrand, die
// fest verankerte Leiste springt dann nach oben. Solange getippt wird, ist sie deshalb ausgeblendet
// (data-tastatur am <html>) und kommt erst zurück, wenn die Tastatur ganz zu ist.

const vv = window.visualViewport;
const FIELDS = 'textarea, input:not([type=color], [type=checkbox], [type=radio], [type=range], [type=file], [type=button], [type=submit])';
const SETTLE = 700; // so lange darf die Tastatur zum Auf- oder Zuklappen brauchen

export function initKeyboard() {
  if (!vv || !matchMedia('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  const full = {}; // größte gesehene Höhe je Breite, also ohne Tastatur (Hoch- und Querformat getrennt)
  let changedAt = 0, timer = null;

  const isOpen = () => {
    const w = Math.round(vv.width * vv.scale), h = vv.height * vv.scale;
    full[w] = Math.max(full[w] || 0, h);
    return full[w] - h > 120; // kleinere Unterschiede sind nur die Browserleisten
  };

  function update() {
    clearTimeout(timer);
    const open = isOpen();
    const rest = changedAt + SETTLE - Date.now();
    const typing = !!document.activeElement?.matches(FIELDS);
    // Kurz nach dem Antippen ist die Tastatur noch nicht gemeldet, beim Feldwechsel der Fokus kurz weg
    const hide = open || (typing && rest > 0);
    if (hide && !('tastatur' in root.dataset)) root.dataset.tastatur = '';
    if (!hide && 'tastatur' in root.dataset) {
      // iOS lässt den Ausschnitt nach dem Schließen manchmal verschoben stehen; ein Mini-Scroll rückt ihn gerade
      if (vv.offsetTop > 1 && vv.scale === 1) { scrollBy(0, -1); scrollBy(0, 1); }
      delete root.dataset.tastatur;
    }
    if (rest > 0) timer = setTimeout(update, rest + 20);
  }

  isOpen();
  document.addEventListener('focusin', e => { if (e.target.matches(FIELDS)) { changedAt = Date.now(); update(); } });
  document.addEventListener('focusout', () => { if ('tastatur' in root.dataset) setTimeout(update, 50); });
  vv.addEventListener('resize', update);
}
