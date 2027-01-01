// Packliste: eigene Liste je Familienmitglied, Soll- und Gepackt-Anzahl, Import aus Text.
import { icon } from '../icons.js';
import { api, cachedGet } from '../api.js';
import { esc, lsGet, lsSet } from '../util.js';
import { pageHead, confirmSheet, busy } from '../ui.js';
import { parseEntry, parseList, progress, setDone, setPacked, setTarget, toCount, MAX_COUNT } from '../packing.js';
import { errorBox } from './shared.js';

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const COLORS = ['#56ccf2', '#f2994a', '#9b51e0', '#1f9d61', '#e06a9a', '#4a7ab8'];
export const listColor = i => COLORS[i % COLORS.length];

const stepper = (name, value, min, label) => `
  <div class="stepper" data-stepper>
    <button type="button" class="btn icon-btn" data-step="-1" aria-label="${label} verringern">${icon('minus')}</button>
    <input class="field" name="${name}" type="number" inputmode="numeric" min="${min}" max="${MAX_COUNT}" value="${value}" aria-label="${label}">
    <button type="button" class="btn icon-btn" data-step="1" aria-label="${label} erhöhen">${icon('plus')}</button>
  </div>`;

/** Macht −/+ neben Zahlenfeldern bedienbar. */
function wireSteppers(el) {
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-stepper] [data-step]');
    if (!b) return;
    const inp = b.parentElement.querySelector('input');
    inp.value = toCount(toCount(inp.value) + +b.dataset.step, +inp.min);
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

