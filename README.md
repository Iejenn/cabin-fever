# Cabin Fever

![Tests](https://github.com/Iejenn/cabin-fever/actions/workflows/tests.yml/badge.svg)

**Play online: https://iejenn.github.io/cabin-fever/**

A text-based survival game in a browser. You wake up in your uncle Walt's cabin, deep in the woods. Walt isn't coming back. Every night the dead come out of the trees, and every night there are more of them.

Scavenge the woods by day, barricade the door and windows before dark, claim the land around the cabin, and see how long you last. There is no way out: the game ends when you die.

**Play:** online at the link above, or open `index.html` in any browser. No install, no server. Your run saves in the browser; use *Back up or move your save* (You tab) to copy it.

## How it plays

- **Day and night.** Days are for going out. From 21:00 to 05:00 zombies hit your cabin every hour, harder every night. Every 7th night is a Blood Moon. Each day has weather: clear, rain (fewer encounters, slower going, better fishing) or fog (easier sneaking).
- **Your cabin.** Barricade the door and two windows with planks and nails. Build a sawbench, workbench, fence or stone wall, lookout, reinforced door and shutters.
- **The woods.** A world that grows as you explore it: forests, meadows, lakes and hills, connected by roads (twice as fast). Every place has its own rooms to search, each with its own loot, and some with a surprise: a noise (an enemy guarding bonus loot), a locked door, a trap or a hidden stash. Forests (logs), lakes (fish) and quarries (stone) never run out.
- **Pantry.** The cabin holds 40 food; a food storage on your land adds 150 (fence it, or it gets raided).
- **Your land.** Claim searched-out squares next to your base, demolish what's there for materials, turn it into a farm or orchard, and fence it in. Inside a standing fence you're safe, even at night.
- **Sneaking.** Enemies that haven't seen you can be snuck past or ambushed.
- **Survival.** Food, energy and health, with warnings before anything gets dangerous. Shelters (motels, barns, caves…) let you spend a night away from home.
- **Skills that grow by doing.** Combat, sneaking, scavenging, carpentry, survival and cooking, with no level cap. Tiredness weakens all of them until you sleep.
- **Up to 3 characters,** each with its own mode, woods and cabin.
- **Three modes.** Scavenger (keep everything when you die), Survivor (your bag stays where you fell, and you lose 10% of your skill XP), Hardcore (one life).

## Project layout

```
src/engine.js         all game rules, no DOM (see below)
src/shell.html        the page: layout, styles, rendering, input
build.mjs             inlines the engine into the page -> index.html
tests/engine.test.mjs random play, determinism and balance checks
index.html            the built, playable game (single file)
```

Build and test (Node 18+, no dependencies):

```
node build.mjs
node tests/engine.test.mjs
```

Edit `src/`, then rebuild and commit `index.html` too. Don't edit `index.html` by hand. GitHub Actions runs the tests on every push and pull request and checks that `index.html` matches `src/`.

## How the engine works

The engine is one pure function: `resolve(state, command) -> { s, ev, ok }`. It takes the current game state and a command (`{ t: 'move', dir: 'n' }`, `{ t: 'barricade', p: 'door' }`…) and returns the new state plus the messages to show. The page only sends commands and draws the result.

Two design choices keep the door open for multiplayer and fair highscores:

- **One shared world.** Every square is generated from a fixed world seed (`season-1`) and its coordinates, so every player explores the same woods. Only what you change (searched, claimed, fenced) is stored. That makes "first discovered by" tags possible later.
- **Deterministic runs.** Every random roll comes from the run's seed plus an action counter. A server can replay a player's list of commands and recompute their score, so a highscore can't be faked by editing the browser.

## Roadmap

- Online highscores per mode, verified by replaying runs on the server (the engine is already deterministic for this)
- "Discovered by" tags on places, shared between players
- Seasons: a new world seed and a fresh leaderboard every month
- More things to turn your land into

## License

MIT, see [LICENSE](LICENSE).
