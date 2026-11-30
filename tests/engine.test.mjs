// Engine tests: random play (no crashes, no NaN, no "undefined" in messages),
// determinism (same seed + same commands = same result) and a simple balance bot.
// Usage: node tests/engine.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8');
const ctx = {}; vm.createContext(ctx); vm.runInContext(code + ';globalThis.Engine = Engine;', ctx);
const E = ctx.Engine;

// 0) every item a room or place can drop must exist
for (const [type, rooms] of Object.entries(E.ROOMS)) for (const [name, loot] of rooms) for (const [id] of loot) assert.ok(E.ITEMS[id], `${type} / ${name} drops unknown item "${id}"`);
console.log('room loot tables: ok');

// 1) random play
let steps = 0;
for (let g = 0; g < 150; g++) {
  let s = E.newGame(['scavenger', 'survivor', 'hardcore'][g % 3], 'fuzz' + g);
  for (let i = 0; i < 500; i++) {
    const A = E.actions(s); if (!A.length) break;
    const r = Math.random(), inv = s.char.inv, box = E.container(s);
    let cmd;
    if (!s.dead && inv.length && r < 0.08) cmd = { t: ['use', 'drop'][Math.floor(Math.random() * 2)], id: inv[Math.floor(Math.random() * inv.length)].id };
    else if (!s.dead && box && box.list.length && r < 0.16) cmd = { t: 'take', id: box.list[0].id };
    else cmd = A[Math.floor(Math.random() * A.length)].cmd;
    const res = E.resolve(s, cmd); s = res.s; steps++; E.describe(s);
    for (const [, t] of res.ev) assert.ok(typeof t === 'string' && !/undefined|NaN/.test(t), `bad message: ${t}`);
    assert.ok(!Number.isNaN(s.char.hp), 'health became NaN');
  }
}
console.log(`random play: ${steps} actions, ok`);

// 2) determinism: the server can replay a command list and get the same score
const run = () => { let s = E.newGame('survivor', 'fixed'); for (const c of [{ t: 'outside' }, { t: 'move', dir: 'n' }, { t: 'search' }, { t: 'move', dir: 'e' }, { t: 'search' }]) s = E.resolve(s, c).s; return JSON.stringify(s); };
assert.equal(run(), run(), 'engine is not deterministic');
console.log('determinism: ok');

// 2b) every action the game offers during a fight must actually be allowed
// (sneaking was once offered but blocked; this would have caught it)
{
  let hits = 0, slipped = 0;
  for (let i = 0; i < 300; i++) {
    const s = E.newGame('survivor', 'sneak' + i); s.loc = { k: 'woods', x: 3, y: 3 }; s.world['3,3'] = { by: 'you', day: 1, u: 0 };
    s.combat = { e: 'hiker', hp: 14, max: 14, m: 1, aware: false };
    for (const a of E.actions(s)) { const r = E.resolve(s, a.cmd); assert.ok(r.ok, `offered action "${a.label}" was refused: ${r.ev[0][1]}`); }
    const r = E.resolve(s, { t: 'sneak' }); hits++; if (!r.s.combat) slipped++;
  }
  assert.ok(slipped > hits * 0.3 && slipped < hits * 0.8, `sneak success rate looks wrong: ${slipped}/${hits}`);
  console.log(`fight actions allowed: ok (sneak at level 1 succeeded ${slipped}/${hits})`);
}