export default {
  async mount(root, ctx) {
    root.innerHTML = `
      ${pageHead({
        title: 'Packliste', sub: '<span data-sub>Lädt …</span>', icon: 'pack',
        actions: `<button class="btn" data-import aria-label="Liste aus Text einfügen">${icon('paste')}<span>Text einfügen</span></button>
          <button class="btn icon-btn" data-menu aria-label="Packliste verwalten">${icon('more')}</button>`,
      })}
      <div class="pack-tabs" data-tabs></div>
      <section class="card" data-card></section>`;
    const $ = s => root.querySelector(s);

    let data = { title: '', lists: [] };
    let activeId = lsGet('fd-pack-list');
    let showDone = true;
    let pending = 0;     // laufende Änderungen
    let version = 0;     // zählt lokale Änderungen, damit alte Antworten sie nicht überschreiben
    let shown = '';      // zuletzt gezeichnete Einträge
    // Abgehaktes bleibt an seinem Platz, damit unter dem Finger nichts springt. Hier steht je Eintrag, ob er
    // unter „Gepackt“ liegt; neu einsortiert wird erst beim Öffnen oder Wechseln der Liste.
    const placed = new Map();

    const active = () => data.lists.find(l => l.id === activeId) || data.lists[0];
    const findItem = id => { for (const l of data.lists) { const i = l.items.find(x => x.id === id); if (i) return i; } return null; };

    // ---------- Darstellung ----------

    const checkLabel = it => `${it.name}: ${it.done ? 'als offen markieren' : 'als gepackt markieren'}`;
    const countLabel = it => `${it.packed} von ${it.target} gepackt, Anzahl bearbeiten`;
    const row = it => `
      <div class="todo pack ${it.done ? 'done' : ''}" data-id="${it.id}">
        <button class="check" aria-label="${esc(checkLabel(it))}">${CHECK}</button>
        <button class="pack-name" data-edit aria-label="${esc(it.name)} bearbeiten"><span class="txt">${esc(it.name)}</span></button>
        ${it.target > 1 ? `<div class="pack-count">
          <button class="btn icon-btn sm" data-delta="-1" aria-label="${esc(it.name)}: eins weniger gepackt" ${it.packed <= 0 ? 'disabled' : ''}>${icon('minus')}</button>
          <button class="num" data-edit aria-label="${countLabel(it)}"><b>${it.packed}</b><span>/ ${it.target}</span></button>
          <button class="btn icon-btn sm" data-delta="1" aria-label="${esc(it.name)}: eins mehr gepackt" ${it.packed >= it.target ? 'disabled' : ''}>${icon('plus')}</button>
        </div>` : ''}
      </div>`;

    function renderHead() {
      const p = progress(data.lists.flatMap(l => l.items));
      $('[data-sub]').textContent = [data.title, p.total ? `${p.done} von ${p.total} gepackt` : 'Noch nichts eingetragen'].filter(Boolean).join(' · ') + (data._offline ? ' (offline)' : '');
      const cur = active();
      $('[data-tabs]').innerHTML = data.lists.map((l, i) => {
        const lp = progress(l.items);
        return `<button class="pack-tab ${l === cur ? 'on' : ''}" data-tab="${l.id}" aria-pressed="${l === cur}" style="--lc:${listColor(i)}">
          <span class="ring" style="--p:${lp.pct}"><i>${lp.total && !lp.open ? icon('check') : esc([...l.name][0].toUpperCase())}</i></span>
          <span class="tx"><b>${esc(l.name)}</b><small>${lp.done}/${lp.total}</small></span></button>`;
      }).join('') + (data.lists.length ? `<button class="pack-tab add" data-new-list aria-label="Neue Liste">${icon('plus')}</button>` : '');
      if (!cur) return;
      const lp = progress(cur.items);
      const bar = $('[data-progress] i');
      if (bar) bar.style.width = lp.pct + '%';
    }

    function itemsHtml(cur) {
      for (const i of cur.items) if (!placed.has(i.id)) placed.set(i.id, i.done);
      const open = cur.items.filter(i => !placed.get(i.id)), packed = cur.items.filter(i => placed.get(i.id));
      return `
        <div class="pack-list">${open.map(row).join('')}</div>
        ${open.length ? '' : `<div class="empty" style="justify-content:center;padding:30px 0">${icon(cur.items.length ? 'check' : 'pack')}<span>${cur.items.length ? 'Alles gepackt – gute Reise!' : 'Die Liste ist noch leer.'}</span></div>`}
        ${packed.length ? `<div class="done-head"><button class="btn sm ghost" data-toggle aria-expanded="${showDone}">${icon(showDone ? 'chevronDown' : 'chevronRight')}<span>Gepackt (${packed.filter(i => i.done).length})</span></button></div>
          <div class="pack-list" ${showDone ? '' : 'hidden'}>${packed.map(row).join('')}</div>` : ''}`;
    }

    /** sort: Abgehaktes unter „Gepackt“ einsortieren, sonst bleibt alles an seinem Platz. */
    function render({ sort = false } = {}) {
      if (sort) placed.clear();
      renderHead();
      const card = $('[data-card]');
      const cur = active();
      if (!cur) {
        card.innerHTML = `<div class="empty" style="flex-direction:column;align-items:flex-start;gap:14px">
          <span>Legt für jedes Familienmitglied eine eigene Liste an oder fügt eine fertige Liste aus euren Notizen ein.</span>
          <div class="row" style="flex-wrap:wrap"><button class="btn primary" data-new-list>${icon('plus')}<span>Neue Liste</span></button>
          <button class="btn" data-import aria-label="Text einfügen">${icon('paste')}<span>Text einfügen</span></button></div></div>`;
        return;
      }
      // Kopf und Eingabefeld nur beim Listenwechsel neu aufbauen, damit Eingabe und Tastatur erhalten bleiben
      if (card.dataset.list !== cur.id || !$('[data-items]')) {
        card.dataset.list = cur.id;
        card.innerHTML = `
        <div class="pack-head"><h2></h2>
          <button class="btn sm ghost" data-edit-list>${icon('edit')}<span>Liste bearbeiten</span></button></div>
        <form class="pack-add" data-add>
          <input class="field" name="name" placeholder="Was muss mit?" autocomplete="off" enterkeyhint="done" aria-label="Neuer Eintrag" maxlength="120">
          ${stepper('target', 1, 1, 'Soll-Anzahl')}
          <button class="btn primary" aria-label="Hinzufügen">${icon('plus')}<span>Hinzufügen</span></button>
        </form>
        <div class="progress" data-progress><i style="width:${progress(cur.items).pct}%"></i></div>
        <div data-items></div>`;
      }
      card.querySelector('h2').textContent = cur.name;
      const html = itemsHtml(cur), box = $('[data-items]');
      if (html === shown && box.hasChildNodes()) return; // z. B. nach dem Abgleich unverändert
      box.innerHTML = shown = html;
    }

    /** Nur diese eine Zeile anpassen; die übrige Liste bleibt unangetastet. */
    function refreshRow(it) {
      const el = root.querySelector(`.pack[data-id="${it.id}"]`);
      if (el) {
        el.classList.toggle('done', it.done);
        el.querySelector('.check').setAttribute('aria-label', checkLabel(it));
        const num = el.querySelector('.num b');
        if (num) {
          num.textContent = it.packed;
          num.parentElement.setAttribute('aria-label', countLabel(it));
          el.querySelector('[data-delta="-1"]').disabled = it.packed <= 0;
          el.querySelector('[data-delta="1"]').disabled = it.packed >= it.target;
        }
      }
      const cur = active();
      if (!cur) return;
      shown = itemsHtml(cur);
      const head = $('[data-toggle] span');
      if (head) head.textContent = `Gepackt (${cur.items.filter(i => placed.get(i.id) && i.done).length})`;
      renderHead();
    }

    // ---------- Daten ----------

    async function load(opts) {
      const v = version;
      try {
        const d = await cachedGet('/packing');
        if (v !== version || pending) return; // inzwischen lokal geändert
        data = d;
        render(opts);
      } catch (e) {
        if (!data.lists.length) { $('[data-card]').innerHTML = errorBox(e.message); $('[data-sub]').textContent = 'Fehler'; }
      }
    }

    /** Anfrage senden; bei Fehlern den Stand vom Server holen. */
    async function send(path, opt) {
      version++; pending++;
      try { return await api(path, opt); }
      catch (e) {
        ctx.toast(e.message, { error: true });
        setTimeout(() => load(), 0);
        return null;
      } finally { pending--; }
    }
    async function patchItem(it, body, apply) {
      const before = { ...it };
      apply();
      refreshRow(it);
      if (!await send('/packing/items/' + it.id, { method: 'PATCH', body })) {
        // offline: nur diese Änderung zurücknehmen
        Object.assign(it, before); refreshRow(it);
      }
    }
    const buzz = () => navigator.vibrate?.(12);

    function select(id) { activeId = id; lsSet('fd-pack-list', id); render({ sort: true }); }

    // ---------- Dialoge ----------

    function itemSheet(it) {
      const from = data.lists.find(l => l.items.includes(it));
      const s = ctx.sheet(`
        <form data-form>
          <h2><span class="chip">${icon('pack')}</span>Eintrag bearbeiten</h2>
          <label class="lbl" for="pk-name">Bezeichnung</label>
          <input class="field" id="pk-name" name="name" value="${esc(it.name)}" maxlength="120" autocomplete="off">
          <div class="pack-nums">
            <div><span class="lbl-t">Soll</span>${stepper('target', it.target, 1, 'Soll-Anzahl')}</div>
            <div><span class="lbl-t">Schon gepackt</span>${stepper('packed', it.packed, 0, 'Gepackte Anzahl')}</div>
          </div>
          <label class="lbl" for="pk-list">Liste</label>
          <select class="field" id="pk-list" name="list">${data.lists.map(l => `<option value="${l.id}" ${l === from ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
          <div class="foot"><button type="button" class="btn danger" data-del>${icon('trash')}<span>Löschen</span></button><span class="grow"></span>
            <button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">Speichern</button></div>
        </form>`);
      wireSteppers(s.el);
      const f = s.el.querySelector('form').elements;
      // Gepackt kann nie größer als Soll sein
      f.packed.addEventListener('change', () => { if (toCount(f.packed.value) > toCount(f.target.value, 1)) f.packed.value = toCount(f.target.value, 1); });
      f.target.addEventListener('change', () => { f.target.value = toCount(f.target.value, 1); if (toCount(f.packed.value) > +f.target.value) f.packed.value = f.target.value; });

      s.el.querySelector('form').addEventListener('submit', async e => {
        e.preventDefault();
        const body = {};
        const name = f.name.value.trim(), target = toCount(f.target.value, 1), packed = Math.min(toCount(f.packed.value), target);
        if (name && name !== it.name) body.name = name;
        if (target !== it.target) body.target = target;
        if (packed !== it.packed) body.packed = packed;
        if (f.list.value !== from.id) body.listId = f.list.value;
        s.close();
        if (!Object.keys(body).length) return;
        const saved = await send('/packing/items/' + it.id, { method: 'PATCH', body });
        if (!saved) return;
        // Die Daten können inzwischen neu geladen sein, deshalb frisch nachschlagen
        const src = data.lists.find(l => l.items.some(i => i.id === it.id));
        const dest = data.lists.find(l => l.id === (body.listId || src?.id));
        if (!src || !dest) return load();
        const cur = src.items.find(i => i.id === it.id);
        Object.assign(cur, saved);
        if (dest !== src) { src.items = src.items.filter(i => i !== cur); dest.items.push(cur); ctx.toast(`Nach „${dest.name}“ verschoben`); }
        render();
      });
      s.el.querySelector('[data-del]').onclick = async () => {
        s.close();
        if (!await send('/packing/items/' + it.id, { method: 'DELETE' })) return;
        for (const l of data.lists) l.items = l.items.filter(i => i.id !== it.id);
        render(); ctx.toast(`„${it.name}“ gelöscht`);
      };
    }

    function nameSheet({ title, label, value = '', placeholder = '', required = true, extra = '', onSave }) {
      const s = ctx.sheet(`
        <form>
          <h2><span class="chip">${icon('pack')}</span>${esc(title)}</h2>
          <label class="lbl" for="pk-n">${esc(label)}</label>
          <input class="field" id="pk-n" name="name" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="60" autocomplete="off" ${required ? 'required' : ''} ${value ? '' : 'autofocus'}>
          ${extra}
          <div class="foot"><button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary">Speichern</button></div>
        </form>`);
      s.el.querySelector('form').addEventListener('submit', e => {
        e.preventDefault();
        const v = e.target.elements.name.value.trim();
        if (required && !v) return;
        s.close(); onSave(v);
      });
      return s;
    }

    const newListSheet = () => nameSheet({
      title: 'Neue Liste', label: 'Für wen?', placeholder: 'Name oder z. B. Allgemein',
      onSave: async name => {
        const l = await send('/packing/lists', { method: 'POST', body: { name } });
        if (l) { data.lists.push(l); select(l.id); }
      },
    });

    async function resetPacked(listId, what) {
      if (!await confirmSheet('Alles auspacken?', `${what} wird wieder auf „nicht gepackt“ gesetzt. Die Einträge und Soll-Anzahlen bleiben erhalten.`, 'Zurücksetzen')) return;
      const r = await send('/packing/reset', { method: 'POST', body: { listId } });
      if (r) { data = r; render({ sort: true }); ctx.toast('Zurückgesetzt'); }
    }

    function listSheet(list) {
      const s = nameSheet({
        title: 'Liste bearbeiten', label: 'Name', value: list.name,
        extra: `<div class="pack-actions"><button type="button" class="btn" data-reset>${icon('refresh')}<span>Alles auf „nicht gepackt“</span></button>
          <button type="button" class="btn danger" data-del>${icon('trash')}<span>Liste löschen</span></button></div>`,
        onSave: async name => {
          if (!await send('/packing/lists/' + list.id, { method: 'PATCH', body: { name } })) return;
          const cur = data.lists.find(l => l.id === list.id);
          if (cur) cur.name = name;
          render();
        },
      });
      s.el.querySelector('[data-reset]').onclick = () => { s.close(); resetPacked(list.id, `„${list.name}“`); };
      s.el.querySelector('[data-del]').onclick = async () => {
        s.close();
        if (!await confirmSheet('Liste löschen?', `„${list.name}“ mit ${list.items.length} Einträgen wird endgültig entfernt.`, 'Löschen')) return;
        if (!await send('/packing/lists/' + list.id, { method: 'DELETE' })) return;
        data.lists = data.lists.filter(l => l.id !== list.id);
        render({ sort: true }); ctx.toast('Liste gelöscht');
      };
    }

    function menuSheet() {
      const s = nameSheet({
        title: 'Packliste verwalten', label: 'Titel', value: data.title, placeholder: 'z. B. Skiurlaub', required: false,
        extra: data.lists.length ? `<div class="pack-actions"><button type="button" class="btn" data-reset>${icon('refresh')}<span>Alle Listen auf „nicht gepackt“</span></button>
          <button type="button" class="btn danger" data-del>${icon('trash')}<span>Alle Listen löschen</span></button></div>` : '',
        onSave: async title => {
          if (!await send('/packing', { method: 'PUT', body: { title } })) return;
          data.title = title; render();
        },
      });
      s.el.querySelector('[data-reset]')?.addEventListener('click', () => { s.close(); resetPacked(undefined, 'Der Inhalt aller Listen'); });
      s.el.querySelector('[data-del]')?.addEventListener('click', async () => {
        s.close();
        if (!await confirmSheet('Alle Listen löschen?', 'Die komplette Packliste mit allen Einträgen wird endgültig entfernt.', 'Löschen')) return;
        const r = await send('/packing', { method: 'DELETE' });
        if (r) { data = r; render({ sort: true }); ctx.toast('Packliste gelöscht'); }
      });
    }

    function importSheet() {
      const s = ctx.sheet(`
        <form>
          <h2><span class="chip">${icon('paste')}</span>Text einfügen</h2>
          <p class="hint">Jede Überschrift wird eine eigene Liste. Zahl vorne = Soll, Zahl hinten = schon gepackt, [x] = abgehakt. Gibt es einen Eintrag schon, wird er aktualisiert.</p>
          <textarea class="field" name="text" rows="10" style="margin-top:12px" aria-label="Packliste als Text" autofocus
            placeholder="Mia:&#10;- [ ] 7 Socken 2&#10;- [x] Skihandschuhe&#10;&#10;Allgemein:&#10;- [ ] Ausweise"></textarea>
          <p class="hint" data-preview aria-live="polite"></p>
          <div class="foot"><button type="button" class="btn" data-close>Abbrechen</button><button class="btn primary" disabled>Übernehmen</button></div>
        </form>`);
      const form = s.el.querySelector('form'), btn = form.querySelector('.primary'), text = form.elements.text;
      text.addEventListener('input', () => {
        const { lists } = parseList(text.value);
        btn.disabled = !lists.length;
        form.querySelector('[data-preview]').textContent = lists.length ? 'Erkannt: ' + lists.map(l => `${l.name} (${l.items.length})`).join(', ') : '';
      });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        busy(btn, true);
        const r = await send('/packing/import', { method: 'POST', body: { text: text.value } });
        busy(btn, false);
        if (!r) return;
        s.close(); data = r; render({ sort: true }); ctx.toast('Packliste übernommen');
      });
    }

    // ---------- Bedienung ----------

    wireSteppers(root);
    root.addEventListener('submit', async e => {
      if (!e.target.matches('[data-add]')) return;
      e.preventDefault();
      const f = e.target.elements, list = active();
      const text = f.name.value.trim();
      if (!text) { f.name.focus(); return; }
      // „7 Socken“ im Textfeld funktioniert genauso wie die Schaltflächen
      const entry = parseEntry(text);
      const target = entry.target > 1 ? entry.target : toCount(f.target.value, 1);
      f.name.value = ''; f.target.value = 1; f.name.focus();
      const it = await send(`/packing/lists/${list.id}/items`, { method: 'POST', body: { name: text, target } });
      if (!it) { f.name.value = text; f.target.value = target; return; }
      data.lists.find(l => l.id === list.id)?.items.push(it);
      render();
    });

    root.addEventListener('click', e => {
      const on = sel => e.target.closest(sel);
      if (on('[data-import]')) return importSheet();
      if (on('[data-menu]')) return menuSheet();
      if (on('[data-new-list]')) return newListSheet();
      if (on('[data-edit-list]')) return listSheet(active());
      if (on('[data-toggle]')) { showDone = !showDone; return render(); }
      const tab = on('[data-tab]');
      if (tab) return select(tab.dataset.tab);

      const el = on('.pack');
      const it = el && findItem(el.dataset.id);
      if (!it) return;
      const step = on('[data-delta]');
      if (step) {
        const delta = +step.dataset.delta;
        buzz();
        patchItem(it, { delta }, () => setPacked(it, it.packed + delta));
      } else if (on('.check')) {
        const done = !it.done;
        if (done) buzz();
        patchItem(it, { done }, () => setDone(it, done));
      } else if (on('[data-edit]')) itemSheet(it);
    });

    await load({ sort: true });
    ctx.onRemote(() => { if (!pending) load(); });
  },
};
