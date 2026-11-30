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