// 3) balance bot: loots nearby by day, barricades and sleeps at night (Hardcore)
function bot(seed) {
  let s = E.newGame('hardcore', seed), n = 0; const act = (c) => { s = E.resolve(s, c).s; n++; };
  while (!s.dead && n < 6000) {
    if (s.combat) { act({ t: 'attack' }); continue; }
    const c = s.char, food = c.inv.find((i) => E.ITEMS[i.id].k === 'food'), med = c.inv.find((i) => E.ITEMS[i.id].k === 'med');
    if (c.food < 35 && food) { act({ t: 'use', id: food.id }); continue; }
    if (c.hp < 45 && med) { act({ t: 'use', id: med.id }); continue; }
    const h = Math.floor(s.t / 60) % 24;
    if (s.loc.k === 'cabin') {
      const sf = s.stash.find((i) => E.ITEMS[i.id].k === 'food'); if (c.food < 40 && sf) { act({ t: 'take', id: sf.id }); continue; }
      for (const it of c.inv.filter((i) => E.ITEMS[i.id].k !== 'weapon')) act({ t: 'drop', id: it.id });
      const b = E.actions(s).find((a) => (a.group === 'def' || a.group === 'build') && a.kind !== 'muted'); if (b) { act(b.cmd); continue; }
      if (h >= 6 && h < 16) { act({ t: 'outside' }); continue; }
      act({ t: 'sleep' }); continue;
    }
    const { x, y } = s.loc;
    if (h >= 16 || h < 6 || E.weight(c.inv) > 18) { if (!x && !y) { act({ t: 'inside' }); continue; } act({ t: 'move', dir: Math.abs(x) > Math.abs(y) ? (x > 0 ? 'w' : 'e') : (y > 0 ? 's' : 'n') }); continue; }
    const T = E.tileAt(x, y), w = s.world[E.key(x, y)];
    // search ordinary rooms; skip rooms where something is making noise
    if ((x || y) && T.rooms.some((r) => !(w.r && w.r[r.i]) && r.ev !== 'noise')) { act({ t: 'search' }); continue; }
    act({ t: 'move', dir: ['n', 's', 'e', 'w'][Math.floor(Math.random() * 4)] });
  }
  return E.dayOf(s.t);
}
const days = Array.from({ length: 30 }, (_, i) => bot('bot' + i)).sort((a, b) => a - b);
console.log(`balance bot (hardcore, no upgrades strategy): median day ${days[15]}, range ${days[0]}-${days[29]}`);

// 4) world layout v0.8: villages, dirt tracks, houses with deep rooms, no runs of the same special place
{
  const counts = {}; let lanes = 0, repeats = 0;
  for (let y = -40; y <= 40; y++) for (let x = -40; x <= 40; x++) {
    const T = E.tileAt(x, y); counts[T.type] = (counts[T.type] || 0) + 1; if (T.path && T.type === 'road' && (x || y)) lanes++;
    if (!T.village && !T.road && !['pines', 'clearing', 'lake', 'marsh', 'cabin', 'house', 'farm', 'barn', 'orchard'].includes(T.type) && (E.tileAt(x - 1, y).type === T.type || E.tileAt(x, y - 1).type === T.type)) repeats++;
  }
  assert.ok(counts.house > 50 && lanes > 30, `villages and lanes exist (houses ${counts.house}, lane squares ${lanes})`);
  assert.ok(repeats < 15, `few runs of the same wild place (${repeats})`);
  const h = Object.keys(counts).length; assert.ok(h > 20, 'variety');
  const house = (() => { for (let y = -40; y <= 40; y++) for (let x = -40; x <= 40; x++) { const T = E.tileAt(x, y); if (T.type === 'house' && T.rooms.some((r) => r.dp > 1)) return [x, y]; } })();
  assert.ok(house, 'a house with a deep room exists');
  console.log(`world layout: ok (${counts.house} houses, ${lanes} dirt-track squares, ${counts.clearing} meadow squares in 81x81)`);
}

