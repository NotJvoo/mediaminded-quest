-- MediaMinded Quest schema (Neon project mediaminded-quest)
create schema if not exists quest;

create table if not exists quest.players (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  name_key      text not null unique,
  pin_hash      text not null,
  role          text not null default 'player' check (role in ('player','admin')),
  class         text,
  title         text,
  active        boolean not null default true,
  failed_logins int not null default 0,
  locked_until  timestamptz,
  last_seen     timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists quest.sessions (
  token_hash text primary key,
  player_id  uuid not null references quest.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_player on quest.sessions(player_id);

create table if not exists quest.quests (
  id           serial primary key,
  title        text not null,
  giver        text not null default 'The Guildmaster',
  flavor       text not null default '',
  objectives   jsonb not null default '[]',
  notes        text not null default '',
  code         text not null default '',
  link_url     text not null default '',
  link_label   text not null default '',
  level        int  not null default 60,
  xp           int  not null default 1000 check (xp >= 0),
  gold         int  not null default 0 check (gold >= 0),
  reward_title text not null default '',
  reward_item  text not null default '',
  elite        boolean not null default false,
  prereq_id    int references quest.quests(id) on delete set null,
  sort         int not null default 0,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists quest.quest_party (
  quest_id  int  not null references quest.quests(id) on delete cascade,
  player_id uuid not null references quest.players(id) on delete cascade,
  primary key (quest_id, player_id)
);

-- One shared state per quest: the whole party works the same objectives.
create table if not exists quest.quest_state (
  quest_id     int primary key references quest.quests(id) on delete cascade,
  checked      jsonb not null default '[]',
  status       text not null default 'active' check (status in ('active','submitted','complete','rejected')),
  note         text not null default '',
  submitted_by uuid references quest.players(id) on delete set null,
  submitted_at timestamptz,
  reviewed_at  timestamptz,
  feedback     text not null default '',
  updated_at   timestamptz not null default now()
);

create table if not exists quest.xp_log (
  id         bigserial primary key,
  player_id  uuid not null references quest.players(id) on delete cascade,
  amount     int not null,
  gold       int not null default 0,
  reason     text not null default '',
  quest_id   int references quest.quests(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists xp_log_player on quest.xp_log(player_id, created_at);

create table if not exists quest.events (
  id         bigserial primary key,
  kind       text not null,
  player_id  uuid references quest.players(id) on delete cascade,
  quest_id   int references quest.quests(id) on delete set null,
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists events_time on quest.events(created_at desc);

-- Claims (added 2026-12-09): one hero claims a quest and has claim_hours to turn it in.
-- Who may claim = quest_party (empty means anyone). XP goes to the claimer.
alter table quest.quests      add column if not exists claim_hours int not null default 6 check (claim_hours between 1 and 168);
alter table quest.quest_state add column if not exists claimed_by uuid references quest.players(id) on delete set null;
alter table quest.quest_state add column if not exists claimed_at timestamptz;
alter table quest.quest_state add column if not exists claim_expires_at timestamptz;

-- Level rewards (added 2026-12-09): each hero can claim each reward once after reaching its level.
create table if not exists quest.rewards (
  key    text primary key,
  level  int  not null check (level between 1 and 60),
  title  text not null,
  detail text not null default '',
  icon   text not null default '!',
  active boolean not null default true
);
insert into quest.rewards(key, level, title, detail, icon) values
  ('lunch',    10, 'Free Lunch',         'Lunch on the guild, up to $20.',            '$20'),
  ('dinner',   20, 'Free Team Dinner',   'Dinner for the team, up to $100.',          '$100'),
  ('activity', 30, 'Free Team Activity', 'A team activity of your choice, up to $200.', '$200')
on conflict (key) do update set level = excluded.level, title = excluded.title, detail = excluded.detail, icon = excluded.icon;

create table if not exists quest.reward_claims (
  player_id    uuid not null references quest.players(id) on delete cascade,
  reward_key   text not null references quest.rewards(key) on delete cascade,
  claimed_at   timestamptz not null default now(),
  delivered_at timestamptz,
  primary key (player_id, reward_key)
);

-- Skill trees (added 2026-12-09): each class picks 1 of 3 abilities per tier; tier = level it unlocks at.
create table if not exists quest.abilities (
  key    text primary key,
  class  text not null,
  tier   int  not null check (tier between 1 and 60),
  name   text not null,
  detail text not null default '',
  icon   text not null default 'star',
  sort   int  not null default 0
);
create table if not exists quest.player_abilities (
  player_id   uuid not null references quest.players(id) on delete cascade,
  class       text not null,
  tier        int  not null,
  ability_key text not null references quest.abilities(key) on delete cascade,
  chosen_at   timestamptz not null default now(),
  primary key (player_id, class, tier)
);
insert into quest.abilities(key, class, tier, name, detail, icon, sort) values
  ('warrior.shield_wall', 'warrior', 1, 'Shield Wall', 'Brace for impact. Not even the angriest customer can move you.', 'shield', 0),
  ('warrior.charge', 'warrior', 1, 'Charge', 'Rush the problem before it has a chance to escalate.', 'bolt', 1),
  ('warrior.battle_shout', 'warrior', 1, 'Battle Shout', 'Rally the guild. Everyone nearby fights a little harder.', 'star', 2),
  ('warrior.execute', 'warrior', 5, 'Execute', 'Finish off a wounded bug with one decisive blow.', 'sword', 0),
  ('warrior.last_stand', 'warrior', 5, 'Last Stand', 'When everything breaks at once, you are the one still standing.', 'heart', 1),
  ('warrior.whirlwind', 'warrior', 5, 'Whirlwind', 'Spin through a whole backlog in a single swing.', 'wave', 2),
  ('paladin.divine_shield', 'paladin', 1, 'Divine Shield', 'Untouchable for a moment, no matter what is on fire.', 'shield', 0),
  ('paladin.hammer_of_justice', 'paladin', 1, 'Hammer of Justice', 'Stun a runaway process right in its tracks.', 'fist', 1),
  ('paladin.lay_on_hands', 'paladin', 1, 'Lay on Hands', 'Fully restore one broken customer relationship.', 'heart', 2),
  ('paladin.consecration', 'paladin', 5, 'Consecration', 'Hallow the ground you work. Nothing buggy survives on it.', 'flame', 0),
  ('paladin.blessing_of_protection', 'paladin', 5, 'Blessing of Protection', 'Shield a teammate from the chaos while they focus.', 'shield', 1),
  ('paladin.avenging_wrath', 'paladin', 5, 'Avenging Wrath', 'Wings out. Everything you touch gets fixed faster.', 'star', 2),
  ('mage.fireball', 'mage', 1, 'Fireball', 'The classic. Hurl it at the problem and watch it burn.', 'flame', 0),
  ('mage.frost_nova', 'mage', 1, 'Frost Nova', 'Freeze everything in place before it gets any worse.', 'frost', 1),
  ('mage.arcane_intellect', 'mage', 1, 'Arcane Intellect', 'Know the system better than the people who built it.', 'eye', 2),
  ('mage.blink', 'mage', 5, 'Blink', 'Teleport straight to the root cause.', 'bolt', 0),
  ('mage.pyroblast', 'mage', 5, 'Pyroblast', 'A slow cast and a massive hit. Worth the wait.', 'flame', 1),
  ('mage.polymorph', 'mage', 5, 'Polymorph', 'Turn a terrifying problem into a harmless sheep.', 'star', 2),
  ('rogue.stealth', 'rogue', 1, 'Stealth', 'Move through the logs completely unseen.', 'eye', 0),
  ('rogue.backstab', 'rogue', 1, 'Backstab', 'Strike the bug from behind, where it is not looking.', 'dagger', 1),
  ('rogue.pick_lock', 'rogue', 1, 'Pick Lock', 'No locked system stays locked for long.', 'key', 2),
  ('rogue.vanish', 'rogue', 5, 'Vanish', 'Gone in a puff of smoke, back with the answer.', 'wave', 0),
  ('rogue.cheap_shot', 'rogue', 5, 'Cheap Shot', 'Stun the issue before it even knows you are there.', 'fist', 1),
  ('rogue.blade_flurry', 'rogue', 5, 'Blade Flurry', 'Hit two problems with every strike.', 'dagger', 2),
  ('ranger.hunters_mark', 'ranger', 1, 'Hunter’s Mark', 'Mark the target. Nothing escapes your sight.', 'eye', 0),
  ('ranger.track_prey', 'ranger', 1, 'Track Prey', 'Follow the trail from symptom all the way to source.', 'leaf', 1),
  ('ranger.animal_companion', 'ranger', 1, 'Animal Companion', 'A loyal companion that fetches the evidence.', 'heart', 2),
  ('ranger.multi_shot', 'ranger', 5, 'Multi-Shot', 'Fire at every suspect at once.', 'arrow', 0),
  ('ranger.aimed_shot', 'ranger', 5, 'Aimed Shot', 'One careful, devastating shot at the root cause.', 'arrow', 1),
  ('ranger.camouflage', 'ranger', 5, 'Camouflage', 'Blend into the wild and wait for the bug to reveal itself.', 'leaf', 2),
  ('priest.flash_heal', 'priest', 1, 'Flash Heal', 'A quick fix for a hurting teammate.', 'heart', 0),
  ('priest.power_word_shield', 'priest', 1, 'Power Word: Shield', 'A bubble that soaks up the worst of it.', 'shield', 1),
  ('priest.holy_fire', 'priest', 1, 'Holy Fire', 'Burn the corruption away at its source.', 'flame', 2),
  ('priest.prayer_of_mending', 'priest', 5, 'Prayer of Mending', 'A heal that jumps from teammate to teammate.', 'heart', 0),
  ('priest.guardian_spirit', 'priest', 5, 'Guardian Spirit', 'Keeps a doomed project alive just long enough to save it.', 'star', 1),
  ('priest.mind_vision', 'priest', 5, 'Mind Vision', 'See the problem through the customer’s eyes.', 'eye', 2),
  ('druid.rejuvenation', 'druid', 1, 'Rejuvenation', 'Steady healing that keeps on growing.', 'leaf', 0),
  ('druid.bear_form', 'druid', 1, 'Bear Form', 'Shift into a bear and tank the hard stuff.', 'fist', 1),
  ('druid.entangling_roots', 'druid', 1, 'Entangling Roots', 'Root the problem in place so it cannot spread.', 'leaf', 2),
  ('druid.starfall', 'druid', 5, 'Starfall', 'Rain stars down on every issue in the area.', 'star', 0),
  ('druid.tranquility', 'druid', 5, 'Tranquility', 'A channel of calm that heals the whole team.', 'heart', 1),
  ('druid.cat_form', 'druid', 5, 'Cat Form', 'Swift and sharp. Pounce on the bug.', 'dagger', 2),
  ('shaman.chain_lightning', 'shaman', 1, 'Chain Lightning', 'Arc from one problem to the next, and the next.', 'bolt', 0),
  ('shaman.healing_stream_totem', 'shaman', 1, 'Healing Stream Totem', 'Plant a totem that keeps the team topped up.', 'heart', 1),
  ('shaman.ghost_wolf', 'shaman', 1, 'Ghost Wolf', 'Run between fires at double speed.', 'wave', 2),
  ('shaman.bloodlust', 'shaman', 5, 'Bloodlust', 'The whole guild works faster for a while.', 'flame', 0),
  ('shaman.earth_shield', 'shaman', 5, 'Earth Shield', 'Armor of stone that heals you when you are hit.', 'shield', 1),
  ('shaman.thunderstorm', 'shaman', 5, 'Thunderstorm', 'Knock every problem back with one thunderclap.', 'bolt', 2),
  ('warlock.shadow_bolt', 'warlock', 1, 'Shadow Bolt', 'A bolt of pure shadow, straight at the problem.', 'bolt', 0),
  ('warlock.summon_imp', 'warlock', 1, 'Summon Imp', 'A small, chaotic helper that does the grunt work.', 'skull', 1),
  ('warlock.life_tap', 'warlock', 1, 'Life Tap', 'Trade a little health for a lot of mana. Worth it.', 'heart', 2),
  ('warlock.fear', 'warlock', 5, 'Fear', 'Bugs flee in terror at your approach.', 'skull', 0),
  ('warlock.soulstone', 'warlock', 5, 'Soulstone', 'If the project dies, it comes right back.', 'star', 1),
  ('warlock.rain_of_fire', 'warlock', 5, 'Rain of Fire', 'Burn down an entire backlog at once.', 'flame', 2),
  ('monk.roll', 'monk', 1, 'Roll', 'Tumble past any obstacle in a blink.', 'wave', 0),
  ('monk.tiger_palm', 'monk', 1, 'Tiger Palm', 'A quick, precise strike to the weak spot.', 'fist', 1),
  ('monk.soothing_mist', 'monk', 1, 'Soothing Mist', 'A calming mist for a stressed-out teammate.', 'heart', 2),
  ('monk.fists_of_fury', 'monk', 5, 'Fists of Fury', 'A flurry of blows. Nothing is left standing.', 'fist', 0),
  ('monk.transcendence', 'monk', 5, 'Transcendence', 'Leave your spirit behind and return to it at will.', 'star', 1),
  ('monk.touch_of_death', 'monk', 5, 'Touch of Death', 'One touch, and the bug just... stops.', 'skull', 2)
on conflict (key) do update set class = excluded.class, tier = excluded.tier, name = excluded.name,
  detail = excluded.detail, icon = excluded.icon, sort = excluded.sort;

-- Level 10 tier (added 2026-12-09). Shown as locked mystery cards until the hero reaches level 5.
insert into quest.abilities(key, class, tier, name, detail, icon, sort) values
  ('warrior.avatar', 'warrior', 10, 'Avatar', 'Grow to giant size. Nothing on the board can stop you.', 'star', 0),
  ('warrior.ravager', 'warrior', 10, 'Ravager', 'Hurl a spinning axe that shreds everything in its path.', 'sword', 1),
  ('warrior.rallying_cry', 'warrior', 10, 'Rallying Cry', 'The whole guild digs deep and keeps going.', 'heart', 2),
  ('paladin.ashbringer', 'paladin', 10, 'Ashbringer', 'A legendary blade that cleanses any corruption it touches.', 'sword', 0),
  ('paladin.divine_storm', 'paladin', 10, 'Divine Storm', 'Holy light rips through every bug around you.', 'bolt', 1),
  ('paladin.guardian_of_kings', 'paladin', 10, 'Guardian of Kings', 'A golden guardian takes the hits for you.', 'shield', 2),
  ('mage.meteor', 'mage', 10, 'Meteor', 'Call a meteor down on the biggest problem in sight.', 'flame', 0),
  ('mage.time_warp', 'mage', 10, 'Time Warp', 'Bend time so the whole team works faster.', 'wave', 1),
  ('mage.ice_block', 'mage', 10, 'Ice Block', 'Encase yourself in ice. Nothing gets through.', 'frost', 2),
  ('rogue.shadow_dance', 'rogue', 10, 'Shadow Dance', 'Strike from the shadows again and again.', 'eye', 0),
  ('rogue.death_mark', 'rogue', 10, 'Death Mark', 'Mark a bug for death. It is already over.', 'skull', 1),
  ('rogue.smoke_bomb', 'rogue', 10, 'Smoke Bomb', 'Cloud the field so the team can work unseen.', 'wave', 2),
  ('ranger.volley', 'ranger', 10, 'Volley', 'Rain arrows down on the whole backlog.', 'arrow', 0),
  ('ranger.trueshot', 'ranger', 10, 'Trueshot', 'Every shot lands exactly where it is needed.', 'eye', 1),
  ('ranger.call_of_the_wild', 'ranger', 10, 'Call of the Wild', 'Summon every companion you have ever tamed.', 'leaf', 2),
  ('priest.divine_hymn', 'priest', 10, 'Divine Hymn', 'A hymn that heals everyone who hears it.', 'heart', 0),
  ('priest.spirit_of_redemption', 'priest', 10, 'Spirit of Redemption', 'Even at the very end, you keep healing.', 'star', 1),
  ('priest.mass_dispel', 'priest', 10, 'Mass Dispel', 'Wipe every curse off the board at once.', 'wave', 2),
  ('druid.convoke_the_spirits', 'druid', 10, 'Convoke the Spirits', 'Channel the wild and unleash a burst of everything.', 'star', 0),
  ('druid.force_of_nature', 'druid', 10, 'Force of Nature', 'Summon treants to stomp through the backlog.', 'leaf', 1),
  ('druid.incarnation', 'druid', 10, 'Incarnation', 'Become the ultimate form of your chosen shape.', 'fist', 2),
  ('shaman.ascendance', 'shaman', 10, 'Ascendance', 'Become pure elemental power for a while.', 'bolt', 0),
  ('shaman.earth_elemental', 'shaman', 10, 'Earth Elemental', 'A living mountain stands guard over the team.', 'fist', 1),
  ('shaman.spirit_link_totem', 'shaman', 10, 'Spirit Link Totem', 'Share the pain evenly so nobody falls.', 'heart', 2),
  ('warlock.summon_infernal', 'warlock', 10, 'Summon Infernal', 'A burning giant crashes down and tears the problem apart.', 'flame', 0),
  ('warlock.demonic_gateway', 'warlock', 10, 'Demonic Gateway', 'Open a portal straight to wherever you are needed.', 'wave', 1),
  ('warlock.dark_soul', 'warlock', 10, 'Dark Soul', 'Your power surges. Everything burns faster.', 'skull', 2),
  ('monk.storm_earth_and_fire', 'monk', 10, 'Storm, Earth, and Fire', 'Split into three and handle three problems at once.', 'wave', 0),
  ('monk.revival', 'monk', 10, 'Revival', 'Restore the entire team in one breath.', 'heart', 1),
  ('monk.invoke_the_ox', 'monk', 10, 'Invoke the Ox', 'A celestial ox steps in and takes the hits for you.', 'shield', 2)
on conflict (key) do update set class = excluded.class, tier = excluded.tier, name = excluded.name,
  detail = excluded.detail, icon = excluded.icon, sort = excluded.sort;

-- Shop and gear (added 2026-12-09): a casino spin (100 gold, level 10+) rolls a gear slot and a rarity and
-- gives a loot box; opening the box rolls the item's name and stats. Boxes and items share this table.
create table if not exists quest.gear (
  id         bigserial primary key,
  player_id  uuid not null references quest.players(id) on delete cascade,
  slot       text not null check (slot in ('weapon','offhand','head','chest','legs','hands','feet','neck','ring')),
  rarity     text not null check (rarity in ('common','uncommon','rare','epic','legendary','radiant','mystique')),
  opened     boolean not null default false,
  name       text not null default '',
  stats      jsonb not null default '{}',
  special    text not null default '',
  equipped   text check (equipped in ('weapon','offhand','head','chest','legs','hands','feet','neck','ring1','ring2')),
  created_at timestamptz not null default now(),
  opened_at  timestamptz
);
create index if not exists gear_player on quest.gear(player_id);
create unique index if not exists gear_one_per_spot on quest.gear(player_id, equipped) where equipped is not null;

-- The Raid (added 2026-12-14): how often each raid was wiped or won, who looted it, and the live server's bookkeeping.
create table if not exists quest.raid_slots (
  starts_at timestamptz primary key,
  wipes     int not null default 0,
  kills     int not null default 0
);
-- One loot drop per hero per raid time.
create table if not exists quest.raid_loot (
  player_id  uuid not null references quest.players(id) on delete cascade,
  starts_at  timestamptz not null,
  gear_id    bigint references quest.gear(id) on delete set null,
  quality    numeric not null default 0,
  created_at timestamptz not null default now(),
  primary key (player_id, starts_at)
);
-- The function can run as several copies. One copy holds the lease and runs the official fight; the others pass
-- their players' messages through raid_bus.
create table if not exists quest.raid_lease (
  id    int primary key check (id = 1),
  owner text not null default '',
  until timestamptz not null default now()
);
insert into quest.raid_lease(id) values (1) on conflict do nothing;
create unlogged table if not exists quest.raid_bus (
  id   bigserial primary key,
  dst  text not null,
  body jsonb not null,
  at   timestamptz not null default now()
);
create index if not exists raid_bus_dst on quest.raid_bus(dst, id);
-- The raid server's code, written by raid/deploy.mjs and checked by its SHA-256 before it runs.
create table if not exists quest.raid_code (sha text primary key, src text not null, at timestamptz not null default now());
-- Every raid attempt a hero has started. Two per day, win or lose (quest.raid_today).
create table if not exists quest.raid_tries (
  id         bigserial primary key,
  player_id  uuid not null references quest.players(id) on delete cascade,
  starts_at  timestamptz not null,          -- the raid time it belongs to
  created_at timestamptz not null default now()
);
create index if not exists raid_tries_player on quest.raid_tries(player_id, starts_at);

-- Guilds (added 2026-12-18): each management team has its own. A 'gm' runs one guild; an 'admin' runs them all.
-- Quests, bounties, the leaderboard and the chronicle stay inside a guild. Shop, Expedition and Raid are shared.
create table if not exists quest.guilds (
  id         serial primary key,
  name       text not null,
  created_at timestamptz not null default now()
);
insert into quest.guilds(id, name) values (1, 'MediaMinded') on conflict do nothing;
select setval('quest.guilds_id_seq', (select max(id) from quest.guilds));
alter table quest.players add column if not exists guild_id int not null default 1 references quest.guilds(id);
alter table quest.quests  add column if not exists guild_id int not null default 1 references quest.guilds(id);
alter table quest.events  add column if not exists guild_id int references quest.guilds(id);   -- null = the guild of its hero or quest
alter table quest.players drop constraint if exists players_role_check;
alter table quest.players add constraint players_role_check check (role in ('player', 'gm', 'admin'));

-- The Bounty Board (added 2026-12-18): a standing offer. Nobody claims it; whoever brings the proof gets paid once a Guildmaster approves.
create table if not exists quest.bounties (
  id          serial primary key,
  guild_id    int not null references quest.guilds(id),
  title       text not null,
  flavor      text not null default '',
  proof       text not null default '',                          -- what a hero has to bring back
  target      text not null default 'goblin',                    -- the monster on the poster
  xp          int not null default 200 check (xp between 0 and 10000),
  gold        int not null default 100 check (gold between 0 and 10000),
  max_payouts int check (max_payouts between 1 and 1000),        -- null = pays every time, 1 = first one wins
  ends_at     timestamptz,
  active      boolean not null default true,
  created_by  uuid references quest.players(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists bounties_guild on quest.bounties(guild_id);
create table if not exists quest.bounty_turnins (
  id           bigserial primary key,
  bounty_id    int  not null references quest.bounties(id),
  player_id    uuid not null references quest.players(id) on delete cascade,
  target       text not null,                                    -- who or what they brought back. Only the hero and their Guildmasters see it
  note         text not null default '',
  link_url     text not null default '',
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  feedback     text not null default '',
  xp           int  not null,                                    -- the pay that was promised when it was turned in
  gold         int  not null,
  submitted_at timestamptz not null default now(),
  reviewed_at  timestamptz,
  reviewed_by  uuid references quest.players(id) on delete set null
);
create index if not exists bounty_turnins_bounty on quest.bounty_turnins(bounty_id, status);
create index if not exists bounty_turnins_player on quest.bounty_turnins(player_id);
alter table quest.xp_log add column if not exists bounty_id int references quest.bounties(id) on delete set null;

-- The daily board (2026-12-18): each row in quest.bounties is one board's settings. Every hero gets their own set of posters,
-- swept clean at 7:30 am US Eastern (quest.board_day()), and a bonus once enough of a day's turn-ins are paid.
-- flavor, target, max_payouts and ends_at are left over from the first version and are not used.
alter table quest.bounties add column if not exists posters    int not null default 20   check (posters between 1 and 40);
alter table quest.bounties add column if not exists goal       int not null default 10   check (goal between 1 and 40);
alter table quest.bounties add column if not exists bonus_xp   int not null default 2000 check (bonus_xp between 0 and 10000);
alter table quest.bounties add column if not exists bonus_gold int not null default 500  check (bonus_gold between 0 and 10000);
-- A guild has one main board, and can have more for some of its heroes (2026-12-19). A removed board that was used stays, with active = false.
alter table quest.bounties add column if not exists name text not null default 'Main board';   -- only Guildmasters see it
alter table quest.bounties add column if not exists main boolean not null default true;
create unique index if not exists bounties_one_main on quest.bounties(guild_id) where main;
drop index if exists quest.bounties_one_per_guild;   -- from when a guild could only have one
alter table quest.bounty_turnins add column if not exists board_day date;   -- the morning of the board it was turned in on
alter table quest.bounty_turnins add column if not exists slot int;         -- which poster
create unique index if not exists bounty_turnins_slot on quest.bounty_turnins(player_id, board_day, slot) where status in ('pending', 'approved');
create table if not exists quest.board_bonuses (
  player_id  uuid not null references quest.players(id) on delete cascade,
  board_day  date not null,
  xp         int  not null,
  gold       int  not null,
  created_at timestamptz not null default now(),
  primary key (player_id, board_day)
);
insert into quest.bounties(guild_id, title, proof)
  select g.id, 'A confirmed set', 'The customer''s name, and a link to the set once it''s confirmed.' from quest.guilds g
   where not exists (select 1 from quest.bounties bo where bo.guild_id = g.id);

-- Who in a guild gets its Bounty Board. Picked in the board's settings; new heroes start with it on.
alter table quest.players add column if not exists board boolean not null default true;
alter table quest.players add column if not exists board_id int references quest.bounties(id) on delete set null;   -- which board; null = the guild's main one. See quest.board_of()
-- The other parts of the site an admin switched off for one hero (quests, expedition, raid, shop, rewards). See quest.can().
alter table quest.players add column if not exists off_parts text[] not null default '{}';

-- What each guild gets (2026-12-19). Only an admin sets these. features switches parts of the site on or off for a whole
-- guild; quest_xp and quest_gold are what a quest pays when the guild's own Guildmaster posts it, since a 'gm' can't set pay.
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'quest.guilds'::regclass and attname = 'features' and not attisdropped) then
    alter table quest.guilds add column features jsonb not null default '{"quests": true, "bounties": true, "expedition": true, "raid": true, "shop": true, "rewards": true}';
    update quest.guilds g set features = g.features || jsonb_build_object('bounties', bo.active) from quest.bounties bo where bo.guild_id = g.id;   -- bounties.active is not used any more
  end if;
end $$;
alter table quest.guilds add column if not exists quest_xp   int not null default 1000 check (quest_xp between 0 and 1000000);
alter table quest.guilds add column if not exists quest_gold int not null default 100  check (quest_gold between 0 and 100000);

-- Portrait borders (2026-12-21): an elite quest can give the hero who finishes it a border around their portrait.
-- '' = the normal gold ring. The names are drawn by the site (BORDERS in docs/index.html); quest.border_ok() lists them.
alter table quest.players add column if not exists border text not null default '';
alter table quest.quests  add column if not exists reward_border text not null default '';
-- every border they've earned, newest first (2026-12-28); border is the one they wear. Kept here so a deleted quest can't lose one.
alter table quest.players add column if not exists borders text[] not null default '{}';
update quest.players set borders = array_prepend(border, borders) where border <> '' and not border = any(borders);

-- Limited quests (2026-12-21): a group quest for the whole guild with a deadline. Nobody claims it; every active hero in the
-- guild who gets the Quest Log (only its party, if it has one) works on it together until ends_at, and all of them are paid
-- when it's approved. See quest.group_of().
alter table quest.quests add column if not exists limited boolean not null default false;
alter table quest.quests add column if not exists ends_at timestamptz;
alter table quest.quests add column if not exists starts_at timestamptz;   -- a limited quest can be announced before it opens (2026-12-28); null = open right away

-- Orgs and Org Admins (2026-12-21). An org holds guilds. An 'orgadmin' runs every guild in their own guild's org: everything an
-- admin does there except money (what quests and bounties pay, bonus XP, delivering real rewards) and making other admins.
-- 'admin' is the owner and runs every guild in every org.
create table if not exists quest.orgs (
  id         serial primary key,
  name       text not null,
  created_at timestamptz not null default now()
);
insert into quest.orgs(id, name) values (1, 'Install America') on conflict do nothing;
select setval('quest.orgs_id_seq', (select max(id) from quest.orgs));
alter table quest.guilds add column if not exists org_id int not null default 1 references quest.orgs(id);
alter table quest.players drop constraint if exists players_role_check;
alter table quest.players add constraint players_role_check check (role in ('player', 'gm', 'orgadmin', 'admin'));
-- an org-wide quest: any hero in its guild's org who gets the Quest Log can claim it
alter table quest.quests add column if not exists org_wide boolean not null default false;
-- The quest writer (function "scribe"): one row per message to Claude, for the daily limit and to see what it costs.
create table if not exists quest.scribe_log (
  id            bigserial primary key,
  player_id     uuid not null references quest.players(id) on delete cascade,
  created_at    timestamptz not null default now(),
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  done          boolean not null default false
);
create index if not exists scribe_log_player on quest.scribe_log(player_id, created_at);
-- When a quest started as a writer draft, the draft as Claude wrote it. The writer compares it with what was posted to learn
-- from the managers' edits. Never sent to the page.
alter table quest.quests add column if not exists scribe_draft jsonb;
-- A quest a Guildmaster posts waits for the owner's approval: heroes don't see it, nobody can be handed it, and the guild hears
-- about it only once it's approved. posted_by is who posted it.
alter table quest.quests add column if not exists pending boolean not null default false;
alter table quest.quests add column if not exists posted_by uuid references quest.players(id) on delete set null;
-- Whole guilds picked for a limited quest: everyone in them (heroes and Guildmasters, now and later) is in it, on top of anyone picked by name.
alter table quest.quests add column if not exists lim_guilds int[] not null default '{}';
-- Daily streaks (2026-12-21): days in a row a hero wins their Bounty Board bonus. Each milestone (3, 5, 10, 20, then every 10)
-- pays gold and, from 5 on, a loot box, once per streak. run_start is the first day of the streak it was paid in.
create table if not exists quest.streak_rewards (
  player_id  uuid not null references quest.players(id) on delete cascade,
  run_start  date not null,
  days       int  not null,
  board_day  date not null,
  gold       int  not null default 0,
  rarity     text,
  created_at timestamptz not null default now(),
  primary key (player_id, run_start, days)
);
-- Quest pay (2026-12-22): a regular quest pays 500 XP and an elite one double that, so quests don't outrun the Bounty Board.
alter table quest.guilds alter column quest_xp set default 500;
-- Titles (2026-12-22): every title a hero has earned. players.title is the one they chose to wear; earning one never changes it.
-- seen turns true when the hero opens their titles, which clears the notification.
create table if not exists quest.titles (
  player_id uuid not null references quest.players(id) on delete cascade,
  title     text not null,
  quest_id  int references quest.quests(id) on delete set null,
  seen      boolean not null default false,
  earned_at timestamptz not null default now(),
  primary key (player_id, title)
);
-- titles earned before this table existed
insert into quest.titles(player_id, title, quest_id, seen, earned_at)
  select distinct on (x.player_id, k.reward_title) x.player_id, k.reward_title, k.id, true, x.created_at
    from quest.xp_log x join quest.quests k on k.id = x.quest_id where k.reward_title <> '' order by x.player_id, k.reward_title, x.created_at
  on conflict do nothing;
-- Yesterday's Hunt (2026-12-22): the last board day whose recap this hero has seen. See quest.recap().
alter table quest.players add column if not exists recap_seen date;
-- The Guildmaster's share (2026-12-26): percent of the XP their guild's heroes earn that its Guildmaster also gets. See quest.share_xp().
alter table quest.guilds add column if not exists gm_share int not null default 0 check (gm_share between 0 and 100);
-- Which quest gave this item (2026-12-28), so putting the quest back on the board can take it back. See quest.take_back().
alter table quest.gear add column if not exists quest_id int references quest.quests(id) on delete set null;
-- Urgent reschedules (2026-12-28): a lead the owner needs rescheduled right away. It pops up for the whole org, one hero at a time has it,
-- and it goes back up when their time runs out or they can't reach the customer. up_at = when it last went up, so it pops up again.
create table if not exists quest.rescues (
  id           serial primary key,
  org_id       int  not null references quest.orgs(id),
  link_url     text not null,
  lead         text not null default '',                         -- the prospect number, never a name or a phone number
  note         text not null default '',
  who          text not null default 'all' check (who in ('all', 'sets', 'confirms')),   -- who may answer it (see quest.team_of)
  due_at       timestamptz,
  status       text not null default 'open' check (status in ('open', 'claimed', 'submitted', 'done', 'removed')),   -- claimed is from when one hero at a time had it
  xp           int  not null default 200,
  gold         int  not null default 100,
  posted_by    uuid references quest.players(id) on delete set null,
  created_at   timestamptz not null default now(),
  up_at        timestamptz not null default now(),
  claimed_by   uuid references quest.players(id) on delete set null,   -- who set the new appointment
  claimed_at   timestamptz,
  claim_expires_at timestamptz,
  new_at       timestamptz,                                      -- the appointment they got
  proof        text not null default '',
  feedback     text not null default '',
  submitted_at timestamptz,
  reviewed_at  timestamptz
);
create table if not exists quest.rescue_tries (
  id         bigserial primary key,
  rescue_id  int  not null references quest.rescues(id) on delete cascade,
  player_id  uuid not null references quest.players(id) on delete cascade,
  kind       text not null check (kind in ('tried', 'expired', 'freed', 'rejected')),
  note       text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists rescue_tries_rescue on quest.rescue_tries(rescue_id);
alter table quest.rescue_tries drop constraint if exists rescue_tries_kind_check;
alter table quest.rescue_tries add constraint rescue_tries_kind_check check (kind in ('tried', 'expired', 'freed', 'rejected', 'closed'));
-- a Guildmaster the owner lets send out orders of their own
alter table quest.players add column if not exists posts_orders boolean not null default false;
-- the town a posted lead is in, so people can tell the orders apart. Only the town, never the street address
alter table quest.rescues add column if not exists town text not null default '';
-- closed = someone reached the customer, who can't do another day for now. It's off the board and pays nobody; the owner can put it back up
alter table quest.rescues drop constraint if exists rescues_status_check;
alter table quest.rescues add constraint rescues_status_check check (status in ('open', 'claimed', 'submitted', 'done', 'removed', 'closed'));
-- a try that ended in "can't reschedule" pays the hero a little for the call, once per order
alter table quest.rescue_tries add column if not exists paid boolean not null default false;
-- The board is wiped every morning at 7 Eastern (2026-12-29): off_at is the wipe that takes an open order off it. Nothing runs at 7 and no row is deleted, so an order that is
-- still 'open' past its off_at is one nobody handled, and the Reports count it that way. Orders already up when this was added go at the next 7 am.
alter table quest.rescues add column if not exists off_at timestamptz;
update quest.rescues set off_at = (((now() at time zone 'America/New_York') - interval '7 hours')::date + 1 + time '07:00') at time zone 'America/New_York' where off_at is null;
alter table quest.rescues alter column off_at set not null;
-- Every Expedition run (2026-12-28), for the owner's Reports: when it started, how it ended and how long they played. The game reports it (POST /me/expedition/run).
create table if not exists quest.exp_runs (
  id         bigserial primary key,
  player_id  uuid not null references quest.players(id) on delete cascade,
  map        int  not null default 1,
  started_at timestamptz not null default now(),
  last_at    timestamptz not null default now(),   -- the last time the game checked in
  secs       int  not null default 0,              -- time spent playing: pauses and hidden tabs aren't counted
  stop       int  not null default 0,              -- how far they got, 1 to 5
  result     text not null default 'playing' check (result in ('playing', 'won', 'lost', 'quit'))
);
create index if not exists exp_runs_player on quest.exp_runs(player_id, started_at);
-- Refunds (2026-12-29): a paid bounty whose pay was taken back. It's 'rejected' like one that was sent back, and can be paid again. See quest.refund().
alter table quest.bounty_turnins add column if not exists refunded boolean not null default false;
-- What a switched-off account is told when its owner signs in with the right PIN (2026-12-29). Empty = the usual wrong-PIN message. Reactivating clears it.
alter table quest.players add column if not exists suspend_note text not null default '';
-- Expedition tokens (2026-12-29): a run costs a token (quest.tokens()), and each run pays its win once. Runs from before are all settled.
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'quest.exp_runs'::regclass and attname = 'banked' and not attisdropped) then
    alter table quest.exp_runs add column banked boolean not null default false;
    update quest.exp_runs set banked = true where result <> 'playing';
  end if;
end $$;
