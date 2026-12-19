# MediaMinded Quest

The guild's quest board at https://mediaminded.quest. Players pick a class, claim quests, work the objectives against a timer, turn quests in, and earn XP, gold and titles once the Guildmaster approves. There's a leaderboard, achievements and a Guild Hall admin panel.

## How it fits together

| Piece | Where | What it does |
| --- | --- | --- |
| `docs/` | GitHub Pages, custom domain `mediaminded.quest` | The site: the board (`index.html`), the Expedition (`expedition/`) and the Raid (`raid/`). The last two share `expedition/skills.js` and `expedition/shared.js` |
| `api/index.mjs` | Neon Function `api` in project `mediaminded-quest` (`fragrant-silence-76086829`, branch `br-delicate-truth-be1xby56`) | Thin HTTP layer; passes each request to Postgres |
| `raid/` | Neon Function `raid`, same project and branch | Live raid server (WebSockets). `core.mjs` is the fight, `index.mjs` the connections, `sim.mjs` the balance simulator |
| `db/raid.sql` | Neon Postgres, schema `quest` | What the raid server may do in the database: sign-in check, server lease and message relay, loot |
| `db/schema.sql`, `db/logic.sql` | Neon Postgres, schema `quest` | Tables, and `quest.api()` which holds all game rules (sign-in, quests, approvals, XP) |

API URL: `https://br-delicate-truth-be1xby56-api.compute.c-9.us-east-2.aws.neon.tech` (also registered as `api.mediaminded.quest` once its CNAME exists).

## Sign-in

Name + PIN. PINs are bcrypt-hashed in the database; 5 wrong tries lock a name for 15 minutes. Sessions last 30 days. The Guildmaster adds players and sets or resets PINs in the Guild Hall.

## Rules