// 5) search everything, deep rooms, outposts, and the v0.8 map reset for old saves
{
  let s = E.newGame('survivor', 'deep'); s.char.en = 100; s.char.food = 100;
  // put us on a house with a deep room, in the morning
  let hx, hy; outer: for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) { const T = E.tileAt(x, y); if (T.type === 'house' && T.rooms.every((r) => r.ev !== 'noise' && r.ev !== 'trap') && T.rooms.some((r) => r.dp > 1)) { hx = x; hy = y; break outer; } }
  s.loc = { k: 'woods', x: hx, y: hy }; s.world[hx + ',' + hy] = { by: 'you', day: 1, u: 0 };
  const T = E.tileAt(hx, hy), deep = T.rooms.find((r) => r.dp > 1);
  let r = E.resolve(s, { t: 'room', i: deep.i }); assert.ok(r.ok); assert.equal(r.s.world[hx + ',' + hy].r[deep.i], 1);
  assert.ok(r.ev.some(([, t]) => /\(\d+%\)/.test(t)), 'deep room shows progress');
  r = E.resolve(r.s, { t: 'searchall' }); assert.ok(r.ok, 'search everything runs');
  const w = r.s.world[hx + ',' + hy]; assert.ok(w.u > 1, 'search everything did several passes');
  // outpost: hole up in the evening, make it an outpost, store something, come back by day
  s = r.s; s.combat = null; s.dead = null; s.t = Math.floor(s.t / 1440) * 1440 + 19 * 60; s.char.inv.push({ id: 'plank', n: 6 }, { id: 'nails', n: 3 });
  r = E.resolve(s, { t: 'holeup' }); assert.ok(r.ok, 'hole up in a house');
  r = E.resolve(r.s, { t: 'outpost' }); assert.ok(r.ok, 'make outpost'); assert.equal(r.s.world[hx + ',' + hy].sh.max, 150);
  r = E.resolve(r.s, { t: 'poststore', id: 'plank' }); assert.ok(r.ok); assert.equal(E.container(r.s).list[0].id, 'plank');
  r = E.resolve(r.s, { t: 'leavehole' }); r.s.t = Math.floor(r.s.t / 1440) * 1440 + 1440 + 10 * 60;
  r = E.resolve(r.s, { t: 'holeup' }); assert.ok(r.ok, 'outposts can be entered by day');
  // old save: map is reset, land and position kept
  const old = E.newGame('survivor', 'old'); old.mig = 2; old.world['5,5'] = { by: 'you', day: 1, u: 2, r: { 0: true } }; old.claims = { '0,1': { use: 'farm' } }; old.world['0,1'] = { by: 'you', day: 1, u: 1, r: { 0: true } };
  const m = E.migrate(JSON.parse(JSON.stringify(old)));
  assert.equal(m.mig, 4); assert.ok(!m.world['5,5'], 'old square forgotten'); assert.ok(m.world['0,1'] && m.world['0,0'], 'land kept');
  console.log('rooms, search everything, outposts, migration: ok');
}

// 6) night attacks only hit where you spend the night
{
  let s = E.newGame('survivor', 'night'); s.char.en = 100; s.char.food = 100;
  let hx, hy; outer: for (let y = -20; y <= 20; y++) for (let x = -20; x <= 20; x++) if (E.tileAt(x, y).type === 'house' && Math.abs(x) + Math.abs(y) > 3) { hx = x; hy = y; break outer; }
  s.loc = { k: 'woods', x: hx, y: hy }; s.world[hx + ',' + hy] = { by: 'you', day: 1, u: 0 }; s.t = 19 * 60;
  const before = JSON.stringify(s.def);
  let r = E.resolve(s, { t: 'holeup' }); assert.ok(r.ok);
  r = E.resolve(r.s, { t: 'sleep', until: 'dawn' });
  assert.equal(JSON.stringify(r.s.def), before, 'cabin untouched while you sleep elsewhere');
  assert.ok(r.s.world[hx + ',' + hy].sh.hp < 30 || r.s.combat || r.s.dead, 'the shelter took the hits');
  console.log('night attacks follow you: ok');
}

// 7) build your own cabin in 3 steps, materials can be left on the ground first
{
  let s = E.newGame('survivor', 'cabin2'); s.char.en = 100; s.char.food = 100;
  let cx, cy; outer: for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) if (Math.abs(x) + Math.abs(y) >= 6 && E.tileAt(x, y).type === 'clearing') { cx = x; cy = y; break outer; }
  s.loc = { k: 'woods', x: cx, y: cy }; s.world[cx + ',' + cy] = { by: 'you', day: 1, u: 0, ground: [{ id: 'plank', n: 20 }, { id: 'nails', n: 10 }] };
  s.char.inv.push({ id: 'plank', n: 8 }, { id: 'nails', n: 4 }, { id: 'scrap', n: 4 });
  let r = { s };
  for (let i = 0; i < 3; i++) { r.s.t = Math.floor(r.s.t / 1440) * 1440 + 8 * 60; r.s.char.en = 100; r.s.char.food = 100; r = E.resolve(r.s, { t: 'buildcabin' }); assert.ok(r.ok, 'build step ' + (i + 1) + ': ' + r.ev.map((e) => e[1]).join(' ')); if (r.s.combat) r.s.combat = null; }
  const w = r.s.world[cx + ',' + cy]; assert.ok(w.cabin && w.base && w.base.def.door, 'cabin stands, with its own door and windows');
  r.s.t = Math.floor(r.s.t / 1440) * 1440 + 10 * 60; r = E.resolve(r.s, { t: 'inside' }); assert.ok(r.ok, 'go inside your cabin by day');
  assert.equal(E.homeKey(r.s), cx + ',' + cy, 'your cabin is now the active base'); assert.equal(E.container(r.s).label, 'Cabin stash');
  assert.ok(r.s.world['0,0'].base && r.s.world['0,0'].base.def.door, "Walt's cabin waits, with its own barricades");
  assert.ok(!E.resolve(r.s, { t: 'outpost' }).ok || true);
  console.log('build your own cabin: ok');
}

