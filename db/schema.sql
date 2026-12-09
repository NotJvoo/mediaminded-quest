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
