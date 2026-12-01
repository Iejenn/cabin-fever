// ===== ENGINE =====
// Pure game rules: resolve(state, cmd) -> { s, ev, ok }. No DOM in here.
// Every random roll comes from the run seed + an action counter, so the server can later
// replay a player's command list and recompute their score (anti-cheat for highscores).
const Engine = (() => {
  const H = (str) => { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (h ^= h >>> 16) >>> 0; };
  const mulberry = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const srng = (...p) => mulberry(H(p.join('|')));
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  const rint = (r, a, b) => a + Math.floor(r() * (b - a + 1));
  const wpick = (r, table) => { let tot = 0; for (const [, w] of table) tot += w; let x = r() * tot; for (const [id, w] of table) { if ((x -= w) < 0) return id; } return table[table.length - 1][0]; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const key = (x, y) => x + ',' + y;

  // One shared world for everyone (later: one per season). Runs differ, the woods do not.
  const WORLD_SEED = 'season-1';
  const CAP = 25, // kg you carry comfortably; above that you slow down, above 1.5x you cannot walk
    START_T = 7 * 60, FOOD_TICK = 12;

  const MODES = {
    scavenger: { n: 'Scavenger', d: 'Die and you wake up hours later, bag and all. The gentle way in.' },
    survivor: { n: 'Survivor', d: 'Die and your bag stays where you fell, and your skills slip a little. Go back for it.' },
    hardcore: { n: 'Hardcore', d: 'One life. Die and it is over, and your name goes on the Fallen list.' },
  };

  const ITEMS = {
    beans: { n: 'Canned beans', w: 0.5, k: 'food', food: 30, d: 'Uncle Walt bought these in bulk. Now you know why.' },
    jerky: { n: 'Beef jerky', w: 0.2, k: 'food', food: 20, d: 'Tastes like a saddle. A good saddle.' },
    trailmix: { n: 'Trail mix', w: 0.3, k: 'food', food: 15, d: 'Someone already ate all the chocolate bits.' },
    peaches: { n: 'Canned peaches', w: 0.5, k: 'food', food: 28, d: 'Syrup and joy.' },
    fish: { n: 'Raw fish', w: 0.6, k: 'food', food: 25, sick: 0.3, d: 'Sushi, technically.' },
    berries: { n: 'Wild berries', w: 0.2, k: 'food', food: 12, sick: 0.2, d: 'Ninety percent sure these are the good ones.' },
    mystery: { n: 'Unlabeled can', w: 0.5, k: 'food', food: [5, 45], sick: 0.25, d: 'Could be peaches. Could be dog food.' },
    apple: { n: 'Apple', w: 0.2, k: 'food', food: 14, d: 'Crisp. A little bruised. Like you.' },
    energy: { n: 'Energy drink', w: 0.3, k: 'food', food: 5, en: 35, d: 'Warm, flat, 400% of your daily sugar. Wide awake.' },
    potato: { n: 'Potato', w: 0.3, k: 'food', food: 20, d: 'Homegrown. You are a farmer now.' },
    bandage: { n: 'Bandage', w: 0.1, k: 'med', hp: 20, d: 'Mostly clean.' },
    medkit: { n: 'First aid kit', w: 1, k: 'med', hp: 45, d: 'Everything you need, plus expired aspirin.' },
    pills: { n: 'Painkillers', w: 0.1, k: 'med', hp: 30, d: 'Take two and call nobody in the morning.' },
    whiskey: { n: "Walt's whiskey", w: 1, k: 'med', hp: 12, food: 5, d: 'You were told not to touch it.' },
    hatchet: { n: "Walt's hatchet", w: 1.5, k: 'weapon', dmg: [4, 9] },
    crowbar: { n: 'Crowbar', w: 2, k: 'weapon', dmg: [5, 10] },
    shovel: { n: 'Shovel', w: 2.5, k: 'weapon', dmg: [5, 9] },
    machete: { n: 'Machete', w: 1, k: 'weapon', dmg: [6, 12] },
    club: { n: 'Spiked club', w: 1.5, k: 'weapon', dmg: [7, 12] },
    fireaxe: { n: 'Fire axe', w: 3, k: 'weapon', dmg: [9, 15] },
    log: { n: 'Log', w: 4, k: 'mat', d: 'Saw it into 2 planks on the sawbench at the cabin.' },
    plank: { n: 'Plank', w: 2, k: 'mat', d: 'Barricades, fences, everything.' },
    stone: { n: 'Stone', w: 3, k: 'mat', d: 'For stone walls. Break it at a quarry.' },
    nails: { n: 'Nails', w: 0.5, k: 'mat', d: 'A rusty handful.' },
    scrap: { n: 'Scrap metal', w: 1, k: 'mat', d: 'For the workbench and the lookout.' },
    smoked: { n: 'Smoked fish', w: 0.4, k: 'food', food: 30, d: 'Leathery, salty, perfect.' },
    seeds: { n: 'Seed packet', w: 0.1, k: 'mat', d: 'Potatoes, says the packet. Optimistically.' },
    carpart: { n: 'Car battery & plugs', w: 8, k: 'mat', d: 'With 3 scrap metal, this gets a dead car going again.' },
    gascan: { n: 'Gas can', w: 6, k: 'mat', d: 'Full. Pour it into your car for 20 blocks of driving.' },
    shotgun: { n: "Walt's shotgun", w: 3.5, k: 'weapon', dmg: [12, 20] },
  };
  const FISTS = { n: 'Fists', dmg: [2, 5] };
  ITEMS.grilled = { n: 'Grilled fish', w: 0.5, k: 'food', food: 35, d: 'Smoky, flaky, nobody got sick. A triumph.' };
  ITEMS.baked = { n: 'Baked potatoes', w: 0.6, k: 'food', food: 50, d: 'Stove-baked. Walt would be proud.' };

  // Learn-by-doing skills: you get better at what you actually do. Level 1-10.
  const SKILLS = {
    combat: { n: 'Combat', d: 'More damage, more perfect hits, they miss you more.' },
    stealth: { n: 'Sneaking', d: 'Better odds of slipping past enemies that have not seen you.' },
    scavenging: { n: 'Scavenging', d: 'Fewer empty searches, more items per search.' },
    carpentry: { n: 'Carpentry', d: 'Barricades and fence repairs hold more.' },
    survival: { n: 'Survival', d: 'Fewer encounters, better escapes, food lasts longer.' },
    cooking: { n: 'Cooking', d: 'Risky food makes you sick less, all food fills more.' },
  };
  const xpFor = (L) => 10 * L * L; // total XP needed to go from level L to L+1
  // no level cap: every level needs a bit more XP than the last, and makes you a little better
  const lvl = (xp) => { let L = 1; xp = xp || 0; while (xp >= xpFor(L)) L++; return L; };
  // Tiredness drags every skill down until you sleep
  const tiredPenalty = (en) => en < 10 ? 3 : en < 25 ? 2 : en < 50 ? 1 : 0;
  // Injuries: a fever or an infected cut makes every skill 1 level weaker until treated
  const injPenalty = (c) => (c.inj && c.inj.fever ? 1 : 0) + (c.inj && c.inj.cut && c.inj.cut.inf ? 1 : 0);
  const eff = (s, k) => Math.max(1, lvl(s.char.sk[k] || 0) - tiredPenalty(s.char.en) - injPenalty(s.char));
  const INJURIES = {
    sprain: { n: 'Sprained ankle', d: 'Walking takes 50% longer. Heals in a day; a bandage helps.' },
    cut: { n: 'Deep cut', d: 'Bandage it within 12 hours or it gets infected.' },
    infected: { n: 'Infected cut', d: 'Costs health every hour and weakens every skill. Painkillers or a first aid kit clear it.' },
    fever: { n: 'Fever', d: 'Every skill a level weaker and energy drains faster. Painkillers or a first aid kit help; it passes in a day.' },
  };
  const injList = (c) => { const i = c.inj || {}, out = []; if (i.sprain) out.push('sprain'); if (i.cut) out.push(i.cut.inf ? 'infected' : 'cut'); if (i.fever) out.push('fever'); return out; };
  function hurt(s, ev, kind) {
    const c = s.char; c.inj = c.inj || {};
    if (kind === 'sprain' && !c.inj.sprain) { c.inj.sprain = 24 * 60; ev.push(['alert', 'You land badly. Sprained ankle: walking is slower until it heals (a bandage helps).']); }
    if (kind === 'cut' && !c.inj.cut) { c.inj.cut = { t: 0 }; ev.push(['alert', 'That one opened you up. A deep cut: bandage it within 12 hours or it gets infected.']); }
    if (kind === 'fever' && !c.inj.fever) { c.inj.fever = 24 * 60; ev.push(['alert', 'You are burning up. Fever: every skill is weaker and you tire faster. Painkillers help.']); }
  }
  const b = (s, k) => eff(s, k) - 1; // bonus steps above level 1
  function gain(s, ev, k, n) {
    const before = lvl(s.char.sk[k] || 0); s.char.sk[k] = (s.char.sk[k] || 0) + n; const after = lvl(s.char.sk[k]);
    if (after > before) ev.push(['good', `${SKILLS[k].n} is now level ${after}.`]);
  }
  // chances grow with skill but level off (never 100%): fade(b, r) goes 0 → 1 slowly
  const fade = (bb, r) => 1 - Math.pow(r, bb);
  const cap = (v, hi) => Math.min(hi, v);
  // chance to sneak past an enemy that has not seen you; Sneaking skill helps, darkness hides you a bit less well from them
  const sneakChance = (s) => cap((0.5 + 0.4 * fade(b(s, 'stealth'), 0.94)) * (isNight(s.t) ? 0.9 : 1) + (wx(s) === 'fog' ? 0.15 : 0), 0.95);
  const tire = (s, n) => { s.char.en = Math.max(0, s.char.en - n); };
  const STOVE = {
    grilled: { n: 'Grill fish', cost: { fish: 1, plank: 1 }, gives: 'grilled' },
    baked: { n: 'Bake potatoes', cost: { potato: 2, plank: 1 }, gives: 'baked' },
    smoked: { n: 'Smoke fish (smokehouse)', cost: { fish: 2, log: 1 }, gives: 'smoked', k: 3, needs: 'smokehouse' },
  };

  const TILES = {
    pines: { n: 'Pine forest', g: '^', w: 14, s: 2, loot: [['log', 3], ['berries', 2], ['nails', 1]], d: ['Pines so tall and close the daylight comes in green. Something has been dragged through the needles here.', 'Deadfall everywhere. Good wood, if you do not mind what is lying under it.'] },
    clearing: { n: 'Clearing', g: '.', w: 8, s: 1, loot: [['berries', 3], ['seeds', 2], ['plank', 1]], d: ['A meadow of wildflowers. Peaceful. Suspiciously peaceful.', 'Open ground. You can see them coming. They can see you too.'] },
    logging: { n: 'Logging camp', g: 'L', w: 5, s: 3, danger: 0.1, loot: [['plank', 5], ['nails', 3], ['fireaxe', 1], ['scrap', 1]], d: ['Stacks of cut timber and a sign: 214 DAYS WITHOUT AN ACCIDENT. Someone crossed out the number.', 'A skidder sits with its door open. The radio is still tuned to a station that went silent.'] },
    ranger: { n: 'Ranger station', g: 'R', w: 3, s: 2, danger: 0.15, loot: [['bandage', 3], ['medkit', 1], ['jerky', 2], ['crowbar', 1], ['nails', 1]], d: ['A poster of Smokey the... a cartoon bear. ONLY YOU CAN PREVENT, it says. The rest is torn off.', 'The fire-danger sign is set to EXTREME. It has been right about everything else.'] },
    gas: { n: 'Gas station', g: 'G', w: 4, s: 2, danger: 0.1, loot: [['jerky', 2], ['trailmix', 3], ['peaches', 1], ['scrap', 2], ['mystery', 2], ['nails', 2]], d: ['The last gas for 60 miles. Pumps dry, hot dog roller still turning, somehow.', 'The bathroom key is chained to a hubcap. Nobody is getting that key.'] },
    campground: { n: 'Campground', g: 'c', w: 6, s: 2, loot: [['beans', 2], ['trailmix', 2], ['plank', 1], ['whiskey', 1], ['bandage', 1], ['nails', 2]], d: ['Tents zipped shut. You do not unzip them. You are not an idiot.', 'A campfire ring with a marshmallow on a stick, toasted perfectly, then abandoned.'] },
    stand: { n: 'Hunting stand', g: 'h', w: 4, s: 1, loot: [['machete', 1], ['jerky', 2], ['plank', 2], ['nails', 2]], d: ['A ladder to a box in a tree. The hunter is still up there. Do not look up.', 'Empty shell casings and a thermos of very cold coffee.'] },
    bus: { n: 'Crashed school bus', g: 'B', w: 3, s: 2, danger: 0.2, loot: [['scrap', 3], ['trailmix', 2], ['bandage', 1], ['pills', 1], ['nails', 2]], d: ['A field trip that never got there. A banner inside: CAMP PINEWOOD OR BUST.', 'On its side in the ditch. The stop sign still swings out when the wind blows.'] },
    farm: { n: 'Farmhouse', g: 'F', w: 4, s: 3, danger: 0.1, loot: [['seeds', 3], ['beans', 2], ['plank', 2], ['nails', 3], ['shovel', 1]], d: ['A porch swing, a rocking chair, and a barn door banging slowly. Bang. Bang.', 'The farmer barricaded the house from outside. You decide to respect that.'] },
    lake: { n: 'Lake', g: '~', w: 5, s: 0, loot: [['fish', 1]], d: ['Flat black water. A canoe drifts in the middle, paddling itself very, very slowly.', 'A dock, a tackle box, and a sign: CATCH AND RELEASE. You will not be releasing.'] },
    quarry: { n: 'Quarry', g: 'Q', w: 3, s: 2, danger: 0.1, loot: [['scrap', 4], ['nails', 4], ['crowbar', 1], ['stone', 3]], d: ['A huge stone bowl. Things fell in. Things are still down there, walking in circles.', 'Rusted machines and a hard-hat sign that has seen better days.'] },
    summer: { n: 'Camp Pinewood', g: 'K', w: 3, s: 3, danger: 0.2, loot: [['bandage', 2], ['beans', 2], ['trailmix', 2], ['pills', 1], ['plank', 2], ['nails', 2]], d: ['Cabins named after birds. A whistle on a lanyard. Somewhere, someone is still taking attendance.', 'The arts-and-crafts hut is full of macaroni portraits. Of what, you cannot tell any more.'] },
    car: { n: 'Abandoned car', g: 'v', w: 6, s: 1, loot: [['scrap', 2], ['mystery', 2], ['whiskey', 1], ['nails', 1]], d: ['Hazard lights died a long time ago. A dog-eared map on the dash, a route circled in red.', 'Keys in the ignition, tank empty. So close.'] },
    chapel: { n: 'Woodland chapel', g: '+', w: 2, s: 2, loot: [['beans', 2], ['peaches', 2], ['bandage', 1], ['nails', 2]], d: ['The sign says ALL ARE WELCOME. The barricade says otherwise.', 'Candles burned down to nothing, and a guestbook. The last entry just says "sorry".'] },
    road: { n: 'Road', g: '=', w: 0, s: 1, loot: [['scrap', 3], ['nails', 2], ['mystery', 1], ['bottle', 0]], d: ['Cracked asphalt and a faded centre line. The road goes on, like it never heard the news.', 'Skid marks, a lost shoe, a speed-limit sign someone used for target practice.', 'A road sign: SCENIC ROUTE. Technically still true.'] },
    diner: { n: 'Roadside diner', g: 'D', w: 0, s: 3, danger: 0.1, loot: [['beans', 2], ['peaches', 2], ['jerky', 1], ['knife', 0], ['nails', 1], ['whiskey', 1]], d: ['A neon sign that once said OPEN 24 HRS. The pie case is empty. Someone licked it clean.', 'Booths, a jukebox, and a bell over the door that you really wish had not just rung.'] },
    motel: { n: 'Pine Rest Motel', g: 'M', w: 0, s: 3, danger: 0.15, loot: [['bandage', 2], ['pills', 1], ['nails', 3], ['plank', 2], ['trailmix', 1]], d: ['VACANCY, blinks nothing. Twelve rooms, twelve doors, most of them open.', 'Ice machine, vending machine, and a pool full of leaves and something else.'] },
    hardware: { n: 'Hardware store', g: 'H', w: 0, s: 3, danger: 0.1, loot: [['nails', 6], ['plank', 2], ['scrap', 2], ['crowbar', 1], ['fireaxe', 1]], d: ['Aisle 7: nails. All the nails. You could cry.', 'The paint mixer is still loaded with a can of Eggshell Hope.'] },
    trailer: { n: 'Trailer park', g: 'P', w: 0, s: 3, danger: 0.15, loot: [['beans', 2], ['nails', 3], ['scrap', 2], ['whiskey', 1], ['mystery', 2]], d: ['Lawn flamingos, a satellite dish and a hand-painted sign: BEWARE OF EVERYTHING.', 'Trailers in a ring like wagons. One of them still has its curtains twitching.'] },
    orchard: { n: 'Apple orchard', g: 'o', w: 0, s: 3, loot: [['apple', 6], ['seeds', 1], ['plank', 1]], d: ['Rows of apple trees, heavy with fruit nobody picked. The wasps are thriving.', 'A ladder against a tree, a basket half full. The picker left in a hurry.'] },
    barn: { n: 'Old barn', g: 'b', w: 0, s: 3, danger: 0.1, loot: [['nails', 4], ['plank', 3], ['scrap', 2], ['seeds', 1], ['shovel', 1]], d: ['Hay bales, a tractor with no tyres, and a weathervane that only points at you.', 'Something big lived in that stall. The door is bent outwards.'] },
    marsh: { n: 'Marsh', g: ',', w: 0, s: 1, danger: 0.1, loot: [['berries', 2], ['fish', 2], ['scrap', 1]], d: ['Reeds and sucking mud. Every step sounds like a kiss you did not ask for.', 'Mist on black water. Bubbles rise from below. Do not think about why.'] },
    cave: { n: 'Cave', g: 'n', w: 0, s: 2, danger: 0.15, loot: [['scrap', 2], ['jerky', 1], ['whiskey', 1], ['nails', 1], ['stone', 2]], d: ['A dry cave with an old campfire and a sleeping bag. One way in, one way out.', 'Bat droppings, cold air, and scratch marks on the wall counting days. 41.'] },
    sawmill: { n: 'Sawmill', g: 'W', w: 0, s: 3, danger: 0.1, loot: [['plank', 5], ['nails', 4], ['log', 2], ['scrap', 2]], d: ['A huge blade, rusting mid-cut. Sawdust drifts like snow.', 'Logs stacked as high as a house, and a foreman\'s office with the door ajar.'] },
    house: { n: 'House', g: 'h', w: 0, s: 6, danger: 0.1, loot: [['beans', 2], ['bandage', 1], ['nails', 2]], d: ['A family house with the curtains drawn. A tricycle on the lawn, tipped over.', 'Shutters, a porch light that still flickers, and a doormat that says GO AWAY. Fair.', 'A two-storey house. The front door is open, the back door is open, and the wind goes right through.'] },
    tower: { n: 'Cell tower', g: 'T', w: 2, s: 1, loot: [['scrap', 3], ['nails', 3]], d: ['Full bars, finally. Nobody left to call.', 'A tower disguised as a pine tree. It fools nobody, living or dead.'] },
  };
  
  // Rooms (or areas) per kind of place. Each has its own loot table. A place does not always have
  // all of them (collapsed, burnt...), and some rooms have an event, both fixed by the world seed.
  const ROOMS = {
    pines: [['Undergrowth', [['berries', 3], ['log', 2]]], ['Fallen trunks', [['log', 3], ['nails', 1]]]],
    clearing: [['Berry bushes', [['berries', 4], ['seeds', 1]]], ['Old shed', [['seeds', 2], ['plank', 1], ['nails', 1]]]],
    logging: [['Timber stacks', [['plank', 3], ['log', 2]], 2], ['Tool shed', [['nails', 3], ['fireaxe', 1], ['scrap', 1]]], ["Foreman's trailer", [['jerky', 2], ['whiskey', 1], ['nails', 1]]]],
    ranger: [['Front desk', [['bandage', 2], ['jerky', 1]]], ['First aid room', [['medkit', 1], ['bandage', 2], ['pills', 1]]], ['Equipment locker', [['crowbar', 1], ['nails', 1], ['scrap', 1]]]],
    gas: [['Shop shelves', [['trailmix', 3], ['jerky', 2], ['energy', 2]], 2], ['Back storage', [['peaches', 1], ['mystery', 2], ['beans', 1], ['gascan', 1]]], ['Repair bay', [['scrap', 2], ['nails', 2], ['carpart', 1], ['gascan', 1]]]],
    campground: [['Tents', [['trailmix', 2], ['beans', 1], ['bandage', 1]]], ['Camp store', [['beans', 2], ['whiskey', 1]]], ['Woodpile', [['plank', 2], ['nails', 1]]]],
    stand: [['The platform', [['jerky', 2], ['machete', 1]]], ['Supply box', [['plank', 2], ['nails', 2]]]],
    bus: [['Seats', [['trailmix', 2], ['scrap', 1]]], ["Driver's cabin", [['pills', 1], ['bandage', 1]]], ['Luggage hold', [['scrap', 2], ['nails', 2]]]],
    farm: [['Living room', [['beans', 1], ['whiskey', 1], ['bandage', 1]]], ['Kitchen', [['beans', 2], ['peaches', 1], ['mystery', 1], ['energy', 2]], 2], ['Bedroom', [['bandage', 1], ['pills', 1]]], ['Garage', [['nails', 3], ['plank', 2], ['shovel', 1], ['seeds', 2]], 3]],
    quarry: [['Rubble piles', [['stone', 3], ['scrap', 1]]], ['Site office', [['nails', 2], ['crowbar', 1]]], ['Machine shed', [['scrap', 3], ['nails', 2]]]],
    summer: [['Mess hall', [['beans', 2], ['trailmix', 2], ['energy', 1]], 2], ["Nurse's cabin", [['bandage', 2], ['pills', 1], ['medkit', 1]]], ['Bunk cabins', [['trailmix', 1], ['plank', 1]]], ['Boathouse', [['nails', 2], ['plank', 2], ['fish', 1]]]],
    car: [['Front seats', [['mystery', 1], ['whiskey', 1]]], ['Trunk', [['scrap', 2], ['nails', 1]]]],
    chapel: [['Pews', [['beans', 1], ['bandage', 1]]], ['Vestry', [['peaches', 2], ['beans', 1], ['nails', 1]]]],
    tower: [['Equipment hut', [['scrap', 2], ['nails', 2]]]],
    road: [['Ditch', [['scrap', 2], ['nails', 1], ['mystery', 1]]]],
    diner: [['Counter', [['peaches', 1], ['jerky', 1]]], ['Kitchen', [['beans', 2], ['machete', 1], ['energy', 2]]], ['Storage room', [['beans', 1], ['nails', 1], ['whiskey', 1]]]],
    motel: [['Reception', [['bandage', 1], ['trailmix', 1]]], ['Room 4', [['pills', 1], ['bandage', 1]]], ['Room 9', [['whiskey', 1], ['mystery', 1]]], ['Maintenance closet', [['nails', 3], ['plank', 2]]]],
    hardware: [['Front aisles', [['nails', 4], ['plank', 1]]], ['Tool wall', [['crowbar', 1], ['fireaxe', 1]]], ['Back storage', [['nails', 4], ['scrap', 2], ['gascan', 0.6]], 3]],
    trailer: [['Blue trailer', [['beans', 2], ['mystery', 1]]], ['Rusty trailer', [['nails', 2], ['scrap', 1]]], ["Owner's office", [['whiskey', 1], ['nails', 2], ['beans', 1]]]],
    orchard: [['Apple trees', [['apple', 5]]], ["Picker's hut", [['seeds', 1], ['plank', 1], ['apple', 2]]]],
    barn: [['Hay loft', [['seeds', 1], ['plank', 2]], 2], ['Stalls', [['nails', 2], ['scrap', 1]]], ['Workshop corner', [['nails', 3], ['shovel', 1]]]],
    marsh: [['Reed beds', [['berries', 2], ['fish', 1]]]],
    cave: [['Entrance', [['stone', 2], ['scrap', 1]]], ['Old camp', [['jerky', 1], ['whiskey', 1], ['nails', 1]]]],
    // houses: lots of rooms, and the big ones (garage, basement, attic) take several searches
    house: [['Living room', [['beans', 1], ['whiskey', 1], ['bandage', 1], ['mystery', 1]], 2], ['Kitchen', [['beans', 3], ['peaches', 2], ['mystery', 2], ['energy', 1]], 2], ['Bedroom', [['bandage', 2], ['pills', 1], ['whiskey', 1]], 1], ["Kids' room", [['trailmix', 2], ['bandage', 1]], 1], ['Bathroom', [['pills', 2], ['bandage', 2], ['medkit', 1]], 1], ['Basement', [['beans', 2], ['peaches', 2], ['plank', 2], ['nails', 2]], 2], ['Garage', [['nails', 3], ['scrap', 3], ['plank', 2], ['shovel', 1], ['crowbar', 1], ['carpart', 0.6], ['gascan', 0.8]], 3], ['Attic', [['scrap', 1], ['mystery', 1], ['plank', 2], ['whiskey', 1]], 2], ['Garden shed', [['seeds', 2], ['nails', 2], ['plank', 1], ['shovel', 1]], 1]],
    sawmill: [['Log yard', [['log', 3], ['plank', 2]], 2], ['Saw hall', [['plank', 3], ['nails', 2]]], ["Foreman's office", [['nails', 3], ['scrap', 1]]]],
  };
  const HAS_DOORS = ['house', 'logging', 'ranger', 'gas', 'farm', 'quarry', 'summer', 'diner', 'motel', 'hardware', 'trailer', 'barn', 'sawmill', 'chapel'];
  // The rooms of one place, with their events. Same for every player (world seed).
  function roomsAt(x, y, type) {
    const list = ROOMS[type]; if (!list) return [];
    const r = srng(WORLD_SEED, 'rooms', x, y);
    // dp = how many times the room can be searched (a garage takes 3 goes: 33%, 66%, done)
    const keep = type === 'house' ? 0.7 : 0.85;
    let out = list.map(([n, loot, dp], i) => ({ i, n, loot, dp: dp || 1 })).filter(() => r() < keep);
    if (!out.length) out = [{ i: 0, n: list[0][0], loot: list[0][1], dp: list[0][2] || 1 }];
    // fair start: no noises or traps within 2 blocks of the cabin, and at most one noise per place
    const near = Math.abs(x) + Math.abs(y) <= 2; let noise = false;
    for (const room of out) {
      const v = r();
      let ev = v < 0.14 ? 'noise' : v < 0.22 && HAS_DOORS.includes(type) ? 'locked' : v < 0.28 ? 'trap' : v < 0.33 ? 'cache' : '';
      if (near && (ev === 'noise' || ev === 'trap')) ev = '';
      if (ev === 'noise') { if (noise) ev = ''; noise = true; }
      room.ev = ev;
    }
    return out;
  }
  const ENEMIES = {
    raccoon: { n: 'Rabid raccoon', hp: 8, dmg: [1, 4], t: 1, d: 'Tiny bandit. Huge attitude. Foaming.' },
    shambler: { n: 'Shambling zombie', hp: 12, dmg: [2, 5], t: 1, z: 1, d: 'Still wears a fitness watch. Step count today: four.' },
    hiker: { n: 'Zombie hiker', hp: 14, dmg: [2, 6], t: 1, z: 1, d: 'Backpack, trekking poles, and the same wrong turn for months.' },
    counselor: { n: 'Zombie camp counselor', hp: 18, dmg: [3, 7], t: 2, z: 1, d: 'Still blowing a whistle. Still taking attendance. You are marked late.' },
    wolf: { n: 'Wolf', hp: 20, dmg: [4, 8], t: 2, d: 'Thin, hungry, and not interested in negotiation.' },
    ranger: { n: 'Zombie park ranger', hp: 24, dmg: [4, 9], t: 3, z: 1, d: 'Hat on, badge on, enforcing rules nobody follows.' },
    lumberjack: { n: 'Zombie lumberjack', hp: 26, dmg: [5, 10], t: 3, z: 1, d: 'Plaid shirt. Big beard. Still has the axe.' },
    bloater: { n: 'Bloated zombie', hp: 30, dmg: [5, 11], t: 3, z: 1, d: 'Big, slow, gassy. Do not hit it near your face.' },
    hunter: { n: 'Zombie hunter', hp: 34, dmg: [6, 12], t: 4, z: 1, d: 'Blaze-orange vest. He tracks you by smell now.' },
    walt: { n: 'Zombie Walt', hp: 70, dmg: [7, 14], t: 99, z: 1, d: 'Flannel shirt, reading glasses on a cord, a shopping list in his pocket. Uncle Walt. He made it to town after all, then came most of the way back.' },
    screamer: { n: 'Screamer zombie', hp: 38, dmg: [6, 13], t: 4, z: 1, night: true, d: 'You hear it a mile off. Then it is right here.' },
  };
  const DROPS = [['scrap', 3], ['nails', 2], ['beans', 1], ['jerky', 2], ['bandage', 2], ['plank', 2]];

  // Cabin upgrades: how you expand the base. Fence and lookout make nights softer.
  const UPGRADES = {
    sawbench: { n: 'Sawbench', cost: { log: 3, nails: 1 }, d: 'Saw logs into planks at home: 1 log makes 2 planks in 15 minutes.' },
    workbench: { n: 'Workbench', cost: { plank: 4, scrap: 2 }, d: 'Barricades hold better (+40) and you can craft.' },
    fence: { n: 'Wooden fence', cost: { plank: 10, nails: 4 }, d: 'A ring of posts. It takes the hits before your walls do.' },
    wall: { n: 'Stone wall', cost: { stone: 12, plank: 4, nails: 2 }, needs: 'fence', d: 'Replaces the wooden fence around the cabin. Holds up to 300.' },
    lookout: { n: 'Lookout platform', cost: { plank: 8, nails: 3, scrap: 2 }, d: 'See them coming. Night attacks hit 25% softer.' },
    door2: { n: 'Reinforced door', cost: { plank: 2, nails: 4, scrap: 4 }, d: 'Steel plates on the door. It can now take up to 160.' },
    shutters: { n: 'Window shutters', cost: { plank: 6, nails: 4, scrap: 4 }, d: 'Heavy shutters. Both windows can now take up to 130.' },
    bunks: { n: 'Bunk beds', cost: { plank: 8, nails: 4 }, d: 'Two beds. Room for two people to join you.' },
    bunks2: { n: 'Bunk room', cost: { plank: 12, nails: 6, scrap: 2 }, needs: 'bunks', d: 'A lean-to with two more beds. Room for four people in total.' },
    cellar: { n: 'Root cellar', cost: { plank: 6, stone: 6, nails: 2 }, d: 'A cool hole under the floor. The pantry holds 30 more food.' },
    smokehouse: { n: 'Smokehouse', cost: { plank: 6, stone: 4, nails: 3 }, d: 'Smoke fish over a log: 2 raw fish and 1 log make 3 smoked fish that never make you sick.' },
    barrel: { n: 'Rain barrel', cost: { plank: 4, scrap: 2 }, d: 'Water for the crops. Every farm and orchard gives 1 more each morning.' },
    pit: { n: 'Spike pit', cost: { plank: 4, log: 2 }, tool: 'shovel', d: 'A ditch with sharpened stakes in front of the walls. Every attack on this cabin is 15% softer. Needs a shovel in your bag to dig.' },
    alarm: { n: 'Tin-can alarm', cost: { scrap: 4, nails: 2 }, d: 'A line of cans around the cabin. If a barricade or the fence is about to give way at night, the rattling wakes you up so you can keep watch.' },
  };
  // Places you can hole up for the night when you are too far from home
  const OUTPOSTS = 3;
  // Your own cabins: built in 3 steps on open or searched-out ground at least 6 blocks from Walt's.
  // A fixed base: a strong barricade (up to 250), a stash, and you can go in any time. Up to 2.
  const CABINS = 2, CABIN_MIN = 6;
  const CABIN_STEPS = [
    { n: 'Foundation', cost: { plank: 8, nails: 4 }, d: 'You level the ground and lay a frame of planks.' },
    { n: 'Walls', cost: { plank: 12, nails: 6 }, d: 'Plank by plank, the walls go up. It starts to look like something.' },
    { n: 'Roof, door and shutters', cost: { plank: 8, nails: 4, scrap: 4 }, d: 'A roof, a real door with a bolt, shutters on the windows.' },
  ];
  // The car: one per run. Some abandoned cars can be fixed (1 car battery & plugs, 3 scrap).
  // Roads and dirt tracks only, 5 minutes a block, no energy, 1 fuel per block. Fill it up with gas cans.
  const CAR_MINS = 5, TANK = 40;
  const runner = (x, y) => tileAt(x, y).type === 'car' && srng(WORLD_SEED, 'runner', x, y)() < 0.35;
  const isPost = (w) => w && w.post && !w.cabin;
  const nCabins = (s) => Object.values(s.world).filter((w) => w.cabin || w.site).length;
  // paying for a building site: from your bag and whatever you left on the ground there
  const sitePay = (s, w, cost, check) => {
    const have = (id) => count(s.char.inv, id) + count(w.ground || [], id);
    if (check) return Object.entries(cost).every(([id, n]) => have(id) >= n);
    for (const [id, n] of Object.entries(cost)) { let left = n; const g = Math.min(left, count(w.ground || [], id)); if (g) { remove(w.ground, id, g); left -= g; } if (left) remove(s.char.inv, id, left); }
  };
  function cabinSpot(s, x, y) {
    const T = tileAt(x, y), w = s.world[key(x, y)];
    if (!w || Math.abs(x) + Math.abs(y) < CABIN_MIN || T.road || T.village || ['lake', 'marsh'].includes(T.type) || w.post) return false;
    return T.type === 'clearing' || T.type === 'pines' || w.u >= T.s;
  }
  const SHELTERS = ['house', 'ranger', 'chapel', 'farm', 'stand', 'summer', 'gas', 'diner', 'motel', 'barn', 'cave', 'trailer'];
  // ----- Your land: squares next to your base can be claimed once searched out,
  // demolished for materials, turned into a farm or orchard, and fenced in.
  const LAND = {
    farm: { n: 'Potato farm', cost: { seeds: 2, plank: 4 }, crop: 'potato', yield: 3, d: '3 potatoes every morning (if the fence held).' },
    orchard: { n: 'Apple orchard', cost: { apple: 3, plank: 3 }, crop: 'apple', yield: 4, d: '4 apples every morning (if the fence held).' },
    storage: { n: 'Food storage', cost: { plank: 10, nails: 6 }, d: 'Room for 150 more food items in your pantry. Keep it fenced, or the dead help themselves.' },
  };
  const PANTRY = 40, STORAGE = 150;
  const pantryCap = (s) => PANTRY + (s.up && s.up.cellar ? 30 : 0) + STORAGE * Object.values(s.claims || {}).filter((cl) => cl.use === 'storage' && (cl.home || '0,0') === homeKey(s)).length;
  const pantryUsed = (s) => s.stash.filter((i) => ITEMS[i.id].k === 'food').reduce((a, i) => a + i.n, 0);
  // add food to the stash, but only as much as the pantry holds; returns how many did not fit
  const toPantry = (s, id, n) => { if (ITEMS[id].k !== 'food') { add(s.stash, id, n); return 0; } const room = Math.max(0, pantryCap(s) - pantryUsed(s)), k = Math.min(room, n); if (k) add(s.stash, id, k); return n - k; };
  const FENCES = {
    wood: { n: 'Wooden fence', cost: { plank: 6, nails: 3 }, max: 100, fix: { plank: 2, nails: 1 }, fixHp: 40 },
    stone: { n: 'Stone wall', cost: { stone: 8, plank: 2 }, max: 250, fix: { stone: 2 }, fixHp: 60 },
  };
  // what you get for demolishing a place, by kind of place
  const DEMO = { built: [['nails', 4], ['scrap', 2], ['plank', 3]], pines: [['log', 4]], stone: [['stone', 4], ['scrap', 1]] };
  const homeKey = (s) => s.home || '0,0';
  const homeXY = (s) => homeKey(s).split(',').map(Number);
  const isCabinAt = (s, x, y) => (!x && !y) || !!(s.world[key(x, y)] && s.world[key(x, y)].cabin);
  const allBases = (s) => ['0,0', ...Object.keys(s.world).filter((k) => s.world[k].cabin)];
  const newBase = () => ({ def: { door: { n: 'Door', hp: 60, max: 100 }, front: { n: 'Front window', hp: 40, max: 80 }, back: { n: 'Back window', hp: 40, max: 80 } }, stash: [], up: {}, crew: [] });
  // make base k the active one (put the current one away first)
  function swapBase(s, k) {
    const cur = homeKey(s); if (k === cur) return;
    const wc = s.world[cur] = s.world[cur] || { by: 'you', day: 1, u: 0 };
    wc.base = { def: s.def, stash: s.stash, up: s.up, crew: s.crew || [], stakes: s.stakes || 0 };
    const wn = s.world[k], b = wn.base || newBase(); delete wn.base;
    s.def = b.def; s.stash = b.stash; s.up = b.up; s.crew = b.crew || []; s.stakes = b.stakes || 0; s.home = k;
  }
  // run fn with base k active, then switch back
  function withBase(s, k, fn) { const was = homeKey(s); swapBase(s, k); try { fn(); } finally { swapBase(s, was); } }
  // the data of any base, active or not (for the map and the land overview)
  const baseOf = (s, k) => k === homeKey(s) ? { def: s.def, stash: s.stash, up: s.up, crew: s.crew || [], stakes: s.stakes || 0 } : (s.world[k] && s.world[k].base) || null;
  const baseName = (s, k = homeKey(s)) => k === '0,0' ? "Walt's cabin" : `Your cabin, ${where(...k.split(',').map(Number)).replace(' of the cabin', '')}`;
  const isBase = (s, x, y) => isCabinAt(s, x, y) || !!(s.claims && s.claims[key(x, y)]);
  // which base a square of land belongs to: the cabin next to it, or the base of the land next to it
  function homeOfLand(s, x, y) {
    for (const [dx, dy] of Object.values(DIRS)) { const nx = x + dx, ny = y + dy; if (isCabinAt(s, nx, ny)) return key(nx, ny); const cl = s.claims && s.claims[key(nx, ny)]; if (cl) return cl.home || '0,0'; }
    return homeKey(s);
  }
  const nextToBase = (s, x, y) => Object.values(DIRS).some(([dx, dy]) => isBase(s, x + dx, y + dy));
  function claimable(s, x, y) {
    if (isBase(s, x, y) || !nextToBase(s, x, y)) return false;
    const T = tileAt(x, y), w = s.world[key(x, y)];
    return !!w && !['lake', 'road'].includes(T.type) && w.u >= T.s;
  }
  // safe ground: your own land with a fence that is still standing
  // standing in the cabin or on your own land (not holed up somewhere)
  const onBase = (s) => !s.dead && (s.loc.k === 'cabin' || (s.loc.k === 'woods' && !s.loc.hole && isBase(s, s.loc.x, s.loc.y)));
  const tileLabel = (s, x, y) => { const cl = s.claims && s.claims[key(x, y)]; return cl && LAND[cl.use] ? LAND[cl.use].n.toLowerCase() : cl && cl.use === 'cleared' ? 'cleared field' : tileAt(x, y).n.toLowerCase(); };
  const safeHere = (s) => s.loc.k === 'woods' && s.claims && s.claims[key(s.loc.x, s.loc.y)] && s.claims[key(s.loc.x, s.loc.y)].fence && s.claims[key(s.loc.x, s.loc.y)].fence.hp > 0;
  // man-made places you can tear boards and nails out of once they are searched out
  const BUILT = ['house', 'logging', 'ranger', 'gas', 'campground', 'stand', 'bus', 'farm', 'summer', 'car', 'chapel', 'tower', 'diner', 'motel', 'hardware', 'trailer', 'barn', 'sawmill'];
  const BIKE_SPOTS = ['house', 'campground', 'gas', 'farm', 'car', 'summer', 'ranger', 'trailer', 'motel', 'barn'];
  const RECIPES = {
    club: { n: 'Spiked club', cost: { plank: 1, nails: 2 }, gives: 'club' },
    medkit: { n: 'First aid kit', cost: { bandage: 2, whiskey: 1 }, gives: 'medkit' },
    nails: { n: 'Straighten nails (makes 2)', cost: { scrap: 1 }, gives: 'nails', n2: 2 },
  };
  const THUMPS = ['Something scratches at the back window. Slowly. Patiently.', 'A thump on the door. Then another. Then quiet, which is worse.', 'Fingers drag along the wall outside, end to end.', 'A groan right under the floorboards. You did not know there was an under.'];

  const hourOf = (t) => Math.floor(t / 60) % 24;
  const isNight = (t) => { const h = hourOf(t); return h >= 20 || h < 6; };
  const dayOf = (t) => Math.floor(t / 1440) + 1;
  const clock = (t) => String(hourOf(t)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  // Night strength per hour. Steep for 14 days, then a slow climb that never stops,
  // so a skilled player can hold out indefinitely if they keep ranging further for materials.
  const threat = (day) => 1.2 * Math.min(day, 14) + 0.35 * Math.max(0, day - 14);
  const isBlood = (day) => day % 7 === 0;
  // Winter: the last week of every 4 weeks (days 22-28, 50-56...). Snow, frozen lakes, no harvest, and you need firewood at night.
  const isWinter = (day) => (day - 1) % 28 >= 21;
  const WEATHER = { snow: { n: 'Snow', d: 'Winter. Walking is slow, the lakes are frozen and nothing grows. Burn a log each night or freeze.' }, clear: { n: 'Clear' }, rain: { n: 'Rain', d: 'Fewer of them out, slower going, the fish are biting.' }, fog: { n: 'Fog', d: 'Easier to sneak, fewer encounters, hard to see far.' } };
  const weatherOf = (s, day) => { if (day <= 1) return 'clear'; const v = srng(s.rs, 'wx', day)(); if (isWinter(day)) return v < 0.55 ? 'snow' : v < 0.85 ? 'clear' : 'fog'; return v < 0.55 ? 'clear' : v < 0.8 ? 'rain' : 'fog'; };
  const wx = (s) => weatherOf(s, dayOf(s.t));
  const blockMins = (s) => (s.char.bike ? 10 : 20) * (wx(s) === 'rain' ? 1.25 : 1) * (isWinter(dayOf(s.t)) ? 1.4 : 1);
  // Roads (and the cabin porch) are quick going: road-to-road steps take half the time and energy, stacking with the bike
  const roadish = (x, y) => (!x && !y) || tileAt(x, y).road;
  // carrying more than 25 kg: every kg over makes walking slower and more tiring (up to 37.5 kg, then you cannot move)
  const loadF = (s) => { const over = weight(s.char.inv) - CAP; return over > 0 ? 1 + 1.5 * over / CAP : 1; };
  const stepMins = (s, fx, fy, tx, ty) => loadF(s) * (s.loc && s.loc.car ? CAR_MINS / loadF(s) : blockMins(s) / (roadish(fx, fy) && roadish(tx, ty) ? 2 : 1) * (s.char.inj && s.char.inj.sprain ? 1.5 : 1));
  const untilDawn = (t) => ((6 * 60 - (t % 1440)) + 1440) % 1440;
  const untilDark = (t) => { const h = hourOf(t); if (isNight(t)) return 0; return (20 - h) * 60 - (t % 60); };

  // Smooth value noise: neighbouring squares get similar values, so regions form clusters
  const smooth = (t) => t * t * (3 - 2 * t);
  const corner = (k, gx, gy) => srng(WORLD_SEED, k, gx, gy)();
  function noise(k, x, y, cell) {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell), fx = smooth(x / cell - gx), fy = smooth(y / cell - gy);
    const a = corner(k, gx, gy), b2 = corner(k, gx + 1, gy), c2 = corner(k, gx, gy + 1), d2 = corner(k, gx + 1, gy + 1);
    return (a * (1 - fx) + b2 * fx) * (1 - fy) + (c2 * (1 - fx) + d2 * fx) * fy;
  }
  // Region of a square: forest, meadow, water (lakes) or hills
  function biome(x, y) {
    const wet = noise('wet', x, y, 7), green = noise('green', x, y, 6) - (Math.abs(x) + Math.abs(y) < 4 ? 0.3 : 0); // forest around the cabin
    if (wet > 0.7) return 'water';
    if (wet < 0.24) return 'hills';
    return green < 0.44 ? 'forest' : 'meadow';
  }
  // Roads: one north-south road per 8-wide band and one east-west road per 8-tall band.
  // Every north-south road crosses every east-west road, so the network is always connected.
  const roadX = (band) => band * 8 + 1 + Math.floor(srng(WORLD_SEED, 'rx', band)() * 6);
  const roadY = (band) => band * 8 + 1 + Math.floor(srng(WORLD_SEED, 'ry', band)() * 6);
  // Wild land: no houses out here, just nature and the odd remote spot. Lots of open meadow.
  const BIOMES = {
    forest: [['pines', 14], ['clearing', 3], ['stand', 1], ['campground', 0.5], ['ranger', 0.3], ['logging', 0.4], ['cave', 0.3]],
    meadow: [['clearing', 14], ['orchard', 1], ['pines', 1.5], ['tower', 0.2], ['stand', 0.3]],
    water: [['lake', 12], ['marsh', 2.5], ['campground', 0.2], ['summer', 0.12]],
    hills: [['pines', 5], ['clearing', 5], ['quarry', 0.7], ['cave', 1], ['tower', 0.35]],
    road: [['road', 40], ['car', 3], ['bus', 0.8]],
  };
  const NAMES = { lake: 'Lake shore' };
  const HOUSE_NAMES = ['House', 'Family house', 'Farm cottage', 'Holiday home', 'Bungalow', 'Old house'];
  // Villages sit on road crossings: 0 none, 1 hamlet, 2 village, 3 small town (radius along the roads)
  const villageSize = (bx, by) => { if (!bx && !by) return 1; const v = srng(WORLD_SEED, 'town', bx, by)(); return v < 0.45 ? 0 : v < 0.8 ? 1 : v < 0.96 ? 2 : 3; };
  const VILLAGE_SHOPS = ['gas', 'diner', 'chapel', 'hardware', 'motel', 'trailer'];
  const villages = new Map();
  // Every building lot of one village, with what stands on it. Lots line the roads near the crossing;
  // a town also fills the blocks between them. Each shop appears at most once per village.
  function village(bx, by) {
    const vk = bx + ',' + by; if (villages.has(vk)) return villages.get(vk);
    const size = villageSize(bx, by), cx = roadX(bx), cy = roadY(by), lots = new Map();
    if (size) {
      const r = srng(WORLD_SEED, 'village', bx, by), R = size + 1, list = [];
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx, y = cy + dy; if (!dx || !dy) continue; // the roads themselves
        const onStreet = Math.abs(dx) === 1 || Math.abs(dy) === 1, core = size === 3 && Math.max(Math.abs(dx), Math.abs(dy)) <= 2;
        if ((!x && !y) || (Math.abs(x) + Math.abs(y) <= 1)) continue; // keep the cabin's own corner of the woods free
        if ((onStreet || core) && r() < (Math.max(Math.abs(dx), Math.abs(dy)) <= 1 ? 0.9 : 0.55)) list.push([x, y]);
      }
      // shuffle, then the first lots get the shops (more shops in bigger places), the rest are houses or gardens
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      const shops = VILLAGE_SHOPS.slice().sort(() => r() - 0.5).slice(0, size === 1 ? 1 : size === 2 ? 3 : 5);
      list.forEach(([x, y], i) => lots.set(x + ',' + y, i < shops.length ? shops[i] : r() < 0.7 ? 'house' : 'clearing'));
    }
    const v = { size, lots, cx, cy }; villages.set(vk, v); return v;
  }
  // One dirt lane per 8x8 block (most blocks): from a north-south road into the woods, ending at a homestead
  const lanes = new Map();
  function lane(bx, by) {
    const lk = bx + ',' + by; if (lanes.has(lk)) return lanes.get(lk);
    const r = srng(WORLD_SEED, 'lane', bx, by); let L = null;
    if (!(bx === 0 && by === 0) && r() < 0.65) {
      const rx = roadX(bx), dir = rx - bx * 8 >= 4 ? -1 : 1, room = dir < 0 ? rx - bx * 8 : bx * 8 + 7 - rx;
      const len = Math.max(2, Math.min(room - 1, 2 + Math.floor(r() * 3))), ry = roadY(by);
      let y0 = by * 8 + 1 + Math.floor(r() * 6); if (Math.abs(y0 - ry) < 2) y0 = ry + (y0 >= ry ? 3 : -3);
      const v = villageSize(bx, by);
      if (Math.abs(y0 - ry) > v + 1) L = { y: y0, x0: rx + dir, dir, len, end: rx + dir * (len + 1) };
    }
    lanes.set(lk, L); return L;
  }
  // What stands at the end of a lane depends on the land around it
  const HOMESTEAD = { meadow: [['farm', 5], ['house', 3]], forest: [['house', 4], ['farm', 1], ['logging', 2], ['ranger', 1.5], ['campground', 1.5], ['sawmill', 1]], hills: [['house', 2], ['quarry', 3]], water: [['summer', 1], ['campground', 2], ['house', 3]] };
  function isRoad(x, y) {
    if (!x && !y) return false;
    if (x === roadX(Math.floor(x / 8)) || y === roadY(Math.floor(y / 8))) return true;
    // dirt track from the cabin east to the nearest north-south road
    const rx = roadX(0); return y === 0 && x > 0 && x < rx;
  }
  // 'path' = dirt lane, 'lot:type' = building in a village or at a lane's end, null = wild land
  function layout(x, y) {
    const bx = Math.floor(x / 8), by = Math.floor(y / 8);
    for (const [vx, vy] of [[bx, by], [bx - 1, by], [bx, by - 1], [bx - 1, by - 1], [bx + 1, by], [bx, by + 1], [bx + 1, by + 1], [bx + 1, by - 1], [bx - 1, by + 1]]) {
      const v = village(vx, vy); if (v.size && v.lots.has(x + ',' + y)) return 'lot:' + v.lots.get(x + ',' + y);
    }
    const L = lane(bx, by);
    if (L && y === L.y) {
      const lo = Math.min(L.x0, L.x0 + L.dir * (L.len - 1)), hi = Math.max(L.x0, L.x0 + L.dir * (L.len - 1));
      if (x >= lo && x <= hi) return 'path';
      if (x === L.end) return 'lot:' + wpick(srng(WORLD_SEED, 'home', x, y), HOMESTEAD[biome(x, y)]);
    }
    // next to a homestead: a barn, an orchard or a garden in farming country
    if (L && Math.abs(y - L.y) === 1 && x === L.end) { const b = biome(x, L.y), v = srng(WORLD_SEED, 'yard', x, y)(); if (b === 'meadow' && v < 0.6) return 'lot:' + (v < 0.35 ? 'barn' : 'orchard'); }
    return null;
  }
  // wild land without the no-repeat rule (used to compare with the neighbours)
  const rawWild = (x, y) => wpick(srng(WORLD_SEED, 'wild', x, y), BIOMES[biome(x, y)]);
  const COMMON = ['pines', 'clearing', 'lake', 'marsh'];
  const tiles = new Map();
  function tileAt(x, y) {
    if (!x && !y) return { type: 'cabin', n: "Walt's cabin", g: '⌂', d: 'Your porch. A rocking chair, a wind chime, and a lot of trees looking back at you.', s: 0, rooms: [], danger: 0, biome: 'forest' };
    const tk = x + ',' + y; if (tiles.has(tk)) return tiles.get(tk);
    const r = srng(WORLD_SEED, 'tile', x, y), road = isRoad(x, y), lay = road ? null : layout(x, y), bi = road ? 'road' : biome(x, y);
    let type;
    if (road) type = y === 0 && x > 0 && x < roadX(0) ? (r() < 0.85 ? 'road' : 'car') : wpick(r, BIOMES.road);
    else if (lay === 'path') type = 'road';
    else if (lay) type = lay.slice(4);
    else {
      type = rawWild(x, y);
      // no runs of the same special place next to each other (five chapels in a row looked silly)
      if (!COMMON.includes(type) && (rawWild(x - 1, y) === type || rawWild(x, y - 1) === type)) type = bi === 'meadow' || bi === 'hills' ? 'clearing' : bi === 'water' ? 'marsh' : 'pines';
    }
    const T = TILES[type], rooms = roomsAt(x, y, type);
    const name = lay === 'path' || (road && y === 0 && x > 0 && x < roadX(0) && type === 'road') ? 'Dirt track' : type === 'house' ? pick(srng(WORLD_SEED, 'hname', x, y), HOUSE_NAMES) : T.n;
    const out = { type, n: name, g: T.g, d: pick(r, T.d), s: rooms.reduce((a, rm) => a + rm.dp, 0), rooms, danger: T.danger || 0, road: road || lay === 'path', path: lay === 'path' || (y === 0 && x > 0 && x < roadX(0)), village: !!lay && lay !== 'path', biome: bi };
    tiles.set(tk, out); return out;
  }
  const where = (x, y) => { if (!x && !y) return 'At the cabin'; const p = []; if (y) p.push(`${Math.abs(y)} ${y > 0 ? 'N' : 'S'}`); if (x) p.push(`${Math.abs(x)} ${x > 0 ? 'E' : 'W'}`); return p.join(' · ') + ' of the cabin'; };

  const has = (l, id, n = 1) => l.some((i) => i.id === id && i.n >= n);
  const count = (l, id) => (l.find((i) => i.id === id) || { n: 0 }).n;
  const add = (l, id, n = 1) => { const e = l.find((i) => i.id === id); if (e) e.n += n; else l.push({ id, n }); };
  const remove = (l, id, n = 1) => { const e = l.find((i) => i.id === id); if (!e || e.n < n) return false; e.n -= n; if (e.n <= 0) l.splice(l.indexOf(e), 1); return true; };
  const weight = (l) => Math.round(l.reduce((a, i) => a + ITEMS[i.id].w * i.n, 0) * 10) / 10; // kg, one decimal
  const merge = (into, from) => { for (const i of from) add(into, i.id, i.n); return into; };
  // Building uses materials from stash + bag together
  const canPay = (s, cost) => Object.entries(cost).every(([id, n]) => count(s.stash, id) + count(s.char.inv, id) >= n);
  const pay = (s, cost) => { for (const [id, n] of Object.entries(cost)) { let left = n; const a = Math.min(left, count(s.stash, id)); if (a) { remove(s.stash, id, a); left -= a; } if (left) remove(s.char.inv, id, left); } };
  const costText = (cost) => Object.entries(cost).map(([id, n]) => `${n} ${ITEMS[id] ? ITEMS[id].n.toLowerCase() : id}`).join(', ');

  function newGame(mode = 'survivor', runSeed = Math.random().toString(36).slice(2, 10)) {
    const s = {
      v: 3, mig: 4, home: '0,0', mode, rs: runSeed, rc: 0, t: START_T, acc: 0,
      def: { door: { n: 'Door', hp: 45, max: 100 }, front: { n: 'Front window', hp: 25, max: 80 }, back: { n: 'Back window', hp: 25, max: 80 } },
      up: {}, stash: [{ id: 'beans', n: 2 }, { id: 'plank', n: 4 }, { id: 'nails', n: 4 }, { id: 'bandage', n: 1 }, { id: 'whiskey', n: 1 }],
      world: {}, loc: { k: 'cabin', x: 0, y: 0 }, combat: null, dead: null, deaths: 0, night: null, log: [],
      char: { name: 'You', hp: 100, food: 70, en: 90, eacc: 0, weapon: 'hatchet', inv: [{ id: 'hatchet', n: 1 }], kills: 0, found: 0, sk: { combat: 0, stealth: 0, scavenging: 0, carpentry: 0, survival: 0, cooking: 0 } },
    };
    s.world[key(0, 0)] = { by: 'you', day: 1, u: 0 };
    s.log = [
      { c: 'info', t: 'You wake up on Uncle Walt\'s couch. Walt is not here. There is a note: "Gone to town for supplies. Back Tuesday. Don\'t touch the whiskey." That was three Tuesdays ago.' },
      { c: 'info', t: 'The door has an old latch. The windows have curtains. That is the entire security system.' },
      { c: 'bad', t: 'They come at night. You have until 20:00 to make this place hold.' },
    ];
    return s;
  }

  // you can always see the squares right next to you: they show on the map before you set foot on them
  function peek(s, x, y) { s.seen = s.seen || {}; for (const [dx, dy] of Object.values(DIRS)) { const k = key(x + dx, y + dy); if (!s.world[k]) s.seen[k] = 1; } }
  function discover(s, x, y, ev) {
    const k = key(x, y);
    s.stats = s.stats || {}; s.stats.far = Math.max(s.stats.far || 0, Math.abs(x) + Math.abs(y));
    if (s.seen) delete s.seen[k];
    if (!s.world[k]) { s.world[k] = { by: 'you', day: dayOf(s.t), u: 0 }; s.char.found++; ev.push(['good', 'New ground. Nobody has mapped this spot before you.']); }
    return s.world[k];
  }

  // One night attack, every hour from 21:00 to 05:00. Gets stronger every day.
  // Everything that softens an attack on the cabin you are at, as a list (also shown in the Cabin tab).
  function defence(s) {
    const parts = []; let m = 1;
    const add = (n, f) => { parts.push([n, Math.round((1 - f) * 100)]); m *= f; };
    if (s.up.lookout) add('Lookout platform', 0.75);
    const g = crewOf(s, 'guard'); if (g) add(g === 1 ? 'Guard' : `${g} guards`, Math.max(0.55, 1 - 0.15 * g));
    if (s.up.pit) add('Spike pit', 0.85);
    const stakes = (s.stakes || 0) > 0; if (stakes) add(`Sharpened stakes (${s.stakes} left)`, 0.8);
    const guardWatch = g > 0 && (s.sleeping || !s.watching); if (g && s.sleeping) add('Guard on watch while you sleep', 0.75);
    return { m, parts, stakes, guardWatch };
  }
  function wave(s, ev, rng, opt) {
    if (!s.night) s.night = { snap: {}, lsnap: {}, raided: false, lost: 0 };
    const day = dayOf(s.t - 360); let dmg = opt ? opt.dmg : rint(rng, 2, 5) + Math.floor(threat(day));
    if (!opt && isBlood(day)) dmg *= 2;
    // keeping watch: the attack comes, and you decide how to meet it (see 'defend')
    if (!opt && s.watching && !s.dead && !s.combat) {
      const p = pick(rng, ['door', 'front', 'back']), atF = s.loc.k === 'cabin' && s.def.fence && s.def.fence.hp > 0;
      const what = s.loc.hole ? 'your barricade' : atF ? `the ${s.def.fence.n.toLowerCase()}` : `the ${s.def[p].n.toLowerCase()}`;
      s.watch = { dmg, p }; ev.push(['alert', `${pick(rng, ['Scratching', 'Thumping', 'A low groan, then weight'])} at ${what}. ${dmg >= 20 ? 'A lot of them.' : dmg >= 10 ? 'Several of them.' : 'Just a few.'} What do you do?`]); return;
    }
    if (opt) dmg = Math.round(dmg * opt.m);
    // The dead go where you are: only the place you spend the night gets attacked.
    // Holed up in a shelter or outpost: that shelter (60% strength, no lookout help). Your cabin and land are left alone.
    // Out in the open: no walls to hit, but the woods at night are full of them (see encounters).
    const atBase = s.dead || s.loc.k === 'cabin' || (s.loc.k === 'woods' && !s.loc.hole && isBase(s, s.loc.x, s.loc.y));
    if (s.loc.hole && !s.dead) {
      const w = s.world[key(s.loc.x, s.loc.y)], sh = w.sh, sd = Math.round(dmg * (w.cabin ? 0.85 : 0.6)), was = sh.hp; sh.hp = Math.max(0, sh.hp - sd);
      if (sh.hp === 0) { if (was > 0) ev.push(['bad', 'Your barricade gives way!']); if (!s.combat) spawnEnemy(s, ev, rng, 1 + Math.floor(dayOf(s.t) / 3), true, 'Something forces its way in. '); }
      else if (!s.combat && rng() < 0.3) ev.push(['bad', pick(rng, THUMPS)]);
    }
    if (!atBase) return;
    { const D = defence(s); dmg = Math.round(dmg * D.m); if (D.stakes) { s.stakes--; if (!s.stakes) ev.push(['info', 'The last of your sharpened stakes is broken. Sharpen new ones (Cabin, Workshop).']); }
      // a guard on watch while you sleep: sometimes they wake you when it gets bad
      if (D.guardWatch && s.sleeping && dmg >= 12 && !s.combat && rng() < 0.4) { s.alerted = true; ev.push(['alert', `${pick(rng, s.crew.filter((p) => p.role === 'guard')).n} shakes you awake. "They're at the walls. A lot of them."`]); } }
    for (const [k, cl] of Object.entries(s.claims || {})) {
      if ((cl.home || '0,0') !== homeKey(s)) continue;
      const here = s.loc.k === 'woods' && key(s.loc.x, s.loc.y) === k && !s.dead;
      if (cl.fence && cl.fence.hp > 0) { const was = cl.fence.hp; cl.fence.hp = Math.max(0, was - Math.round(dmg * 0.35)); if (!cl.fence.hp && here) ev.push(['bad', 'The fence around you gives way!']); }
      else { if (LAND[cl.use] && rng() < 0.35) cl.trampled = true; if (here && !s.combat && rng() < 0.5) spawnEnemy(s, ev, rng, 1 + Math.floor(dayOf(s.t) / 3), true, 'Something walks straight onto your land. '); }
    }
    const f = s.def.fence;
    if (f && f.hp > 0) { const a = Math.min(f.hp, dmg); const fb = f.hp; f.hp -= a; dmg -= a; if (s.up.alarm && s.sleeping && f.hp <= 20 && fb > 20) { s.alerted = true; ev.push(['alert', `The tin cans rattle. You are awake: the ${f.n.toLowerCase()} is at ${f.hp}.`]); } if (f.hp === 0) ev.push(['bad', 'The fence goes down. They are at the walls now.']); if (dmg <= 0) return; }
    const p = opt && opt.p ? opt.p : pick(rng, ['door', 'front', 'back']); const d = s.def[p]; const before = d.hp; d.hp = Math.max(0, d.hp - dmg);
    if (s.up.alarm && s.sleeping && d.hp <= 20 && before > 20 && !s.combat) { s.alerted = true; ev.push(['alert', `The tin cans rattle like mad. You are awake: the ${d.n.toLowerCase()} is at ${d.hp}.`]); }
    const inside = s.loc.k === 'cabin' && !s.dead;
    if (d.hp === 0) {
      if (before > 0 && inside) ev.push(['bad', `The ${d.n.toLowerCase()} gives way!`]);
      if (inside && !s.combat) spawnEnemy(s, ev, rng, 1 + Math.floor(dayOf(s.t) / 3), true, `Something climbs in through the broken ${d.n.toLowerCase()}. `);
      else if (!inside && !s.night.raided && crewOf(s, 'guard')) { if (!s.night.guarded) { s.night.guarded = true; ev.push(['info', 'You hear later: something got in, and your people fought it off.']); } d.hp = 10; }
      else if (!inside && !s.night.raided) {
        s.night.raided = true; let lost = 0;
        for (const it of s.stash.slice()) if (ITEMS[it.id].k === 'food' && lost < 3) { const n = Math.min(it.n, 3 - lost); remove(s.stash, it.id, n); lost += n; }
        s.night.lost = lost;
      }
    } else if (inside && !s.combat && rng() < 0.3) ev.push(['bad', pick(rng, THUMPS)]);
  }

  // ---- People. From day 8, strangers sometimes knock while you are home. Help them, trade, turn them away,
  // or (with a free bed) ask them to join. People who join live at the cabin where they joined, eat 1 food a day, and pull their weight.
  const ROLES = {
    guard: { n: 'Guard', d: 'Night attacks on the cabin hit 15% softer, and break-ins while you are out get fought off.' },
    farmer: { n: 'Farmer', d: 'Every farm and orchard gives 2 more each morning.' },
    scavenger: { n: 'Scavenger', d: 'Goes out by day and often brings something back to the stash. It is dangerous out there.' },
    handy: { n: 'Handyman', d: 'Fixes up the barricades and the fence a little every morning, no materials needed.' },
  };
  const PEOPLE = ['Mara', 'Jonas', 'Old Pete', 'Lin', 'Dez', 'Rosa', 'Sam', 'Teddy', 'Nora', 'Abe', 'Ines', 'Kofi', 'Bea', 'Hank', 'Yuki', 'Gus'];
  const VISITORS = {
    hungry: { w: 3, ask: { food: 2 }, say: (v) => `${v.n} stands on the porch, thin as a rake. "Anything to eat? Two cans, and I'll be on my way."` },
    hurt: { w: 2, ask: { bandage: 1 }, say: (v) => `${v.n} is leaning on your door frame, a red rag around one arm. "I just need a bandage. Please."` },
    trader: { w: 2, say: (v) => `${v.n} has a backpack full of clinking things. "Trade? ${costText(v.give)} for ${costText(v.get)}. Fair is fair."` },
    survivor: { w: 2, say: (v) => `${v.n} keeps a polite distance from the door, rifle slung, boots worn through. "Heard there's a cabin out here that's still standing. Need another pair of hands?"` },
    shady: { w: 1.5, ask: { food: 1 }, say: (v) => `${v.n} smiles a lot. Too much. "Just one night inside, friend. And a bite. I'm good with my hands."` },
  };
  const TRADES = [[{ nails: 3 }, { food: 2 }], [{ gascan: 1 }, { food: 3 }], [{ carpart: 1 }, { food: 4 }], [{ bandage: 2 }, { plank: 3 }], [{ seeds: 2 }, { scrap: 2 }], [{ medkit: 1 }, { food: 4 }], [{ trailmix: 3 }, { nails: 2 }]];
  const beds = (s) => (s.up.bunks ? 2 : 0) + (s.up.bunks2 ? 2 : 0);
  const crewOf = (s, role) => (s.crew || []).filter((p) => p.role === role).length;
  // 'food' in a cost means any food: the plainest food first
  const FOOD_ORDER = ['potato', 'apple', 'beans', 'fish', 'peaches', 'trailmix', 'jerky', 'baked', 'grilled', 'smoked', 'mystery'];
  const foodHave = (s, list) => list.filter((i) => ITEMS[i.id].k === 'food').reduce((a, i) => a + i.n, 0);
  function takeFood(lists, n) { let left = n; for (const l of lists) { const ids = l.filter((i) => ITEMS[i.id].k === 'food').map((i) => i.id).sort((a, b) => FOOD_ORDER.indexOf(a) - FOOD_ORDER.indexOf(b)); for (const id of ids) { while (left && count(l, id)) { remove(l, id); left--; } } } return n - left; }
  const haveAsk = (s, ask) => Object.entries(ask).every(([id, n]) => id === 'food' ? foodHave(s, s.stash) + foodHave(s, s.char.inv) >= n : count(s.stash, id) + count(s.char.inv, id) >= n);
  const payAsk = (s, ask) => { for (const [id, n] of Object.entries(ask)) { if (id === 'food') takeFood([s.stash, s.char.inv], n); else pay(s, { [id]: n }); } };
  function knock(s, ev, rng) {
    const kind = wpick(rng, Object.entries(VISITORS).map(([k, v]) => [k, v.w]));
    const used = new Set((s.crew || []).map((p) => p.n)), free = PEOPLE.filter((n) => !used.has(n));
    const v = { kind, n: pick(rng, free.length ? free : PEOPLE), role: pick(rng, Object.keys(ROLES)) };
    if (kind === 'trader') { const [give, get] = pick(rng, TRADES); v.give = give; v.get = get; }
    if (VISITORS[kind].ask) v.ask = VISITORS[kind].ask;
    s.visitor = v; s.lastVisit = dayOf(s.t); s.alerted = true;
    ev.push(['alert', `Knock knock. ${VISITORS[kind].say(v)}`]);
    if (kind === 'shady' && b(s, 'survival') >= 3) ev.push(['info', 'Something about this one is off. Their eyes keep going to your stash.']);
  }
  function joinChance(s, v) { return v.kind === 'shady' ? 0.9 : v.kind === 'survivor' ? 0.65 : v.helped ? 0.8 : 0.2; }
  // every morning at each cabin: people eat, work, and sometimes leave
  function crewDawn(s, ev, rng) {
    const crew = s.crew || []; if (!crew.length) return;
    for (const p of crew.slice()) {
      if (p.shady) { // the one you should not have let in
        const took = []; for (let i = 0; i < 5 && s.stash.length; i++) { const it = pick(rng, s.stash); remove(s.stash, it.id); took.push(ITEMS[it.id].n.toLowerCase()); }
        s.crew = s.crew.filter((q) => q !== p); s.def.door.hp = Math.max(0, s.def.door.hp - 30);
        ev.push(['bad', `${p.n} is gone, and so is some of your stash${took.length ? ` (${took.join(', ')})` : ''}. The door was left unbolted and jimmied open.`]); continue;
      }
      if (takeFood([s.stash], 1)) p.hungry = 0; else { p.hungry = (p.hungry || 0) + 1; ev.push(['bad', `${p.n} went to bed hungry. There was no food in the stash.`]); }
      if (p.hungry >= 2) { s.crew = s.crew.filter((q) => q !== p); ev.push(['bad', `${p.n} left in the night. A note: "Can't stay where there's no food. Sorry. Good luck."`]); continue; }
      if (p.role === 'scavenger') {
        if (rng() < 0.04 + 0.01 * Math.min(10, dayOf(s.t) / 5)) { s.crew = s.crew.filter((q) => q !== p); ev.push(['bad', `${p.n} went out scavenging yesterday and did not come back.`]); continue; }
        if (rng() < 0.6) { const got = []; const n = 1 + (rng() < 0.4 ? 1 : 0); for (let i = 0; i < n; i++) { const id = pick(rng, ['beans', 'nails', 'plank', 'scrap', 'bandage', 'trailmix', 'nails', 'log']); toPantry(s, id, 1); got.push(ITEMS[id].n.toLowerCase()); } ev.push(['good', `${p.n} came back from scavenging with ${got.join(' and ')}.`]); }
      }
      if (p.role === 'handy') { let fixed = 0; for (const d of Object.values(s.def)) { if (d.hp < d.max) { d.hp = Math.min(d.max, d.hp + 8); fixed++; } } if (fixed) ev.push(['good', `${p.n} spent the morning patching up the cabin (+8 on everything).`]); }
    }
  }
  // ---- World events: you hear something, and it is marked on your map for a couple of days.
  // A helicopter crash (supplies, guarded), gunshots (a camp, maybe someone still alive), smoke (a house burning down).
  // Notes found while searching point to a hidden stash.
  const EVENTS = {
    crash: { n: 'Helicopter crash', heard: 'A long roar, then a crash that shakes the trees', loot: [['medkit', 1], ['bandage', 2], ['gascan', 1], ['scrap', 3], ['trailmix', 2], ['carpart', 1]], guard: 2, days: 2 },
    shots: { n: 'Gunshots', heard: 'Gunshots, three of them, then nothing', loot: [['beans', 3], ['jerky', 2], ['machete', 1], ['bandage', 1]], guard: 1, days: 2, survivor: 0.5 },
    smoke: { n: 'Smoke', heard: 'A column of black smoke rising over the trees', loot: [['nails', 3], ['plank', 3], ['peaches', 2], ['whiskey', 1]], guard: 0, days: 1 },
    stash: { n: 'Hidden stash', loot: [['nails', 4], ['beans', 3], ['bandage', 2], ['crowbar', 1], ['gascan', 1]], guard: 0, days: 99 },
  };
  const dirName = (dx, dy) => `${dy > 0 ? 'north' : dy < 0 ? 'south' : ''}${dx && dy ? '-' : ''}${dx > 0 ? 'east' : dx < 0 ? 'west' : ''}`;
  function placeEvent(s, rng, kind, near, lo, hi) {
    for (let tries = 0; tries < 40; tries++) {
      const r = rint(rng, lo, hi), a = rng() * Math.PI * 2, x = Math.round(near[0] + Math.cos(a) * r), y = Math.round(near[1] + Math.sin(a) * r), T = tileAt(x, y);
      if ((!x && !y) || ['lake', 'marsh', 'cabin'].includes(T.type) || (s.events || []).some((q) => q.x === x && q.y === y)) continue;
      s.events = (s.events || []).concat([{ kind, x, y, until: dayOf(s.t) + EVENTS[kind].days }]); s.seen = s.seen || {}; if (!s.world[key(x, y)]) s.seen[key(x, y)] = 1;
      return { x, y };
    }
    return null;
  }
  function hearEvent(s, ev, rng) {
    const kind = pick(rng, ['crash', 'shots', 'shots', 'smoke', 'smoke']), L = s.loc, here = L.k === 'woods' ? [L.x, L.y] : [0, 0];
    const p = placeEvent(s, rng, kind, here, 4, 10); if (!p) return;
    ev.push(['alert', `You hear something. ${EVENTS[kind].heard}, somewhere ${dirName(p.x - here[0], p.y - here[1])} (${where(p.x, p.y)}). It is marked on your map${EVENTS[kind].days < 2 ? ' until tomorrow' : ' for a couple of days'}.`]);
  }
  // arriving at an event: loot on the ground, sometimes a fight first, sometimes someone alive
  function arriveEvent(s, ev, rng) {
    const L = s.loc; if (L.k !== 'woods' || L.car || s.combat) return false;
    const i = (s.events || []).findIndex((q) => q.x === L.x && q.y === L.y); if (i < 0) return false;
    const q = s.events[i], E = EVENTS[q.kind], w = s.world[key(L.x, L.y)]; s.events.splice(i, 1);
    w.ground = w.ground || []; const d = Math.abs(L.x) + Math.abs(L.y), n = 3 + Math.floor(d / 6);
    for (let k = 0; k < n; k++) add(w.ground, wpick(rng, E.loot));
    const what = { crash: 'The wreck of a helicopter, still ticking. Crates spilled across the ground.', shots: 'A camp, torn apart. Whoever fired those shots did not win. Their gear is still here.', smoke: 'Someone\'s camp went up in flames. It is still smouldering; you pull out what did not burn.', stash: 'Right where the note said: a loose stone, and under it a tin box.' }[q.kind];
    ev.push(['good', `${what} Everything is on the ground here: take what you want.`]);
    if (E.survivor && rng() < E.survivor) { s.visitor = { kind: 'hurt', n: pick(rng, PEOPLE.filter((x) => !(s.crew || []).some((p) => p.n === x))), role: pick(rng, Object.keys(ROLES)), ask: { bandage: 1 }, out: true }; ev.push(['alert', `Someone groans behind a tent. ${s.visitor.n}, shot in the leg. "Please. A bandage."`]); }
    if (E.guard) spawnEnemy(s, ev, rng, 2 + Math.floor(dayOf(s.t) / 3), false, 'But you are not the only one who heard it. ', true);
    return true;
  }
  function stashNote(s, ev, rng) {
    const L = s.loc, p = placeEvent(s, rng, 'stash', [L.x, L.y], 4, 9); if (!p) return;
    ev.push(['good', `Folded in a drawer: a note. "Left a stash for you under a loose stone, ${where(p.x, p.y)}. Don't tell Ray." Marked on your map.`]);
  }
  // Warn once when a need crosses a line, so death never comes out of nowhere.
  // 'alert' lines are shown as pop-ups and stop fast travel.
  const NEEDS = [
    ['food', 30, 'You are getting hungry (food 30). Eat something soon: Bag → Eat.'],
    ['food', 10, 'You are starving (food 10). Eat now. At 0 you start losing health every hour.'],
    ['food', 0, 'Out of food. You are losing about 5 health per hour until you eat.'],
    ['en', 25, 'You are exhausted (energy 25). All skills are weaker. Sleep soon.'],
    ['en', 0, 'No energy left. You are losing health until you sleep.'],
    ['hp', 40, 'You are hurt (health 40). Use a bandage or rest at the cabin.'],
    ['hp', 20, 'You are badly hurt (health 20). One bad fight could kill you. Heal or go home.'],
  ];
  // one-time tips for new players, shown once per run
  function tip(s, ev, id, text) { s.tips = s.tips || {}; if (s.tips[id]) return; s.tips[id] = true; ev.push(['tip', text]); }
  function needs(s, ev) {
    const c = s.char; s.warned = s.warned || {};
    for (const [k, lim, msg] of NEEDS) {
      const id = k + lim, v = c[k];
      if (v <= lim && !s.warned[id]) { s.warned[id] = true; ev.push(['alert', msg]); s.alerted = true; }
      else if (v > lim + 10) s.warned[id] = false; // re-arm after you recover
    }
  }
  function tick(s, mins, ev, rng, rate = 1) {
    const c = s.char, L0 = () => s.loc; let left = mins, starving = false, exhausted = false;
    while (left > 0 && !s.dead) {
      const step = Math.min(left, 60 - (s.t % 60));
      s.t += step; left -= step; s.acc += step * rate;
      const ft = FOOD_TICK * (1 + 0.6 * fade(b(s, 'survival'), 0.95));
      while (s.acc >= ft) { s.acc -= ft; if (c.food > 0) c.food--; else { c.hp -= 1; starving = true; } }
      // energy: awake drains ~1 per 15 min, sleep restores 12 per hour; at 0 you start losing health
      if (rate !== 1) c.en = Math.min(100, c.en + step / 5);
      else { c.eacc += step; while (c.eacc >= 20) { c.eacc -= 20; if (c.en > 0) c.en--; else { c.hp -= 1; exhausted = true; } } }
      if (c.inj) {
        const i = c.inj;
        if (i.sprain) { i.sprain -= step; if (i.sprain <= 0) { delete i.sprain; ev.push(['good', 'Your ankle feels fine again.']); } }
        if (i.fever) { i.fever -= step; if (i.fever <= 0) { delete i.fever; ev.push(['good', 'The fever breaks. You feel human again.']); } }
        if (i.cut) { i.cut.t += step; if (!i.cut.inf && i.cut.t >= 12 * 60) { i.cut.inf = true; ev.push(['alert', 'Your cut is hot and red. Infected: you lose health every hour until you take painkillers or use a first aid kit.']); } if (i.cut.inf && (s.t % 60) === 0) { c.hp -= 1; } }
        if (i.fever && rate === 1) c.eacc += step * 0.4; // fever: energy drains faster
      }
      needs(s, ev);
      if (c.hp <= 0) { die(s, ev, c.inj && c.inj.cut && c.inj.cut.inf ? 'Died of an infected wound' : starving ? 'Starved to death' : 'Collapsed from exhaustion', rng); break; }
      if (s.t % 60 === 0) {
        const h = hourOf(s.t);
        if (h === 18) ev.push(['bad', isBlood(dayOf(s.t)) ? 'The sun is setting red. Tonight is a Blood Moon: twice as many of them, and angrier. Two hours until dark.' : 'The light is going. Two hours until dark.']);
        if (h === 20) { s.night = { snap: Object.fromEntries(Object.entries(s.def).map(([k, d]) => [k, d.hp])), lsnap: Object.fromEntries(Object.entries(s.claims || {}).filter(([, cl]) => cl.fence).map(([k, cl]) => [k, cl.fence.hp])), raided: false, lost: 0 }; ev.push(['bad', isBlood(dayOf(s.t)) ? 'Blood Moon. The whole forest is moving.' : s.loc.k === 'cabin' ? 'Night falls. You hear them in the trees.' : s.loc.hole ? 'Night falls. You hold your breath behind your barricade, far from home.' : 'Night falls, and you are not home. Bad. Very bad.']); }
        if ((h >= 20 || h <= 5) && s.night && isWinter(dayOf(s.t - 360))) cold(s, ev, rng);
        if (h >= 8 && h <= 18 && !s.dead && !s.combat && dayOf(s.t) >= 3 && (s.events || []).filter((q) => q.kind !== 'stash').length < 2 && rng() < 0.025) hearEvent(s, ev, rng);
        if (h >= 9 && h <= 19 && L0().k === 'cabin' && !s.dead && !s.combat && !s.visitor && dayOf(s.t) >= 8 && s.lastVisit !== dayOf(s.t) && rng() < 0.1) knock(s, ev, rng);
        if ((h >= 21 || h <= 5) && s.night) wave(s, ev, rng);
        if (h === 6) dawn(s, ev, rng);
      }
      if (s.combat && rate !== 1) break; // woken up by an intruder
    }
    if (starving && !s.dead) ev.push(['bad', 'Your stomach is eating itself. You lose health.']);
    if (exhausted && !s.dead) ev.push(['bad', 'You are dead on your feet. Exhaustion is costing you health. Sleep.']);
  }

  // a winter night: burn one log where you are (stash, bag, outpost or cabin stash) or freeze
  function cold(s, ev, rng) {
    if (s.dead || s.night.warm) return;
    const L = s.loc, w = L.k === 'woods' ? s.world[key(L.x, L.y)] : null;
    const pools = [s.char.inv]; if (L.k === 'cabin') pools.unshift(s.stash); if (w && L.hole && w.post) pools.unshift(w.post.stash);
    const sheltered = L.k === 'cabin' || L.hole;
    const p = sheltered && pools.find((l) => count(l, 'log'));
    if (p) { remove(p, 'log'); s.night.warm = true; ev.push(['good', 'You get a fire going. One log, and the cold stays outside.']); return; }
    if (!s.night.coldMsg) { s.night.coldMsg = true; ev.push(['alert', sheltered ? 'No firewood. It is going to be a long, cold night (health loss every hour). Keep logs in the stash for winter.' : 'Out in the open on a winter night. The cold bites (health loss every hour).']); }
    s.char.hp -= 2; if (!s.night.fev && rng() < 0.12) { s.night.fev = true; hurt(s, ev, 'fever'); }
    if (s.char.hp <= 0) die(s, ev, 'Froze to death', rng);
  }
  function dawn(s, ev, rng) {
    const w = wx(s), today = dayOf(s.t);
    if ((today - 1) % 28 === 18) ev.push(['alert', 'The air has a bite to it. Winter comes in 3 days: lakes freeze, nothing grows, and you need a log for the fire every night. Stock up.']);
    if ((today - 1) % 28 === 21) ev.push(['alert', 'Winter is here. Snow slows you down, lakes are frozen, and every night costs a log for the fire.']);
    if ((today - 1) % 28 === 0 && today > 1) ev.push(['good', 'The snow is melting. Winter is over; the lakes and fields wake up.']);
    if (w !== 'clear' && w !== 'snow') { ev.push(['info', `Weather today: ${WEATHER[w].n.toLowerCase()}. ${WEATHER[w].d}`]); tip(s, ev, 'wx', 'Weather changes every day. Rain: fewer encounters, slower walking, better fishing. Fog: easier sneaking, fewer encounters.'); }
    if (s.watch) { s.watch = null; ev.push(['good', 'First light. Whatever was at the walls drifts back into the trees.']); }
    if (s.events) { const gone = s.events.filter((q) => q.until < today); if (gone.length) { s.events = s.events.filter((q) => q.until >= today); ev.push(['info', `The ${gone.map((q) => EVENTS[q.kind].n.toLowerCase()).join(' and the ')} you heard about: too late now, someone else got there first.`]); } }
    if (s.gifts) { for (const g of s.gifts.filter((q) => q.day <= today)) { toPantry(s, g.id, g.n); ev.push(['good', `On the porch this morning: ${g.n}× ${ITEMS[g.id].n.toLowerCase()} and a note from ${g.from}. "Thank you."`]); } s.gifts = s.gifts.filter((q) => q.day > today); }
    s.watching = false;
    const n = s.night;
    if (n) {
      const parts = Object.entries(s.def).filter(([k]) => n.snap[k] !== undefined).map(([k, d]) => `${d.n.toLowerCase()} ${n.snap[k]}→${d.hp}`);
      const sh = s.loc.hole && s.world[key(s.loc.x, s.loc.y)].sh;
      ev.push(['good', `Dawn, day ${dayOf(s.t)}. You survived the night.${sh ? ` Your shelter barricade held at ${sh.hp}/${sh.max}.` : ''} Cabin damage: ${parts.join(', ')}.`]);
      const lp = Object.entries(n.lsnap || {}).map(([k, was]) => { const cl = s.claims[k]; const [x, y] = k.split(',').map(Number); return cl && cl.fence ? `${tileLabel(s, x, y)} fence ${was}→${cl.fence.hp}` : ''; }).filter(Boolean);
      if (lp.length) ev.push([lp.some((t) => /→0$/.test(t)) ? 'bad' : 'info', `Your land: ${lp.join(', ')}.`]);
      if (n.raided) ev.push(['bad', `They got into the cabin while you were out. ${n.lost ? `${n.lost} food ${n.lost === 1 ? 'item is' : 'items are'} gone from your stash.` : 'Luckily there was no food to take.'}`]);
    }
    s.night = null;
    // harvest: farms and orchards fill the stash every morning, unless the crops got trampled
    for (const [k, cl] of Object.entries(s.claims || {})) withBase(s, cl.home || '0,0', () => harvest(s, ev, k, cl));
    // people at each cabin; with more than one cabin, say which one
    for (const k of allBases(s)) { const n0 = ev.length; withBase(s, k, () => crewDawn(s, ev, rng)); if (allBases(s).length > 1) for (let i = n0; i < ev.length; i++) ev[i] = [ev[i][0], `${baseName(s, k)}: ${ev[i][1]}`]; }
  }
  function harvest(s, ev, k, cl) {
    {
      const U = LAND[cl.use]; if (!U) return; const [x, y] = k.split(',').map(Number);
      if (!U.crop) {
        // food storage: if something got in, it ate some of your food
        if (cl.trampled) { cl.trampled = false; let lost = 0; for (const it of s.stash.slice()) if (ITEMS[it.id].k === 'food' && lost < 6) { const m = Math.min(it.n, 6 - lost); remove(s.stash, it.id, m); lost += m; } if (lost) ev.push(['bad', `Something got into your food storage last night: ${lost} food gone. Fence it.`]); }
        return;
      }
      if (isWinter(dayOf(s.t))) { cl.trampled = false; return; }
      if (cl.trampled) { cl.trampled = false; ev.push(['bad', `Your ${U.n.toLowerCase()} got trampled in the night. No harvest today. A fence would have helped.`]); }
      else { const Y = U.yield + (s.up.barrel ? 1 : 0) + 2 * crewOf(s, 'farmer'); const over = toPantry(s, U.crop, Y), got = Y - over; ev.push([got ? 'good' : 'bad', `Harvest from your ${U.n.toLowerCase()}: ${got} ${U.crop === 'potato' ? 'potatoes' : 'apples'} into the pantry${over ? `, ${over} spoiled because the pantry is full` : ''}.`]); }
    }
  }

  function die(s, ev, cause, rng) {
    if (s.dead) return;
    const c = s.char; c.hp = 0; s.combat = null; s.deaths++;
    ev.push(['death', `You die. ${cause}.`]);
    s.lastWords = { cause, food: c.food, en: Math.round(c.en), where: s.loc.k === 'woods' ? where(s.loc.x, s.loc.y) : 'In the cabin', time: clock(s.t), day: dayOf(s.t) };
    if (s.mode !== 'scavenger' && c.bike && s.loc.k === 'woods') { c.bike = false; s.bikeOut = true; s.world[key(s.loc.x, s.loc.y)].bike = true; }
    if (s.mode === 'survivor' && c.inv.length) {
      if (s.loc.k === 'woods') { const w = s.world[key(s.loc.x, s.loc.y)]; w.ground = merge(w.ground || [], c.inv.filter((i) => i.id !== 'hatchet')); w.body = true; ev.push(['bad', `Your bag lies at ${where(s.loc.x, s.loc.y).toLowerCase()}. Go back for it.`]); }
      else merge(s.stash, c.inv.filter((i) => i.id !== 'hatchet'));
      // Walt's hatchet stays on your belt: losing it would make logs (and planks) impossible
      const keep = c.inv.filter((i) => i.id === 'hatchet'); c.inv = keep; c.weapon = keep.length ? 'hatchet' : null;
    }
    if (s.mode === 'survivor') { for (const k in c.sk) c.sk[k] = Math.floor((c.sk[k] || 0) * 0.9); ev.push(['bad', 'You lose 10% of your experience in every skill.']); }
    s.dead = { cause, final: s.mode === 'hardcore', score: score(s), days: dayOf(s.t) };
    {
      // the overview shown on every death: what this run (or life) added up to so far
      const st = s.stats || {}, day = dayOf(s.t);
      const best = Object.entries(c.sk).sort((a, b) => (b[1] || 0) - (a[1] || 0))[0];
      s.dead.sum = { nights: day - 1, blood: Math.floor((day - 1) / 7), zkills: st.zkills || 0, kills: c.kills, places: Object.keys(s.world).length - 1, far: st.far || 0, searched: st.searched || 0, chopped: st.chopped || 0,
        built: Object.keys(s.up).map((k) => UPGRADES[k].n), cabins: Object.values(s.world).filter((w) => w.cabin).length, outposts: Object.values(s.world).filter((w) => w.post && !w.cabin).length, land: Object.keys(s.claims || {}).length,
        best: best && best[1] ? { n: SKILLS[best[0]].n, l: lvl(best[1]) } : null, bike: !!(c.bike || s.bikeOut), deaths: s.deaths };
    }
  }

  function score(s) { return (dayOf(s.t) - 1) * 100 + s.char.kills * 10 + Object.keys(s.world).length * 5 + Object.keys(s.up).length * 50 + Object.values(s.char.sk).reduce((a, x) => a + lvl(x || 0) - 1, 0) * 20; }

  function encounter(s, ev, rng, extra) {
    const { x, y } = s.loc; if (!x && !y) return;
    if (safeHere(s)) return; // inside your own standing fence
    const d = Math.abs(x) + Math.abs(y); const T = tileAt(x, y); const night = isNight(s.t);
    // roughly half the old rate; within 2 blocks of home it is rarer still
    let p = (0.03 + Math.min(0.12, d * 0.012) + T.danger * 0.5 + extra) * (1 - 0.6 * fade(b(s, 'survival'), 0.95)); if (d <= 2) p *= 0.5; if (night) p *= 1.6; p *= wx(s) === 'rain' ? 0.6 : wx(s) === 'fog' ? 0.8 : 1;
    if (rng() >= p) return;
    spawnEnemy(s, ev, rng, 1 + Math.floor(d / 3) + (night ? 1 : 0), false, '', false);
  }
  function spawnEnemy(s, ev, rng, tmax, zombiesOnly, prefix, aware = true) {
    const night = isNight(s.t);
    const pool = Object.keys(ENEMIES).filter((id) => ENEMIES[id].t <= tmax && (!ENEMIES[id].night || night) && (!zombiesOnly || ENEMIES[id].z));
    // enemies toughen up as the days go by, so a maxed-out fighter still has to respect night 30
    const id = pick(rng, pool); const dd = dayOf(s.t - 360); const m = (1 + 0.04 * Math.min(dd - 1, 14) + 0.01 * Math.max(0, dd - 15)) * (isBlood(dd) && isNight(s.t) ? 1.25 : 1); const hp = Math.round(ENEMIES[id].hp * m); s.combat = { e: id, hp, max: hp, m, aware };
    ev.push(['bad', `${prefix}${ENEMIES[id].n}! ${ENEMIES[id].d}${aware ? '' : ' It has not seen you yet.'}`]);
    if (!aware) tip(s, ev, 'sneak', 'This one has not seen you. Sneak past to avoid the fight, or ambush it for a 1.5× first hit. Sneaking gets better with practice.');
  }
  // the good stuff (tools, weapons, first aid kits) only turns up 5+ blocks out; further out you find more
  const FAR_ONLY = ['crowbar', 'fireaxe', 'machete', 'shovel', 'medkit'];
  function lootRoom(s, ev, rng, room, d, bonus, tag = '') {
    const c = s.char, sb = b(s, 'scavenging');
    if (!bonus && rng() < 0.15 * (1 - fade(sb, 0.9))) { ev.push(['info', `The ${room.n.toLowerCase()}${tag} has been picked over. Nothing useful left.`]); return; }
    const got = []; const n = 1 + bonus + Math.floor(Math.min(d, 24) / 8) + (rng() < cap(0.3 + Math.min(0.35, d * 0.04) + 0.4 * fade(sb, 0.94), 0.9) ? 1 : 0);
    const table = d >= 5 ? room.loot : room.loot.filter(([id]) => !FAR_ONLY.includes(id));
    for (let i = 0; i < n; i++) { const id = table.length ? wpick(rng, table) : 'scrap'; add(c.inv, id); got.push(id); }
    const counts = {}; for (const id of got) counts[id] = (counts[id] || 0) + 1;
    ev.push(['good', `${room.n}${tag}: you find ${Object.entries(counts).map(([id, k]) => (k > 1 ? k + '× ' : '') + ITEMS[id].n).join(', ')}.`]);
  }
  // Walt's trail: 9 pages of his notebook, found further and further out, and then Walt himself.
  const WALT = [
    "Day 1. Power's out in town too, says the radio. Going in for supplies. Beans, batteries, whiskey. Back Tuesday.",
    "The road to town is blocked by a jackknifed truck. Taking the long way. The Hendersons waved at me. Not in a friendly way.",
    "Slept in a car. Something knocked on the window all night. I did not answer. Mother raised me right.",
    "Found a dog. Lost the dog. The dog found a better offer. Can't blame him.",
    "Traded my watch for a can of peaches with a man who would not stop smiling. Should have kept the watch.",
    "Something bit me in the hardware store. Small bite. Probably a raccoon. Probably.",
    "Fever. Hands shaking. Writing this so whoever finds it knows: the cabin key is under the third porch board.",
    "Can't remember why I'm walking. Something about Tuesday. The ranger station has a radio. Going there.",
    "Ranger station. Radio's dead. So am I, probably, soon. If you're reading this, kid: don't touch the whiskey. Love, Walt.",
  ];
  const WALT_PLACES = ['house', 'farm', 'ranger', 'campground', 'logging', 'motel', 'chapel', 'gas', 'diner', 'trailer', 'summer', 'barn', 'hardware', 'car', 'bus'];
  // where Walt ended up: the nearest ranger station at least 14 blocks out (same for everyone)
  let waltAt = null;
  function waltSpot() {
    if (waltAt) return waltAt;
    for (let r = 14; r < 80 && !waltAt; r++) for (let dx = -r; dx <= r && !waltAt; dx++) for (const dy of [r - Math.abs(dx), -(r - Math.abs(dx))]) if (tileAt(dx, dy).type === 'ranger') { waltAt = [dx, dy]; break; }
    return waltAt || [14, 14];
  }
  function waltPage(s, ev, rng, T, d) {
    const n = s.walt || 0; if (n >= WALT.length || !WALT_PLACES.includes(T.type) || d < 2 + n * 2 || rng() > 0.08) return;
    s.walt = n + 1; ev.push(['good', `A page from Walt's notebook (${s.walt}/${WALT.length}): "${WALT[n]}"`]);
    if (s.walt === WALT.length) { const [x, y] = waltSpot(); s.seen = s.seen || {}; if (!s.world[key(x, y)]) s.seen[key(x, y)] = 1; ev.push(['alert', `The last page. Walt went to the ranger station ${where(x, y).toLowerCase()}. It is marked on your map.`]); }
  }
  // how many more times a room can be searched
  const roomLeft = (w, room) => Math.max(0, room.dp - (+(w.r && w.r[room.i]) || 0));
  // One go at one room. Rooms with depth (a garage, a basement) take several goes: 33%, 66%, done.
  // Events (noise, locked door, trap, hidden stash) only happen on the first go.
  function searchPass(s, ev, rng, T, w, room) {
    const c = s.char, L = s.loc, d = Math.abs(L.x) + Math.abs(L.y), first = !w.r[room.i];
    if (first && room.ev === 'noise') {
      tick(s, 5, ev, rng); if (s.dead) return;
      spawnEnemy(s, ev, rng, 2 + Math.floor(d / 3) + (isNight(s.t) ? 1 : 0), false, `You open the ${room.n.toLowerCase()}. `, true);
      if (s.combat) s.combat.reward = { k: key(L.x, L.y), i: room.i };
      return;
    }
    let mins = room.dp > 1 ? 20 : 30, bonus = 0;
    if (first && room.ev === 'locked') {
      if (has(c.inv, 'crowbar')) { mins += 10; ev.push(['info', `The ${room.n.toLowerCase()} is locked. Your crowbar makes short work of it.`]); }
      else { mins += 45; tire(s, 5); ev.push(['info', `The ${room.n.toLowerCase()} is locked. It takes 45 minutes and a sore shoulder to force it.`]); }
      bonus = 1;
    }
    w.r[room.i] = (+w.r[room.i] || 0) + 1; w.u++; s.stats.searched = (s.stats.searched || 0) + 1; tire(s, 2); gain(s, ev, 'scavenging', 2); tick(s, mins, ev, rng); if (s.dead || s.combat) return;
    if (first && room.ev === 'trap') {
      if (rng() < 0.35 + 0.5 * fade(b(s, 'survival'), 0.93)) ev.push(['good', 'You spot a tripwire across the doorway just in time and step over it.']);
      else { const dmg = rint(rng, 6, 12); c.hp -= dmg; ev.push(['bad', `${pick(rng, ['A tripwire and a falling paint can.', 'The floor gives way under you.', 'A rusty bear trap, hidden under a rug.'])} -${dmg} health.`]); if (c.hp <= 0) { die(s, ev, `Killed by a trap in a ${room.n.toLowerCase()}`, rng); return; } if (rng() < 0.5) hurt(s, ev, 'sprain'); needs(s, ev); }
    }
    if (first && room.ev === 'cache') { bonus += 2; ev.push(['good', 'A loose floorboard. Under it: somebody\'s hidden stash.']); }
    lootRoom(s, ev, rng, room, d, bonus, room.dp > 1 ? ` (${Math.round(100 * w.r[room.i] / room.dp)}%)` : '');
    waltPage(s, ev, rng, T, d);
    if (!s.events || s.events.filter((q) => q.kind === 'stash').length < 2) { if (rng() < 0.03) stashNote(s, ev, rng); }
    // small chance of the best find in the woods: a bike (only one per run), better odds further out
    if (!c.bike && !s.bikeOut && rng() < (BIKE_SPOTS.includes(T.type) ? 0.05 : 0.012) * (1 + Math.min(d, 20) / 10)) { c.bike = true; ev.push(['good', 'Under a tarp: an old bike. Flat-ish tyres, rusty chain, rides fine. Travel takes half the time and half the energy.']); }
    encounter(s, ev, rng, 0.03);
  }
  function enemyTurn(s, ev, rng) {
    const E = ENEMIES[s.combat.e];
    if (rng() < 0.15 + 0.35 * fade(b(s, 'combat'), 0.95)) { ev.push(['info', `The ${E.n.toLowerCase()} misses.`]); return; }
    const d = Math.round(rint(rng, E.dmg[0], E.dmg[1]) * (s.combat.m || 1)); s.char.hp -= d;
    if (d >= 8 && s.char.hp > 0 && rng() < 0.2) hurt(s, ev, 'cut');
    ev.push(['bad', `The ${E.n.toLowerCase()} hits you for ${d}.`]);
    if (s.char.hp <= 0) die(s, ev, `Killed by a ${E.n.toLowerCase()}`, rng); else needs(s, ev);
  }
  // the hatchet wears down with use; at 0 it cannot chop and hits like fists until repaired
  const hatchetDur = (c) => (c.dur && c.dur.hatchet !== undefined ? c.dur.hatchet : 100);
  function wear(c, ev, n) { c.dur = c.dur || {}; const was = hatchetDur(c); c.dur.hatchet = Math.max(0, was - n); if (was > 0 && c.dur.hatchet === 0) ev.push(['alert', 'Walt\'s hatchet breaks. Repair it in the cabin (1 plank, 1 nails) before you can chop again.']); else if (was > 25 && c.dur.hatchet <= 25) ev.push(['alert', 'Your hatchet is getting dull (25%). Repair it in the cabin soon.']); }
  const unequipIfGone = (c) => { if (c.weapon && !has(c.inv, c.weapon)) c.weapon = null; };

  // 'the gas station' but 'Camp Pinewood' / 'home'
  const tname = (T) => T.type === 'cabin' ? 'home' : /^Camp /.test(T.n) ? T.n : 'the ' + T.n.toLowerCase();
  const DIRS = { n: [0, 1, 'north'], s: [0, -1, 'south'], e: [1, 0, 'east'], w: [-1, 0, 'west'] };
  function step(s, ev, rng, dir, verbose) {
    const c = s.char, L = s.loc, D = DIRS[dir], fx = L.x, fy = L.y;
    const mins = stepMins(s, fx, fy, fx + D[0], fy + D[1]), onRoad = roadish(fx, fy) && roadish(fx + D[0], fy + D[1]);
    L.x += D[0]; L.y += D[1]; discover(s, L.x, L.y, ev); peek(s, L.x, L.y); gain(s, ev, 'survival', 1); tire(s, (c.bike ? 0.5 : 1) * (onRoad ? 0.5 : 1) * loadF(s));
    const T = tileAt(L.x, L.y);
    if (verbose) ev.push(['move', `You ${c.bike ? 'ride' : 'head'} ${D[2]}${onRoad ? ' along the road' : ''}. ${L.x || L.y ? `${T.n}, ${where(L.x, L.y).toLowerCase()}.` : 'Back at the cabin.'}`]);
    tick(s, mins, ev, rng); if (s.dead || s.combat) return;
    if (T.rooms.length) tip(s, ev, 'rooms', 'Places have rooms or areas to search, each with its own loot. Big rooms like a garage take a few goes. Search everything does it all in one go and stops if something happens.');
    if (T.rooms.some((r) => r.ev === 'noise')) tip(s, ev, 'noise', 'A room marked "you hear something" has an enemy inside. Win the fight and you get extra loot. Skip it if you are hurt.');
    if (verbose) { const w = s.world[key(L.x, L.y)]; if (w.bike) ev.push(['good', 'Your bike is lying here where you fell.']); if (w.body) ev.push(['good', 'Your dropped bag is here.']); }
    if (meetWalt(s, ev)) return;
    if (arriveEvent(s, ev, rng)) return;
    encounter(s, ev, rng, 0);
  }
  // what a quick patch costs during a watch: the stone wall takes stone, wood takes wood
  const patchCost = (s) => s.loc.k === 'cabin' && s.def.fence && s.def.fence.hp > 0 && s.def.fence.tier === 'stone' ? { stone: 1 } : { plank: 1, nails: 1 };
  // with all 9 pages, Walt waits at his ranger station
  function meetWalt(s, ev) {
    const L = s.loc; if (s.dead || s.combat || (s.walt || 0) < WALT.length || s.waltDone || L.k !== 'woods' || L.car) return false;
    const [wx0, wy0] = waltSpot(); if (L.x !== wx0 || L.y !== wy0) return false;
    const hp = 70 + 3 * Math.max(0, dayOf(s.t) - 10); s.combat = { e: 'walt', hp, max: hp, m: 1, aware: true, walt: true };
    ev.push(['bad', `Someone is sitting by the dead radio. He turns around. ${ENEMIES.walt.d}`]); return true;
  }
  // one block by car: roads and dirt tracks only, no energy, hardly any time, no encounters on the way
  function drive(s, ev, rng, dir, verbose) {
    const L = s.loc, D = DIRS[dir], nx = L.x + D[0], ny = L.y + D[1];
    if (!roadish(nx, ny)) { if (verbose) ev.push(['info', 'No road that way. The car stays on the tarmac (and dirt tracks).']); return false; }
    if (s.car.fuel < 1) { ev.push(['alert', 'The engine coughs and dies. Out of fuel. Bring a gas can.']); L.car = false; return false; }
    L.x = nx; L.y = ny; s.car.x = nx; s.car.y = ny; s.car.fuel--; discover(s, nx, ny, ev); peek(s, nx, ny);
    if (verbose) ev.push(['move', `You drive ${D[2]}. ${nx || ny ? `${tileAt(nx, ny).n}, ${where(nx, ny).toLowerCase()}.` : 'Back at the cabin.'} Fuel ${s.car.fuel}/${TANK}.`]);
    tick(s, CAR_MINS, ev, rng);
    if (s.car.fuel === 0 && !s.dead) { ev.push(['alert', 'The engine coughs and dies. Out of fuel. The car stays here until you bring a gas can.']); L.car = false; return false; }
    return true;
  }
  // Fastest route over discovered squares (Dijkstra on minutes), so trips use roads when that is quicker.
  // Returns a list of directions, with .mins = total travel time.
  function pathTo(s, tx, ty) {
    const L = s.loc, sx = L.k === 'woods' ? L.x : 0, sy = L.k === 'woods' ? L.y : 0;
    const known = (k) => s.world[k] || (s.seen && s.seen[k]);
    if (!known(key(tx, ty)) || (sx === tx && sy === ty)) return null;
    const dist = { [key(sx, sy)]: 0 }, prev = { [key(sx, sy)]: null }, open = [[0, sx, sy]], doneSet = new Set();
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [dcur, x, y] = open.splice(bi, 1)[0], kc = key(x, y); if (doneSet.has(kc)) continue; doneSet.add(kc);
      if (x === tx && y === ty) { const out = []; let k = kc; while (prev[k]) { out.unshift(prev[k].d); k = prev[k].k; } out.mins = dcur; return out; }
      for (const [d, [dx, dy]] of Object.entries(DIRS)) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny); if (!known(k) || (L.car && !roadish(nx, ny))) continue;
        const nd = dcur + stepMins(s, x, y, nx, ny); if (dist[k] === undefined || nd < dist[k]) { dist[k] = nd; prev[k] = { k: kc, d }; open.push([nd, nx, ny]); }
      }
    }
    return null;
  }

  function container(s) {
    if (s.dead) return null;
    if (s.loc.k === 'cabin') return { label: 'Cabin stash', list: s.stash, own: true };
    const w = s.world[key(s.loc.x, s.loc.y)];
    if (w && w.post && s.loc.hole) return { label: w.cabin ? 'Cabin stash' : 'Outpost stash', list: w.post.stash, post: true };
    if (w && w.ground && w.ground.length) return { label: w.body ? 'Your dropped bag' : 'On the ground', list: w.ground };
    return null;
  }

  // Convert saves from before rooms existed: mark that many ordinary rooms as searched.
  function migrate(s) {
    if (!s) return s; if (s.mig >= 1) return migrate2(s);
    for (const [k, w] of Object.entries(s.world || {})) {
      if (w.r || !w.u) continue; const [x, y] = k.split(',').map(Number); const T = tileAt(x, y); w.r = {};
      const order = T.rooms.filter((r) => r.ev !== 'noise').concat(T.rooms.filter((r) => r.ev === 'noise'));
      let n = Math.min(w.u, T.rooms.length); for (const r of order) { if (!n) break; w.r[r.i] = true; n--; }
      w.u = Object.keys(w.r).length;
    }
    s.mig = 1; return migrate2(s);
  }
  // step 2: the radio mast end goal was removed again; drop leftover radio parts and goal state
  function migrate2(s) {
    if (s.mig >= 2) return migrate3(s);
    const strip = (l) => { if (!l) return; for (let i = l.length - 1; i >= 0; i--) if (!ITEMS[l[i].id]) l.splice(i, 1); };
    strip(s.char && s.char.inv); strip(s.stash); for (const w of Object.values(s.world || {})) strip(w.ground);
    delete s.goal; s.mig = 2; return migrate3(s);
  }
  // step 3 (v0.8): the woods got villages, dirt tracks and houses, so old map squares no longer match.
  // Forget the map, but keep your land, the square you stand on, your dropped bag and your bike.
  function fixWalls(s) {
    const fix = (b) => { const f = b && b.def && b.def.fence; if (f && f.n === 'Stone wall' && !f.tier) f.tier = 'stone'; };
    fix(s); for (const w of Object.values(s.world || {})) if (w.base) fix(w.base);
  }
  function migrate4(s) {
    fixWalls(s);
    if (s.mig >= 4) return s;
    s.home = s.home || '0,0';
    for (const [k, w] of Object.entries(s.world || {})) {
      if (!w.cabin || w.base || k === s.home) continue;
      const b = newBase(), p = w.sh ? w.sh.hp / w.sh.max : 0.5; for (const d of Object.values(b.def)) d.hp = Math.round(d.max * p);
      b.stash = (w.post && w.post.stash) || []; w.base = b; delete w.post; delete w.sh;
      if (s.loc && s.loc.hole && key(s.loc.x, s.loc.y) === k) { swapBase(s, k); s.loc = { k: 'cabin', x: s.loc.x, y: s.loc.y }; }
    }
    if (s.loc && s.loc.k === 'cabin' && s.loc.x === undefined) { s.loc.x = 0; s.loc.y = 0; }
    s.mig = 4; fixWalls(s); return s;
  }
  function migrate3(s) {
    if (s.mig >= 3) return migrate4(s);
    const keep = {}, L = s.loc;
    for (const [k, w] of Object.entries(s.world || {})) {
      const [x, y] = k.split(',').map(Number);
      const mine = (!x && !y) || (s.claims && s.claims[k]), here = L && L.k === 'woods' && L.x === x && L.y === y;
      if (!mine && !here && !w.body && !w.bike && !(w.ground && w.ground.length)) continue;
      const T = tileAt(x, y); keep[k] = { by: w.by, day: w.day, u: mine ? T.s : 0, r: {}, ground: w.ground, body: w.body, bike: w.bike };
      if (mine) for (const r of T.rooms) keep[k].r[r.i] = r.dp;
    }
    s.world = keep; if (L && L.hole && !SHELTERS.includes(tileAt(L.x, L.y).type)) L.hole = false;
    if (L && L.hole) keep[key(L.x, L.y)].sh = { hp: 30, max: 90 };
    s.log = (s.log || []).concat([{ c: 'alert', t: 'Update: the woods have changed. There are villages along the roads now, dirt tracks to farms, and houses with many rooms. Your map starts fresh; your cabin, land, stash and skills are all still yours.' }]).slice(-80);
    s.mig = 3; return migrate4(s);
  }
  function resolve(state, cmd) {
    const s = migrate(clone(state)); const ev = []; const rng = srng(s.rs, s.rc++); s.stats = s.stats || {};
    const finish = (ok) => { s.log = s.log.concat(ev.map(([c, t]) => ({ c, t }))).slice(-80); return { s, ev, ok }; };
    const fail = (t) => { ev.push(['info', t]); return finish(false); };
    if (s.dead && cmd.t !== 'respawn') return fail('You are dead. That tends to limit your options.');
    if (s.loc.car && !['move', 'travel', 'carout', 'use', 'drop'].includes(cmd.t)) return fail('Get out of the car first.');
    if (s.watch && !s.combat && !['defend', 'use'].includes(cmd.t)) return fail('They are at the walls! Brace, patch or fight first.');
    if (s.visitor && !s.combat && !s.watch && !['visitor', 'use', 'take', 'drop'].includes(cmd.t)) return fail('Someone is waiting for an answer.');
    if (s.combat && !['attack', 'flee', 'use', 'sneak'].includes(cmd.t)) return fail('Not now. Something is trying to kill you.');
    const c = s.char, L = s.loc;

    switch (cmd.t) {
      case 'move': {
        if (L.k !== 'woods') return fail('Step outside first.');
        if (L.hole) return fail('Leave the shelter first.');
        const w = weight(c.inv); if (w > CAP * 1.5 && !L.car) return fail(`You are hauling ${w} kg and cannot move. Drop something first (walking works up to ${CAP * 1.5} kg, slowly).`);
        if (!DIRS[cmd.dir]) return fail('Which way?');
        if (L.car) { drive(s, ev, rng, cmd.dir, true); break; }
        step(s, ev, rng, cmd.dir, true); break;
      }
      // Fast travel: walk the shortest route over ground you have already discovered.
      // Same time, energy and encounter rolls as walking it yourself; it only saves taps.
      case 'travel': {
        if (L.hole) return fail('Leave the shelter first.');
        const w = weight(c.inv); if (w > CAP * 1.5 && !L.car) return fail(`You are hauling ${w} kg and cannot move. Drop something first (walking works up to ${CAP * 1.5} kg, slowly).`);
        const path = pathTo(s, cmd.x, cmd.y); if (!path || !path.length) return fail('You can only travel over ground you have discovered.');
        if (L.k === 'cabin') { s.loc = { k: 'woods', x: L.x || 0, y: L.y || 0 }; tick(s, 2, ev, rng); if (s.dead) break; }
        const T = tileAt(cmd.x, cmd.y);
        ev.push(['move', `You ${L.car ? 'drive' : 'set off'} for ${tname(T)}${T.type === 'cabin' ? '' : ', ' + where(cmd.x, cmd.y).toLowerCase()}. ${path.length} ${path.length === 1 ? 'block' : 'blocks'}.`]);
        let done = 0;
        s.alerted = false;
        if (L.car && s.car.fuel < 1) return fail('The tank is empty. Pour in a gas can first.');
        for (const dir of path) { if (L.car) { if (!drive(s, ev, rng, dir, false)) break; } else step(s, ev, rng, dir, false); if (s.dead || s.combat) break; done++; if (s.alerted && done < path.length) { ev.push(['alert', `You stop after ${done} of ${path.length} blocks to deal with it.`]); break; } }
        if (s.dead) break;
        if (s.combat) ev.push(['bad', `Your trip is cut short after ${done} of ${path.length} blocks.`]);
        else if (done < path.length) { /* stopped by a warning */ }
        else { ev.push(['move', T.type === 'cabin' ? 'You make it home.' : `You arrive at ${tname(T)}.`]); const here = s.world[key(s.loc.x, s.loc.y)]; if (here.bike) ev.push(['good', 'Your bike is lying here where you fell.']); if (here.body) ev.push(['good', 'Your dropped bag is here.']); }
        break;
      }
      case 'search': case 'room': case 'searchall': {
        if (L.hole) return fail('Leave the shelter first.');
        if (L.k !== 'woods' || isCabinAt(s, L.x, L.y)) return fail('Nothing to search here but your conscience.');
        const T = tileAt(L.x, L.y); const w = s.world[key(L.x, L.y)]; w.r = w.r || {};
        if (w.u >= T.s) return fail('Picked clean. You got here first, and you were thorough.');
        // the next room to search: unfinished, and no known noise unless you already started it
        const next = () => T.rooms.find((r) => roomLeft(w, r) && (r.ev !== 'noise' || w.r[r.i])) || null;
        if (cmd.t === 'searchall') {
          // keep searching room after room until the place is done or something needs your attention
          const t0 = s.t; let passes = 0;
          while (passes < 30) {
            const room = next(); if (!room) break;
            const before = ev.length;
            searchPass(s, ev, rng, T, w, room); passes++;
            if (s.dead || s.combat) break;
            if (ev.slice(before).some(([c2]) => c2 === 'alert' || c2 === 'bad')) { ev.push(['info', 'You stop searching for now.']); break; }
            if (isNight(s.t) || untilDark(s.t) < 60) { ev.push(['alert', 'It is getting dark. You stop searching.']); break; }
            if (weight(c.inv) > CAP) { ev.push(['info', 'Your bag is full. You stop searching.']); break; }
          }
          if (!passes) return fail(T.rooms.some((r) => roomLeft(w, r)) ? 'Only the room with the noise is left. Check it yourself if you dare.' : 'Picked clean.');
          if (!s.dead && !s.combat) ev.push(['info', `${Math.round((s.t - t0) / 6) / 10} hours of searching${w.u >= T.s ? '. Nothing left here now.' : '.'}`]);
          break;
        }
        // 'search' takes the next room without a known risk; 'room' is a room you picked yourself
        const room = cmd.t === 'room' ? T.rooms.find((r) => r.i === cmd.i) : next() || T.rooms.find((r) => roomLeft(w, r));
        if (!room || !roomLeft(w, room)) return fail('Already searched.');
        if (room.ev === 'noise' && !w.r[room.i] && !cmd.brave) return fail(`You hear a noise from the ${room.n.toLowerCase()}. Check it anyway?`);
        searchPass(s, ev, rng, T, w, room); break;
      }
      // Chopping (pine forest) and fishing (lake) never run out: the renewable basics
      case 'chop': case 'fish': {
        if (L.hole) return fail('Leave the shelter first.');
        const T = L.k === 'woods' ? tileAt(L.x, L.y) : null;
        if (!T || T.type !== (cmd.t === 'chop' ? 'pines' : 'lake')) return fail(cmd.t === 'chop' ? 'No trees worth chopping here. Find a pine forest.' : 'No water here. Find a lake.');
        if (cmd.t === 'fish' && isWinter(dayOf(s.t))) return fail('The lake is frozen solid. Fish again after winter.');
        if (cmd.t === 'chop' && !has(c.inv, 'fireaxe') && !(has(c.inv, 'hatchet') && hatchetDur(c) > 0)) return fail(has(c.inv, 'hatchet') ? 'Your hatchet is broken. Repair it in the cabin (1 plank, 1 nails).' : 'You need a hatchet or an axe to chop.');
        tire(s, cmd.t === 'chop' ? 5 : 3); gain(s, ev, 'survival', 2); tick(s, cmd.t === 'chop' ? 30 : 60, ev, rng); if (s.dead || s.combat) break;
        if (cmd.t === 'chop') { if (!has(c.inv, 'fireaxe')) wear(c, ev, 4); add(c.inv, 'log'); s.stats.chopped = (s.stats.chopped || 0) + 1; ev.push(['good', `Thwack, thwack, timber. +1 log (${count(c.inv, 'log')} in your bag, 2 kg each).`]); }
        else if (rng() < cap(0.45 + 0.45 * fade(b(s, 'survival'), 0.93) + (wx(s) === 'rain' ? 0.15 : 0), 0.95)) { add(c.inv, 'fish'); ev.push(['good', 'A bite! You land a fish.']); }
        else ev.push(['info', 'An hour of staring at the water. The water wins.']);
        encounter(s, ev, rng, 0.02); break;
      }
      case 'fixhatchet': {
        if (L.k !== 'cabin') return fail('Repair tools at the cabin.'); if (!has(c.inv, 'hatchet') && !has(s.stash, 'hatchet')) return fail('You do not have the hatchet.');
        if (hatchetDur(c) >= 100) return fail('The hatchet is in great shape.');
        const cost = { plank: 1, nails: 1 }; if (!canPay(s, cost)) return fail(`You need ${costText(cost)}.`);
        pay(s, cost); c.dur = c.dur || {}; c.dur.hatchet = 100; tick(s, 20, ev, rng); gain(s, ev, 'carpentry', 2); ev.push(['good', 'New handle wrap, fresh edge. Walt\'s hatchet is good as new.']); break;
      }
      case 'saw': {
        if (L.k !== 'cabin' || !s.up.sawbench) return fail('You need the sawbench in the cabin.');
        const logs = count(s.stash, 'log') + count(c.inv, 'log'); if (!logs) return fail('No logs. Chop some in a pine forest.');
        const n = cmd.all ? logs : 1; pay(s, { log: n }); add(s.stash, 'plank', n * 2); s.stats.sawn = (s.stats.sawn || 0) + n;
        tire(s, 2 * n); gain(s, ev, 'carpentry', 2 * n); tick(s, 15 * n, ev, rng);
        ev.push(['good', `You saw ${n} ${n === 1 ? 'log' : 'logs'} into ${n * 2} planks. They go in the stash.`]); break;
      }
      case 'salvage': {
        if (L.hole) return fail('Leave the shelter first.');
        const T = L.k === 'woods' ? tileAt(L.x, L.y) : null, w = T && s.world[key(L.x, L.y)];
        if (!T || !BUILT.includes(T.type)) return fail('Nothing here to tear apart.');
        if (w.u < T.s) return fail('Search it first. Tearing it apart is the last resort.');
        if (w.salv) return fail('You already stripped this place to the studs.');
        w.salv = true; tire(s, 6); gain(s, ev, 'carpentry', 3); tick(s, 60, ev, rng); if (s.dead || s.combat) break;
        const n = 2 + (rng() < cap(0.4 + 0.04 * b(s, 'carpentry'), 0.95) ? 1 : 0), sc = rng() < 0.4; add(c.inv, 'nails', n); add(c.inv, 'plank'); if (sc) add(c.inv, 'scrap');
        ev.push(['good', `An hour of prying and swearing: ${n} nails, a plank${sc ? ' and some scrap' : ''}.`]);
        encounter(s, ev, rng, 0.02); break;
      }
      case 'claim': case 'demolish': case 'reform': case 'fencebuild': case 'fencefix': {
        // fences can be handled from anywhere on your own land (the land overview); the rest needs you on the square
        const remote = cmd.x !== undefined && ['fencebuild', 'fencefix'].includes(cmd.t);
        if (remote) { if (!onBase(s)) return fail('Go home first: you can look after your fences from anywhere on your own land.'); }
        else if (L.k !== 'woods' || L.hole) return fail('Stand on the land first.');
        const tx = remote ? cmd.x : L.x, ty = remote ? cmd.y : L.y;
        const k = key(tx, ty), T = tileAt(tx, ty); s.claims = s.claims || {}; const cl = s.claims[k];
        if (cmd.t === 'claim') {
          if (!claimable(s, L.x, L.y)) return fail('You can only claim searched-out land right next to your cabin or your other land.');
          s.claims[k] = { use: 'wild', fence: null, home: homeOfLand(s, L.x, L.y) }; tick(s, 15, ev, rng);
          ev.push(['good', `You claim ${tname(T)}. Hammer in a stake, scratch your name on it. Mine.`]); break;
        }
        if (!cl) return fail('This is not your land.');
        if (cmd.t === 'demolish') {
          if (cl.use !== 'wild') return fail('Already cleared.');
          const kind = BUILT.includes(T.type) ? 'built' : T.type === 'pines' ? 'pines' : ['quarry', 'cave'].includes(T.type) ? 'stone' : null;
          tire(s, 10); gain(s, ev, 'carpentry', 8); tick(s, 120, ev, rng); if (s.dead || s.combat) break;
          cl.use = 'cleared'; const got = [];
          if (kind) for (const [id, n] of DEMO[kind]) { const m = n + (rng() < 0.4 ? 1 : 0); add(c.inv, id, m); got.push(`${m} ${ITEMS[id].n.toLowerCase()}`); }
          ev.push(['good', `Two hours of hard work. The land is cleared and ready.${got.length ? ' You got: ' + got.join(', ') + '.' : ''}`]); break;
        }
        if (cmd.t === 'reform') {
          const U = LAND[cmd.to]; if (!U) return fail('Turn it into what?');
          if (cl.use !== 'cleared') return fail(cl.use === 'wild' ? 'Clear the land first.' : 'Already in use.');
          if (!canPay(s, U.cost)) return fail(`You need ${costText(U.cost)}.`);
          pay(s, U.cost); cl.use = cmd.to; tire(s, 8); gain(s, ev, 'survival', 5); tick(s, 120, ev, rng);
          ev.push(['good', `You lay out ${/^[aeiou]/i.test(U.n) ? 'an' : 'a'} ${U.n.toLowerCase()}. ${U.d} Fence it, or the dead will trample it.`]); break;
        }
        if (cmd.t === 'fencebuild') {
          const tier = cl.fence ? (cl.fence.tier === 'wood' ? 'stone' : null) : 'wood'; if (!tier) return fail('It already has a stone wall.');
          const F = FENCES[tier]; if (!canPay(s, F.cost)) return fail(`You need ${costText(F.cost)}.`);
          pay(s, F.cost); cl.fence = { tier, hp: F.max, max: F.max }; tire(s, 10); gain(s, ev, 'carpentry', 8); tick(s, 120, ev, rng);
          ev.push(['good', `You put up a ${F.n.toLowerCase()} (${F.max}). Inside it you are safe, as long as it stands.`]); break;
        }
        if (cmd.t === 'fencefix') {
          const f = cl.fence; if (!f) return fail('There is no fence to repair.'); if (f.hp >= f.max) return fail('The fence is in good shape.');
          const F = FENCES[f.tier]; if (!canPay(s, F.fix)) return fail(`You need ${costText(F.fix)}.`);
          pay(s, F.fix); const was = f.hp; f.hp = Math.min(f.max, f.hp + F.fixHp + 3 * b(s, 'carpentry')); tire(s, 4); gain(s, ev, 'carpentry', 3); tick(s, 30, ev, rng);
          ev.push(['good', `You patch the ${F.n.toLowerCase()}. ${was}→${f.hp}.`]); break;
        }
        break;
      }
      case 'breakstone': {
        if (L.hole) return fail('Leave the shelter first.');
        if (L.k !== 'woods' || tileAt(L.x, L.y).type !== 'quarry') return fail('You need a quarry for that.');
        tire(s, 6); gain(s, ev, 'survival', 2); tick(s, 45, ev, rng); if (s.dead || s.combat) break;
        add(c.inv, 'stone'); ev.push(['good', `Clack, clack, crack. +1 stone (${count(c.inv, 'stone')} in your bag, 2 kg each).`]);
        encounter(s, ev, rng, 0.02); break;
      }
      case 'holeup': {
        const T = L.k === 'woods' ? tileAt(L.x, L.y) : null; const h = hourOf(s.t);
        const w = T && s.world[key(L.x, L.y)];
        if (!T || !(SHELTERS.includes(T.type) || (w && w.cabin))) return fail('Nowhere here to hole up.');
        if (L.hole) return fail('You are already holed up.');
        if (h < 18 && h >= 6 && !(w && w.post)) return fail('Too early to hole up. Shelters are for the night (from 18:00), your outposts any time.');
        w.sh = w.sh || { hp: 30, max: 90 }; L.hole = true; tick(s, 5, ev, rng);
        if (w.cabin) { ev.push(['info', `You bolt the door of your cabin behind you. Barricade: ${w.sh.hp}/${w.sh.max}.`]); break; }
        if (w.post) { ev.push(['info', `Back at your outpost. Barricade: ${w.sh.hp}/${w.sh.max}.`]); break; }
        ev.push(['info', `You wedge yourself into ${tname(T)} for the night. Barricade: ${w.sh.hp}/${w.sh.max}. Tonight they come for you here, not for your cabin.`]); break;
      }
      case 'barricadesh': {
        if (!L.hole) return fail('Hole up somewhere first.');
        const w = s.world[key(L.x, L.y)], sh = w.sh; if (sh.hp >= sh.max) return fail('As solid as this place gets.');
        // only what you carry counts here: your stash is back at the cabin
        const pool = w.cabin ? { inv: c.inv, ground: w.post.stash } : null;
        const have = (id) => count(c.inv, id) + (pool ? count(pool.ground, id) : 0);
        if (have('plank') < 2 || have('nails') < 1) return fail(w.cabin ? 'You need 2 planks and 1 nails (bag or cabin stash).' : 'You need 2 planks and 1 nails in your bag.');
        if (pool) sitePay(s, pool, { plank: 2, nails: 1 }); else { remove(c.inv, 'plank', 2); remove(c.inv, 'nails', 1); }
        const was = sh.hp; sh.hp = Math.min(sh.max, sh.hp + (w.cabin ? 40 : 25) + 2 * b(s, 'carpentry'));
        tire(s, 4); gain(s, ev, 'carpentry', 3); tick(s, 30, ev, rng); ev.push(['good', `You brace the doorway. ${was}→${sh.hp}.`]); break;
      }
      // Outposts: a shelter you fix up for good. Stronger barricade, a stash of its own, and you can
      // hole up there any time. Up to 3, so you can range far from the cabin and still sleep safe.
      case 'outpost': {
        if (!L.hole) return fail('Hole up somewhere first.');
        const w = s.world[key(L.x, L.y)]; if (w.post) return fail('This is already your outpost.');
        if (Object.values(s.world).filter(isPost).length >= OUTPOSTS) return fail(`You can keep up to ${OUTPOSTS} outposts.`);
        if (count(c.inv, 'plank') < 4 || count(c.inv, 'nails') < 2) return fail('You need 4 planks and 2 nails in your bag.');
        remove(c.inv, 'plank', 4); remove(c.inv, 'nails', 2); w.post = { stash: [] }; w.sh.max = 150; w.sh.hp = Math.min(150, w.sh.hp + 30);
        tire(s, 6); gain(s, ev, 'carpentry', 4); tick(s, 60, ev, rng);
        ev.push(['good', `You turn ${tname(tileAt(L.x, L.y))} into an outpost: a proper bolt on the door, a stash in the corner. Barricade ${w.sh.hp}/150. You can hole up here any time now.`]); break;
      }
      // Keep watch: stay up for an hour. When they come, you choose: brace, patch, or fight them off through a gap.
      case 'watch': {
        if (L.k !== 'cabin' && !L.hole) return fail('Keep watch from behind your own walls: at a cabin, outpost or shelter.');
        const h = hourOf(s.t); if (!(h >= 18 || h < 6)) return fail('Nothing to watch for in daylight. You can keep watch from 18:00.');
        s.watching = true; const mins = 60 - (s.t % 60) || 60; const wasWatch = s.watch;
        tire(s, 2); tick(s, mins, ev, rng); gain(s, ev, 'survival', 1);
        if (!s.watch && !s.combat && !s.dead && !wasWatch) ev.push(['info', hourOf(s.t) >= 6 && hourOf(s.t) < 20 ? 'First light. They drift back into the trees.' : pick(rng, ['A quiet hour. Only the wind.', 'You hear them out there, but nothing comes close. An hour passes.', 'An owl. Then nothing. An hour passes.'])]);
        break;
      }
      case 'defend': {
        const W = s.watch; if (!W) return fail('Nothing to defend against right now.');
        const atCabin = L.k === 'cabin'; let m = 1;
        if (cmd.how === 'brace') { m = 0.5; tire(s, 6); gain(s, ev, 'survival', 2); ev.push(['info', 'You put your shoulder against it and hold. It shudders, but less.']); }
        else if (cmd.how === 'patch') {
          const cost = patchCost(s);
          if (atCabin ? !canPay(s, cost) : (count(c.inv, 'plank') < 1 || count(c.inv, 'nails') < 1)) return fail('You need 1 plank and 1 nails.');
          if (atCabin) pay(s, cost); else { remove(c.inv, 'plank'); remove(c.inv, 'nails'); }
          m = 0.25; tire(s, 4); gain(s, ev, 'carpentry', 3); ev.push(['good', 'Hammer, nail, plank, while they push from the other side. It holds.']);
        } else if (cmd.how === 'fight') {
          tire(s, 8);
          if (rng() < 0.35 + 0.5 * fade(b(s, 'combat'), 0.93)) { m = 0; gain(s, ev, 'combat', 4); ev.push(['good', 'You jab through the gap until it goes quiet. They back off, for now.']); }
          else { const d = rint(rng, 3, 8); c.hp -= d; ev.push(['bad', `A hand gets through the gap and grabs your arm. You tear free. -${d} health.`]); if (rng() < 0.15) hurt(s, ev, 'cut'); if (c.hp <= 0) { s.watch = null; die(s, ev, 'Pulled through a gap in the barricade', rng); break; } }
        } else return fail('Brace, patch or fight?');
        s.watch = null;
        wave(s, ev, rng, { dmg: W.dmg, m, p: W.p });
        if (cmd.how === 'patch') { if (L.hole) { const sh = s.world[key(L.x, L.y)].sh; sh.hp = Math.min(sh.max, sh.hp + 10); } else { const t = s.def.fence && s.def.fence.hp > 0 ? s.def.fence : s.def[W.p]; t.hp = Math.min(t.max, t.hp + 10); } }
        break;
      }
      case 'visitor': {
        const v = s.visitor; if (!v) return fail('Nobody is there.');
        const name = v.n;
        if (cmd.a === 'away') { s.visitor = null; ev.push(['info', v.helped ? `${name} nods and goes. "I won't forget this."` : `You keep the door shut. After a while, footsteps leave the porch.`]); break; }
        if (cmd.a === 'give') {
          if (!v.ask || v.helped) return fail('They did not ask for anything.');
          if (!haveAsk(s, v.ask)) return fail(`You need ${costText(v.ask).replace('food', 'food (any)')}.`);
          payAsk(s, v.ask); v.helped = true;
          if (v.kind === 'shady') { ev.push(['info', `${name} eats fast and watches your stash while chewing.`]); break; }
          ev.push(['good', `${name} can hardly believe it. "Thank you. Really."`]);
          if (rng() < 0.6) s.gifts = (s.gifts || []).concat([{ day: dayOf(s.t) + 2, from: name, id: pick(rng, ['nails', 'seeds', 'bandage', 'scrap', 'trailmix']), n: 2 + Math.floor(rng() * 2) }]);
          if (beds(s) > (s.crew || []).length) ev.push(['info', `${name} hesitates at the door. You could ask them to stay.`]); else { s.visitor = null; ev.push(['info', `${name} goes on their way.`]); }
          break;
        }
        if (cmd.a === 'trade') {
          if (v.kind !== 'trader') return fail('They have nothing to trade.');
          if (!haveAsk(s, v.get)) return fail(`You need ${costText(v.get).replace('food', 'food (any)')}.`);
          payAsk(s, v.get); for (const [id, n] of Object.entries(v.give)) { if (L.k === 'cabin') toPantry(s, id, n); else add(c.inv, id, n); }
          s.visitor = null; ev.push(['good', `Deal. ${name} tips an imaginary hat and goes. You got ${costText(v.give)}.`]); break;
        }
        if (cmd.a === 'invite') {
          if (v.kind === 'trader') return fail('Traders keep moving.');
          if (beds(s) <= (s.crew || []).length) return fail(beds(s) ? 'Every bed is taken. Build more bunks first.' : 'You have no bed to offer. Build bunk beds first (Cabin → Build).');
          s.visitor = null;
          if (rng() < joinChance(s, v)) { s.crew = (s.crew || []).concat([{ n: name, role: v.role, day: dayOf(s.t), shady: v.kind === 'shady' || undefined }]); ev.push(['good', `${name} moves in at ${homeKey(s) === '0,0' ? "Walt's cabin" : 'your cabin'}. ${ROLES[v.role].n}: ${ROLES[v.role].d}`]); }
          else ev.push(['info', `${name} thinks about it, then shakes their head. "Thanks, but I go alone."`]);
          break;
        }
        return fail('Help, trade, invite or turn away?');
      }
      case 'dismiss': {
        const p = (s.crew || []).find((q) => q.n === cmd.n); if (!p) return fail('Nobody by that name.');
        s.crew = s.crew.filter((q) => q !== p); ev.push(['info', `You tell ${p.n} it is time to go. They pack up without a word.`]); break;
      }
      case 'stakes': {
        if (L.k !== 'cabin') return fail('Sharpen stakes at a cabin.');
        if ((s.stakes || 0) >= 12) return fail('The ring of stakes is full (12).');
        if (!canPay(s, { log: 2 })) return fail('You need 2 logs.');
        pay(s, { log: 2 }); s.stakes = Math.min(12, (s.stakes || 0) + 4); tire(s, 5); gain(s, ev, 'carpentry', 2); tick(s, 45, ev, rng);
        ev.push(['good', `You sharpen four stakes and ram them in around the walls (${s.stakes} now). Each attack hits 20% softer and breaks one.`]); break;
      }
      case 'fixcar': {
        if (L.k !== 'woods' || L.hole || L.car) return fail('Find the car first.');
        if (s.car) return fail('One car is enough. Yours is ' + (s.car.x || s.car.y ? where(s.car.x, s.car.y).toLowerCase() : 'at the cabin') + '.');
        if (!runner(L.x, L.y)) return fail('This one is not going anywhere ever again.');
        if (!has(c.inv, 'carpart') || count(c.inv, 'scrap') < 3) return fail('You need a car battery & plugs and 3 scrap metal in your bag.');
        remove(c.inv, 'carpart'); remove(c.inv, 'scrap', 3); tire(s, 8); tick(s, 60, ev, rng); if (s.dead || s.combat) break;
        s.car = { x: L.x, y: L.y, fuel: 0 };
        ev.push(['good', 'You swap the battery, clean the plugs, kick the tyre for luck. It turns over. It runs! Now it just needs fuel: pour in a gas can.']); break;
      }
      case 'fuel': {
        if (!s.car || L.k !== 'woods' || L.x !== s.car.x || L.y !== s.car.y) return fail('Go to your car first.');
        if (!has(c.inv, 'gascan')) return fail('You need a gas can.');
        if (s.car.fuel >= TANK) return fail('The tank is full.');
        remove(c.inv, 'gascan'); s.car.fuel = Math.min(TANK, s.car.fuel + 20); tick(s, 5, ev, rng);
        ev.push(['good', `Glug glug glug. Fuel ${s.car.fuel}/${TANK}.`]); break;
      }
      case 'carin': {
        if (!s.car || L.k !== 'woods' || L.hole || L.x !== s.car.x || L.y !== s.car.y) return fail('Your car is not here.');
        if (s.car.fuel < 1) return fail('The tank is empty. Pour in a gas can first.');
        L.car = true; ev.push(['move', `You get in and lock the doors. Fuel ${s.car.fuel}/${TANK}. Roads and dirt tracks only.`]); break;
      }
      case 'carout': {
        if (!L.car) return fail('You are not in the car.');
        L.car = false; tick(s, 1, ev, rng); ev.push(['move', 'You get out. The engine ticks as it cools. Something out there heard it.']);
        if (!s.dead && !meetWalt(s, ev) && !arriveEvent(s, ev, rng) && (L.x || L.y)) encounter(s, ev, rng, 0.1); break;
      }
      case 'buildcabin': {
        if (L.k !== 'woods' || L.hole) return fail('Stand on the spot first.');
        const w = s.world[key(L.x, L.y)];
        if (w.cabin) return fail('Your cabin already stands here.');
        if (!w.site) { if (!cabinSpot(s, L.x, L.y)) return fail(`Build on open ground, forest or a searched-out place, at least ${CABIN_MIN} blocks from Walt's cabin.`); if (nCabins(s) >= CABINS) return fail(`You can have up to ${CABINS} cabins of your own.`); }
        const step = CABIN_STEPS[w.site || 0];
        if (!sitePay(s, w, step.cost, true)) return fail(`${step.n} needs ${costText(step.cost)} (in your bag, or left on the ground here).`);
        sitePay(s, w, step.cost); unequipIfGone(c); tire(s, 15); gain(s, ev, 'carpentry', 8); tick(s, 120, ev, rng); if (s.dead) break;
        w.site = (w.site || 0) + 1; ev.push(['good', `${step.n} done (${w.site}/3). ${step.d}`]);
        if (w.site >= CABIN_STEPS.length) {
          delete w.site; w.cabin = true; w.base = newBase(); w.base.stash = (w.ground || []).splice(0); w.body = false;
          ev.push(['good', 'Your own cabin. Small, crooked, and yours: its own door and windows to barricade, its own stash, upgrades and land to claim, and beds for people once you build bunks. At night they come for you wherever you are; the other cabins are left alone.']);
        } else ev.push(['info', `Next: ${CABIN_STEPS[w.site].n}, ${costText(CABIN_STEPS[w.site].cost)}. Tip: drop materials here on earlier trips, they count.`]);
        break;
      }
      case 'poststore': {
        const box = container(s); if (!box || !box.post) return fail('Go into one of your outposts or cabins first.');
        const ids = cmd.id ? [cmd.id] : c.inv.filter((i) => i.id !== c.weapon && i.id !== 'hatchet').map((i) => i.id); let n = 0;
        for (const id of ids) { const k = cmd.id ? 1 : count(c.inv, id); if (remove(c.inv, id, k)) { add(box.list, id, k); n += k; } }
        unequipIfGone(c); if (!n) return fail('Nothing to store.');
        ev.push(['info', `You put ${n} ${n === 1 ? 'thing' : 'things'} in the ${box.label.toLowerCase()}.`]); break;
      }
      case 'leavehole': {
        if (!L.hole) return fail('You are not holed up.');
        L.hole = false; tick(s, 2, ev, rng); ev.push(['move', isNight(s.t) ? 'You slip back out into the dark. Brave. Or stupid.' : 'You pull the barricade aside and step out into the morning.']); break;
      }
      case 'tutreward': {
        const st = s.stats;
        if (s.tutClaimed) return fail('Already claimed.');
        if (!(st.barricaded >= 1 && st.chopped >= 3 && s.up.sawbench && st.sawn >= 1 && dayOf(s.t) >= 2)) return fail('Finish the tutorial first.');
        s.tutClaimed = true;
        for (const [id, n] of [['beans', 4], ['jerky', 3], ['peaches', 2], ['nails', 10], ['bandage', 2], ['plank', 4]]) { const over = toPantry(s, id, n); if (over) add(c.inv, id, over); }
        ev.push(['good', 'Under the porch you find a crate with a note in Walt\'s handwriting: "If you made it a night, you\'ll make it a week. Don\'t touch the whiskey." Inside: 4 beans, 3 jerky, 2 peaches, 10 nails, 2 bandages, 4 planks. All in your stash.']);
        break;
      }
      case 'takebike': {
        if (L.hole) return fail('Leave the shelter first.');
        const w = L.k === 'woods' && s.world[key(L.x, L.y)]; if (!w || !w.bike) return fail('There is no bike here.');
        w.bike = false; s.bikeOut = false; c.bike = true; ev.push(['good', 'You pick up your bike. Still rides.']); break;
      }
      case 'outside': {
        if (L.k !== 'cabin') return fail('You are already outside.');
        { const [hx, hy] = [L.x || 0, L.y || 0]; s.loc = { k: 'woods', x: hx, y: hy }; peek(s, hx, hy); } tick(s, 2, ev, rng);
        ev.push(['move', isNight(s.t) ? 'You open the door into the dark. Every tree has a shape behind it.' : 'You step out onto the porch. The wind chime tinkles. Nothing else moves. Yet.']); break;
      }
      case 'inside': {
        if (L.k !== 'woods' || L.hole || L.car || !isCabinAt(s, L.x, L.y)) return fail('The cabin is not here.');
        swapBase(s, key(L.x, L.y)); s.loc = { k: 'cabin', x: L.x, y: L.y };
        tick(s, 2, ev, rng); ev.push(['move', 'You slip inside and drop the latch.']); break;
      }
      case 'barricade': {
        if (L.k !== 'cabin') return fail('Barricading is an indoor job.');
        const d = s.def[cmd.p]; if (!d || cmd.p === 'fence') return fail('Barricade what?');
        if (d.hp >= d.max) return fail(`The ${d.n.toLowerCase()} is as solid as it gets.`);
        const cost = { plank: 2, nails: 1 }; if (!canPay(s, cost)) return fail(`You need ${costText(cost)}.`);
        s.stats.barricaded = (s.stats.barricaded || 0) + 1;
        pay(s, cost); const add_ = (s.up.workbench ? 40 : 25) + 2 * b(s, 'carpentry'); const was = d.hp; d.hp = Math.min(d.max, d.hp + add_);
        tire(s, 4); gain(s, ev, 'carpentry', 3); tick(s, 30, ev, rng); ev.push(['good', `You nail planks across the ${d.n.toLowerCase()}. ${was}→${d.hp}.`]); break;
      }
      case 'repairfence': {
        const f = s.def.fence; if (!f) return fail('You do not have a fence.'); if (!onBase(s)) return fail('Go home first.');
        if (f.hp >= f.max) return fail('The fence is in good shape.');
        const cost = f.tier === 'stone' ? { stone: 2 } : { plank: 3, nails: 2 }; if (!canPay(s, cost)) return fail(`You need ${costText(cost)}.`);
        pay(s, cost); const was = f.hp; f.hp = Math.min(f.max, f.hp + (f.tier === 'stone' ? 60 : 50) + 3 * b(s, 'carpentry')); tire(s, 5); gain(s, ev, 'carpentry', 3); tick(s, 45, ev, rng); ev.push(['good', `You patch the fence. ${was}→${f.hp}.`]); break;
      }
      case 'build': {
        const U = UPGRADES[cmd.id]; if (L.k !== 'cabin' || !U) return fail('Build what?');
        if (s.up[cmd.id]) return fail('Already built.');
        if (!canPay(s, U.cost)) return fail(`You need ${costText(U.cost)}.`);
        if (U.needs && !s.up[U.needs]) return fail(`Build the ${UPGRADES[U.needs].n.toLowerCase()} first.`);
        if (U.tool && !has(c.inv, U.tool)) return fail(`You need a ${ITEMS[U.tool].n.toLowerCase()} in your bag to dig this.`);
        pay(s, U.cost); s.up[cmd.id] = true; if (cmd.id === 'fence') s.def.fence = { n: 'Fence', hp: 120, max: 150 };
        if (cmd.id === 'wall') s.def.fence = { n: 'Stone wall', hp: 300, max: 300, tier: 'stone' };
        if (cmd.id === 'door2') s.def.door.max = 160;
        if (cmd.id === 'shutters') { s.def.front.max = 130; s.def.back.max = 130; }
        tire(s, 12); gain(s, ev, 'carpentry', 10); tick(s, 120, ev, rng); ev.push(['good', `You build the ${U.n.toLowerCase()}. ${U.d}`]); break;
      }
      case 'craft': {
        const R = RECIPES[cmd.id]; if (L.k !== 'cabin' || !s.up.workbench || !R) return fail('You need a workbench for that.');
        if (!canPay(s, R.cost)) return fail(`You need ${costText(R.cost)}.`);
        pay(s, R.cost); add(c.inv, R.gives, R.n2 || 1); tire(s, 3); gain(s, ev, 'carpentry', 4); tick(s, 30, ev, rng); ev.push(['good', `You make a ${R.n.toLowerCase()}.`]); break;
      }
      case 'cook': {
        const R = STOVE[cmd.id]; if (L.k !== 'cabin' || !R) return fail('Cook what?');
        if (R.needs && !s.up[R.needs]) return fail(`Build the ${UPGRADES[R.needs].n.toLowerCase()} first.`);
        if (!canPay(s, R.cost)) return fail(`You need ${costText(R.cost)}.`);
        pay(s, R.cost); { const k = R.k || 1, over = toPantry(s, R.gives, k); if (over) add(c.inv, R.gives, over); } tire(s, 2); gain(s, ev, 'cooking', 5); tick(s, 30, ev, rng);
        ev.push(['good', `${R.n}: done. It goes in the stash, smelling great.`]); break;
      }
      case 'sleep': {
        if (L.k !== 'cabin' && !L.hole) return fail('You only sleep behind a barricaded door. Go home, or hole up in a shelter.');
        // Two ways to sleep: a fixed 8 hours, or set Walt's alarm clock for 06:00 (dawn)
        const total = cmd.until === 'dawn' ? untilDawn(s.t) : cmd.nap ? 60 : 480; // nap: one hour of rest, any time
        if (cmd.until === 'dawn' && (total === 0 || total > 12 * 60)) return fail('The alarm only makes sense in the evening or at night.');
        ev.push(['info', cmd.nap ? 'You lie down for a quick nap.' : L.hole ? (cmd.until === 'dawn' ? 'You curl up in a corner and tell yourself to wake at first light.' : 'You curl up in a corner and close your eyes.') : cmd.until === 'dawn' ? 'You set Walt\'s wind-up alarm for 06:00 and lie down on the couch.' : 'You lie down on Walt\'s couch and close your eyes.']);
        let left = total, slept = 0, hp0 = c.hp; s.alerted = false; s.watching = false; s.sleeping = true;
        // a warning (out of food, badly hurt) wakes you up
        while (left > 0 && !s.dead && !s.combat && !(s.alerted && slept > 0)) { const step = Math.min(60, left); tick(s, step, ev, rng, 0.5); left -= step; if (!s.dead) { slept += step; c.hp = Math.min(100, c.hp + step / 12); } }
        c.hp = Math.round(c.hp); s.sleeping = false;
        const hrs = Math.round(slept / 6) / 10, gained = Math.max(0, c.hp - Math.round(hp0));
        if (!s.dead) ev.push([s.combat ? 'bad' : 'good', s.combat ? `You wake up after ${hrs} ${hrs === 1 ? 'hour' : 'hours'}, to something in the room.` : left > 0 ? `You wake up after ${hrs} ${hrs === 1 ? 'hour' : 'hours'}. Something is wrong (see above).` : (cmd.until === 'dawn' ? (L.hole ? `First light. You slept ${hrs} hours.` : `The alarm rattles at 06:00. You slept ${hrs} hours.`) : cmd.nap ? 'An hour later you get up, a bit fresher.' : 'You wake up stiff but rested after 8 hours.') + (gained ? ` +${gained} health.` : '')]);
        break;
      }
      case 'use': {
        const fromStash = cmd.from === 'stash' && L.k === 'cabin', src = fromStash ? s.stash : c.inv;
        const it = ITEMS[cmd.id]; if (!it || !has(src, cmd.id)) return fail('You do not have that.');
        if (fromStash && !['food', 'med'].includes(it.k)) return fail('Take it out of the stash first.');
        if (it.k === 'weapon') { c.weapon = c.weapon === cmd.id ? null : cmd.id; ev.push(['info', c.weapon ? `You grip the ${it.n.toLowerCase()}.` : 'You put it away. Fists it is.']); break; }
        if (it.k === 'mat') { ev.push(['info', `${it.n}: ${it.d}`]); break; }
        remove(src, cmd.id); const parts = [];
        if (it.food) { const base = Array.isArray(it.food) ? rint(rng, it.food[0], it.food[1]) : it.food; const f = Math.round(base * (1 + 0.04 * b(s, 'cooking'))); c.food = Math.min(100, c.food + f); parts.push(`+${f} food`); gain(s, ev, 'cooking', it.sick ? 3 : 1); }
        if (it.hp) { c.hp = Math.min(100, c.hp + it.hp); parts.push(`+${it.hp} health`); }
        // treatment: a bandage closes a cut (or straps a sprain), painkillers fight infection and fever, a first aid kit does it all
        { const i = c.inj || {};
          if (cmd.id === 'bandage') { if (i.cut && !i.cut.inf) { delete i.cut; parts.push('cut bandaged'); } else if (i.sprain) { i.sprain = Math.min(i.sprain, 4 * 60); parts.push('ankle strapped'); } }
          if (cmd.id === 'pills') { if (i.cut && i.cut.inf) { delete i.cut; parts.push('infection cleared'); } if (i.fever) { delete i.fever; parts.push('fever down'); } }
          if (cmd.id === 'medkit') { if (i.cut || i.fever || i.sprain) parts.push('all patched up'); delete i.cut; delete i.fever; delete i.sprain; } }
        if (it.en) { c.en = Math.min(100, c.en + it.en); parts.push(`+${it.en} energy`); }
        ev.push(['good', `${it.n}. ${it.d} (${parts.join(', ')})`]);
        if (it.sick && rng() < it.sick * (1 - 0.9 * fade(b(s, 'cooking'), 0.9))) { const d = rint(rng, 4, 10); c.hp -= d; ev.push(['bad', `Your stomach files a formal complaint. -${d} health.`]); if (c.hp <= 0) { die(s, ev, 'Died of something they ate', rng); break; } if (rng() < 0.4) hurt(s, ev, 'fever'); }
        if (s.combat) enemyTurn(s, ev, rng); else tick(s, 5, ev, rng);
        break;
      }
      case 'drop': {
        if (!remove(c.inv, cmd.id)) return fail('You do not have that.');
        unequipIfGone(c);
        if (L.k === 'cabin') { if (toPantry(s, cmd.id, 1)) { add(c.inv, cmd.id); return fail(`The pantry is full (${pantryCap(s)} food). Eat something, or build a food storage on your land.`); } } else { const w = s.world[key(L.x, L.y)]; w.ground = w.ground || []; add(w.ground, cmd.id); }
        ev.push(['info', `You put down the ${ITEMS[cmd.id].n.toLowerCase()}.`]); break;
      }
      // Convenience: bring everything of some kinds home in one tap (no time cost)
      case 'stashall': {
        if (L.k !== 'cabin') return fail('Your stash is in the cabin.');
        const kinds = cmd.kinds || ['mat']; let n = 0;
        let left = 0;
        for (const it of c.inv.slice()) if (kinds.includes(ITEMS[it.id].k) && it.id !== c.weapon && it.id !== 'hatchet') { const k = it.n, over = toPantry(s, it.id, k); remove(c.inv, it.id, k - over); n += k - over; left += over; }
        unequipIfGone(c); if (!n) return fail(left ? `The pantry is full (${pantryCap(s)} food).` : 'Nothing like that in your bag.');
        if (left) ev.push(['bad', `The pantry is full: ${left} food stays in your bag.`]);
        ev.push(['info', `You unload ${n} ${n === 1 ? 'thing' : 'things'} into the stash.`]); break;
      }
      case 'takeall': {
        const box = container(s); if (!box || !box.list.length) return fail('Nothing here to take.');
        let n = 0; for (const it of box.list.slice()) { add(c.inv, it.id, it.n); n += it.n; } box.list.length = 0;
        if (L.k === 'woods' && !box.post) s.world[key(L.x, L.y)].body = false;
        ev.push(['good', `You take everything: ${n} ${n === 1 ? 'item' : 'items'}.`]); break;
      }
      case 'take': {
        const box = container(s); if (!box || !remove(box.list, cmd.id)) return fail('That is not here.');
        add(c.inv, cmd.id); ev.push(['good', `Taken: ${ITEMS[cmd.id].n}.`]);
        if (L.k === 'woods' && !box.post) { const w = s.world[key(L.x, L.y)]; if (!w.ground.length) w.body = false; }
        break;
      }
      case 'attack': {
        if (!s.combat) return fail('Nothing to fight.');
        const E = ENEMIES[s.combat.e]; const W = c.weapon && !(c.weapon === 'hatchet' && hatchetDur(c) <= 0) ? ITEMS[c.weapon] : FISTS;
        if (c.weapon === 'hatchet' && W !== FISTS) wear(c, ev, 1);
        const cb = b(s, 'combat'); let d = Math.round(rint(rng, W.dmg[0], W.dmg[1]) * (1 + 0.06 * cb)); const crit = rng() < 0.1 + 0.4 * fade(cb, 0.96); if (crit) d *= 2;
        // ambush: hitting an enemy that has not seen you does 1.5× damage, then it knows you are there
        const ambush = s.combat.aware === false; if (ambush) { d = Math.round(d * 1.5); s.combat.aware = true; gain(s, ev, 'stealth', 1); }
        tire(s, 1); gain(s, ev, 'combat', 1);
        s.combat.hp -= d; ev.push(['info', `${ambush ? 'Ambush! ' : ''}${crit ? 'A perfect hit! ' : ''}You hit the ${E.n.toLowerCase()} with ${W === FISTS ? 'your fists' : /'s /.test(W.n) ? W.n : 'your ' + W.n.toLowerCase()} for ${d}.`]);
        if (s.combat.hp <= 0) {
          const reward = s.combat.reward, wasWalt = s.combat.walt; c.kills++; if (E.z) s.stats.zkills = (s.stats.zkills || 0) + 1; s.combat = null; gain(s, ev, 'combat', 2 * E.t); ev.push(['good', `The ${E.n.toLowerCase()} goes down and stays down.`]);
          // it was guarding a room: search it now, with bonus loot
          if (wasWalt) { s.waltDone = true; add(c.inv, 'shotgun'); ev.push(['good', 'You close his eyes. In his coat: his shotgun, and one last note: "Tuesday. Tell the kid the whiskey was for emergencies." You take the shotgun. Walt would want you to.']); }
          if (reward && s.world[reward.k]) { const [rx, ry] = reward.k.split(',').map(Number); const room = tileAt(rx, ry).rooms.find((r) => r.i === reward.i); const w = s.world[reward.k]; w.r = w.r || {}; if (room && !w.r[room.i]) { w.r[room.i] = 1; w.u++; gain(s, ev, 'scavenging', 3); lootRoom(s, ev, rng, room, Math.abs(rx) + Math.abs(ry), 2); } }
          if (rng() < 0.5) { const id = wpick(rng, DROPS); add(c.inv, id); ev.push(['good', `It was carrying: ${ITEMS[id].n}.`]); }
          tick(s, 5, ev, rng); break;
        }
        enemyTurn(s, ev, rng); if (!s.dead) tick(s, 2, ev, rng); break;
      }
      case 'sneak': {
        if (!s.combat || s.combat.aware !== false) return fail('Too late for that. It has seen you.');
        const E = ENEMIES[s.combat.e];
        if (rng() < sneakChance(s)) { s.combat = null; gain(s, ev, 'stealth', 3); ev.push(['good', `You hold your breath and slip past the ${E.n.toLowerCase()}. It never knew you were there.`]); tick(s, 10, ev, rng); }
        else { s.combat.aware = true; gain(s, ev, 'stealth', 1); ev.push(['bad', `A twig snaps under your boot. The ${E.n.toLowerCase()} turns.`]); enemyTurn(s, ev, rng); }
        break;
      }
      case 'flee': {
        if (!s.combat) return fail('Running from nothing. Good cardio, though.');
        if (L.k === 'cabin') return fail('Nowhere to run. It is your cabin. Fight.');
        if (rng() < cap(0.55 + 0.35 * fade(b(s, 'survival'), 0.93) + (c.bike ? 0.15 : 0), 0.95)) {
          s.combat = null; gain(s, ev, 'survival', 2); let msg = 'You run until your lungs burn. You get away.';
          if (c.inv.length && rng() < 0.5) { const it = pick(rng, c.inv); remove(c.inv, it.id); unequipIfGone(c); msg += ` Somewhere back there you dropped your ${ITEMS[it.id].n.toLowerCase()}.`; }
          ev.push(['move', msg]); tick(s, 10, ev, rng);
        } else { ev.push(['bad', 'You trip over a root. It is on you.']); if (rng() < 0.25) hurt(s, ev, 'sprain'); enemyTurn(s, ev, rng); }
        break;
      }
      case 'respawn': {
        if (!s.dead || s.dead.final) return fail('There is no coming back from this one.');
        // Survivor and Scavenger pick where to wake up: Walt's cabin, one of your own cabins, or an outpost
        const at = cmd.at && s.world[cmd.at];
        if (cmd.at && !(at && (at.post || at.cabin))) return fail('You can only wake up at Walt\'s cabin, your own cabins or your outposts.');
        s.dead = null; c.hp = 60; c.food = Math.max(c.food, 40); c.en = Math.max(c.en, 60);
        if (at && at.cabin) { const [x, y] = cmd.at.split(',').map(Number); swapBase(s, cmd.at); s.loc = { k: 'cabin', x, y }; ev.push(['info', `You come to on the floor of your cabin, ${where(x, y).toLowerCase()}, hours later. You do not remember getting here. Best not to ask.`]); }
        else if (at) { const [x, y] = cmd.at.split(',').map(Number); s.loc = { k: 'woods', x, y, hole: true }; at.sh = at.sh || { hp: 30, max: 90 }; ev.push(['info', `You come to on the floor of your outpost, ${where(x, y).toLowerCase()}, hours later. You do not remember getting here. Best not to ask.`]); }
        else { swapBase(s, '0,0'); s.loc = { k: 'cabin', x: 0, y: 0 }; ev.push(['info', 'You come to on the cabin floor, hours later. You do not remember getting here. Best not to ask.']); }
        tick(s, 360, ev, rng);
        break;
      }
      default: return fail('You are not sure how to do that.');
    }
    return finish(true);
  }

  function actions(s) {
    const A = []; const a = (label, cmd, kind = '', group = 'main') => A.push({ label, cmd, kind, group });
    if (s.watch && !s.combat) {
      const atCabin = s.loc.k === 'cabin', pc = patchCost(s), ok = atCabin ? canPay(s, pc) : count(s.char.inv, 'plank') >= 1 && count(s.char.inv, 'nails') >= 1;
      a('Brace it · half the damage, tiring', { t: 'defend', how: 'brace' }, 'main');
      a(`Patch it as they push · ${costText(pc)}, a quarter of the damage, +10`, { t: 'defend', how: 'patch' }, ok ? 'main' : 'muted');
      a(`Fight them off through the gap · no damage if it works (${Math.round(100 * (0.35 + 0.5 * fade(b(s, 'combat'), 0.93)))}%)`, { t: 'defend', how: 'fight' }, 'risky');
      return A;
    }
    if (s.visitor && !s.combat && !s.dead) {
      const v = s.visitor, free = beds(s) > (s.crew || []).length;
      if (v.ask && !v.helped) a(`Give ${costText(v.ask).replace('food', 'food (any)')}`, { t: 'visitor', a: 'give' }, haveAsk(s, v.ask) ? 'main' : 'muted');
      if (v.kind === 'trader') a(`Trade: give ${costText(v.get).replace('food', 'food (any)')}, get ${costText(v.give)}`, { t: 'visitor', a: 'trade' }, haveAsk(s, v.get) ? 'main' : 'muted');
      if (v.kind !== 'trader' && !v.out) a(free ? `Ask ${v.n} to join you (${ROLES[v.role].n.toLowerCase()})` : `Ask ${v.n} to join · needs a free bed`, { t: 'visitor', a: 'invite' }, free ? '' : 'muted');
      a(v.helped ? 'Say goodbye' : v.out ? 'Leave them' : 'Keep the door shut', { t: 'visitor', a: 'away' });
      return A;
    }
    if (s.dead) {
      if (!s.dead.final) {
        a("Wake up at Walt's cabin", { t: 'respawn' }, 'main');
        for (const [k, w] of Object.entries(s.world)) if (w.post || w.cabin) { if (k === '0,0') continue; const [x, y] = k.split(',').map(Number); a(`Wake up at your ${w.cabin ? 'cabin' : 'outpost'} · ${where(x, y).replace(' of the cabin', '')}`, { t: 'respawn', at: k }, 'main'); }
      }
      return A;
    }
    if (s.combat) { if (s.combat.aware === false) { a('Sneak past', { t: 'sneak' }, 'main'); a('Ambush', { t: 'attack' }, 'danger'); return A; } a('Attack', { t: 'attack' }, 'danger'); if (s.loc.k !== 'cabin') a('Run for it', { t: 'flee' }); return A; }
    const L = s.loc;
    if (L.k === 'cabin') {
      a('Sleep 8 hours', { t: 'sleep' }, 'main'); { const hh = hourOf(s.t); if (hh >= 18 || hh < 6) a('Keep watch for an hour · choose how to meet each attack', { t: 'watch' }, 'main'); } if (untilDawn(s.t) > 12 * 60) a('Nap 1 hour', { t: 'sleep', nap: true }, 'main'); { const d = untilDawn(s.t); if (d > 0 && d <= 12 * 60) a('Sleep until 06:00', { t: 'sleep', until: 'dawn' }, 'main'); } a('Step outside', { t: 'outside' });
      for (const p of ['door', 'front', 'back']) { const d = s.def[p]; const full = d.hp >= d.max; a(`${d.n} ${d.hp}/${d.max}${full ? '' : ' · 2 planks, 1 nails'}`, { t: 'barricade', p }, full || !canPay(s, { plank: 2, nails: 1 }) ? 'muted' : '', 'def'); }
      if (s.def.fence) { const f = s.def.fence, fc = f.tier === 'stone' ? { stone: 2 } : { plank: 3, nails: 2 }; a(`${f.n} ${f.hp}/${f.max}${f.hp < f.max ? ' · ' + costText(fc) : ''}`, { t: 'repairfence' }, f.hp >= f.max || !canPay(s, fc) ? 'muted' : '', 'def'); }
      for (const [id, U] of Object.entries(UPGRADES)) if (!s.up[id] && (!U.needs || s.up[U.needs])) a(`${U.n} · ${costText(U.cost)}`, { t: 'build', id }, canPay(s, U.cost) ? '' : 'muted', 'build');
      a(`Sharpen stakes · 2 logs → 4 stakes (${s.stakes || 0}/12)`, { t: 'stakes' }, (s.stakes || 0) < 12 && canPay(s, { log: 2 }) ? '' : 'muted', 'craft');
      for (const [id, R] of Object.entries(STOVE)) if ((!R.needs || s.up[R.needs]) && (canPay(s, R.cost) || count(s.stash, R.gives === 'grilled' ? 'fish' : 'potato') + count(s.char.inv, R.gives === 'grilled' ? 'fish' : 'potato'))) a(`${R.n} · ${costText(R.cost)}`, { t: 'cook', id }, canPay(s, R.cost) ? '' : 'muted', 'cook');
      if (hatchetDur(s.char) < 100) a(`Repair Walt's hatchet (${hatchetDur(s.char)}%) · 1 plank, 1 nails`, { t: 'fixhatchet' }, canPay(s, { plank: 1, nails: 1 }) ? '' : 'muted', 'tools');
      if (s.up.sawbench) { const logs = count(s.stash, 'log') + count(s.char.inv, 'log'); a('Saw 1 log → 2 planks · 15 min', { t: 'saw' }, logs ? '' : 'muted', 'saw'); if (logs > 1) a(`Saw all ${logs} logs · ${logs * 15} min`, { t: 'saw', all: true }, '', 'saw'); }
      if (s.up.workbench) for (const [id, R] of Object.entries(RECIPES)) a(`${R.n} · ${costText(R.cost)}`, { t: 'craft', id }, canPay(s, R.cost) ? '' : 'muted', 'craft');
    }
    if (L.k === 'woods' && L.hole) {
      const sh = s.world[key(L.x, L.y)].sh; const d = untilDawn(s.t);
      a('Sleep 8 hours', { t: 'sleep' }, 'main'); { const hh = hourOf(s.t); if (hh >= 18 || hh < 6) a('Keep watch for an hour · choose how to meet each attack', { t: 'watch' }, 'main'); } if (untilDawn(s.t) > 12 * 60) a('Nap 1 hour', { t: 'sleep', nap: true }, 'main'); if (d > 0 && d <= 12 * 60) a('Sleep until 06:00', { t: 'sleep', until: 'dawn' }, 'main');
      a(s.world[key(L.x, L.y)].cabin ? 'Go outside' : 'Leave the shelter', { t: 'leavehole' });
      { const w = s.world[key(L.x, L.y)];
        if (w.post) { if (s.char.inv.some((i) => i.id !== s.char.weapon && i.id !== 'hatchet')) a(`Store everything in the ${w.cabin ? 'cabin' : 'outpost'}`, { t: 'poststore' }, '', 'here'); }
        else if (Object.values(s.world).filter(isPost).length < OUTPOSTS) a('Make this your outpost · 4 planks, 2 nails, 1h', { t: 'outpost' }, count(s.char.inv, 'plank') >= 4 && count(s.char.inv, 'nails') >= 2 ? '' : 'muted', 'here'); }
      { const w = s.world[key(L.x, L.y)], st = w.cabin ? w.post.stash : []; const ok = count(s.char.inv, 'plank') + count(st, 'plank') >= 2 && count(s.char.inv, 'nails') + count(st, 'nails') >= 1;
        a(`Barricade ${sh.hp}/${sh.max}${sh.hp < sh.max ? ` · 2 planks, 1 nails${w.cabin ? ', +40' : ''}` : ''}`, { t: 'barricadesh' }, sh.hp >= sh.max || !ok ? 'muted' : '', 'here'); }
      return A;
    }
    if (L.k === 'woods') {
      { const T = tileAt(L.x, L.y), h = hourOf(s.t); const w0 = s.world[key(L.x, L.y)]; if (w0 && w0.cabin) { /* your cabin: 'Go inside' */ } else if (w0 && w0.post) a('Go into your outpost', { t: 'holeup' }, 'main', 'here'); else if (SHELTERS.includes(T.type) && (h >= 18 || h < 6)) a('Hole up here for the night', { t: 'holeup' }, 'main', 'here'); }
      for (const d of ['n', 'w', 'e', 's']) a({ n: 'North', w: 'West', e: 'East', s: 'South' }[d], { t: 'move', dir: d }, 'dir');
      if (L.car) { a('Get out of the car', { t: 'carout' }, 'main', 'here'); return A; }
      if (s.car && s.car.x === L.x && s.car.y === L.y) { a(`Drive · fuel ${s.car.fuel}/${TANK}`, { t: 'carin' }, s.car.fuel ? 'main' : 'muted', 'here'); if (s.car.fuel < TANK) a('Pour in a gas can (+20 blocks)', { t: 'fuel' }, has(s.char.inv, 'gascan') ? '' : 'muted', 'here'); }
      if (isCabinAt(s, L.x, L.y)) a('Go inside', { t: 'inside' }, 'main');
      else {
        const T = tileAt(L.x, L.y); const w = s.world[key(L.x, L.y)];
        const left = T.rooms.filter((r) => roomLeft(w, r) && (r.ev !== 'noise' || (w.r && w.r[r.i]))).length;
        if (left > 1) a('Search everything · stops if something happens', { t: 'searchall' }, 'main', 'rooms');
        for (const room of T.rooms) {
          const k = +(w.r && w.r[room.i]) || 0, done = k >= room.dp, mins = room.dp > 1 ? 20 : 30;
          const prog = room.dp > 1 ? ` · ${Math.round(100 * k / room.dp)}%` : '';
          const lab = done ? `${room.n} ✓` : !k && room.ev === 'noise' ? `${room.n} · you hear something` : !k && room.ev === 'locked' ? `${room.n} · locked${has(s.char.inv, 'crowbar') ? ' (crowbar)' : ' (+45 min)'}` : `${room.n}${prog} · ${mins} min`;
          a(lab, { t: 'room', i: room.i }, done ? 'muted' : !k && room.ev === 'noise' ? 'risky' : '', 'rooms');
        }
        if (T.type === 'pines') a('Chop a log · 30 min', { t: 'chop' }, '', 'here');
        if (!s.car && runner(L.x, L.y)) a('Fix this car · car battery & plugs, 3 scrap · 1h', { t: 'fixcar' }, has(s.char.inv, 'carpart') && count(s.char.inv, 'scrap') >= 3 ? '' : 'muted', 'here');
        if (w.site || (!w.cabin && cabinSpot(s, L.x, L.y) && nCabins(s) < CABINS)) { const st = CABIN_STEPS[w.site || 0]; a(`Build a cabin · step ${(w.site || 0) + 1}/3: ${st.n} · ${costText(st.cost)} · 2h`, { t: 'buildcabin' }, sitePay(s, w, st.cost, true) ? '' : 'muted', 'here'); }
        if (BUILT.includes(T.type) && w.u >= T.s && !w.salv && !(s.claims && s.claims[key(L.x, L.y)])) a('Salvage for nails · 1h', { t: 'salvage' }, '', 'here');
        if (T.type === 'quarry') a('Break stone · 45 min', { t: 'breakstone' }, '', 'here');
        const cl = s.claims && s.claims[key(L.x, L.y)];
        if (!cl && claimable(s, L.x, L.y)) a('Claim this land', { t: 'claim' }, 'main', 'land');
        if (cl) {
          if (cl.use === 'wild') a('Demolish and clear · 2h', { t: 'demolish' }, '', 'land');
          if (cl.use === 'cleared') for (const [id, U] of Object.entries(LAND)) a(`Make ${/^[aeiou]/i.test(U.n) ? 'an' : 'a'} ${U.n.toLowerCase()} · ${costText(U.cost)}`, { t: 'reform', to: id }, canPay(s, U.cost) ? '' : 'muted', 'land');
          const F = cl.fence;
          if (!F) a(`Build a wooden fence · ${costText(FENCES.wood.cost)}`, { t: 'fencebuild' }, canPay(s, FENCES.wood.cost) ? '' : 'muted', 'land');
          else {
            if (F.hp < F.max) a(`Repair fence ${F.hp}/${F.max} · ${costText(FENCES[F.tier].fix)}`, { t: 'fencefix' }, canPay(s, FENCES[F.tier].fix) ? '' : 'muted', 'land');
            if (F.tier === 'wood') a(`Upgrade to stone wall · ${costText(FENCES.stone.cost)}`, { t: 'fencebuild' }, canPay(s, FENCES.stone.cost) ? '' : 'muted', 'land');
          }
        }
        if (T.type === 'lake') a('Fish · 1h', { t: 'fish' }, '', 'here');
        if (w.bike) a('Pick up your bike', { t: 'takebike' }, 'main', 'here');
      }
    }
    return A;
  }

  function describe(s) {
    const L = s.loc;
    if (s.dead) return s.dead.final
      ? { title: 'Game over', sub: `${MODES[s.mode].n} run`, lines: [`${s.dead.cause}. You lasted until day ${s.dead.days}.`, `Final score: ${s.dead.score}. Your survivor goes on the Fallen list.`] }
      : { title: 'Out cold', sub: `${MODES[s.mode].n} mode`, lines: [`${s.dead.cause}.`, s.mode === 'survivor' ? 'Your bag stays where you fell. Everything in the cabin stash is safe.' : 'In Scavenger mode you keep everything. The cabin will have had a rough few hours without you.'] };
    if (s.combat) { const E = ENEMIES[s.combat.e]; return { title: E.n, sub: L.k === 'cabin' ? 'Inside your cabin' : 'Fight or run', lines: [E.d, `It has ${Math.max(0, s.combat.hp)} of ${s.combat.max || E.hp} health left.`], danger: true }; }
    const night = isNight(s.t); const ud = untilDark(s.t);
    const timeLine = night ? 'It is dark. They are out there.' : ud <= 120 ? `Dark in ${ud >= 60 ? Math.floor(ud / 60) + 'h ' : ''}${ud % 60 ? (ud % 60) + 'm' : ''}`.trim() + '.' : `Daylight. Dark falls at 20:00.`;
    if (L.k === 'cabin') {
      const weak = Object.values(s.def).filter((d) => d.hp < 30).map((d) => d.n.toLowerCase());
      return { title: baseName(s), sub: homeKey(s) === '0,0' ? 'Home · your only defence' : 'Your own cabin', lines: [homeKey(s) === '0,0' ? 'One room, a wood stove, a couch that smells like Walt, and three ways in: the door and two windows.' : 'Planks you sawed yourself, nails you dug out of other people\'s garages. Three ways in: the door and two windows.', weak.length ? `Weak spots: ${weak.join(', ')}.` : 'The barricades look solid. For now.', timeLine].concat(s.char.en < 25 ? ['You can barely keep your eyes open. Everything you do, you do worse.'] : []) };
    }
    const T = tileAt(L.x, L.y); const w = s.world[key(L.x, L.y)] || {};
    if (L.hole) return { title: w.cabin ? 'Your cabin' : T.n, sub: `${w.cabin ? 'Inside' : 'Holed up'} · ${where(L.x, L.y)}`, lines: [`Your barricade: ${w.sh.hp}/${w.sh.max}. If it breaks, something comes in.`, 'They come for you here tonight. Your cabin and land are left alone.', timeLine] };
    const lines = [T.d];
    if (SHELTERS.includes(T.type)) lines.push('You could hole up here for the night (from 18:00).');
    if (L.x || L.y) lines.push(`Discovered by you on day ${w.day}.`);
    if (T.type === 'pines') lines.push('Plenty of trees. You can chop logs here as often as you like.');
    if (T.type === 'lake') lines.push('The fish never run out. Your patience might.');
    if (w.body) lines.push('Your dropped bag is here.');
    lines.push(timeLine);
    return { title: T.n, sub: where(L.x, L.y), lines };
  }

  return { loadF, defence, patchCost, homeKey, homeXY, isCabinAt, baseOf, baseName, allBases, ROLES, EVENTS, beds, crewOf, TANK, INJURIES, injList, isWinter, waltSpot, WALT, runner, OUTPOSTS, CABINS, CABIN_STEPS, cabinSpot, newGame, resolve, actions, describe, container, tileAt, where, weight, isNight, dayOf, clock, untilDark, VERSION: '1.4.2', WEATHER, weatherOf, wx, migrate, pantryCap, pantryUsed, onBase, score, untilDawn, blockMins, stepMins, sneakChance, ROOMS, LAND, FENCES, hatchetDur, UPGRADES, BUILT, pathTo, SHELTERS, isBlood, threat, key, srng, ITEMS, MODES, CAP, SKILLS, lvl, xpFor, eff, tiredPenalty };
})();