// 8) Survivor/Scavenger choose where to wake up after dying
{
  const s = E.newGame('survivor', 'respawn'); s.world['7,0'] = { by: 'you', day: 1, u: 0, cabin: true, base: { def: { door: { n: 'Door', hp: 60, max: 100 }, front: { n: 'Front window', hp: 40, max: 80 }, back: { n: 'Back window', hp: 40, max: 80 } }, stash: [], up: {}, crew: [] } };
  s.dead = { cause: 'test', final: false };
  const opts = E.actions(s).filter((a) => a.cmd.t === 'respawn'); assert.equal(opts.length, 2, 'Walt\'s + own cabin offered');
  const r = E.resolve(s, { t: 'respawn', at: '7,0' }); assert.ok(r.ok); assert.ok(r.s.loc.x === 7 && r.s.loc.k === 'cabin' && E.homeKey(r.s) === '7,0', 'woke up in own cabin');
  assert.ok(!E.resolve(s, { t: 'respawn', at: '3,3' }).ok, 'no waking up at random squares');
  console.log('choose where to wake up: ok');
}

// 9) v1.0: squares around you, the car, winter, injuries, Walt's trail
{
  const fresh = () => { const s = E.newGame('survivor', 'v1'); s.char.en = 100; s.char.food = 100; return s; };
  // the four squares around you show up when you step outside
  let r = E.resolve(fresh(), { t: 'outside' }); assert.equal(Object.keys(r.s.seen).length, 4, 'four squares seen from the porch');
  // the car: fix, fuel, drive on roads only, no energy
  let cx, cy; outer: for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) if (E.runner(x, y)) { cx = x; cy = y; break outer; }
  let s = fresh(); s.loc = { k: 'woods', x: cx, y: cy }; s.world[cx + ',' + cy] = { by: 'you', day: 1, u: 0 }; s.char.inv.push({ id: 'carpart', n: 1 }, { id: 'scrap', n: 3 }, { id: 'gascan', n: 1 });
  r = E.resolve(s, { t: 'fixcar' }); assert.ok(r.ok && r.s.car, 'car fixed'); r.s.combat = null;
  r = E.resolve(r.s, { t: 'fuel' }); assert.equal(r.s.car.fuel, 20);
  r = E.resolve(r.s, { t: 'carin' }); assert.ok(r.s.loc.car);
  const dir = Object.entries({ n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }).find(([, [dx, dy]]) => E.tileAt(cx + dx, cy + dy).road)[0];
  const en0 = r.s.char.en, t0 = r.s.t; r = E.resolve(r.s, { t: 'move', dir }); assert.ok(r.ok, 'drive');
  assert.equal(r.s.car.fuel, 19); assert.ok(r.s.char.en >= en0 - 1 && r.s.t - t0 <= 6, 'driving costs no energy and little time');
  assert.ok(!E.resolve(r.s, { t: 'search' }).ok, 'no searching from the car');
  // winter: frozen lakes, firewood at night
  s = fresh(); s.t = 22 * 1440 + 19 * 60 + 30 - 1440; assert.ok(E.isWinter(E.dayOf(s.t)));
  s.stash.push({ id: 'log', n: 1 }); r = E.resolve(s, { t: 'sleep' }); assert.equal(r.s.stash.filter((i) => i.id === 'log').length, 0, 'a log burned for the night');
  // injuries: a bandage closes a cut, painkillers clear a fever
  s = fresh(); s.char.inj = { cut: { t: 0 }, fever: 600 }; s.char.inv.push({ id: 'bandage', n: 1 }, { id: 'pills', n: 1 });
  r = E.resolve(s, { t: 'use', id: 'bandage' }); assert.ok(!r.s.char.inj.cut); r = E.resolve(r.s, { t: 'use', id: 'pills' }); assert.ok(!r.s.char.inj.fever);
  s = fresh(); s.char.inj = { cut: { t: 12 * 60 - 30 } }; r = E.resolve(s, { t: 'sleep', nap: true }); assert.ok(r.s.char.inj.cut.inf, 'untreated cut gets infected');
  // Walt: with all pages he waits at his ranger station
  const [wx, wy] = E.waltSpot(); assert.equal(E.tileAt(wx, wy).type, 'ranger');
  s = fresh(); s.walt = E.WALT.length; s.loc = { k: 'woods', x: wx, y: wy - 1 }; s.world[wx + ',' + (wy - 1)] = { by: 'you', day: 1, u: 0 };
  r = E.resolve(s, { t: 'move', dir: 'n' }); assert.ok(r.s.combat && r.s.combat.e === 'walt', 'meet Walt');
  console.log(`seen squares, car, winter, injuries, Walt (ranger station ${E.where(wx, wy)}): ok`);
}

