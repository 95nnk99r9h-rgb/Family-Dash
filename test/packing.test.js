import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseEntry, parseList, setDone, setPacked, setTarget } from '../public/js/packing.js';

const NOTE = `Packliste Skiurlaub 

 Mia: 

- [ ] 9 Unterhosen 6
- [x] 7 Tshirts 6
- [x] Skihandschuhe 
- [ ] 3 Mützen 

Tom & Ida 

- [x] 4 Mützen Dicke & dünne 
- [ ] Babyphone 2 Kameras 
- [x]  8 Socken
- [ ] Ausweise!!!!!! 
`;

test('Einträge: Soll vorne, gepackt hinten', () => {
  assert.deepEqual(parseEntry('16 Bodys kurz & lang 15'), { name: 'Bodys kurz & lang', target: 16, packed: 15 });
  assert.deepEqual(parseEntry('Badehose '), { name: 'Badehose', target: 1, packed: 0 });
  assert.deepEqual(parseEntry('2x Skihosen'), { name: 'Skihosen', target: 2, packed: 0 });
  assert.deepEqual(parseEntry('3 Mützen Größe 52'), { name: 'Mützen Größe 52', target: 3, packed: 0 });
  assert.deepEqual(parseEntry('Creme 50'), { name: 'Creme 50', target: 1, packed: 0 });
  assert.deepEqual(parseEntry('50er Sonnencreme'), { name: '50er Sonnencreme', target: 1, packed: 0 });
});

test('Notiz mit Checkboxen', () => {
  const r = parseList(NOTE);
  assert.equal(r.title, 'Packliste Skiurlaub');
  assert.deepEqual(r.lists.map(l => [l.name, l.items.length]), [['Mia', 4], ['Tom & Ida', 4]]);
  const [hosen, shirts, handschuhe, muetzen] = r.lists[0].items;
  assert.deepEqual(hosen, { name: 'Unterhosen', target: 9, packed: 6, done: false });
  assert.deepEqual(shirts, { name: 'Tshirts', target: 7, packed: 6, done: true }); // abgehakt trotz Teilmenge
  assert.deepEqual(handschuhe, { name: 'Skihandschuhe', target: 1, packed: 1, done: true });
  assert.deepEqual(muetzen, { name: 'Mützen', target: 3, packed: 0, done: false });
  assert.deepEqual(r.lists[1].items[2], { name: 'Socken', target: 8, packed: 8, done: true });
  assert.equal(r.lists[1].items[1].name, 'Babyphone 2 Kameras');
});

test('Text ohne Aufzählungszeichen und ohne Überschrift', () => {
  const r = parseList('Packliste\n\nMia:\n7 Socken 2\nHelm\n\nPapa:\nUhr');
  assert.equal(r.title, 'Packliste');
  assert.deepEqual(r.lists.map(l => [l.name, l.items.length]), [['Mia', 2], ['Papa', 1]]);
  assert.deepEqual(parseList('- Helm\n- 2 Autos').lists.map(l => [l.name, l.items.length]), [['Allgemein', 2]]);
  assert.deepEqual(parseList('  \n').lists, []);
});

test('Regeln für Anzahl und Abhaken', () => {
  const it = { target: 7, packed: 5, done: false };
  setPacked(it, 7); assert.equal(it.done, true);
  setPacked(it, 9); assert.equal(it.packed, 7);
  setPacked(it, 6); assert.equal(it.done, false);
  setDone(it, true); assert.deepEqual(it, { target: 7, packed: 6, done: true });
  setDone(it, false); assert.equal(it.packed, 6);
  setTarget(it, 4); assert.deepEqual(it, { target: 4, packed: 4, done: true });
  setTarget(it, 5); assert.equal(it.done, false);
  setPacked(it, 0); setDone(it, true); assert.equal(it.packed, 5);
  setDone(it, false); assert.equal(it.packed, 0);
});

test('API: importieren, ändern, verschieben, löschen', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-'));
  // Bestehende Datenbank ohne Packlisten (Update einer alten Installation)
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ rev: 5, todos: [], meals: {}, settings: {} }));
  const port = 20000 + process.pid % 20000;
  fs.writeFileSync(path.join(dir, 'packliste.txt'), NOTE);
  let srv;
  const start = () => new Promise((ok, fail) => {
    srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, DATA_DIR: dir, PORT: port }, stdio: ['ignore', 'pipe', 'inherit'] });
    srv.stdout.once('data', ok); srv.once('exit', () => fail(new Error('Server beendet')));
  });
  const stop = () => new Promise(ok => { srv.once('exit', ok); srv.kill(); });
  t.after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  await start();
  const call = async (method, p, body) => {
    const r = await fetch(`http://localhost:${port}/api/packing${p}`, { method, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };

  // packliste.txt im Datenordner wird einmalig angelegt und kommt nach dem Löschen nicht zurück
  const seed = (await call('GET', '')).body;
  assert.equal(seed.title, 'Packliste Skiurlaub');
  assert.deepEqual(seed.lists.map(l => [l.name, l.items.length]), [['Mia', 4], ['Tom & Ida', 4]]);
  await call('DELETE', '');
  await stop(); await start();
  assert.deepEqual((await call('GET', '')).body, { title: '', lists: [] });
  await call('POST', '/import', { text: NOTE });
  const twice = (await call('POST', '/import', { text: NOTE })).body;
  assert.deepEqual(twice.lists.map(l => l.items.length), [4, 4]); // nichts doppelt
  const [mia, tom] = twice.lists;

  const id = mia.items[0].id;
  await Promise.all([1, 1, 1].map(delta => call('PATCH', '/items/' + id, { delta })));
  let cur = (await call('GET', '')).body.lists[0].items[0];
  assert.deepEqual([cur.packed, cur.done], [9, true]);

  await call('PATCH', '/items/' + id, { listId: tom.id, target: 10, name: 'Hosen' });
  const moved = (await call('GET', '')).body.lists;
  assert.equal(moved[0].items.length, 3);
  cur = moved[1].items.at(-1);
  assert.deepEqual([cur.name, cur.target, cur.packed, cur.done], ['Hosen', 10, 9, false]);

  const neu = await call('POST', `/lists/${mia.id}/items`, { name: '5 Socken', target: 5 });
  assert.deepEqual([neu.status, neu.body.name, neu.body.target], [201, 'Socken', 5]);
  assert.equal((await call('DELETE', '/items/' + neu.body.id)).status, 200);
  assert.equal((await call('PATCH', '/items/' + neu.body.id, { delta: 1 })).status, 404);
  assert.equal((await call('POST', '/lists', { name: ' ' })).status, 400);
  assert.equal((await call('POST', '/import', { text: '' })).status, 400);

  const reset = (await call('POST', '/reset', { listId: tom.id })).body.lists;
  assert.ok(reset[1].items.every(i => !i.done && !i.packed) && reset[0].items.some(i => i.done));
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).packing.lists.length === 2);
  await call('DELETE', '/lists/' + tom.id);
  assert.equal((await call('GET', '')).body.lists.length, 1);
});