- Quests are claimed by one hero. The quest's "who can claim" list (`quest_party`) limits who may claim it; empty means anyone. The Guildmaster can't claim.
- A claim lasts the quest's `claim_hours` (default 6). If it isn't turned in by then, the claim expires: objectives reset, the quest goes back up for grabs, and an `expired` event pops an alert for everyone who can claim it. Expiry runs at the start of every signed-in API call (`quest.expire_claims()`), so no scheduler is needed.
- Heroes can drop a claim. The Guildmaster can reset a claim's timer or free the quest (Guild Hall → Claims).
- Turn-ins wait for the Guildmaster and pause the timer. Approving pays the quest's XP, gold and title to the claimer; sending it back gives the claimer a fresh window.
- PINs: only the Guildmaster sets PINs (Guild Hall → Players → Set PIN); `POST /me/pin` is refused.
- Rewards: `quest.rewards` holds the level rewards (Free Lunch up to $20 at level 10, Team Dinner up to $100 at 20, Team Activity up to $200 at 30). Each hero can claim each one once after reaching its level (checked server-side with `quest.level()`). Outside guild 1, players only get the first one until they reach its level; the rest show as "???" and the server doesn't send them (`quest.sees_reward()`); the Guildmaster marks claims delivered in Guild Hall → Rewards. To change or add a reward, edit the insert at the end of `db/schema.sql` and run it.
- Skill trees: `quest.abilities` holds 3 abilities per tier for each class (tiers at levels 1, 5 and 10; the tier number is the level it unlocks at, and a tier shows as locked "???" cards until the hero reaches the tier before it). On the Hero page a hero picks one per tier, permanently, in order. Picks are stored per class in `quest.player_abilities`, so changing class starts a fresh tree and switching back restores it. Abilities are cosmetic. To add a tier (say level 15), add 3 rows per class to the insert at the end of `db/schema.sql` and run it; the page picks it up automatically.
- Raid: open 7:30 to 8 am and 9 to 9:30 pm Eastern, every day (`quest.raid_window()`). Heroes can only join and start fights inside those 30 minutes; a fight under way may finish. 2 to 5 heroes. Each hero gets two attempts a day and is done for the day after a win (`quest.raid_today()`, day = US Eastern; an attempt is spent when the fight starts, `quest.raid_start()`). The boss is 10% weaker after each wipe in that raid, down to half health. A win gives everyone one opened piece of gear (`quest.raid_win()`); odds slide with the share of mechanics done cleanly. Practice with bots is for the Guildmaster only (the raid server checks the role), is open any time, gives nothing and costs no attempt. Tune the fight in `TUNE` in `raid/core.mjs` and check with `node raid/sim.mjs`.
- Guilds and roles: every player is in one guild (`quest.guilds`; guild 1 is MediaMinded). `player` is a hero, `gm` runs one guild, `admin` runs every guild. Heroes and `gm`s only see their own guild's players, quests, events and bounties.
- What a guild gets: `quest.guilds.features` switches quests, bounties, expedition, raid, shop and rewards on or off (all on for a new guild). The page hides what's off and the server refuses it (`quest.has()`). Nothing earned is lost when a part is switched off. Admins set this in Guild Hall → a guild → Guild settings.
- What one hero gets: an admin can switch parts off for a single hero (Guild Hall → a guild → Players → Who gets what, `PUT /admin/access`). `players.off_parts` lists what's off, and `players.board` is the Bounty Board. `quest.can()` checks the guild and the hero together; it never gives a hero something their guild doesn't have.
- A Guildmaster also hunts: they have their own posters and daily bonus, unless an admin unchecks them in the board's settings. Only an admin can approve or send back what a `gm` turns in.
- What a Guildmaster (`gm`) can't do: change XP, gold, elite, title or item rewards, or the board's posters, goal and bonus; give bonus XP; mark rewards delivered; change roles; switch parts on or off. The server ignores or refuses these, not just the page. Their new quests pay the guild's rate (`quest_xp`, `quest_gold`, set by an admin), and editing a quest never changes its pay. Quest management is under `/master/quests`, limited to their own guild; the old `/admin/quests` paths still work.
- Bounty Board: the daily hunt for sets. Every hero gets their own posters (20), each good for one turn-in (200 XP and 100 gold); once enough of a day's turn-ins are paid (10) they win a bonus (2,000 XP and 500 gold, once a day, `quest.board_bonuses`). Each row in `quest.bounties` is one board's settings, edited in Guild Hall. A guild has one main board (`main`) and can have more for some of its heroes; `players.board_id` picks one (null = main) and `quest.board_of()` says which one a hero is on. Only an admin can add or remove a board or move a hero to another one, since they can pay differently. A removed board that was used stays with `active = false`. The pay, posters, goal and bonus are for admins only. On a main board `active` isn't used; `features` decides if the guild has the Bounty Board. `quest.players.board` says whether a hero gets the board; without it they don't see the tab and can't turn anything in, but what they already turned in can still be paid. The board changes at 7:30 am US Eastern: `quest.board_day()` is the date of that morning, and every turn-in stores its `board_day` and `slot` (poster), so nothing has to run at 7:30. A turn-in counts for the day it was turned in, even if it's approved later. The monsters, colours and names come from the day and the guild (`targetsOf` in `docs/index.html`), not from the database. The pay is fixed when it's turned in. Names of customers stay in `quest.bounty_turnins` and never go in events. The board is three stacked renders in `docs/bounty` (source in `art/bounty`).
- Expedition atlas: the start screen is a 3D render of the world (`docs/expedition/art/atlas`, source in `art/atlas`). Acts are `MAPS` and their places on the picture are `ATLAS` in `docs/expedition/index.html`; Act I is map 1 and Act II is map 2 on the server. To open a new act, add it to `MAPS`, take its cloud bank out of `scene.js` and render again.
- News: blog posts are static pages in `docs/news/<name>/`. `NEWS` in `docs/index.html` is the strip on the Quest Log that links to the latest one.
- Shop: a casino for gear. A free spin every 8 hours for every level (harsh odds); spins for 100 gold unlock for good at level 10. A spin gives a loot box, and opening it rolls the gear on the server. The slot machine, loot chests and Forge are 3D renders; their source is in `art/slot` and the finished pictures are in `docs/shop`.
- Spin show (`SHOW` in `docs/index.html`): two full-screen canvases that exist only during a spin. Any click, tap, Escape, Enter or Space skips to the chest. Slow or restarted graphics switch it to a lighter version, and reduced motion skips it.
- Forge (in the Shop): three opened, unworn pieces of one rarity become a loot box of the next rarity, up to legendary (`POST /gear/forge`). The new piece's slot is drawn from the three that were melted. Any level can use it, it's free, and it always works.
- Alerts: the page polls every 20s (every 60s in a background tab) and shows a pop-up for new chronicle events; with the header's Alerts button allowed, it also sends desktop notifications.
- A quest can require an earlier quest; it stays locked until that one is complete.
- Levels: reaching level L takes `500(L-1) + 125(L-1)(L-2)` total XP (level 2 at 500, 3 at 1,250, 4 at 2,250, 5 at 3,500, ...).

## Changing things

- Site: edit `docs/index.html`, push to `main`.
- Game rules: edit `db/logic.sql` and run it against the database (it is all `create or replace`).
- API layer: rarely needed; redeploy the `api` function with `neon functions deploy api --src api/index.mjs --no-bundle`.
- Raid server: `node raid/build-kinds.mjs` after changing abilities in `docs/expedition/skills.js`, then `node raid/deploy.mjs <out dir> <folder with esbuild, @neon/functions and pg installed>` with `DATABASE_URL` set. That stores the server's code in `quest.raid_code` and writes `fn.b64`, a small loader to deploy as function `raid` (nodejs24). The loader only runs code whose SHA-256 matches.
- Local raid test: serve `docs/` on localhost and open `raid/?dev=Name:class:level`; it talks to `ws://localhost:5199` and never sends a real sign-in.
- Patch notes: every change that ships gets a line in `docs/updates/updates.json` (newest first; `new`, `changed`, `fixed` lists), shown at mediaminded.quest/updates/. Little bug fixes go in the `fixed` list of the last big patch, never in a patch of their own. Start a new version number only for real additions or changes. The Quest Log strip shows the newest patch.
- Big updates: set `"big": true`, write a story page at `docs/news/<name>/index.html` with a 1200x630 `card.jpg`, and set `post` and `image` on the patch. The newest big update becomes the banner at the top of the patch notes.