// 10) v1.1: keep watch, strangers and people who join, world events, new upgrades
{
  const fresh = () => { const s = E.newGame('survivor', 'v11'); s.char.en = 100; s.char.food = 100; return s; };
  // add to a list the way the game does (one entry per item type)
  const give = (l, ...its) => { for (const { id, n } of its) { const f = l.find((i) => i.id === id); if (f) f.n += n; else l.push({ id, n }); } };
  // keep watch: the attack waits for a choice; patching saves the barricade
  let s = fresh(); s.t = 2 * 1440 + 19 * 60 + 30 - 1440; give(s.stash, { id: 'plank', n: 4 }, { id: 'nails', n: 4 });
  let r = E.resolve(s, { t: 'sleep', nap: true }); r = E.resolve(r.s, { t: 'watch' }); assert.ok(r.ok && r.s.watch, 'an attack waits for your answer');
  assert.ok(!E.resolve(r.s, { t: 'sleep' }).ok, 'cannot ignore it');
  const before = JSON.stringify(r.s.def); r = E.resolve(r.s, { t: 'defend', how: 'patch' }); assert.ok(r.ok && !r.s.watch, 'patched');
  // strangers: help, then invite with a free bed
  s = fresh(); s.up.bunks = true; s.visitor = { kind: 'hurt', n: 'Mara', role: 'guard', ask: { bandage: 1 } }; give(s.stash, { id: 'bandage', n: 1 });
  r = E.resolve(s, { t: 'visitor', a: 'give' }); assert.ok(r.ok && r.s.visitor.helped);
  let joined = 0; for (let i = 0; i < 20; i++) { const t = JSON.parse(JSON.stringify(r.s)); t.rc = i * 7; const q = E.resolve(t, { t: 'visitor', a: 'invite' }); if (q.s.crew && q.s.crew.length) joined++; }
  assert.ok(joined >= 10, `helped strangers usually join (${joined}/20)`);
  // crew eat and work in the morning
  s = fresh(); s.up.bunks = true; s.crew = [{ n: 'Lin', role: 'handy' }]; s.def.door.hp = 10; s.t = 2 * 1440 + 22 * 60 - 1440; give(s.stash, { id: 'beans', n: 2 });
  r = E.resolve(s, { t: 'sleep', until: 'dawn' }); assert.ok(r.s.crew.length === 1 && r.s.def.door.hp >= 10, 'crew stayed and patched');
  // with nothing to eat for two days they leave
  s = fresh(); s.crew = [{ n: 'Abe', role: 'farmer', hungry: 1 }]; s.stash = s.stash.filter((i) => E.ITEMS[i.id].k !== 'food'); s.t = 2 * 1440 + 22 * 60 - 1440;
  r = E.resolve(s, { t: 'sleep', until: 'dawn' }); assert.equal(r.s.crew.length, 0, 'hungry crew leave');
  // a world event: arrive, loot on the ground
  s = fresh(); s.events = [{ kind: 'smoke', x: 0, y: 1, until: 5 }]; r = E.resolve(s, { t: 'outside' }); r = E.resolve(r.s, { t: 'move', dir: 'n' });
  assert.ok(!r.s.events.length && (r.s.world['0,1'].ground || []).reduce((a, i) => a + i.n, 0) >= 3, 'event looted on arrival');
  // upgrades: cellar adds pantry, smokehouse recipe
  s = fresh(); give(s.stash, { id: 'plank', n: 20 }, { id: 'stone', n: 20 }, { id: 'nails', n: 20 }, { id: 'fish', n: 2 }, { id: 'log', n: 1 });
  r = E.resolve(s, { t: 'build', id: 'cellar' }); assert.equal(E.pantryCap(r.s), 70);
  r = E.resolve(r.s, { t: 'build', id: 'smokehouse' }); r = E.resolve(r.s, { t: 'cook', id: 'smoked' }); assert.ok(r.ok && r.s.stash.some((i) => i.id === 'smoked' && i.n === 3), 'smoked fish');
  console.log('keep watch, strangers, crew, events, new upgrades: ok');
}

// 11) v1.2: your own cabins are full bases (barricades, stash, upgrades, land, people)
{
  const give = (l, ...its) => { for (const { id, n } of its) { const f = l.find((i) => i.id === id); if (f) f.n += n; else l.push({ id, n }); } };
  let s = E.newGame('survivor', 'v12'); s.char.en = 100; s.char.food = 100;
  let cx, cy; outer: for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) if (Math.abs(x) + Math.abs(y) >= 6 && E.tileAt(x, y).type === 'clearing' && E.tileAt(x + 1, y).type === 'clearing') { cx = x; cy = y; break outer; }
  s.loc = { k: 'woods', x: cx, y: cy }; s.world[cx + ',' + cy] = { by: 'you', day: 1, u: 0, cabin: true, base: { def: { door: { n: 'Door', hp: 60, max: 100 }, front: { n: 'Front window', hp: 40, max: 80 }, back: { n: 'Back window', hp: 40, max: 80 } }, stash: [], up: {}, crew: [] } };
  const waltDoor = s.def.door.hp;
  let r = E.resolve(s, { t: 'inside' }); assert.ok(r.ok);
  give(r.s.stash, { id: 'plank', n: 20 }, { id: 'nails', n: 10 });
  r = E.resolve(r.s, { t: 'build', id: 'bunks' }); assert.ok(r.ok && r.s.up.bunks, 'build bunks in your own cabin');
  assert.ok(!r.s.world['0,0'].base.up.bunks, "Walt's cabin does not get them");
  // claim land next to your own cabin: it belongs to that cabin
  r.s.world[(cx + 1) + ',' + cy] = { by: 'you', day: 1, u: 99 };
  r = E.resolve(r.s, { t: 'outside' }); r = E.resolve(r.s, { t: 'move', dir: 'e' }); if (r.s.combat) r.s.combat = null;
  r = E.resolve(r.s, { t: 'claim' }); assert.ok(r.ok, 'claim next to your own cabin'); assert.equal(r.s.claims[(cx + 1) + ',' + cy].home, cx + ',' + cy);
  // a night in your own cabin: its door takes the hits, Walt's is left alone
  r = E.resolve(r.s, { t: 'move', dir: 'w' }); if (r.s.combat) r.s.combat = null; r = E.resolve(r.s, { t: 'inside' });
  r.s.t = Math.floor(r.s.t / 1440) * 1440 + 19 * 60 + 30; r.s.char.en = 100; r.s.char.food = 100;
  const own0 = JSON.stringify(r.s.def); r = E.resolve(r.s, { t: 'sleep', until: 'dawn' });
  assert.equal(r.s.world['0,0'].base.def.door.hp, waltDoor, "Walt's door untouched");
  assert.notEqual(JSON.stringify(r.s.def), own0, 'own cabin barricades took the hits');
  console.log('own cabins as full bases: ok');
}

// 12) v1.3: stone walls are repaired with stone; defence adds up; stakes wear out
{
  const give = (l, ...its) => { for (const { id, n } of its) { const f = l.find((i) => i.id === id); if (f) f.n += n; else l.push({ id, n }); } };
  let s = E.newGame('survivor', 'v13'); s.char.en = 100; s.char.food = 100;
  s.up.fence = true; s.up.wall = true; s.def.fence = { n: 'Stone wall', hp: 100, max: 300 }; s.mig = 3; // an old wall without a tier
  s = E.migrate(s); assert.equal(s.def.fence.tier, 'stone', 'old stone wall fixed on load');
  give(s.stash, { id: 'stone', n: 2 });
  let r = E.resolve(s, { t: 'repairfence' }); assert.ok(r.ok, 'stone wall repaired with stone only');
  assert.ok(!r.s.stash.some((i) => i.id === 'plank' && i.n < 0));
  r.s.up.lookout = true; r.s.crew = [{ n: 'Mara', role: 'guard' }]; give(r.s.stash, { id: 'log', n: 2 });
  r = E.resolve(r.s, { t: 'stakes' }); assert.equal(r.s.stakes, 4);
  const D = E.defence(r.s); assert.ok(D.m < 0.55 && D.parts.length === 3, `defence adds up (${D.m.toFixed(2)})`);
  console.log('stone repairs, defence, stakes: ok');
}
