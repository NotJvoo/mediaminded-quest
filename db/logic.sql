-- MediaMinded Quest game logic. The API function calls quest.api(token, method, path, body).
-- Errors are raised as '[status] message'; a login failure is returned as {"_status":401,...}
-- so the failed-attempt counter is kept.
create extension if not exists pgcrypto;

create or replace function quest.name_key(t text) returns text language sql immutable as $f$
  select lower(regexp_replace(trim(coalesce(t,'')), '\s+', ' ', 'g'))
$f$;

create or replace function quest.toint(v text, lo int, hi int, def int) returns int language sql immutable as $f$
  select case when trim(coalesce(v,'')) ~ '^-?\d{1,9}$' then least(hi, greatest(lo, trim(v)::int)) else def end
$f$;

create or replace function quest.pin_hash(pin text, is_admin boolean) returns text language plpgsql as $f$
begin
  if coalesce(pin,'') !~ '^\d+$' then raise exception '[400] PIN must be digits only'; end if;
  if is_admin and (length(pin) < 6 or length(pin) > 12) then raise exception '[400] Guildmaster PIN must be 6 to 12 digits'; end if;
  if not is_admin and (length(pin) < 4 or length(pin) > 12) then raise exception '[400] PIN must be 4 to 12 digits'; end if;
  return crypt(pin, gen_salt('bf', 8));
end $f$;

-- Is a part of the site switched on for a guild? Parts: quests, bounties, reschedules, expedition, raid, shop, rewards.
create or replace function quest.has(g int, part text) returns boolean language sql stable as $f$
  select coalesce((select (features->>part)::boolean from quest.guilds where id = g), true)
$f$;
-- Does this person get it? Their guild has to have it, and for a hero it must not be switched off for them personally.
-- Who runs a guild: the owner ('admin') every guild, an 'orgadmin' every guild in their org, a 'gm' their own.
create or replace function quest.org_of(g int) returns int language sql stable as $f$ select org_id from quest.guilds where id = g $f$;
create or replace function quest.runs(p quest.players, g int) returns boolean language sql stable as $f$
  select case p.role when 'admin' then true when 'orgadmin' then quest.org_of(g) = quest.org_of(p.guild_id) when 'gm' then g = p.guild_id else false end
$f$;
-- A guild someone can see: their own, or one they run.
create or replace function quest.sees(p quest.players, g int) returns boolean language sql stable as $f$ select g = p.guild_id or quest.runs(p, g) $f$;
-- The owner or an Org Admin: admin powers, everything but money for an Org Admin.
create or replace function quest.boss(p quest.players) returns boolean language sql immutable as $f$ select p.role in ('admin', 'orgadmin') $f$;
-- How many messages a day someone gets with the quest writer, and how many they've used (see the quest writer at the end).
create or replace function quest.scribe_limit(p quest.players) returns int language sql immutable as $f$
  select case p.role when 'admin' then 40 when 'player' then 0 else 20 end
$f$;
create or replace function quest.scribe_used(p quest.players) returns int language sql stable as $f$
  select count(*)::int from quest.scribe_log where player_id = p.id
     and created_at >= (date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York')
$f$;
create or replace function quest.can(p quest.players, part text) returns boolean language sql stable as $f$
  select quest.boss(p) or (quest.has(p.guild_id, part) and (p.role = 'gm' or case part when 'bounties' then p.board else part <> all(p.off_parts) end))
$f$;
-- Which Bounty Board a hero is on: the one picked for them, or else their guild's main board.
create or replace function quest.board_of(p quest.players) returns int language sql stable as $f$
  select id from quest.bounties where guild_id = p.guild_id and (main or (id = p.board_id and active)) order by main limit 1
$f$;
-- A Guildmaster always has the rest of their guild's parts; for them this only sets the Bounty Board.
-- Switch parts on or off for one hero: {"quests": false, "bounties": true}. Parts not listed stay as they were. board_id picks their Bounty Board.
create or replace function quest.set_access(p_id uuid, a jsonb) returns void language sql as $f$
  update quest.players set board = case when a->>'bounties' in ('true', 'false') then (a->>'bounties')::boolean else board end,
    board_id = case when a->>'board_id' ~ '^\d{1,9}$' then (select bo.id from quest.bounties bo where bo.id = (a->>'board_id')::int and bo.guild_id = quest.players.guild_id and not bo.main and bo.active) else board_id end,
    off_parts = case when role = 'gm' then off_parts else (select coalesce(array_agg(k), '{}') from unnest(array['quests', 'reschedules', 'expedition', 'raid', 'shop', 'rewards']) k
                  where case when a->>k in ('true', 'false') then a->>k = 'false' else k = any(off_parts) end) end
   where id = p_id and role in ('player', 'gm') and jsonb_typeof(a) = 'object'
$f$;
create or replace function quest.features(b jsonb, was jsonb) returns jsonb language sql immutable as $f$
  select jsonb_object_agg(k, case when b->>k in ('true', 'false') then (b->>k)::boolean else coalesce((was->>k)::boolean, true) end)
    from unnest(array['quests', 'bounties', 'reschedules', 'expedition', 'raid', 'shop', 'rewards']) k
$f$;

-- Same curve as the site: total XP to reach level L = 500(L-1) + 125(L-1)(L-2), capped at 60.
create or replace function quest.level(xp bigint) returns int language sql immutable as $f$
  select coalesce(max(l), 1) from generate_series(1, 60) l where coalesce(xp, 0) >= 500 * (l - 1) + 125 * (l - 1) * (l - 2)
$f$;

-- Outside guild 1, only the first level reward (the Free Lunch) is shown until the player reaches its level; the rest stay a secret.
create or replace function quest.sees_reward(p quest.players, lv int) returns boolean language sql stable as $f$
  select quest.boss(p) or p.guild_id = 1 or sees_reward.lv <= f.first or quest.level((select sum(amount) from quest.xp_log where player_id = p.id)) >= f.first
    from (select min(level) as first from quest.rewards where active) f
$f$;

-- ---------- gear rolls ----------
-- Rolls a loot box's contents. Stat values are percentages (crit, leech: percentage points). Higher rarity = bigger
-- main stat and more bonus stats; mystique adds a special effect per slot.
create or replace function quest.roll_gear(p_slot text, p_rarity text) returns jsonb language plpgsql volatile as $f$
declare
  mult numeric := case p_rarity when 'common' then 1 when 'uncommon' then 1.6 when 'rare' then 2.4 when 'epic' then 3.4
                                when 'legendary' then 4.8 when 'radiant' then 6.5 else 8 end;
  nsec int := case p_rarity when 'common' then 0 when 'uncommon' then 1 when 'rare' then 1 when 'epic' then 2 when 'legendary' then 2 else 3 end;
  sbase jsonb := '{"hp":1.5,"atk":1.5,"spd":1,"cdr":1,"crit":0.6,"leech":0.5,"gold":2.5}';
  prim text; base numeric; st jsonb; sec text; nouns text[]; pre text[]; nm text; sp text := '';
  suf text[] := array['of the Bear','of Fury','of the Closer','of the Pipeline','of Endless Calls','of the Cold Call','of the Big Deal','of the Follow-Up','of the Night Shift','of the Quota'];
begin
  prim := case p_slot when 'weapon' then 'atk' when 'offhand' then 'hp' when 'head' then 'hp' when 'chest' then 'hp' when 'legs' then 'hp'
                      when 'hands' then 'spd' when 'feet' then 'cdr' when 'neck' then 'crit'
                      else (array['crit','leech','atk','gold'])[1 + floor(random() * 4)::int] end;
  base := case p_slot when 'weapon' then 3 when 'offhand' then 3 when 'head' then 2.5 when 'chest' then 3.5 when 'legs' then 3
                      when 'hands' then 2 when 'feet' then 1.5 when 'neck' then 1
                      else case prim when 'crit' then 1 when 'leech' then 0.8 when 'atk' then 2 else 4 end end;
  st := jsonb_build_object(prim, round((base * mult * (0.85 + random() * 0.3))::numeric, 1));
  for sec in select x from unnest(array['hp','atk','spd','cdr','crit','leech','gold']) x where x <> prim order by random() limit nsec loop
    st := st || jsonb_build_object(sec, round(((sbase->>sec)::numeric * mult * 0.5 * (0.85 + random() * 0.3))::numeric, 1));
  end loop;
  if p_rarity = 'mystique' then
    sp := case p_slot when 'weapon' then 'cleave' when 'offhand' then 'thorns' when 'head' then 'kick' when 'chest' then 'wind'
                      when 'legs' then 'bulwark' when 'hands' then 'gambit' when 'feet' then 'momentum' when 'neck' then 'giant' else 'vampire' end;
  end if;
  nouns := case p_slot when 'weapon' then array['Sword','Axe','Mace','Staff','Dagger','Warbow'] when 'offhand' then array['Shield','Buckler','Tome','Ward']
                       when 'head' then array['Helm','Hood','Crown','Cowl'] when 'chest' then array['Chestplate','Robe','Hauberk','Vest']
                       when 'legs' then array['Legguards','Leggings','Greaves'] when 'hands' then array['Gauntlets','Gloves','Grips']
                       when 'feet' then array['Boots','Treads','Sabatons'] when 'neck' then array['Amulet','Pendant','Choker'] else array['Ring','Band','Signet','Loop'] end;
  pre := case p_rarity when 'common' then array['Worn','Rusty','Plain','Patched'] when 'uncommon' then array['Sturdy','Polished','Tempered','Hunter''s']
                       when 'rare' then array['Runed','Gleaming','Sapphire','Stormforged'] when 'epic' then array['Arcane','Shadowweave','Dreadforged','Amethyst']
                       when 'legendary' then array['Sunforged','Dragonbone','Ancient','Kingsguard'] when 'radiant' then array['Radiant','Starlit','Celestial','Dawnbringer''s']
                       else array['Bloodbound','Crimson','Voidtouched','Mystic'] end;
  nm := pre[1 + floor(random() * array_length(pre, 1))::int] || ' ' || nouns[1 + floor(random() * array_length(nouns, 1))::int];
  if p_rarity in ('epic','legendary','radiant','mystique') then nm := nm || ' ' || suf[1 + floor(random() * array_length(suf, 1))::int]; end if;
  return jsonb_build_object('name', nm, 'stats', st, 'special', sp);
end $f$;

-- A quest's item reward, like 'Sickle of the Hundred and Tenth Sheaf (epic)', as a loot box in the hero's Shop. The box holds
-- that very item: its name is set now and its stats are rolled when it's opened. The rarity is the word in brackets (else epic
-- for an elite quest, rare for the rest), the slot comes from the item's name, and anything else is carried in the off hand.
create or replace function quest.give_item(pid uuid, p_item text, p_elite boolean) returns void language plpgsql as $f$
declare v_name text := trim(regexp_replace(coalesce(p_item, ''), '\s*\([^()]*\)\s*$', '')); v_rar text := lower(substring(p_item from '\(([A-Za-z]+)\)\s*$')); v_slot text;
begin
  if v_name = '' then return; end if;
  if v_rar is null or v_rar not in ('common','uncommon','rare','epic','legendary','radiant','mystique') then v_rar := case when p_elite then 'epic' else 'rare' end; end if;
  v_slot := case
    when v_name ~* '\m(sword|blade|axe|mace|staff|dagger|bow|warbow|sickle|scythe|spear|hammer|wand|lance|glaive|halberd|flail|whip|crossbow)\M' then 'weapon'
    when v_name ~* '\m(rings?|band|signet)\M' then 'ring'
    when v_name ~* '\m(amulet|pendant|necklace|choker|medallion|locket)\M' then 'neck'
    when v_name ~* '\m(helm|helmet|hood|crown|cowl|hat|circlet|mask|monocle|goggles)\M' then 'head'
    when v_name ~* '\m(gauntlets?|gloves?|grips|bracers?)\M' then 'hands'
    when v_name ~* '\m(boots?|treads|sabatons|sandals)\M' then 'feet'
    when v_name ~* '\m(legguards|leggings|greaves|trousers)\M' then 'legs'
    when v_name ~* '\m(chestplate|robes?|hauberk|vest|tabard|cloak|mantle|armou?r|tunic)\M' then 'chest'
    else 'offhand' end;
  insert into quest.gear(player_id, slot, rarity, name) values (pid, v_slot, v_rar, v_name);
end $f$;

-- A finished quest goes back on the board: everything its last approval paid is taken back, as if it never happened. XP, gold, the
-- Guildmaster's share, and the title, border and item it gave. Something another quest also gave them stays. Gold they already spent
-- leaves them below zero; an item they sold or forged can't come back (item: false). Real rewards they claimed aren't touched.
create or replace function quest.take_back(k quest.quests, paid_at timestamptz) returns jsonb language plpgsql as $f$
declare r record; v_item text := trim(regexp_replace(coalesce(k.reward_item, ''), '\s*\([^()]*\)\s*$', '')); v_title text; v_other int; v_got boolean; res jsonb := '[]';
begin
  for r in select x.player_id as id, p.name, sum(x.amount)::int as xp, sum(x.gold)::int as gold from quest.xp_log x join quest.players p on p.id = x.player_id
            where x.quest_id = k.id and x.created_at = paid_at group by 1, 2 order by 2 loop
    delete from quest.xp_log where quest_id = k.id and created_at = paid_at and player_id = r.id;
    delete from quest.xp_log where created_at = paid_at and quest_id is null and bounty_id is null and reason = 'Guild share: ' || r.name;
    select title into v_title from quest.titles where player_id = r.id and quest_id = k.id;
    if v_title is not null then
      select q2.id into v_other from quest.xp_log x join quest.quests q2 on q2.id = x.quest_id where x.player_id = r.id and q2.reward_title = v_title limit 1;
      if v_other is not null then update quest.titles set quest_id = v_other where player_id = r.id and title = v_title;
      else
        delete from quest.titles where player_id = r.id and title = v_title;
        update quest.players set title = '' where id = r.id and title = v_title;
      end if;
    end if;
    if k.reward_border <> '' and not exists (select 1 from quest.xp_log x join quest.quests q2 on q2.id = x.quest_id where x.player_id = r.id and q2.reward_border = k.reward_border) then
      update quest.players set borders = array_remove(borders, k.reward_border),   -- if it was on, back to the last one they earned before it
        border = case when border = k.reward_border then coalesce((array_remove(borders, k.reward_border))[1], '') else border end where id = r.id;
    end if;
    v_got := null;
    if v_item <> '' then   -- items from before quest_id was kept are found by name
      delete from quest.gear where id = (select g.id from quest.gear g where g.player_id = r.id and (g.quest_id = k.id or (g.quest_id is null and g.name = v_item)) order by g.quest_id nulls last, g.created_at desc limit 1);
      v_got := found;
    end if;
    insert into quest.events(kind, player_id, quest_id, text) values ('takeback', r.id, k.id, k.title || ' went back on the board, so ' || r.name || ' gave back its rewards ('
      || to_char(r.xp, 'FM999,999,990') || ' XP and ' || to_char(r.gold, 'FM999,999,990') || ' gold)');
    res := res || jsonb_build_object('name', r.name, 'xp', r.xp, 'gold', r.gold, 'item', v_got);
  end loop;
  return res;
end $f$;

-- A paid bounty is refunded: its XP and gold are taken back, with the Guildmaster's share of it. If that leaves the hero short of the day's
-- goal, the daily bonus goes back too, and any streak reward that bonus brought. An approval writes all of its rows at one moment (paid_at),
-- which is how they're found; the share of the bounty is written before the share of the bonus. Gold they already spent leaves them below zero.
create or replace function quest.refund(t quest.bounty_turnins, why text, who uuid) returns jsonb language plpgsql as $f$
declare paid_at timestamptz := t.reviewed_at; h quest.players; bb quest.board_bonuses; sr record; n int; v_goal int; v_streak int := 0;
begin
  select * into h from quest.players where id = t.player_id;
  delete from quest.xp_log where id = (select min(id) from quest.xp_log where created_at = paid_at and player_id = h.id and bounty_id = t.bounty_id and amount = t.xp and gold = t.gold);
  if not found then raise exception '[400] The pay for this one can''t be found'; end if;
  if t.xp > 0 then
    delete from quest.xp_log where id in (select min(id) from quest.xp_log where created_at = paid_at and quest_id is null and bounty_id is null and reason = 'Guild share: ' || h.name group by player_id);
  end if;
  update quest.bounty_turnins set status = 'rejected', refunded = true, feedback = coalesce(nullif(left(trim(coalesce(why, '')), 1000), ''), 'The pay for this one was taken back.'),
    reviewed_at = now(), reviewed_by = who where id = t.id;
  select * into bb from quest.board_bonuses where player_id = h.id and board_day = t.board_day;
  if bb.player_id is not null then
    paid_at := bb.created_at;
    select substring(reason from '\d+')::int into v_goal from quest.xp_log where created_at = paid_at and player_id = h.id and reason like 'Bounty Board: %' limit 1;   -- the goal on the day they won it
    select count(*) into n from quest.bounty_turnins where player_id = h.id and board_day = t.board_day and status = 'approved';
    if n < v_goal then
      delete from quest.xp_log where created_at = paid_at and player_id = h.id and reason like 'Bounty Board: %';
      if bb.xp > 0 then
        delete from quest.xp_log where id in (select max(id) from quest.xp_log where created_at = paid_at and quest_id is null and bounty_id is null and reason = 'Guild share: ' || h.name group by player_id);
      end if;
      for sr in select * from quest.streak_rewards where created_at = paid_at and player_id = h.id loop
        delete from quest.xp_log where created_at = paid_at and player_id = h.id and reason = 'Daily streak: ' || sr.days || ' days';
        delete from quest.gear where created_at = paid_at and player_id = h.id and rarity = sr.rarity and quest_id is null;
        delete from quest.streak_rewards where player_id = h.id and run_start = sr.run_start and days = sr.days;
        v_streak := v_streak + sr.gold;
      end loop;
      delete from quest.board_bonuses where player_id = h.id and board_day = t.board_day;
    else bb := null;
    end if;
  end if;
  insert into quest.events(kind, player_id, guild_id, text) values ('b_refund', h.id, h.guild_id, 'The pay for a bounty ' || h.name || ' brought in was taken back ('
    || to_char(t.xp + coalesce(bb.xp, 0), 'FM999,999,990') || ' XP and ' || to_char(t.gold + coalesce(bb.gold, 0) + v_streak, 'FM999,999,990') || ' gold' || case when bb.player_id is null then '' else ', with that day''s bonus' end || ')');
  return jsonb_build_object('xp', t.xp + coalesce(bb.xp, 0), 'gold', t.gold + coalesce(bb.gold, 0) + v_streak, 'bonus', bb.player_id is not null);
end $f$;

-- The raid that is open now, or the next one. 7:30 to 8 am and 9 to 10 pm US Eastern, every day. Heroes can only join while it's
-- open. Those already inside when it closes may stay and use the attempts they have left (quest.raid_room()).
create or replace function quest.raid_window(at timestamptz default now()) returns jsonb language sql stable as $f$
  select jsonb_build_object('starts_at', s, 'opens_at', s, 'ends_at', s + len, 'open', at >= s and at < s + len)
    from (select (((at at time zone 'America/New_York')::date + d) + t) at time zone 'America/New_York' as s, len
            from generate_series(0, 1) d, (values (time '07:30', interval '30 minutes'), (time '21:00', interval '1 hour')) v(t, len)) x
   where s + len > at order by s limit 1
$f$;

-- What a hero may still do on the (US Eastern) day of a raid time: two attempts a day, and none after a win.
-- next = the first raid time this hero can join.
create or replace function quest.raid_today(pid uuid, slot timestamptz default null) returns jsonb language sql stable as $f$
  with s as (select coalesce(slot, (quest.raid_window()->>'starts_at')::timestamptz) as at),
       d as (select at, (at at time zone 'America/New_York')::date as day from s),
       h as (select d.*, exists (select 1 from quest.raid_loot l where l.player_id = pid and (l.starts_at at time zone 'America/New_York')::date = d.day) as won,
                    (select count(*)::int from quest.raid_tries t where t.player_id = pid and (t.starts_at at time zone 'America/New_York')::date = d.day) as used from d)
  select jsonb_build_object('looted', won, 'left', case when won then 0 else greatest(0, 2 - used) end,
    'next', case when won or used >= 2 then (quest.raid_window((day + 1)::timestamp at time zone 'America/New_York')->>'starts_at')::timestamptz else at end) from h
$f$;
-- The raid as the people inside it see it. When the gate closes (ends_at) nobody new gets in, but the room stays for another
-- 30 minutes (stay_until) so a party can start its second attempt. A fight that's running then still finishes.
create or replace function quest.raid_room(at timestamptz default now()) returns jsonb language sql stable as $f$
  select w || jsonb_build_object('open', at >= (w->>'starts_at')::timestamptz and at < (w->>'ends_at')::timestamptz, 'stay_until', (w->>'ends_at')::timestamptz + interval '30 minutes')
    from (select quest.raid_window(at - interval '30 minutes') as w) x
$f$;
-- The gate is shut: may this hero get back into the raid they fought in (they refreshed, or lost the connection)? Yes while the
-- room stays and they have an attempt left, or while the fight they're in is still going.
create or replace function quest.raid_back(pid uuid, at timestamptz default now()) returns boolean language sql stable as $f$
  select not (w->>'open')::boolean and (
      (at >= (w->>'ends_at')::timestamptz and exists (select 1 from quest.raid_tries t where t.player_id = pid and t.starts_at = (w->>'starts_at')::timestamptz)
        and (quest.raid_today(pid, (w->>'starts_at')::timestamptz)->>'left')::int > 0)
      or (exists (select 1 from quest.raid_lease where id = 1 and until > at)
        and exists (select 1 from quest.raid_tries t where t.player_id = pid and t.created_at > at - interval '20 minutes' and t.created_at <= at)))
    from (select quest.raid_room(at) as w) x
$f$;

-- The Bounty Board is swept clean at 7:30 am US Eastern. A board's day is the date of that morning.
create or replace function quest.board_day(at timestamptz default now()) returns date language sql stable as $f$
  select ((at at time zone 'America/New_York') - interval '7 hours 30 minutes')::date
$f$;
create or replace function quest.board_ends(at timestamptz default now()) returns timestamptz language sql stable as $f$
  select ((quest.board_day(at) + 1) + time '07:30') at time zone 'America/New_York'
$f$;
-- The old lockout after a loss (6 more leads) is gone: a token is all a run needs.
drop function if exists quest.exp_lock(quest.players);
drop function if exists quest.exp_need();
-- Expedition tokens: every run costs one, win or lose. A finished quest gives 2, every King's order carried out gives 1, and every 3 paid bounties give 1.
-- Counted from the pay log, so pay that's taken back takes its tokens along. If they're already spent, the next ones make up for it.
-- Only what was approved and played since tokens began counts. Admins play for free: null for them.
create or replace function quest.tokens(p quest.players) returns jsonb language sql stable as $f$
  select jsonb_build_object('have', greatest(0, q * 2 + k + n / 3 - used), 'sets', n % 3, 'quests', quest.can(p, 'quests'),
                            'orders', quest.can(p, 'reschedules'), 'leads', p.board and quest.has(p.guild_id, 'bounties') and quest.board_of(p) is not null)
    from (select timestamptz '2026-12-29 15:02-05' as t0) z,
         lateral (select count(*) filter (where x.reason like 'Quest: %')::int as q, count(*) filter (where x.reason like 'King''s order: %')::int as k, count(*) filter (where x.reason like 'Bounty: %')::int as n
                    from quest.xp_log x where x.player_id = p.id and x.created_at >= z.t0) e,
         lateral (select count(*)::int as used from quest.exp_runs r where r.player_id = p.id and r.started_at >= z.t0) u
   where not quest.boss(p)
$f$;
-- Which acts of the Expedition a hero can enter. Act II opens with their first Vorrak win, Act III with their first Ny'thraal win.
-- Act III is still a preview: only the owner can enter it. To open it to everyone, make act3_live() return true.
create or replace function quest.act3_live() returns boolean language sql immutable as $f$ select false $f$;
create or replace function quest.act_open(p quest.players, act int) returns boolean language sql stable as $f$
  select act <= 1 or p.role = 'admin'
      or (act = 2 and exists (select 1 from quest.xp_log where player_id = p.id and reason like 'Expedition: defeated Vorrak%'))
      or (act = 3 and quest.act3_live() and exists (select 1 from quest.xp_log where player_id = p.id and reason like 'Expedition: defeated Ny%'))
$f$;
-- A hero's daily streak. Every board day they turn something in counts: winning the bonus adds one, falling short ends it.
-- Days they turn in nothing (weekends, days off) count neither way, and a day still being decided (today, or one with
-- turn-ins still waiting for approval) can't end it. now = the streak going now, start = its first day, best = the longest ever.
create or replace function quest.streak(pid uuid) returns jsonb language sql stable as $f$
  with d as (
    select t.board_day as d, bool_or(t.status = 'pending') as pend,
           exists (select 1 from quest.board_bonuses bb where bb.player_id = pid and bb.board_day = t.board_day) as hit
      from quest.bounty_turnins t where t.player_id = pid and t.status <> 'withdrawn' group by t.board_day),
  c as (select d, hit from d where hit or not (pend or d >= quest.board_day())),
  g as (select d, hit, count(*) filter (where not hit) over (order by d) as grp from c),
  runs as (select grp, count(*) filter (where hit) as n, min(d) filter (where hit) as start from g group by grp),
  cur as (select * from runs where grp = (select coalesce(max(grp), 0) from g))
  select jsonb_build_object('now', coalesce((select n from cur), 0), 'start', (select start from cur), 'best', coalesce((select max(n) from runs), 0),
    'today', exists (select 1 from quest.board_bonuses bb where bb.player_id = pid and bb.board_day = quest.board_day()))
$f$;
-- Pays the streak milestones a hero has reached and not been paid for in this streak: 3 days 300 gold, 5 days 500 gold and a
-- rare loot box, 10 days 1,000 gold and an epic one, 20 days and every 10 after that 2,000 gold and a legendary one.
-- A late approval can join two streaks into one; what was paid in either half isn't paid again.
create or replace function quest.streak_pay(pid uuid, pname text, gid int, day date) returns void language plpgsql as $f$
declare s jsonb := quest.streak(pid); n int := (s->>'now')::int; st date := (s->>'start')::date; m int; v_gold int; v_rar text;
begin
  if n < 3 or st is null then return; end if;
  for m in select x from unnest(array[3, 5, 10, 20]) x where x <= n union select x from generate_series(30, n, 10) x order by 1 loop
    continue when exists (select 1 from quest.streak_rewards where player_id = pid and days = m and run_start >= st);
    v_gold := case m when 3 then 300 when 5 then 500 when 10 then 1000 else 2000 end;
    v_rar := case m when 3 then null when 5 then 'rare' when 10 then 'epic' else 'legendary' end;
    insert into quest.streak_rewards(player_id, run_start, days, board_day, gold, rarity) values (pid, st, m, day, v_gold, v_rar) on conflict do nothing;
    continue when not found;
    insert into quest.xp_log(player_id, amount, gold, reason) values (pid, 0, v_gold, 'Daily streak: ' || m || ' days');
    if v_rar is not null then
      insert into quest.gear(player_id, slot, rarity) values (pid, (array['weapon','offhand','head','chest','legs','hands','feet','neck','ring'])[1 + floor(random() * 9)::int], v_rar);
    end if;
    insert into quest.events(kind, player_id, guild_id, text) values ('streak', pid, gid,
      pname || ' hit a ' || m || '-day streak (+' || to_char(v_gold, 'FM999,999') || ' gold' || coalesce(' and a ' || initcap(v_rar) || ' loot box', '') || ')');
  end loop;
end
$f$;

create or replace function quest.pub(p quest.players) returns jsonb language sql stable as $f$
  select jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'class', p.class, 'title', coalesce(p.title,''), 'guild_id', p.guild_id, 'border', p.border)
$f$;
-- The portrait borders a quest can give (only an elite one). Anything else is saved as no border.
create or replace function quest.border_ok(v text, elite boolean) returns text language sql immutable as $f$
  select case when elite and v in ('voidfire', 'storm') then v else '' end
$f$;
-- Who is in a limited quest. With no one picked: every active hero in its guild who gets the Quest Log.
-- With people picked (its party): exactly those active heroes, from any guild, Quest Log or not.
-- Who is in a limited quest: everyone in its whole guilds (heroes and Guildmasters) plus anyone picked by name;
-- with nothing picked, the heroes of its own guild who have the Quest Log.
create or replace function quest.group_of(k quest.quests) returns uuid[] language sql stable as $f$
  select coalesce(array_agg(p.id order by p.name), '{}') from quest.players p
   where p.active and p.role in ('player', 'gm')
     and case when cardinality(k.lim_guilds) > 0 or exists (select 1 from quest.quest_party qp where qp.quest_id = k.id)
              then p.guild_id = any(k.lim_guilds) or exists (select 1 from quest.quest_party qp where qp.quest_id = k.id and qp.player_id = p.id)
              else p.role = 'player' and p.guild_id = k.guild_id and quest.can(p, 'quests') end
$f$;
-- the whole guilds an admin picked for a limited quest, kept to guilds they run
create or replace function quest.lim_pick(b jsonb, me quest.players) returns int[] language sql stable as $f$
  select coalesce(array_agg(distinct g.id order by g.id), '{}') from quest.guilds g
   where coalesce((b->>'limited')::boolean, false) and quest.runs(me, g.id)
     and g.id::text in (select jsonb_array_elements_text(case when jsonb_typeof(b->'lim_guilds') = 'array' then b->'lim_guilds' else '[]'::jsonb end))
$f$;
-- A date and time from the page, or null if it isn't one.
create or replace function quest.tots(v text) returns timestamptz language plpgsql stable as $f$
begin return nullif(trim(coalesce(v, '')), '')::timestamptz; exception when others then return null; end $f$;
-- When a limited quest ends, the way the site says it: "12:01 am Eastern on December 22".
create or replace function quest.ends_text(t timestamptz) returns text language sql stable as $f$
  select case when to_char(t at time zone 'America/New_York', 'HH24:MI') = '00:00' then 'midnight Eastern at the end of ' || to_char((t - interval '1 minute') at time zone 'America/New_York', 'FMMonth FMDD')
    else to_char(t at time zone 'America/New_York', 'FMHH12:MI am') || ' Eastern on ' || to_char(t at time zone 'America/New_York', 'FMMonth FMDD') end
$f$;
-- What the guild hears about a limited quest: until when, and from when if it hasn't opened yet.
create or replace function quest.lim_text(title text, s timestamptz, e timestamptz) returns text language sql stable as $f$
  select case when s > now() then 'Upcoming limited quest: ' || left(trim(title), 200) || '. It opens at ' || quest.ends_text(s) || ', and everyone in it has until ' || quest.ends_text(e) || ' to finish it together.'
    else 'Limited quest: ' || left(trim(title), 200) || '. Everyone in it has until ' || quest.ends_text(e) || ' to finish it together.' end
$f$;

-- The Crown of the Beloved: one crown for the most confirmed sets in a day and one for the most confirmed leads, across the org.
-- What a board hunts is read from its name ("a confirmed set", "a confirmed lead"); a board that hunts something else has no crown.
create or replace function quest.hunt_kind(title text) returns text language sql immutable as $f$
  select case when title ~* '\msets?\M' then 'sets' when title ~* '\m(leads?|confirms?|confirmed)\M' then 'confirms' end
$f$;
-- Who wears them now: the winners of the last finished board day anyone hunted that kind, for up to a week. Only approved ones
-- count, so a late approval can still pass a crown on. On a tie it goes to whoever got there first.
create or replace function quest.crowns(org int) returns jsonb language sql stable as $f$
  with c as (
    select quest.hunt_kind(bo.title) as kind, t.board_day as day, h.id as player_id, h.name, h.class, h.border, g.name as guild, count(*)::int as n, max(t.submitted_at) as last
      from quest.bounty_turnins t join quest.bounties bo on bo.id = t.bounty_id join quest.players h on h.id = t.player_id join quest.guilds g on g.id = h.guild_id
     where g.org_id = org and h.role <> 'admin' and h.active and t.status = 'approved' and t.board_day < quest.board_day() and t.board_day >= quest.board_day() - 7
     group by 1, 2, h.id, g.name)
  select coalesce(jsonb_agg(to_jsonb(w) - 'last' order by w.kind desc), '[]'::jsonb)
    from (select distinct on (kind) * from c where kind is not null order by kind, day desc, n desc, last, player_id) w
$f$;
-- Orders From the King (the `reschedules` part). Setters or confirmers? Read from the board someone hunts on, like the crowns.
create or replace function quest.team_of(p quest.players) returns text language sql stable as $f$
  select quest.hunt_kind(title) from quest.bounties where id = quest.board_of(p)
$f$;
create or replace function quest.may_rescue(p quest.players, who text) returns boolean language sql stable as $f$
  select not quest.boss(p) and quest.can(p, 'reschedules') and (who = 'all' or who = coalesce(quest.team_of(p), ''))
$f$;
-- Who may send out an order: the owner, and a Guildmaster the owner picked.
create or replace function quest.may_order(p quest.players) returns boolean language sql stable as $f$
  select p.role = 'admin' or (p.role = 'gm' and p.posts_orders and quest.can(p, 'reschedules'))
$f$;
-- Whether "can't reschedule" pays this hero: once per order, and never on an order they sent out themselves (nobody approves it).
create or replace function quest.call_pays(me quest.players, r quest.rescues) returns boolean language sql stable as $f$
  select r.posted_by is distinct from me.id and not exists (select 1 from quest.rescue_tries t where t.rescue_id = r.id and t.player_id = me.id and t.paid)
$f$;
-- The board of orders starts over at 7 am US Eastern. When it last did, and when it does next.
create or replace function quest.king_start(at timestamptz default now()) returns timestamptz language sql stable as $f$
  select (((at at time zone 'America/New_York') - interval '7 hours')::date + time '07:00') at time zone 'America/New_York'
$f$;
create or replace function quest.king_ends(at timestamptz default now()) returns timestamptz language sql stable as $f$
  select (((at at time zone 'America/New_York') - interval '7 hours')::date + 1 + time '07:00') at time zone 'America/New_York'
$f$;
-- What someone sees: every lead that's up in their org until the 7 am wipe, and finished ones (`today` = since the last wipe; the older ones, up to a week, are only for the "you got paid" pop-up). Nothing if the part is switched off for them. Once someone sets the appointment it's off
-- the board, so only they and the owner still see it while it waits for approval. The link and what was tried only go to people who can answer it and to the owner.
create or replace function quest.rescue_list(me quest.players) returns jsonb language sql stable as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'lead', r.lead, 'town', r.town, 'note', r.note, 'who', r.who, 'due_at', r.due_at, 'status', r.status, 'xp', r.xp, 'gold', r.gold,
           'created_at', r.created_at, 'up_at', r.up_at, 'claimed_by', r.claimed_by, 'claimed_name', c.name, 'claimed_guild', g.name, 'submitted_at', r.submitted_at, 'reviewed_at', r.reviewed_at, 'today', coalesce(r.reviewed_at, r.submitted_at, r.up_at) >= quest.king_start(), 'can', a.can,
           'mine', r.posted_by = me.id, 'from', (select o.name from quest.players o where o.id = r.posted_by and o.role <> 'admin'),
           'last_by', (select t.player_id from quest.rescue_tries t where t.rescue_id = r.id and t.kind <> 'closed' order by t.id desc limit 1),
           'tries', (select count(*) from quest.rescue_tries t where t.rescue_id = r.id and t.kind = 'tried'),
           -- the 25 for the call: on a closed order, whether it was paid; on an open one, whether this hero would get it
           'tip', case when r.status = 'closed' then coalesce((select t.paid from quest.rescue_tries t where t.rescue_id = r.id and t.kind = 'closed' order by t.id desc limit 1), false)
                       else a.can and quest.call_pays(me, r) end)
         || case when a.can or me.role = 'admin' then jsonb_build_object('link_url', r.link_url, 'log', coalesce((select jsonb_agg(jsonb_build_object('name', h.name, 'kind', t.kind, 'note', t.note, 'at', t.created_at) order by t.id)
              from quest.rescue_tries t join quest.players h on h.id = t.player_id   -- with what was tried when the same lead was up on an earlier day
             where t.rescue_id in (select o.id from quest.rescues o where o.org_id = r.org_id and o.link_url = r.link_url and o.id <= r.id)), '[]'::jsonb)) else '{}'::jsonb end
         || case when me.role = 'admin' or r.claimed_by = me.id then jsonb_build_object('new_at', r.new_at, 'proof', r.proof, 'feedback', r.feedback) else '{}'::jsonb end
         order by r.due_at nulls last, r.created_at), '[]'::jsonb)
    from quest.rescues r left join quest.players c on c.id = r.claimed_by left join quest.guilds g on g.id = c.guild_id
         cross join lateral (select quest.may_rescue(me, r.who) as can) a
   where r.org_id = quest.org_of(me.guild_id) and quest.can(me, 'reschedules') and ((r.status = 'open' and r.off_at > now()) or (r.status = 'submitted' and (me.role = 'admin' or r.claimed_by = me.id)) or (r.status = 'done' and r.reviewed_at > now() - interval '7 days')
          or (r.status = 'closed' and (me.role = 'admin' or r.posted_by = me.id) and r.submitted_at >= quest.king_start()))
$f$;
-- Everything that happens to one. review is the owner's, and so are post and remove, except that a Guildmaster the owner picked can post and take down their own; submit and back are the hero's. Nobody claims one: it's open to everyone until the first person
-- sets the new appointment (submit). back leaves a note about a try, and the order stays up.
-- close is for a customer who can't do another day for now: it comes off the board, pays the hero 25 XP and 25 gold for the call right away, and the owner can put it back up (reopen; the 25 stays paid).
-- Every morning at 7 whatever is still open is wiped off the board (off_at). One that's turned in waits for the owner as long as it takes. Putting back a wiped order, or one closed before
-- the last wipe, sends it out as a new order, so the day it was on the board keeps its own result in the Reports.
create or replace function quest.rescue_api(me quest.players, act text, p_id int, b jsonb) returns jsonb language plpgsql as $f$
declare r quest.rescues; v_url text; v_who text; v_at timestamptz; v_note text := left(trim(coalesce(b->>'note', '')), 1000); v_name text; v_tip boolean;
begin
  if (act in ('review', 'reopen') and me.role <> 'admin') or (act in ('post', 'remove') and not quest.may_order(me)) then raise exception '[403] Only the owner can do that'; end if;
  if act = 'post' then
    v_url := left(trim(coalesce(b->>'link_url', '')), 1000); v_who := coalesce(nullif(b->>'who', ''), 'all');
    if v_url = '' then raise exception '[400] Add the link to the lead'; end if;
    if v_url !~* '^https?://' then raise exception '[400] Link must start with http:// or https://'; end if;
    if v_who not in ('all', 'sets', 'confirms') then raise exception '[400] Pick who can answer it'; end if;
    if trim(coalesce(b->>'due_at', '')) <> '' then
      v_at := quest.tots(b->>'due_at');
      if v_at is null then raise exception '[400] That deadline doesn''t look like a date'; end if;
      if v_at <= now() then raise exception '[400] That deadline has already passed'; end if;
    end if;
    perform pg_advisory_xact_lock(hashtext('quest.rescues'));
    if exists (select 1 from quest.rescues where org_id = quest.org_of(me.guild_id) and link_url = v_url and (status = 'submitted' or (status = 'open' and off_at > now()))) then
      raise exception '[409] That lead is already up'; end if;
    insert into quest.rescues(org_id, link_url, lead, town, note, who, due_at, posted_by, off_at) values (quest.org_of(me.guild_id), v_url,
      left(coalesce(nullif(trim(coalesce(b->>'lead', '')), ''), substring(v_url from '(?i)[?&]custid=(\d+)'), ''), 40), left(regexp_replace(trim(coalesce(b->>'town', '')), '\s+', ' ', 'g'), 60), v_note, v_who, v_at, me.id, quest.king_ends()) returning * into r;
    insert into quest.events(kind, player_id, text) values ('u_post', me.id, case when me.role = 'admin' then 'New orders from the King went up' else me.name || ' sent out an order' end);
    return jsonb_build_object('ok', true, 'id', r.id);
  end if;
  select * into r from quest.rescues where id = p_id and org_id = quest.org_of(me.guild_id) for update;
  if r.id is null or r.status = 'removed' then raise exception '[404] That lead was taken down'; end if;
  select name into v_name from quest.players where id = r.claimed_by;
  if act = 'claim' then   -- only a page opened before this changed still asks
    raise exception '[409] Nobody has to claim these now. Refresh the page and go for it';
  elsif act in ('submit', 'back', 'close') then
    if quest.boss(me) then raise exception '[400] Admins post these; heroes and Guildmasters carry them out'; end if;
    if not quest.can(me, 'reschedules') then raise exception '[403] The King''s orders aren''t open to you'; end if;
    if not quest.may_rescue(me, r.who) then raise exception '[403] This one is for the %', case r.who when 'sets' then 'setters' else 'confirmers' end; end if;
    if r.status <> 'open' then raise exception '[409] %', case when r.status = 'closed' then 'That order is already off the board' when r.claimed_by = me.id then 'You already turned this one in' else coalesce(v_name, 'Someone') || ' already set this appointment' end; end if;
    if r.off_at <= now() then raise exception '[409] The board was cleared at 7 this morning, and this order went with it. Ask the King to put it back up'; end if;
    if act = 'submit' then
      v_at := quest.tots(b->>'new_at');
      if v_at is null then raise exception '[400] Add the new appointment''s date and time'; end if;
      if v_at <= now() then raise exception '[400] The new appointment has to be in the future'; end if;
      update quest.rescues set status = 'submitted', claimed_by = me.id, claimed_at = now(), new_at = v_at, proof = v_note, feedback = '', submitted_at = now() where id = r.id;
      insert into quest.events(kind, player_id, text) values ('u_submit', me.id, me.name || ' carried out the King''s order');
    elsif act = 'close' then
      if v_note = '' then raise exception '[400] Say what the customer told you'; end if;
      update quest.rescues set status = 'closed', claimed_by = me.id, claimed_at = now(), submitted_at = now() where id = r.id;
      v_tip := quest.call_pays(me, r);
      insert into quest.rescue_tries(rescue_id, player_id, kind, note, paid) values (r.id, me.id, 'closed', v_note, v_tip);
      if v_tip then
        insert into quest.xp_log(player_id, amount, gold, reason) values (me.id, 25, 25, 'King''s call: ' || coalesce(nullif('lead ' || r.lead, 'lead '), 'number ' || r.id));
        perform quest.share_xp(me.id, 25);
      end if;
      insert into quest.events(kind, player_id, text) values ('u_close', me.id, me.name || ' took ' || coalesce(nullif('lead ' || r.lead, 'lead '), 'an order') || ' off the board with no new appointment' || case when v_tip then ' (+25 XP and 25 gold)' else '' end);
      return jsonb_build_object('ok', true, 'paid', v_tip);
    else
      if v_note = '' then raise exception '[400] Say what you tried, so the others know'; end if;
      insert into quest.rescue_tries(rescue_id, player_id, kind, note) values (r.id, me.id, 'tried', v_note);
    end if;
  elsif act = 'review' then
    if r.status <> 'submitted' then raise exception '[400] Nothing to approve on this one'; end if;
    if coalesce((b->>'approve')::boolean, false) then
      update quest.rescues set status = 'done', feedback = v_note, reviewed_at = now() where id = r.id;
      insert into quest.xp_log(player_id, amount, gold, reason) values (r.claimed_by, r.xp, r.gold, 'King''s order: ' || coalesce(nullif('lead ' || r.lead, 'lead '), 'number ' || r.id));
      perform quest.share_xp(r.claimed_by, r.xp);
      insert into quest.events(kind, player_id, text) values ('u_paid', r.claimed_by, v_name || ' saved an appointment (+' || r.xp || ' XP and ' || r.gold || ' gold)');
    else
      insert into quest.rescue_tries(rescue_id, player_id, kind, note) values (r.id, r.claimed_by, 'rejected', v_note);
      insert into quest.events(kind, player_id, text) values ('u_reject', r.claimed_by, 'The King sent an order back to ' || v_name);
      update quest.rescues set status = 'open', claimed_by = null, claimed_at = null, new_at = null, proof = '', submitted_at = null, up_at = now(), off_at = quest.king_ends() where id = r.id;   -- up for everyone again
    end if;
  elsif act = 'reopen' then
    if r.status <> 'closed' and not (r.status = 'open' and r.off_at <= now()) then raise exception '[400] That order isn''t off the board'; end if;
    perform pg_advisory_xact_lock(hashtext('quest.rescues'));
    if exists (select 1 from quest.rescues where org_id = r.org_id and link_url = r.link_url and (status = 'submitted' or (status = 'open' and off_at > now()))) then raise exception '[409] That lead is already up'; end if;
    if r.status = 'open' or r.submitted_at < quest.king_start() then
      insert into quest.rescues(org_id, link_url, lead, town, note, who, due_at, posted_by, off_at)
        values (r.org_id, r.link_url, r.lead, r.town, r.note, r.who, case when r.due_at > now() then r.due_at end, me.id, quest.king_ends());
    else
      update quest.rescues set status = 'open', claimed_by = null, claimed_at = null, submitted_at = null, due_at = case when due_at > now() then due_at end, up_at = now(), off_at = quest.king_ends() where id = r.id;
    end if;
  elsif act = 'remove' then
    if r.status = 'done' then raise exception '[400] This one is already paid'; end if;
    if r.status = 'open' and r.off_at <= now() then raise exception '[400] The 7 am wipe already took this one off the board'; end if;
    if me.role <> 'admin' and (r.posted_by is distinct from me.id or r.status <> 'open') then raise exception '[403] You can only take down your own orders, before someone turns them in'; end if;
    update quest.rescues set status = 'removed' where id = r.id;
  end if;
  return jsonb_build_object('ok', true);
end $f$;
-- The Guildmaster's share: when a hero earns XP, their guild's Guildmaster gets gm_share percent of it on top. The hero's own pay
-- never changes, and gold isn't shared. skip = people already paid for the same thing (a limited quest pays its whole group).
create or replace function quest.share_xp(pid uuid, amt int, skip uuid[] default '{}') returns void language sql as $f$
  insert into quest.xp_log(player_id, amount, gold, reason)
    select m.id, round(amt * g.gm_share / 100.0)::int, 0, 'Guild share: ' || h.name
      from quest.players h join quest.guilds g on g.id = h.guild_id join quest.players m on m.guild_id = g.id
     where h.id = pid and h.role = 'player' and m.role = 'gm' and m.active and not m.id = any(coalesce(skip, '{}')) and round(amt * g.gm_share / 100.0) > 0
$f$;
-- Yesterday's Hunt: the recap a hero gets the first time they're here after a board day ends. It covers the last board day in
-- the past week on which anyone in their org brought something in, so Monday morning shows Friday if nobody worked the weekend.
create or replace function quest.recap_day(p quest.players) returns date language sql stable as $f$
  select max(d) from (
    select t.board_day as d from quest.bounty_turnins t join quest.players h on h.id = t.player_id join quest.guilds g on g.id = h.guild_id
     where g.org_id = quest.org_of(p.guild_id) and h.role <> 'admin' and t.status in ('pending', 'approved')
    union all
    select quest.board_day(x.created_at) from quest.xp_log x join quest.players h on h.id = x.player_id join quest.guilds g on g.id = h.guild_id
     where g.org_id = quest.org_of(p.guild_id) and h.role <> 'admin' and x.quest_id is not null and x.created_at > now() - interval '9 days') z
   where d < quest.board_day() and d >= quest.board_day() - 7
$f$;
-- One board day: the hero's own results and the leaderboard for the whole org. Bounties count on the day they were turned in,
-- even if they were approved the next morning; quests on the day they were approved. The leaderboard goes by paid bounties, then
-- quests. It leaves out XP on purpose: what someone earned is only for them and whoever runs their guild.
create or replace function quest.recap(p quest.players, p_day date) returns jsonb language sql stable as $f$
  with hs as (select h.*, g.name as guild from quest.players h join quest.guilds g on g.id = h.guild_id where g.org_id = quest.org_of(p.guild_id) and h.role <> 'admin' and h.active),
  bt as (select t.player_id, count(*) filter (where t.status = 'approved')::int as n, count(*) filter (where t.status = 'pending')::int as wait,
                coalesce(sum(t.xp) filter (where t.status = 'approved'), 0)::int as xp, coalesce(sum(t.gold) filter (where t.status = 'approved'), 0)::int as gold
           from quest.bounty_turnins t where t.board_day = p_day and t.status in ('approved', 'pending') group by 1),
  qs as (select x.player_id, count(*)::int as n, sum(x.amount)::int as xp, sum(x.gold)::int as gold, jsonb_agg(k.title order by x.created_at) as titles
           from quest.xp_log x join quest.quests k on k.id = x.quest_id
          where x.created_at > p_day::timestamptz - interval '1 day' and x.created_at < p_day::timestamptz + interval '3 days' and quest.board_day(x.created_at) = p_day group by 1),
  lb as (select hs.id, hs.name, hs.guild, hs.class, hs.border, coalesce(bt.n, 0) as bounties, coalesce(bt.wait, 0) as waiting, coalesce(qs.n, 0) as quests, bb.player_id is not null as bonus,
                rank() over (order by coalesce(bt.n, 0) desc, coalesce(qs.n, 0) desc)::int as rank
           from hs left join bt on bt.player_id = hs.id left join qs on qs.player_id = hs.id
           left join quest.board_bonuses bb on bb.player_id = hs.id and bb.board_day = p_day
          where bt.player_id is not null or qs.player_id is not null)
  select jsonb_build_object('day', p_day, 'yesterday', p_day = quest.board_day() - 1,
    'board', coalesce((select jsonb_agg(to_jsonb(lb) order by lb.rank, lb.name) from lb), '[]'::jsonb),
    'bounties', (select coalesce(sum(lb.bounties), 0) from lb), 'quests', (select coalesce(sum(lb.quests), 0) from lb),
    'me', case when p.role <> 'admin' then jsonb_build_object(
      'rank', (select lb.rank from lb where lb.id = p.id),
      'bounties', coalesce((select bt.n from bt where bt.player_id = p.id), 0), 'waiting', coalesce((select bt.wait from bt where bt.player_id = p.id), 0),
      'quests', coalesce((select qs.titles from qs where qs.player_id = p.id), '[]'::jsonb),
      'bonus', exists (select 1 from quest.board_bonuses bb where bb.player_id = p.id and bb.board_day = p_day),
      -- more paid bounties than on any day before it, once there is a day to beat
      'best', coalesce((select bt.n from bt where bt.player_id = p.id), 0) > (select max(z.n) from (select count(*) as n from quest.bounty_turnins t
                 where t.player_id = p.id and t.status = 'approved' and t.board_day < p_day group by t.board_day) z),
      'xp', coalesce((select bt.xp from bt where bt.player_id = p.id), 0) + coalesce((select qs.xp from qs where qs.player_id = p.id), 0)
          + coalesce((select bb.xp from quest.board_bonuses bb where bb.player_id = p.id and bb.board_day = p_day), 0),
      'gold', coalesce((select bt.gold from bt where bt.player_id = p.id), 0) + coalesce((select qs.gold from qs where qs.player_id = p.id), 0)
          + coalesce((select bb.gold from quest.board_bonuses bb where bb.player_id = p.id and bb.board_day = p_day), 0)
          + coalesce((select sum(sr.gold) from quest.streak_rewards sr where sr.player_id = p.id and sr.board_day = p_day), 0)) end)
$f$;

create or replace function quest.state(me quest.players) returns jsonb language sql stable as $f$
with xp as (
  select x.player_id, sum(x.amount)::int as xp, sum(x.gold)::int as gold,
         coalesce(sum(x.amount) filter (where x.created_at > now() - interval '7 days'), 0)::int as week,
         count(*) filter (where x.quest_id is not null)::int as quests,
         count(*) filter (where k.elite)::int as elites,
         count(*) filter (where x.bounty_id is not null)::int as bounties
  from quest.xp_log x left join quest.quests k on k.id = x.quest_id
  group by x.player_id)
select jsonb_build_object(
  'me', quest.pub(me) || jsonb_build_object('board', me.board, 'off', me.off_parts, 'orders', quest.may_order(me),
          -- the day a recap can be shown for, and whether this hero still has to see it (not for a day before they joined)
          'recap', (select jsonb_build_object('day', d, 'due', d > coalesce(me.recap_seen, quest.board_day(me.created_at) - 1)) from quest.recap_day(me) d where d is not null),
          -- a Guildmaster's cut of what their guild earns: the percent, and what it has brought them so far
          'share', (select jsonb_build_object('pct', gs.gm_share, 'xp', (select coalesce(sum(x.amount), 0) from quest.xp_log x where x.player_id = me.id and x.reason like 'Guild share:%'))
             from quest.guilds gs where gs.id = me.guild_id and me.role = 'gm' and gs.gm_share > 0),
          'titles', coalesce((select jsonb_agg(jsonb_build_object('title', ti.title, 'seen', ti.seen, 'at', ti.earned_at, 'quest', tk.title) order by ti.earned_at desc, ti.title)
             from quest.titles ti left join quest.quests tk on tk.id = ti.quest_id where ti.player_id = me.id), '[]'::jsonb),
          'borders', to_jsonb(me.borders),
          'streak', quest.streak(me.id) || jsonb_build_object('rewards', coalesce((select jsonb_agg(to_jsonb(sr) - 'player_id' order by sr.created_at desc)
             from quest.streak_rewards sr where sr.player_id = me.id and sr.created_at > now() - interval '30 days'), '[]'::jsonb))),
  'players', coalesce((
     select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'class', p.class,
              'title', coalesce(p.title,''), 'active', p.active,
              'guild_id', p.guild_id, 'border', p.border,
              'board', case when me.role <> 'player' then p.board end,
              'board_id', case when me.role <> 'player' then quest.board_of(p) end,
              'off', case when me.role <> 'player' then p.off_parts end, 'orders', case when me.role = 'admin' then p.posts_orders end,
              'last_seen', case when me.role <> 'player' then p.last_seen end,
              'xp', coalesce(x.xp,0), 'gold', coalesce(x.gold,0), 'week', coalesce(x.week,0),
              'quests', coalesce(x.quests,0), 'elites', coalesce(x.elites,0),
              'bounties', coalesce(x.bounties,0), 'streak', quest.streak(p.id)) order by p.created_at)
     from quest.players p left join xp x on x.player_id = p.id
     where (p.active or me.role <> 'player') and quest.sees(me, p.guild_id)), '[]'::jsonb),
  'crowns', quest.crowns(quest.org_of(me.guild_id)),
  'rescues', quest.rescue_list(me),
  'org', (select jsonb_build_object('id', o.id, 'name', o.name) from quest.orgs o where o.id = quest.org_of(me.guild_id)),
  -- where a Guildmaster can send a new quest: the guilds in their org, and whether each has the Quest Log
  'org_guilds', case when me.role <> 'player' then coalesce((select jsonb_agg(jsonb_build_object('id', og.id, 'name', og.name, 'quests', quest.has(og.id, 'quests'),
      'owner', exists (select 1 from quest.players a where a.guild_id = og.id and a.role = 'admin' and a.active)) order by og.id)
     from quest.guilds og where og.org_id = quest.org_of(me.guild_id)), '[]'::jsonb) end,
  'guilds', (select jsonb_agg(jsonb_build_object('id', gu.id, 'org_id', gu.org_id, 'name', gu.name, 'features', gu.features, 'quest_xp', gu.quest_xp, 'quest_gold', gu.quest_gold)
             || case when me.role <> 'player' then jsonb_build_object('gm_share', gu.gm_share) else '{}'::jsonb end order by gu.id) from quest.guilds gu
             where quest.sees(me, gu.id)),
  -- a hero sees the one board they're on, unless their access is switched off; Guildmasters see all of their guild's boards; what was turned in is only for the hero who brought it and the Guildmasters.
  -- dups: for a Guildmaster, who else turned in the same one (by name or link), at any time
  'board', jsonb_build_object('day', quest.board_day(), 'ends_at', quest.board_ends()),
  'bounties', coalesce((select jsonb_agg(case when me.role = 'player' then to_jsonb(bo) - 'name' else to_jsonb(bo) end order by bo.guild_id, bo.main desc, bo.id) from quest.bounties bo
                        where (bo.main or bo.active) and case when me.role <> 'player' then quest.runs(me, bo.guild_id) else quest.can(me, 'bounties') and bo.id = quest.board_of(me) end), '[]'::jsonb),
  'turnins', coalesce((
     select jsonb_agg(to_jsonb(z) || case when me.role <> 'player' and z.status = 'pending' then jsonb_build_object('dups', coalesce((
              select jsonb_agg(jsonb_build_object('name', dp.name, 'status', d.status, 'submitted_at', d.submitted_at) order by d.submitted_at)
                from quest.bounty_turnins d join quest.players dp on dp.id = d.player_id
               where d.bounty_id = z.bounty_id and d.id <> z.id and d.status in ('pending', 'approved')
                 and ((quest.name_key(z.target) <> '' and quest.name_key(d.target) = quest.name_key(z.target)) or (z.link_url <> '' and d.link_url = z.link_url))), '[]'::jsonb)) else '{}'::jsonb end
              order by z.submitted_at desc, z.id desc)
     from (select t.*, bo.title as bounty, bo.guild_id, bo.main from quest.bounty_turnins t join quest.bounties bo on bo.id = t.bounty_id
            where case when me.role <> 'player' then quest.runs(me, bo.guild_id) else t.player_id = me.id end and t.status <> 'withdrawn'
            order by (t.status = 'pending') desc, t.submitted_at desc limit 600) z), '[]'::jsonb),
  'board_bonuses', coalesce((
     select jsonb_agg(to_jsonb(bb) order by bb.board_day desc) from quest.board_bonuses bb join quest.players bp on bp.id = bb.player_id
      where bb.board_day > quest.board_day() - 30
        and case when me.role <> 'player' then quest.runs(me, bp.guild_id) else bb.player_id = me.id end), '[]'::jsonb),
  'quests', coalesce((
     select jsonb_agg((to_jsonb(k) - 'scribe_draft') || jsonb_build_object(
              'party', coalesce((select jsonb_agg(qp.player_id) from quest.quest_party qp where qp.quest_id = k.id), '[]'::jsonb),
              'status', coalesce(s.status, 'active'), 'checked', coalesce(s.checked, '[]'::jsonb),
              'note', coalesce(s.note,''), 'feedback', coalesce(s.feedback,''),
              'submitted_by', s.submitted_by, 'submitted_at', s.submitted_at, 'reviewed_at', s.reviewed_at,
              'claimed_by', s.claimed_by, 'claimed_at', s.claimed_at, 'claim_expires_at', s.claim_expires_at,
              'locked', k.prereq_id is not null and coalesce(ps.status,'') <> 'complete',
              'group', case when k.limited then to_jsonb(quest.group_of(k)) end) order by k.sort, k.id)
     from quest.quests k
     left join quest.quest_state s on s.quest_id = k.id
     left join quest.quest_state ps on ps.quest_id = k.prereq_id
     where case when me.role <> 'player' then quest.runs(me, k.guild_id) or (k.limited and k.active and not k.pending and me.id = any(quest.group_of(k)))
                else k.active and not k.pending and (((k.guild_id = me.guild_id or (k.org_wide and quest.org_of(k.guild_id) = quest.org_of(me.guild_id))) and quest.can(me, 'quests')) or (k.limited and me.id = any(quest.group_of(k)))) end), '[]'::jsonb),
  'events', coalesce((
     select jsonb_agg(to_jsonb(e) order by e.created_at desc)
     from (select v.* from (
             select e0.id, e0.kind, e0.text, e0.created_at, e0.player_id, e0.quest_id, coalesce(e0.guild_id, ep.guild_id, ek.guild_id) as guild_id, coalesce(ek.org_wide, false) as org_wide
               from quest.events e0 left join quest.players ep on ep.id = e0.player_id left join quest.quests ek on ek.id = e0.quest_id) v
            where (v.guild_id is null or quest.sees(me, v.guild_id) or (v.org_wide and quest.org_of(v.guild_id) = quest.org_of(me.guild_id)))
              and (v.kind not in ('b_submit', 'b_reject', 'b_refund', 'u_reject', 'u_close') or v.player_id = me.id or me.role <> 'player')
              and (v.kind not in ('reward', 'delivered') or not exists (select 1 from quest.rewards r where position(r.title in v.text) > 0 and not quest.sees_reward(me, r.level)))
            order by v.created_at desc, v.id desc limit case when quest.boss(me) then 160 else 60 end) e), '[]'::jsonb),
  'abilities', coalesce((select jsonb_agg(to_jsonb(a) order by a.class, a.tier, a.sort) from quest.abilities a), '[]'::jsonb),
  'picks', coalesce((select jsonb_agg(jsonb_build_object('player_id', pa.player_id, 'class', pa.class, 'tier', pa.tier, 'key', pa.ability_key))
                     from quest.player_abilities pa join quest.players pp on pp.id = pa.player_id
                     where quest.sees(me, pp.guild_id)), '[]'::jsonb),
  'rewards', coalesce((select jsonb_agg(to_jsonb(r) order by r.level) from quest.rewards r where r.active and quest.can(me, 'rewards') and quest.sees_reward(me, r.level)), '[]'::jsonb),
  'rewards_hidden', (select count(*) from quest.rewards r where r.active and quest.can(me, 'rewards') and not quest.sees_reward(me, r.level)),
  -- when the hero's next free spin is ready (null = ready now): 8 hours after their last one
  'free_next', (select max(f.created_at) + interval '8 hours' from quest.xp_log f where f.player_id = me.id
                  and f.reason = 'Shop: free daily spin' and f.created_at > now() - interval '8 hours'),
  'gear', coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at desc) from quest.gear g where g.player_id = me.id), '[]'::jsonb),
  'exp', (select jsonb_build_object('vorrak', count(*) filter (where x.reason like 'Expedition: defeated Vorrak%'),
                                    'nythraal', count(*) filter (where x.reason like 'Expedition: defeated Ny%'),
                                    'hrimvoss', count(*) filter (where x.reason like 'Expedition: defeated Hrimvoss%'), 'act3', quest.act3_live(), 'all', me.role = 'admin', 'tokens', quest.tokens(me))
          from quest.xp_log x where x.player_id = me.id and x.reason like 'Expedition:%'),
  'raid', quest.raid_window() || quest.raid_today(me.id) || jsonb_build_object('back', quest.raid_back(me.id),
     'kills', (select count(*) from quest.raid_loot l where l.player_id = me.id)),
  'reward_claims', coalesce((select jsonb_agg(to_jsonb(c) order by c.claimed_at desc) from quest.reward_claims c
                             where c.player_id = me.id or quest.runs(me, (select guild_id from quest.players where id = c.player_id)) and quest.boss(me)), '[]'::jsonb),
  'scribe_left', case when me.role <> 'player' then quest.scribe_limit(me) - quest.scribe_used(me) end,
  'now', now())
$f$;

-- A claim that runs out before the quest is turned in puts the quest back on the board, objectives reset.
-- Runs at the start of every signed-in call, so no scheduler is needed.
create or replace function quest.expire_claims() returns void language plpgsql as $f$
declare r record;
begin
  for r in select s.quest_id, s.claimed_by, s.claim_expires_at, k.title, coalesce(p.name, 'A hero') as who
             from quest.quest_state s join quest.quests k on k.id = s.quest_id left join quest.players p on p.id = s.claimed_by
            where s.claimed_by is not null and s.status in ('active', 'rejected') and s.claim_expires_at <= now()
            for update of s skip locked loop
    update quest.quest_state set claimed_by = null, claimed_at = null, claim_expires_at = null, status = 'active',
      checked = '[]', note = '', feedback = '', updated_at = now() where quest_id = r.quest_id;
    insert into quest.events(kind, player_id, quest_id, text, created_at)
      values ('expired', r.claimed_by, r.quest_id, r.who || '''s claim on ' || r.title || ' ran out. The quest is up for grabs again.', r.claim_expires_at);
  end loop;
end $f$;

create or replace function quest.api(p_token text, p_method text, p_path text, b jsonb) returns jsonb
language plpgsql as $f$
declare v_run bigint;
  me quest.players; p quest.players; k quest.quests; s quest.quest_state; bo quest.bounties; bt quest.bounty_turnins; v_guild int; v_day date; v_slot_no int;
  m text[]; party uuid[]; ids uuid[]; n int; i int; qid int; arr jsonb; objs jsonb;
  g quest.gear; v_r numeric; v_slot text; v_rar text; v_roll jsonb;
  tok text; v_name text; v_pin text; v_role text; v_amt int; v_gold int; v_reason text; v_url text; v_pre int; names text; v_ids bigint[];
  classes text[] := array['warrior','paladin','mage','rogue','ranger','priest','druid','shaman','warlock','monk'];
begin
  b := coalesce(b, '{}'::jsonb);
  p_path := coalesce(nullif(rtrim(p_path, '/'), ''), '/');
  if p_path in ('/', '/health') then return jsonb_build_object('ok', true, 'service', 'mediaminded-quest'); end if;

  -- ---------- sign in ----------
  if p_method = 'POST' and p_path = '/login' then
    v_name := quest.name_key(b->>'name'); v_pin := coalesce(b->>'pin', '');
    if v_name = '' or v_pin = '' then raise exception '[400] Enter your name and PIN'; end if;
    select * into p from quest.players where name_key = v_name;
    if p.id is null or (not p.active and p.suspend_note = '') then
      return jsonb_build_object('_status', 401, 'error', 'That name and PIN do not match');
    end if;
    if p.locked_until > now() then raise exception '[429] Too many wrong PINs. Try again in 15 minutes.'; end if;
    if crypt(v_pin, p.pin_hash) <> p.pin_hash then
      update quest.players set
        locked_until  = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' else null end,
        failed_logins = case when failed_logins + 1 >= 5 then 0 else failed_logins + 1 end
      where id = p.id;
      return jsonb_build_object('_status', 401, 'error', 'That name and PIN do not match');
    end if;
    if not p.active then raise exception '[403] %', p.suspend_note; end if;   -- only with the right PIN, so nobody else can find out
    tok := translate(encode(gen_random_bytes(32), 'base64'), '+/=', '-_');
    update quest.players set failed_logins = 0, locked_until = null, last_seen = now() where id = p.id;
    insert into quest.sessions(token_hash, player_id, expires_at)
      values (encode(digest(tok, 'sha256'), 'hex'), p.id, now() + interval '30 days');
    delete from quest.sessions where expires_at < now();
    return jsonb_build_object('token', tok, 'me', quest.pub(p));
  end if;

  -- ---------- everything else needs a session ----------
  select pl.* into me from quest.sessions se join quest.players pl on pl.id = se.player_id
   where se.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and se.expires_at > now() and pl.active;
  if me.id is null then raise exception '[401] Session expired, sign in again'; end if;
  update quest.players set last_seen = now() where id = me.id and (last_seen is null or last_seen < now() - interval '1 minute');
  perform quest.expire_claims();
  if p_path like '/admin/quests%' then p_path := '/master' || substr(p_path, 7); end if;   -- the old address, for pages opened before 2026-12-19

  if p_method = 'POST' and p_path = '/logout' then
    delete from quest.sessions where token_hash = encode(digest(p_token, 'sha256'), 'hex');
    return jsonb_build_object('ok', true);
  end if;
  if p_method = 'GET' and p_path = '/state' then return quest.state(me); end if;

  if p_method = 'POST' and p_path = '/me' then
    if (b->>'class') is not null and not ((b->>'class') = any(classes)) then raise exception '[400] Unknown class'; end if;
    if (b->>'class') is not null and (b->>'class') is distinct from me.class then
      update quest.players set class = b->>'class' where id = me.id;
      insert into quest.events(kind, player_id, text) values ('class', me.id, me.name || ' became a ' || initcap(b->>'class'));
    end if;
    return jsonb_build_object('ok', true);
  end if;

  -- ---------- titles: wear any one you've earned, or none ----------
  if p_method = 'POST' and p_path = '/me/title' then
    v_name := coalesce(b->>'title', '');
    if v_name <> '' and not exists (select 1 from quest.titles where player_id = me.id and title = v_name) then raise exception '[403] You have not earned that title'; end if;
    update quest.players set title = v_name where id = me.id;
    update quest.titles set seen = true where player_id = me.id and title = v_name;
    return jsonb_build_object('ok', true);
  end if;
  if p_method = 'POST' and p_path = '/me/border' then   -- any border they earned, or '' for the plain gold ring
    v_name := coalesce(b->>'border', '');
    if v_name <> '' and not v_name = any(me.borders) then raise exception '[403] You have not earned that border'; end if;
    update quest.players set border = v_name where id = me.id;
    return jsonb_build_object('ok', true);
  end if;
  if p_method = 'POST' and p_path = '/me/titles/seen' then
    update quest.titles set seen = true where player_id = me.id and not seen;
    return jsonb_build_object('ok', true);
  end if;

  -- ---------- Yesterday's Hunt ----------
  if p_method = 'GET' and p_path = '/recap' then
    v_day := quest.recap_day(me);
    if v_day is null then raise exception '[404] No hunts in the past week'; end if;
    return quest.recap(me, v_day);
  end if;
  if p_method = 'POST' and p_path = '/me/recap/seen' then
    update quest.players set recap_seen = greatest(recap_seen, quest.recap_day(me)) where id = me.id;
    return jsonb_build_object('ok', true);
  end if;

  -- ---------- skill tree: one ability per tier for your current class; permanent ----------
  if p_method = 'POST' and p_path = '/me/abilities' then
    if me.class is null then raise exception '[400] Pick a class first'; end if;
    select tier, name into i, v_name from quest.abilities where key = coalesce(b->>'key', '') and class = me.class;
    if v_name is null then raise exception '[400] That ability is not in the % skill tree', initcap(me.class); end if;
    if quest.level((select sum(amount) from quest.xp_log where player_id = me.id)) < i then
      raise exception '[403] Reach level % to learn this ability', i;
    end if;
    if exists (select 1 from quest.abilities a where a.class = me.class and a.tier < i
                and not exists (select 1 from quest.player_abilities pa where pa.player_id = me.id and pa.class = me.class and pa.tier = a.tier)) then
      raise exception '[400] Learn your earlier abilities first';
    end if;
    insert into quest.player_abilities(player_id, class, tier, ability_key) values (me.id, me.class, i, b->>'key') on conflict do nothing;
    if not found then raise exception '[400] You already chose your level % ability', i; end if;
    insert into quest.events(kind, player_id, text) values ('ability', me.id, me.name || ' learned ' || v_name || '!');
    return jsonb_build_object('ok', true);
  end if;

  -- PINs are set only by the Guildmaster (Guild Hall -> Players); heroes cannot change their own.
  if p_method = 'POST' and p_path = '/me/pin' then
    raise exception '[403] Only the Guildmaster can change PINs';
  end if;

  -- ---------- Expedition: each run. No id starts one, for a token; with an id it checks in or ends. The owner's Reports show them. ----------
  if p_method = 'POST' and p_path = '/me/expedition/run' then
    if not quest.can(me, 'expedition') then raise exception '[403] The Expedition is not open to you'; end if;
    if coalesce(b->>'id', '') = '' then
      perform 1 from quest.players where id = me.id for update;
      select e.id into v_run from quest.exp_runs e where e.player_id = me.id and e.result = 'playing' and e.started_at > now() - interval '3 seconds' order by e.id desc limit 1;   -- a double click is one run
      if v_run is null then
        if quest.toint(b->>'map', 1, 3, 1) = 3 and not quest.act_open(me, 3) then raise exception '[403] The Dead Air Peaks are still hidden in the clouds'; end if;   -- before a token is spent
        if (quest.tokens(me)->>'have')::int < 1 then return jsonb_build_object('ok', false, 'tokens', quest.tokens(me)); end if;
        update quest.exp_runs set result = 'quit' where player_id = me.id and result = 'playing';
        insert into quest.exp_runs(player_id, map) values (me.id, quest.toint(b->>'map', 1, 3, 1)) returning id into v_run;
      end if;
      return jsonb_build_object('ok', true, 'id', v_run, 'tokens', quest.tokens(me));
    end if;
    update quest.exp_runs set secs = secs + least(75, greatest(0, extract(epoch from now() - last_at)))::int, last_at = now(), stop = greatest(stop, quest.toint(b->>'stop', 0, 5, 0)),
        result = case when b->>'result' in ('won', 'lost', 'quit') then b->>'result' else result end
      where id::text = b->>'id' and player_id = me.id and result = 'playing';
    return jsonb_build_object('ok', found);
  end if;

  -- ---------- Expedition: bank the run's gold, only when the boss is beaten ----------
  -- The game runs in the browser, so the server caps each payout (200 gold in Act I, 400 in Act II, 600 in Act III) and pays each run once. No run, no pay: a run is what a token buys.
  -- Every win is logged (even at 0 gold): the first Vorrak win unlocks Map 2.
  if p_method = 'POST' and p_path = '/me/expedition' then
    if not quest.can(me, 'expedition') then raise exception '[403] The Expedition is not open to you'; end if;
    if coalesce(b->>'won', '') <> 'true' then raise exception '[400] Gold is only saved when you defeat the boss'; end if;
    perform 1 from quest.players where id = me.id for update;
    update quest.exp_runs set secs = secs + case when result = 'playing' then least(75, greatest(0, extract(epoch from now() - last_at)))::int else 0 end, last_at = now(), stop = 5, result = 'won', banked = true
     where id = (select max(id) from quest.exp_runs where player_id = me.id) and result in ('playing', 'won') and not banked;   -- the game may have reported the win a moment earlier
    if not found then raise exception '[403] This win has no expedition behind it, so it can''t be paid'; end if;
    if coalesce(b->>'map', '1') = '3' then
      if not quest.act_open(me, 3) then raise exception '[403] Defeat Ny''thraal once to unlock The Dead Air Peaks'; end if;
      if not exists (select 1 from quest.exp_runs where id = (select max(id) from quest.exp_runs where player_id = me.id) and map = 3) then raise exception '[403] This expedition was in another act'; end if;
      v_gold := quest.toint(b->>'gold', 0, 600, 0);
      insert into quest.xp_log(player_id, amount, gold, reason) values (me.id, 0, v_gold, 'Expedition: defeated Hrimvoss, the Voice on Hold');
      if quest.act3_live() then insert into quest.events(kind, player_id, text) values ('expedition', me.id, me.name || ' defeated Hrimvoss in The Dead Air Peaks and banked ' || v_gold || ' gold!'); end if;   -- no news from the preview
    elsif coalesce(b->>'map', '1') = '2' then
      if not quest.act_open(me, 2) then
        raise exception '[403] Defeat Vorrak once to unlock The Sunken Archive';
      end if;
      v_gold := quest.toint(b->>'gold', 0, 400, 0);
      insert into quest.xp_log(player_id, amount, gold, reason) values (me.id, 0, v_gold, 'Expedition: defeated Ny''thraal, the Endless Meeting');
      insert into quest.events(kind, player_id, text) values ('expedition', me.id, me.name || ' defeated Ny''thraal in The Sunken Archive and banked ' || v_gold || ' gold!');
    else
      v_gold := quest.toint(b->>'gold', 0, 200, 0);
      insert into quest.xp_log(player_id, amount, gold, reason) values (me.id, 0, v_gold, 'Expedition: defeated Vorrak, the Burnout Demon');
      insert into quest.events(kind, player_id, text) values ('expedition', me.id, me.name || ' defeated Vorrak and banked ' || v_gold || ' gold!');
    end if;
    return jsonb_build_object('ok', true, 'gold', v_gold);
  end if;

  -- ---------- level rewards: claim once each, after reaching the level ----------
  m := regexp_match(p_path, '^/rewards/([a-z0-9_-]+)/claim$');
  if p_method = 'POST' and m is not null then
    if me.role <> 'player' then raise exception '[400] Rewards are for the heroes'; end if;
    if not quest.can(me, 'rewards') then raise exception '[403] Level rewards are not open to you'; end if;
    select level, title, detail into v_amt, v_name, v_reason from quest.rewards where key = m[1] and active;
    if v_name is null or not quest.sees_reward(me, v_amt) then raise exception '[404] Reward not found'; end if;
    if quest.level((select sum(amount) from quest.xp_log where player_id = me.id)) < v_amt then
      raise exception '[403] Reach level % to claim this reward', v_amt;
    end if;
    insert into quest.reward_claims(player_id, reward_key) values (me.id, m[1]) on conflict do nothing;
    if not found then raise exception '[400] You already claimed this reward'; end if;
    insert into quest.events(kind, player_id, text) values ('reward', me.id, me.name || ' claimed a reward: ' || v_name || '!');
    return jsonb_build_object('ok', true);
  end if;

  -- ---------- shop and gear ----------
  -- A spin costs 100 gold (level 10+), or is the free spin (any level, every 8 hours, harsher odds); it rolls a slot and a rarity
  -- and gives an unopened loot box.
  if p_method = 'POST' and p_path in ('/shop/spin', '/gear/forge') and not quest.can(me, 'shop') then
    raise exception '[403] The Shop is not open to your guild';
  end if;
  if p_method = 'POST' and p_path = '/shop/spin' then
    perform 1 from quest.players where id = me.id for update;   -- one spend at a time per hero
    select coalesce(sum(amount), 0), coalesce(sum(gold), 0) into v_amt, v_gold from quest.xp_log where player_id = me.id;
    v_r := random() * 100;
    if coalesce(b->>'free', '') = 'true' then
      -- a free spin every 8 hours for every hero at any level, with harsher odds (the log keeps its first name, 'free daily spin')
      if exists (select 1 from quest.xp_log where player_id = me.id and reason = 'Shop: free daily spin'
                   and created_at > now() - interval '8 hours') then
        raise exception '[400] Your next free spin is not ready yet. You get one every 8 hours';
      end if;
      v_rar := case when v_r < 55 then 'common' when v_r < 80 then 'uncommon' when v_r < 92 then 'rare' when v_r < 97 then 'epic'
                    when v_r < 99.2 then 'legendary' when v_r < 99.8 then 'radiant' else 'mystique' end;
      insert into quest.xp_log(player_id, amount, gold, reason) values (me.id, 0, 0, 'Shop: free daily spin');
    else
      if quest.level(v_amt) < 10 then raise exception '[403] Gold spins unlock at level 10. Use your free spin'; end if;
      if v_gold < 100 then raise exception '[400] A spin costs 100 gold. You have %', v_gold; end if;
      v_rar := case when v_r < 45 then 'common' when v_r < 72 then 'uncommon' when v_r < 87 then 'rare' when v_r < 95 then 'epic'
                    when v_r < 98.5 then 'legendary' when v_r < 99.7 then 'radiant' else 'mystique' end;
      insert into quest.xp_log(player_id, amount, gold, reason) values (me.id, 0, -100, 'Shop: casino spin');
      v_gold := v_gold - 100;
    end if;
    v_slot := (array['weapon','offhand','head','chest','legs','hands','feet','neck','ring'])[1 + floor(random() * 9)::int];
    insert into quest.gear(player_id, slot, rarity) values (me.id, v_slot, v_rar) returning * into g;
    if v_rar in ('legendary', 'radiant', 'mystique') then
      insert into quest.events(kind, player_id, text) values ('loot', me.id, me.name || ' hit a ' || initcap(v_rar) || ' loot box at the casino!');
    end if;
    return jsonb_build_object('ok', true, 'box', to_jsonb(g), 'gold', v_gold);
  end if;

  -- The Forge: opened, unworn pieces of one rarity become a loot box of the next rarity. It takes three, but ten legendaries
  -- for a radiant and fifteen radiants for a mystique. The new piece's slot is drawn from the melted ones, so all of a kind is a sure thing.
  if p_method = 'POST' and p_path = '/gear/forge' then
    select array_agg(distinct x::bigint) into v_ids
      from jsonb_array_elements_text(case when jsonb_typeof(b->'ids') = 'array' then b->'ids' else '[]'::jsonb end) x where x ~ '^\d{1,18}$';
    if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception '[400] Pick the pieces to melt'; end if;
    perform 1 from quest.gear where id = any(v_ids) and player_id = me.id order by id for update;
    if (select count(*) from quest.gear where id = any(v_ids) and player_id = me.id) <> array_length(v_ids, 1) then raise exception '[404] Item not found'; end if;
    if exists (select 1 from quest.gear where id = any(v_ids) and not opened) then raise exception '[400] Open the loot box first'; end if;
    if exists (select 1 from quest.gear where id = any(v_ids) and equipped is not null) then raise exception '[400] Take it off before forging it'; end if;
    if (select count(distinct rarity) from quest.gear where id = any(v_ids)) <> 1 then raise exception '[400] All the pieces must be the same rarity'; end if;
    select slot, case rarity when 'common' then 'uncommon' when 'uncommon' then 'rare' when 'rare' then 'epic' when 'epic' then 'legendary'
                             when 'legendary' then 'radiant' when 'radiant' then 'mystique' end,
           case rarity when 'legendary' then 10 when 'radiant' then 15 else 3 end
      into v_slot, v_rar, v_amt from quest.gear where id = any(v_ids) order by random() limit 1;
    if v_rar is null then raise exception '[400] Nothing is rarer than a mystique'; end if;
    if array_length(v_ids, 1) <> v_amt then raise exception '[400] The Forge needs exactly % of these', v_amt; end if;
    delete from quest.gear where id = any(v_ids);
    insert into quest.gear(player_id, slot, rarity) values (me.id, v_slot, v_rar) returning * into g;
    return jsonb_build_object('ok', true, 'box', to_jsonb(g));
  end if;

  m := regexp_match(p_path, '^/gear/(\d+)/(open|equip|unequip|sell)$');
  if p_method = 'POST' and m is not null then
    select * into g from quest.gear where id = m[1]::bigint and player_id = me.id for update;
    if g.id is null then raise exception '[404] Item not found'; end if;
    if m[2] = 'open' then
      if g.opened then raise exception '[400] This loot box is already open'; end if;
      v_roll := quest.roll_gear(g.slot, g.rarity);
      update quest.gear set opened = true, opened_at = now(), name = coalesce(nullif(g.name, ''), v_roll->>'name'), stats = v_roll->'stats', special = v_roll->>'special'
       where id = g.id returning * into g;
      if g.rarity in ('legendary', 'radiant', 'mystique') then
        insert into quest.events(kind, player_id, text) values ('loot', me.id, me.name || ' looted ' || g.name || ' (' || initcap(g.rarity) || ')!');
      end if;
      return jsonb_build_object('ok', true, 'item', to_jsonb(g));
    end if;
    if not g.opened then raise exception '[400] Open the loot box first'; end if;
    if m[2] = 'equip' then
      if g.slot = 'ring' then   -- any ring fits either finger: the page says which, else the first free one
        v_slot := coalesce(nullif(b->>'pos', ''), case when g.equipped is not null then g.equipped
          when not exists (select 1 from quest.gear where player_id = me.id and equipped = 'ring1') then 'ring1'
          when not exists (select 1 from quest.gear where player_id = me.id and equipped = 'ring2') then 'ring2' else 'ring1' end);
        if v_slot not in ('ring1', 'ring2') then raise exception '[400] Rings go in ring slot 1 or 2'; end if;
      else v_slot := g.slot; end if;
      update quest.gear set equipped = null where player_id = me.id and equipped = v_slot and id <> g.id;
      update quest.gear set equipped = v_slot where id = g.id;
      return jsonb_build_object('ok', true, 'equipped', v_slot);
    end if;
    if m[2] = 'unequip' then
      update quest.gear set equipped = null where id = g.id;
      return jsonb_build_object('ok', true);
    end if;
    -- sell: some gold back, more for rarer items (well under the spin price on average)
    if g.equipped is not null then raise exception '[400] Take it off before selling it'; end if;
    v_amt := case g.rarity when 'common' then 10 when 'uncommon' then 15 when 'rare' then 25 when 'epic' then 40
                           when 'legendary' then 75 when 'radiant' then 120 else 200 end;
    delete from quest.gear where id = g.id;
    insert into quest.xp_log(player_id, amount, gold, reason) values (me.id, 0, v_amt, 'Shop: sold ' || g.name);
    return jsonb_build_object('ok', true, 'gold', v_amt);
  end if;

  -- ---------- claiming and working a quest ----------
  -- quest_party lists who may claim (empty = anyone). Only the claimer works and turns in the quest.
  m := regexp_match(p_path, '^/quests/(\d+)/(claim|drop|check|submit)$');
  if p_method = 'POST' and m is not null then
    qid := m[1]::int;
    select * into k from quest.quests where id = qid and active and not pending and (guild_id = me.guild_id or quest.runs(me, guild_id) or limited or (org_wide and quest.org_of(guild_id) = quest.org_of(me.guild_id))) for update;
    if k.id is null or (k.limited and k.guild_id <> me.guild_id and not quest.runs(me, k.guild_id) and not (me.id = any(quest.group_of(k)))) then raise exception '[404] Quest not found'; end if;
    if not k.limited and not quest.can(me, 'quests') then raise exception '[403] Quests are not open to you'; end if;
    insert into quest.quest_state(quest_id) values (qid) on conflict do nothing;
    select * into s from quest.quest_state where quest_id = qid for update;
    if k.prereq_id is not null and coalesce((select status from quest.quest_state where quest_id = k.prereq_id), '') <> 'complete' then
      raise exception '[400] This quest is still locked';
    end if;
    -- a limited quest: nobody claims it, the whole group works on it until it ends
    if k.limited then
      if m[2] in ('claim', 'drop') then raise exception '[400] Nobody claims a limited quest. Everyone in it works on it together'; end if;
      if not (me.id = any(quest.group_of(k))) then raise exception '[403] This limited quest is for other heroes'; end if;
      if k.ends_at <= now() then raise exception '[400] Time ran out on this limited quest'; end if;
      if k.starts_at > now() then raise exception '[400] This quest opens at %', quest.ends_text(k.starts_at); end if;
    end if;
    if m[2] = 'claim' then
      if me.role <> 'player' then raise exception '[400] The Guildmaster hands out quests; heroes claim them'; end if;
      select array_agg(player_id) into party from quest.quest_party where quest_id = qid;
      if party is not null and not (me.id = any(party)) then raise exception '[403] This quest is reserved for other heroes'; end if;
      if s.status = 'complete' then raise exception '[400] This quest is already complete'; end if;
      if s.claimed_by = me.id then raise exception '[400] You already claimed this quest'; end if;
      if s.claimed_by is not null then
        raise exception '[409] % already claimed this quest', coalesce((select name from quest.players where id = s.claimed_by), 'Someone');
      end if;
      update quest.quest_state set claimed_by = me.id, claimed_at = now(), claim_expires_at = now() + make_interval(hours => k.claim_hours),
        status = 'active', checked = '[]', note = '', feedback = '', submitted_by = null, submitted_at = null, reviewed_at = null, updated_at = now()
      where quest_id = qid;
      insert into quest.events(kind, player_id, quest_id, text)
        values ('claim', me.id, qid, me.name || ' claimed ' || k.title || ' (' || k.claim_hours || 'h to finish)');
      return jsonb_build_object('ok', true);
    end if;
    if not k.limited and s.claimed_by is distinct from me.id then raise exception '[403] Claim this quest before working on it'; end if;
    if s.status not in ('active', 'rejected') then raise exception '[400] This quest has already been turned in'; end if;
    if m[2] = 'drop' then
      update quest.quest_state set claimed_by = null, claimed_at = null, claim_expires_at = null, status = 'active',
        checked = '[]', note = '', feedback = '', updated_at = now() where quest_id = qid;
      insert into quest.events(kind, player_id, quest_id, text)
        values ('drop', me.id, qid, me.name || ' dropped ' || k.title || '. It is up for grabs again.');
      return jsonb_build_object('ok', true);
    end if;
    n := jsonb_array_length(k.objectives);
    if m[2] = 'check' then
      if coalesce(b->>'index', '') !~ '^\d+$' then raise exception '[400] Unknown objective'; end if;
      i := (b->>'index')::int;
      if i >= n then raise exception '[400] Unknown objective'; end if;
      select jsonb_agg(case when indices.objective_index = i then to_jsonb(coalesce((b->>'value')::boolean, false))
                            else to_jsonb(coalesce((s.checked->>indices.objective_index)::boolean, false))
                            end order by indices.objective_index)
        into arr from generate_series(0, n - 1) as indices(objective_index);
      update quest.quest_state set checked = arr, updated_at = now() where quest_id = qid;
      if coalesce((b->>'value')::boolean, false) then
        insert into quest.events(kind, player_id, quest_id, text)
          values ('objective', me.id, qid, me.name || ' completed an objective in ' || k.title);
      end if;
      return jsonb_build_object('ok', true);
    end if;
    if (select count(*) from generate_series(0, n - 1) as indices(objective_index)
        where coalesce((s.checked->>indices.objective_index)::boolean, false)) < n then
      raise exception '[400] Finish every objective first';
    end if;
    update quest.quest_state set status = 'submitted', note = left(coalesce(b->>'note', ''), 2000), submitted_by = me.id,
      submitted_at = now(), feedback = '', updated_at = now() where quest_id = qid;
    insert into quest.events(kind, player_id, quest_id, text) values ('submit', me.id, qid, me.name || ' turned in ' || k.title);
    return jsonb_build_object('ok', true);
  end if;

  -- ---------- Orders From the King (quest.rescue_api) ----------
  if p_method = 'PUT' and p_path = '/rescues/posters' then   -- {"player_id": ..., "on": true}
    if me.role <> 'admin' then raise exception '[403] Only the owner can do that'; end if;
    update quest.players set posts_orders = coalesce((b->>'on')::boolean, false) where id::text = b->>'player_id' and role = 'gm' and active and quest.org_of(guild_id) = quest.org_of(me.guild_id);
    if not found then raise exception '[404] Pick a Guildmaster'; end if;
    return jsonb_build_object('ok', true);
  end if;
  m := regexp_match(p_path, '^/rescues(?:/(\d{1,9})/(claim|submit|back|close|reopen|review|remove))?$');
  if p_method = 'POST' and m is not null then return quest.rescue_api(me, coalesce(m[2], 'post'), m[1]::int, b); end if;

  -- ---------- the Bounty Board ----------
  -- Every hero has their own posters for the day. Each one is good for one turn-in; a sent-back or withdrawn one is up again.
  m := regexp_match(p_path, '^/bounties/(\d{1,9})/turnin$');
  if p_method = 'POST' and m is not null then
    if quest.boss(me) then raise exception '[400] Admins pay bounties out; heroes and Guildmasters collect them'; end if;
    if not me.board then raise exception '[403] The Bounty Board isn''t open to you'; end if;
    select * into bo from quest.bounties where id = m[1]::int and id = quest.board_of(me) and quest.has(guild_id, 'bounties') for update;
    if bo.id is null then raise exception '[404] The board is down right now'; end if;
    v_day := quest.board_day();
    if coalesce(b->>'day', v_day::text) <> v_day::text then raise exception '[409] A new board went up at 7:30. Pick a poster from today''s'; end if;
    v_slot_no := substring(b->>'slot' from '^\d{1,4}$')::int;
    if v_slot_no is null or v_slot_no not between 1 and bo.posters then raise exception '[400] Pick a poster from the board'; end if;
    if exists (select 1 from quest.bounty_turnins where player_id = me.id and board_day = v_day and slot = v_slot_no and status in ('pending', 'approved')) then
      raise exception '[409] You already turned one in for this poster. Pick another';
    end if;
    -- the link is the proof, so it's required; the prospect's name or number is optional
    v_name := left(trim(coalesce(b->>'target', '')), 200);
    v_url := left(trim(coalesce(b->>'link_url', '')), 1000);
    if v_url = '' then raise exception '[400] Add the link to the proof'; end if;
    if v_url !~* '^https?://' then raise exception '[400] Link must start with http:// or https://'; end if;
    if exists (select 1 from quest.bounty_turnins t where t.bounty_id = bo.id and t.player_id = me.id and t.status in ('pending', 'approved')
                 and t.submitted_at > now() - interval '30 days'
                 and ((quest.name_key(v_name) <> '' and quest.name_key(t.target) = quest.name_key(v_name)) or t.link_url = v_url)) then
      raise exception '[400] You already turned that one in';
    end if;
    insert into quest.bounty_turnins(bounty_id, player_id, target, note, link_url, xp, gold, board_day, slot)
      values (bo.id, me.id, v_name, left(trim(coalesce(b->>'note', '')), 2000), v_url, bo.xp, bo.gold, v_day, v_slot_no) returning * into bt;
    insert into quest.events(kind, player_id, guild_id, text) values ('b_submit', me.id, bo.guild_id, me.name || ' turned in a bounty');
    return jsonb_build_object('ok', true, 'id', bt.id);
  end if;

  m := regexp_match(p_path, '^/turnins/(\d{1,15})/withdraw$');
  if p_method = 'POST' and m is not null then
    update quest.bounty_turnins set status = 'withdrawn', reviewed_at = now() where id = m[1]::bigint and player_id = me.id and status = 'pending' returning * into bt;
    if bt.id is null then raise exception '[400] Only something still waiting for approval can be taken back'; end if;
    return jsonb_build_object('ok', true);
  end if;

  -- ---------- for a Guildmaster: one guild for a 'gm', every guild for an 'admin' ----------
  if p_path like '/master/%' then
    if me.role = 'player' then raise exception '[403] Guildmaster only'; end if;

    -- The owner's numbers: what each guild and each player turned in and earned over a stretch of time.
    if p_method = 'POST' and p_path = '/master/numbers' then
      if me.role <> 'admin' then raise exception '[403] Only the owner sees the numbers'; end if;
      return quest.numbers(coalesce(b->>'range', 'today'));
    end if;

    -- the board's settings. What was already turned in keeps the pay it was promised.
    -- A 'gm' decides what counts and who gets the board; what it pays, and how much of it, is only for an admin.
    m := regexp_match(p_path, '^/master/bounties/(\d{1,9})$');
    if p_method = 'PUT' and m is not null then
      select * into bo from quest.bounties where id = m[1]::int and quest.runs(me, guild_id) for update;
      if bo.id is null then raise exception '[404] Board not found'; end if;
      if trim(coalesce(b->>'title', '')) = '' then raise exception '[400] Say what heroes have to bring in'; end if;
      v_name := left(trim(coalesce(b->>'name', bo.name)), 40);
      if v_name = '' then raise exception '[400] Give the board a name'; end if;
      if exists (select 1 from quest.bounties where guild_id = bo.guild_id and id <> bo.id and (main or active) and quest.name_key(name) = quest.name_key(v_name)) then raise exception '[400] This guild already has a board called %', v_name; end if;
      if me.role <> 'admin' then b := b - array['xp', 'gold', 'posters', 'goal', 'bonus_xp', 'bonus_gold']; end if;
      v_amt := quest.toint(b->>'xp', 0, 10000, bo.xp); v_gold := quest.toint(b->>'gold', 0, 10000, bo.gold);
      if v_amt = 0 and v_gold = 0 then raise exception '[400] A poster has to pay something'; end if;
      n := quest.toint(b->>'posters', 1, 40, bo.posters); i := quest.toint(b->>'goal', 1, 40, bo.goal);
      if i > n then raise exception '[400] The bonus can''t need more than the % posters on the board', n; end if;
      update quest.bounties set name = v_name, title = left(trim(b->>'title'), 120), proof = left(trim(coalesce(b->>'proof', '')), 1000), xp = v_amt, gold = v_gold, posters = n, goal = i,
        bonus_xp = quest.toint(b->>'bonus_xp', 0, 10000, bo.bonus_xp), bonus_gold = quest.toint(b->>'bonus_gold', 0, 10000, bo.bonus_gold) where id = bo.id;
      -- who gets the board: {"<hero id>": true or false}; anyone not listed stays as they were. false only counts for someone on this
      -- board. An admin's true also moves them here from another board; a 'gm' can't, since boards can pay differently.
      if jsonb_typeof(b->'access') = 'object' then
        update quest.players pl set board = (x.value = 'true'), board_id = case when x.value = 'true' then case when bo.main then null else bo.id end else pl.board_id end from jsonb_each_text(b->'access') x
         where pl.id::text = x.key and pl.guild_id = bo.guild_id and (pl.role = 'player' or (pl.role = 'gm' and quest.boss(me))) and x.value in ('true', 'false')
           and (quest.board_of(pl) = bo.id or (quest.boss(me) and x.value = 'true'));
      end if;
      return jsonb_build_object('ok', true, 'id', bo.id);
    end if;

    -- Approve (pays right away) or send back. Something sent back by mistake can still be approved later. Refund takes back what a paid one got.
    m := regexp_match(p_path, '^/master/turnins/(\d{1,15})/(review|refund)$');
    if p_method = 'POST' and m is not null then
      select b1.* into bo from quest.bounties b1 join quest.bounty_turnins t1 on t1.bounty_id = b1.id
       where t1.id = m[1]::bigint and quest.runs(me, b1.guild_id) for update of b1;
      if bo.id is null then raise exception '[404] Turn-in not found'; end if;
      select * into bt from quest.bounty_turnins where id = m[1]::bigint for update;
      if m[2] = 'review' and bt.status = 'approved' then raise exception '[400] This one is already paid'; end if;
      if bt.status = 'withdrawn' then raise exception '[400] The hero took this one back'; end if;
      select * into p from quest.players where id = bt.player_id;
      if not quest.boss(me) and p.role <> 'player' then raise exception '[403] An admin has to approve what a Guildmaster brings in'; end if;   -- nobody pays themselves
      if m[2] = 'refund' then
        if bt.status <> 'approved' then raise exception '[400] Nothing was paid for this one'; end if;
        return jsonb_build_object('ok', true, 'took', quest.refund(bt, b->>'feedback', me.id));
      end if;
      if coalesce((b->>'approve')::boolean, false) then
        -- one that was sent back may have lost its poster to another turn-in: pin it on a free one (or none)
        if bt.status = 'rejected' and exists (select 1 from quest.bounty_turnins o where o.player_id = bt.player_id and o.board_day = bt.board_day and o.slot = bt.slot and o.status in ('pending', 'approved')) then
          select min(x) into bt.slot from generate_series(1, bo.posters) x where not exists (
            select 1 from quest.bounty_turnins o where o.player_id = bt.player_id and o.board_day = bt.board_day and o.slot = x and o.status in ('pending', 'approved'));
        end if;
        update quest.bounty_turnins set status = 'approved', refunded = false, slot = bt.slot, feedback = left(trim(coalesce(b->>'feedback', '')), 1000), reviewed_at = now(), reviewed_by = me.id where id = bt.id;
        insert into quest.xp_log(player_id, amount, gold, reason, bounty_id) values (bt.player_id, bt.xp, bt.gold, 'Bounty: ' || bo.title, bo.id);
        perform quest.share_xp(bt.player_id, bt.xp);
        insert into quest.events(kind, player_id, guild_id, text)
          values ('b_paid', bt.player_id, bo.guild_id, p.name || ' got paid for a bounty (+' || to_char(bt.xp, 'FM999,999') || ' XP and ' || to_char(bt.gold, 'FM999,999') || ' gold)');
        -- the day's bonus, once. It counts by the day a set was turned in, so a late approval still counts for that day.
        select count(*) into n from quest.bounty_turnins where player_id = bt.player_id and board_day = bt.board_day and status = 'approved';   -- moving to another board that day doesn't start the count over
        if n >= bo.goal and bo.bonus_xp + bo.bonus_gold > 0 then
          insert into quest.board_bonuses(player_id, board_day, xp, gold) values (bt.player_id, bt.board_day, bo.bonus_xp, bo.bonus_gold) on conflict do nothing;
          if found then
            insert into quest.xp_log(player_id, amount, gold, reason) values (bt.player_id, bo.bonus_xp, bo.bonus_gold, 'Bounty Board: ' || bo.goal || ' in one day');
            perform quest.share_xp(bt.player_id, bo.bonus_xp);
            insert into quest.events(kind, player_id, guild_id, text) values ('b_bonus', bt.player_id, bo.guild_id,
              p.name || ' brought in ' || bo.goal || ' bounties in one day and won the bonus (+' || to_char(bo.bonus_xp, 'FM999,999') || ' XP and ' || to_char(bo.bonus_gold, 'FM999,999') || ' gold)');
            perform quest.streak_pay(bt.player_id, p.name, bo.guild_id, bt.board_day);
          end if;
        end if;
      else
        if bt.status <> 'pending' then raise exception '[400] This one was already sent back'; end if;
        update quest.bounty_turnins set status = 'rejected', feedback = coalesce(nullif(left(trim(coalesce(b->>'feedback', '')), 1000), ''), 'Not the one we are after.'),
          reviewed_at = now(), reviewed_by = me.id where id = bt.id;
        insert into quest.events(kind, player_id, guild_id, text) values ('b_reject', bt.player_id, bo.guild_id, 'The Guildmaster sent back a bounty from ' || p.name);
      end if;
      return jsonb_build_object('ok', true);
    end if;

    -- A guild's own heroes: add one, set a PIN, switch one off. Roles and moving between guilds are for an admin.
    if p_method = 'POST' and p_path = '/master/players' then
      v_name := left(trim(coalesce(b->>'name', '')), 40);
      if v_name = '' then raise exception '[400] Enter a name'; end if;
      if exists (select 1 from quest.players where name_key = quest.name_key(v_name)) then raise exception '[400] Someone already has that name'; end if;
      insert into quest.players(name, name_key, pin_hash, role, guild_id) values (v_name, quest.name_key(v_name), quest.pin_hash(b->>'pin', false), 'player', me.guild_id) returning * into p;
      insert into quest.events(kind, player_id, text) values ('join', p.id, v_name || ' joined the guild');
      return jsonb_build_object('ok', true, 'id', p.id);
    end if;
    m := regexp_match(p_path, '^/master/players/([0-9a-f-]{36})$');
    if p_method = 'PUT' and m is not null then
      select * into p from quest.players where id::text = m[1] and guild_id = me.guild_id and role = 'player' for update;
      if p.id is null then raise exception '[404] That hero is not in your guild'; end if;
      update quest.players set active = coalesce((b->>'active')::boolean, p.active), failed_logins = 0, locked_until = null, suspend_note = case when (b->>'active')::boolean then '' else suspend_note end,
        pin_hash = case when coalesce(b->>'pin', '') <> '' then quest.pin_hash(b->>'pin', false) else pin_hash end where id = p.id;
      if coalesce(b->>'pin', '') <> '' or (b->>'active')::boolean is false then delete from quest.sessions where player_id = p.id; end if;
      return jsonb_build_object('ok', true);
    end if;
    -- The owner approves a quest a Guildmaster posted: it goes up for the heroes and the guild hears about it.
    m := regexp_match(p_path, '^/master/quests/(\d+)/approve$');
    if p_method = 'POST' and m is not null then
      if me.role <> 'admin' then raise exception '[403] Only the owner approves quests'; end if;
      update quest.quests set pending = false where id = m[1]::int and pending returning * into k;
      if k.id is null then raise exception '[404] That quest isn''t waiting for approval'; end if;
      insert into quest.events(kind, quest_id, text) values ('new', k.id, 'New quest posted: ' || k.title);
      return jsonb_build_object('ok', true);
    end if;
    -- A guild's quests: post, edit, hand out, approve.
    m := regexp_match(p_path, '^/master/quests/(\d+)/(review|reopen|release|extend|assign)$');
    if p_method = 'POST' and m is not null then
      qid := m[1]::int;
      select * into k from quest.quests where id = qid and quest.runs(me, guild_id) for update;
      if k.id is null then raise exception '[404] Quest not found'; end if;
      insert into quest.quest_state(quest_id) values (qid) on conflict do nothing;
      select * into s from quest.quest_state where quest_id = qid for update;
      if k.pending then raise exception '[400] This quest is waiting for the owner''s approval'; end if;
      if k.limited and m[2] in ('assign', 'release', 'extend') then raise exception '[400] A limited quest belongs to everyone in it, so nobody holds it'; end if;
      -- Hand the quest straight to a hero: it counts as their claim and starts their timer. Whoever had it loses it.
      if m[2] = 'assign' then
        if s.status in ('submitted', 'complete') then raise exception '[400] This quest is already turned in. Put it back on the board first'; end if;
        if not k.active then raise exception '[400] Make the quest visible to players first'; end if;
        if k.prereq_id is not null and coalesce((select status from quest.quest_state where quest_id = k.prereq_id), '') <> 'complete' then
          raise exception '[400] This quest is still locked behind an earlier quest';
        end if;
        select * into p from quest.players where id::text = coalesce(b->>'player_id', '') and active;
        if p.id is null then raise exception '[404] Choose a hero from the guild'; end if;
        if p.role <> 'player' then raise exception '[400] The Guildmaster hands out quests; heroes take them'; end if;
        if p.guild_id <> k.guild_id and not (k.org_wide and quest.org_of(p.guild_id) = quest.org_of(k.guild_id)) then raise exception '[400] % is in another guild', p.name; end if;
        if not quest.can(p, 'quests') then raise exception '[400] % doesn''t get the Quest Log', p.name; end if;
        if s.claimed_by = p.id then raise exception '[400] % already has this quest', p.name; end if;
        if s.claimed_by is not null then
          insert into quest.events(kind, player_id, quest_id, text)
            values ('release', s.claimed_by, qid, 'The Guildmaster moved ' || k.title || ' from ' || coalesce((select name from quest.players where id = s.claimed_by), 'its hero') || ' to ' || p.name);
        end if;
        update quest.quest_state set claimed_by = p.id, claimed_at = now(), claim_expires_at = now() + make_interval(hours => k.claim_hours),
          status = 'active', checked = '[]', note = '', feedback = '', submitted_by = null, submitted_at = null, reviewed_at = null, updated_at = now()
        where quest_id = qid;
        insert into quest.events(kind, player_id, quest_id, text)
          values ('assign', p.id, qid, 'The Guildmaster assigned ' || k.title || ' to ' || p.name || ' (' || k.claim_hours || 'h to finish)');
        return jsonb_build_object('ok', true);
      end if;
      if m[2] in ('reopen', 'release') then
        if m[2] = 'release' and (s.claimed_by is null or s.status = 'complete') then raise exception '[400] Nobody is working on this quest right now'; end if;
        objs := case when s.status = 'complete' then quest.take_back(k, s.reviewed_at) else '[]'::jsonb end;
        update quest.quest_state set status = 'active', claimed_by = null, claimed_at = null, claim_expires_at = null, checked = '[]',
          note = '', feedback = '', submitted_by = null, submitted_at = null, reviewed_at = null, updated_at = now() where quest_id = qid;
        insert into quest.events(kind, player_id, quest_id, text)
          values ('release', s.claimed_by, qid, case when m[2] = 'release'
            then 'The Guildmaster freed ' || k.title || ' from ' || coalesce((select name from quest.players where id = s.claimed_by), 'its claim') || '. It is up for grabs again.'
            else k.title || ' is back on the board and up for grabs.' end);
        return jsonb_build_object('ok', true, 'took', objs);
      end if;
      if m[2] = 'extend' then
        if s.claimed_by is null or s.status not in ('active', 'rejected') then raise exception '[400] Only a claimed quest that is still being worked can get more time'; end if;
        update quest.quest_state set claim_expires_at = now() + make_interval(hours => k.claim_hours), updated_at = now() where quest_id = qid;
        insert into quest.events(kind, player_id, quest_id, text)
          values ('extend', s.claimed_by, qid, 'The Guildmaster gave ' || coalesce((select name from quest.players where id = s.claimed_by), 'the hero') || ' a fresh ' || k.claim_hours || 'h on ' || k.title);
        return jsonb_build_object('ok', true);
      end if;
      if s.status <> 'submitted' then raise exception '[400] Nothing to review on this quest'; end if;
      if coalesce((b->>'approve')::boolean, false) then
        update quest.quest_state set status = 'complete', reviewed_at = now(), feedback = left(coalesce(b->>'feedback', ''), 2000), updated_at = now() where quest_id = qid;
        ids := case when k.limited then quest.group_of(k) else array_remove(array[coalesce(s.claimed_by, s.submitted_by)], null) end;   -- a limited quest pays its whole group
        insert into quest.xp_log(player_id, amount, gold, reason, quest_id)
          select pid, k.xp, k.gold, 'Quest: ' || k.title, qid from unnest(coalesce(ids, '{}')) pid;
        perform quest.share_xp(pid, k.xp, ids) from unnest(coalesce(ids, '{}')) pid;
        if k.reward_title <> '' then
          insert into quest.titles(player_id, title, quest_id) select pid, k.reward_title, qid from unnest(coalesce(ids, '{}')) pid on conflict do nothing;   -- theirs to put on; it never replaces the one they wear
        end if;
        if k.reward_border <> '' then
          update quest.players set border = k.reward_border, borders = array_prepend(k.reward_border, array_remove(borders, k.reward_border)) where id = any(coalesce(ids, '{}'));
        end if;
        perform quest.give_item(pid, k.reward_item, k.elite) from unnest(coalesce(ids, '{}')) pid;   -- the item, as a loot box in the Shop
        update quest.gear set quest_id = qid where id in (select max(id) from quest.gear where player_id = any(coalesce(ids, '{}')) group by player_id) and not opened and name <> '' and position(name in k.reward_item) = 1;
        select string_agg(name, ' & ' order by name) into names from quest.players where id = any(coalesce(ids, '{}'));
        insert into quest.events(kind, quest_id, text)
          values ('complete', qid, coalesce(names, 'A hero') || ' completed ' || k.title || ' (+' || to_char(k.xp, 'FM999,999,999') || ' XP)');
        insert into quest.events(kind, quest_id, text)
          select 'unlock', q2.id, q2.title || ' is unlocked and up for grabs.' from quest.quests q2 where q2.prereq_id = qid and q2.active and not q2.pending;
      else
        -- Sent back: the claimer keeps the quest and gets a fresh window to fix it.
        update quest.quest_state set status = 'rejected', reviewed_at = now(),
          claim_expires_at = case when claimed_by is not null then now() + make_interval(hours => k.claim_hours) end,
          feedback = coalesce(nullif(left(coalesce(b->>'feedback', ''), 2000), ''), 'Not quite there yet.'), updated_at = now() where quest_id = qid;
        insert into quest.events(kind, player_id, quest_id, text) values ('reject', s.claimed_by, qid, 'The Guildmaster sent ' || k.title || ' back for more work');
      end if;
      return jsonb_build_object('ok', true);
    end if;

    m := regexp_match(p_path, '^/master/quests(?:/(\d+))?$');
    if m is not null and (p_method = 'POST' and m[1] is null or p_method in ('PUT', 'DELETE') and m[1] is not null) then
      qid := m[1]::int;
      if qid is not null then
        select * into k from quest.quests where id = qid and quest.runs(me, guild_id) for update;   -- the quest as it was, to spot reward and time changes
        if k.id is null then raise exception '[404] Quest not found'; end if;
      end if;
      -- a Guildmaster may also send a NEW quest to another guild in their org (it's that guild's quest from then on); admins pick any guild they run
      v_guild := coalesce(k.guild_id, case when quest.boss(me) or me.role = 'gm' then quest.toint(b->>'guild_id', 1, 2000000000, me.guild_id) else me.guild_id end);
      if not exists (select 1 from quest.guilds where id = v_guild)
         or not (quest.runs(me, v_guild) or (qid is null and me.role = 'gm' and quest.org_of(v_guild) = quest.org_of(me.guild_id))) then
        raise exception '[404] Guild not found';
      end if;
      if p_method = 'DELETE' then
        update quest.events set guild_id = v_guild where quest_id = qid and guild_id is null;   -- its news stays in this guild
        delete from quest.quests where id = qid;
        return jsonb_build_object('ok', true);
      end if;
      if trim(coalesce(b->>'title', '')) = '' then raise exception '[400] Give the quest a title'; end if;
      select coalesce(jsonb_agg(left(trim(x), 500)), '[]'::jsonb) into objs
        from jsonb_array_elements_text(case when jsonb_typeof(b->'objectives') = 'array' then b->'objectives' else '[]'::jsonb end) x
       where trim(x) <> '';
      if jsonb_array_length(objs) = 0 then raise exception '[400] Add at least one objective'; end if;
      if jsonb_array_length(objs) > 20 then raise exception '[400] Keep it to 20 objectives or fewer'; end if;
      v_url := trim(coalesce(b->>'link_url', ''));
      if v_url <> '' and v_url !~* '^https?://' then raise exception '[400] Link must start with http:// or https://'; end if;
      v_pre := quest.toint(b->>'prereq_id', 1, 2000000000, null);
      if v_pre is not null and v_pre = qid then raise exception '[400] A quest cannot require itself'; end if;
      if v_pre is not null and not exists (select 1 from quest.quests where id = v_pre and guild_id = v_guild) then raise exception '[400] The earlier quest has to be in the same guild'; end if;
      -- Pay is only for an admin to set. A 'gm' posts at the guild's own rate, and editing a quest leaves its pay alone.
      -- An Org Admin words everything else, but posts at the guild's rate too: elite is a pay tier, so it's the owner's as well.
      if me.role = 'gm' then
        if qid is null and not quest.has(v_guild, 'quests') then
          raise exception '[403] %', case when v_guild = me.guild_id then 'Quests are switched off for your guild' else 'That guild doesn''t have the Quest Log' end;
        end if;
        b := b - array['xp', 'gold', 'elite', 'reward_title', 'reward_item', 'reward_border', 'limited', 'starts_at', 'ends_at', 'org_wide'] || case when qid is null
          then (select jsonb_build_object('xp', quest_xp, 'gold', quest_gold, 'org_wide', coalesce((b->>'org_wide')::boolean, false)) from quest.guilds where id = v_guild)
          else jsonb_build_object('xp', k.xp, 'gold', k.gold, 'elite', k.elite, 'reward_title', k.reward_title, 'reward_item', k.reward_item, 'reward_border', k.reward_border,
                                  'limited', k.limited, 'starts_at', k.starts_at, 'ends_at', k.ends_at, 'org_wide', k.org_wide) end;
      elsif me.role = 'orgadmin' then
        b := b - array['xp', 'gold', 'elite'] || case when qid is null
          then (select jsonb_build_object('xp', quest_xp, 'gold', quest_gold) from quest.guilds where id = v_guild)
          else jsonb_build_object('xp', k.xp, 'gold', k.gold, 'elite', k.elite) end;
      end if;
      -- limited: a group quest with a deadline. It needs one, in the future when it's set or moved.
      if coalesce((b->>'limited')::boolean, false) then
        if quest.tots(b->>'ends_at') is null then raise exception '[400] Pick when the limited quest ends'; end if;
        if quest.tots(b->>'ends_at') <= now() and (qid is null or quest.tots(b->>'ends_at') is distinct from k.ends_at) then raise exception '[400] A limited quest has to end in the future'; end if;
        b := b || jsonb_build_object('ends_at', quest.tots(b->>'ends_at'), 'starts_at', case when b ? 'starts_at' then quest.tots(b->>'starts_at') when qid is not null then k.starts_at end);
        if (b->>'starts_at')::timestamptz >= (b->>'ends_at')::timestamptz then raise exception '[400] A limited quest has to start before it ends'; end if;
      else
        b := b || jsonb_build_object('limited', false, 'starts_at', null, 'ends_at', null);
      end if;
      if qid is null then
        insert into quest.quests(title, giver, flavor, objectives, notes, code, link_url, link_label, level, xp, gold,
                                 reward_title, reward_item, elite, prereq_id, sort, active, claim_hours, guild_id, reward_border, limited, starts_at, ends_at, org_wide, scribe_draft, pending, posted_by, lim_guilds)
        values (left(trim(b->>'title'), 200), coalesce(nullif(left(trim(coalesce(b->>'giver', '')), 200), ''), 'The Guildmaster'),
                left(coalesce(b->>'flavor', ''), 4000), objs, left(coalesce(b->>'notes', ''), 4000), left(coalesce(b->>'code', ''), 8000),
                v_url, left(coalesce(b->>'link_label', ''), 200), quest.toint(b->>'level', 1, 99, 60), quest.toint(b->>'xp', 0, 1000000, 1000),
                quest.toint(b->>'gold', 0, 100000, 0), left(coalesce(b->>'reward_title', ''), 120), left(coalesce(b->>'reward_item', ''), 200),
                coalesce((b->>'elite')::boolean, false), v_pre, quest.toint(b->>'sort', -1000000, 1000000, 0), coalesce((b->>'active')::boolean, true),
                quest.toint(b->>'claim_hours', 1, 168, 6), v_guild, quest.border_ok(b->>'reward_border', coalesce((b->>'elite')::boolean, false)),
                (b->>'limited')::boolean, (b->>'starts_at')::timestamptz, (b->>'ends_at')::timestamptz, coalesce((b->>'org_wide')::boolean, false), quest.scribe_clean(b->'scribe_draft'),
                me.role = 'gm', me.id, case when quest.boss(me) then quest.lim_pick(b, me) else '{}' end)
        returning id into qid;
        insert into quest.quest_state(quest_id) values (qid);
        if me.role <> 'gm' then   -- a Guildmaster's quest is announced when the owner approves it
          insert into quest.events(kind, quest_id, text) values ('new', qid, 'New quest posted: ' || left(trim(b->>'title'), 200));
        end if;
        if (b->>'limited')::boolean then
          insert into quest.events(kind, quest_id, text) values ('limited', qid, quest.lim_text(b->>'title', (b->>'starts_at')::timestamptz, (b->>'ends_at')::timestamptz));
        end if;
      else
        update quest.quests set title = left(trim(b->>'title'), 200),
          giver = coalesce(nullif(left(trim(coalesce(b->>'giver', '')), 200), ''), 'The Guildmaster'),
          flavor = left(coalesce(b->>'flavor', ''), 4000), objectives = objs, notes = left(coalesce(b->>'notes', ''), 4000),
          code = left(coalesce(b->>'code', ''), 8000), link_url = v_url, link_label = left(coalesce(b->>'link_label', ''), 200),
          level = quest.toint(b->>'level', 1, 99, 60), xp = quest.toint(b->>'xp', 0, 1000000, 1000), gold = quest.toint(b->>'gold', 0, 100000, 0),
          reward_title = left(coalesce(b->>'reward_title', ''), 120), reward_item = left(coalesce(b->>'reward_item', ''), 200),
          elite = coalesce((b->>'elite')::boolean, false), prereq_id = v_pre, sort = quest.toint(b->>'sort', -1000000, 1000000, 0),
          reward_border = quest.border_ok(b->>'reward_border', coalesce((b->>'elite')::boolean, false)),
          limited = (b->>'limited')::boolean, starts_at = (b->>'starts_at')::timestamptz, ends_at = (b->>'ends_at')::timestamptz, org_wide = coalesce((b->>'org_wide')::boolean, false),
          lim_guilds = case when not coalesce((b->>'limited')::boolean, false) then '{}' when quest.boss(me) then quest.lim_pick(b, me) else lim_guilds end,
          active = coalesce((b->>'active')::boolean, true), claim_hours = quest.toint(b->>'claim_hours', 1, 168, 6),
          scribe_draft = coalesce(quest.scribe_clean(b->'scribe_draft'), scribe_draft)   -- rewritten with Claude: the writer learns from the newest draft
        where id = qid;
        if not found then raise exception '[404] Quest not found'; end if;
        -- made limited (or given a new end): nobody holds it any more, and the guild hears about it. What was ticked stays ticked.
        if (b->>'limited')::boolean and (not k.limited or (b->>'ends_at')::timestamptz is distinct from k.ends_at or (b->>'starts_at')::timestamptz is distinct from k.starts_at) then
          update quest.quest_state set claimed_by = null, claimed_at = null, claim_expires_at = null, updated_at = now() where quest_id = qid and claimed_by is not null;
          insert into quest.events(kind, quest_id, text) values ('limited', qid, quest.lim_text(b->>'title', (b->>'starts_at')::timestamptz, (b->>'ends_at')::timestamptz));
        end if;
        -- ticks stay with their objective when others are added, moved or removed. One reworded in place by hand keeps its tick too,
        -- but one that Claude rewrote has to be ticked again.
        update quest.quest_state set checked = (
          select jsonb_agg(to_jsonb(coalesce(case when same.i is not null then (checked->>(same.i - 1)::int)::boolean
                   when quest.scribe_clean(b->'scribe_draft') is null and not objs ? (k.objectives->>(nw.i - 1)::int) then (checked->>(nw.i - 1)::int)::boolean end, false)) order by nw.i)
            from jsonb_array_elements_text(objs) with ordinality nw(t, i)
            left join lateral (select o.i from jsonb_array_elements_text(k.objectives) with ordinality o(t, i) where o.t = nw.t order by o.i <> nw.i, o.i limit 1) same on true)
        where quest_id = qid;
        -- New time limit applies to a hero already working it: their deadline moves (at least an hour left).
        i := quest.toint(b->>'claim_hours', 1, 168, 6);
        if i <> k.claim_hours then
          update quest.quest_state set claim_expires_at = greatest(coalesce(case when status = 'rejected' then reviewed_at end, claimed_at) + make_interval(hours => i), now() + interval '1 hour')
           where quest_id = qid and claimed_by is not null and status in ('active', 'rejected');
        end if;
        v_amt := quest.toint(b->>'xp', 0, 1000000, 1000); v_gold := quest.toint(b->>'gold', 0, 100000, 0);
        if v_amt <> k.xp or v_gold <> k.gold or i <> k.claim_hours then
          insert into quest.events(kind, player_id, quest_id, text)
            values ('update', (select claimed_by from quest.quest_state where quest_id = qid), qid,
                    'The Guildmaster updated ' || left(trim(b->>'title'), 200) || ': ' || to_char(v_amt, 'FM999,999,999') || ' XP'
                    || case when v_gold > 0 then ' and ' || v_gold || ' gold' else '' end || ', ' || i || 'h to finish');
        elsif objs <> k.objectives then   -- whoever is working on it hears that there's something new to do
          insert into quest.events(kind, player_id, quest_id, text)
            select 'update', claimed_by, qid, 'The Guildmaster changed the objectives of ' || left(trim(b->>'title'), 200)
              from quest.quest_state where quest_id = qid and claimed_by is not null and status in ('active', 'rejected');
        end if;
      end if;
      -- who can claim it, or for a limited quest who is in it: then heroes from any guild, picked only by an admin
      if not ((b->>'limited')::boolean and not quest.boss(me)) then
        delete from quest.quest_party where quest_id = qid;
        insert into quest.quest_party(quest_id, player_id)
          select qid, pl.id from quest.players pl
           where (pl.guild_id = v_guild or ((b->>'limited')::boolean and pl.role in ('player', 'gm') and quest.runs(me, pl.guild_id)))
             and pl.id::text in (select jsonb_array_elements_text(case when jsonb_typeof(b->'party') = 'array' then b->'party' else '[]'::jsonb end));
      end if;
      return jsonb_build_object('ok', true, 'id', qid);
    end if;

    raise exception '[404] Not found';
  end if;

  -- ---------- Guildmaster of every guild only below ----------
  if p_path like '/admin/%' and not quest.boss(me) then raise exception '[403] Admins only'; end if;
  -- money stays with the owner: real rewards and bonus XP
  if p_path in ('/admin/rewards/deliver', '/admin/bonus') and me.role <> 'admin' then raise exception '[403] Only the owner handles real rewards and bonus XP'; end if;

  -- Guilds: start one (with its Guildmaster and Bounty Board settings, if given), change its name, what it gets and what its quests pay, or remove an empty one.
  m := regexp_match(p_path, '^/admin/guilds(?:/(\d{1,9}))?$');
  if m is not null and (p_method = 'POST' and m[1] is null or p_method in ('PUT', 'DELETE') and m[1] is not null) then
    v_guild := m[1]::int;
    if v_guild is not null then
      select name into names from quest.guilds where id = v_guild and quest.runs(me, id) for update;
      if names is null then raise exception '[404] Guild not found'; end if;
    end if;
    if p_method = 'DELETE' then
      if v_guild = 1 then raise exception '[400] The first guild can''t be removed'; end if;
      if exists (select 1 from quest.players where guild_id = v_guild) or exists (select 1 from quest.quests where guild_id = v_guild) then
        raise exception '[400] Only an empty guild can be removed. Move its players and delete its quests first';
      end if;
      if exists (select 1 from quest.bounty_turnins t1 join quest.bounties b1 on b1.id = t1.bounty_id where b1.guild_id = v_guild) then
        raise exception '[400] This guild has paid out bounties, so it stays on the books. You can switch everything off for it instead';
      end if;
      delete from quest.events where guild_id = v_guild and player_id is null;
      update quest.events set guild_id = null where guild_id = v_guild;
      delete from quest.bounties where guild_id = v_guild;
      delete from quest.guilds where id = v_guild;
      return jsonb_build_object('ok', true);
    end if;
    if me.role <> 'admin' then b := b - array['quest_xp', 'quest_gold', 'gm_share']; end if;   -- what a guild's quests pay is the owner's, and so is its Guildmaster's share
    v_name := case when p_method = 'PUT' and b->>'name' is null then names else left(trim(coalesce(b->>'name', '')), 40) end;
    if v_name = '' then raise exception '[400] Give the guild a name'; end if;
    if exists (select 1 from quest.guilds where quest.name_key(name) = quest.name_key(v_name) and id is distinct from v_guild) then raise exception '[400] There is already a guild with that name'; end if;
    if v_guild is null then
      insert into quest.guilds(name, org_id) values (v_name, quest.org_of(me.guild_id)) returning id into v_guild;   -- a new guild joins its maker's org
      insert into quest.bounties(guild_id, title, proof, created_by, xp, gold, goal, bonus_xp, bonus_gold)
        values (v_guild, 'A confirmed set', 'The customer''s name, and a link to the set once it''s confirmed.', me.id, 75, 100, 10, 600, 500) returning * into bo;   -- the owner's pace: level 10 takes at least 100
      -- its Bounty Board, if given: checked and saved the same way as the board's own settings
      if jsonb_typeof(b->'board') = 'object' then
        perform quest.api(p_token, 'PUT', '/master/bounties/' || bo.id, jsonb_build_object('title', bo.title, 'proof', bo.proof) || (b->'board'));
      end if;
      if trim(coalesce(b->'gm'->>'name', '')) <> '' then
        v_reason := left(trim(b->'gm'->>'name'), 40);
        if exists (select 1 from quest.players where name_key = quest.name_key(v_reason)) then raise exception '[400] Someone is already called %. Give the Guildmaster another name', v_reason; end if;
        insert into quest.players(name, name_key, pin_hash, role, guild_id) values (v_reason, quest.name_key(v_reason), quest.pin_hash(b->'gm'->>'pin', true), 'gm', v_guild) returning * into p;
        insert into quest.events(kind, player_id, text) values ('join', p.id, v_reason || ' joined the guild');
      end if;
    end if;
    update quest.guilds set name = v_name, features = quest.features(b->'features', features),
      quest_xp = quest.toint(b->>'quest_xp', 0, 1000000, quest_xp), quest_gold = quest.toint(b->>'quest_gold', 0, 100000, quest_gold),
      gm_share = quest.toint(b->>'gm_share', 0, 100, gm_share) where id = v_guild;
    return jsonb_build_object('ok', true, 'id', v_guild);
  end if;

  if p_method = 'POST' and p_path = '/admin/players' then
    v_name := left(trim(coalesce(b->>'name', '')), 40);
    if v_name = '' then raise exception '[400] Enter a name'; end if;
    v_role := case when b->>'role' in ('admin', 'orgadmin', 'gm') then b->>'role' else 'player' end;
    if v_role in ('admin', 'orgadmin') and me.role <> 'admin' then raise exception '[403] Only the owner makes admins'; end if;
    v_guild := quest.toint(b->>'guild_id', 1, 2000000000, me.guild_id);
    if not exists (select 1 from quest.guilds where id = v_guild) or not quest.runs(me, v_guild) then raise exception '[404] Guild not found'; end if;
    if exists (select 1 from quest.players where name_key = quest.name_key(v_name)) then raise exception '[400] Someone already has that name'; end if;
    insert into quest.players(name, name_key, pin_hash, role, guild_id) values (v_name, quest.name_key(v_name), quest.pin_hash(b->>'pin', v_role <> 'player'), v_role, v_guild)
      returning * into p;
    perform quest.set_access(p.id, b->'access');
    insert into quest.events(kind, player_id, text) values ('join', p.id, v_name || ' joined the guild');
    return jsonb_build_object('ok', true, 'id', p.id);
  end if;

  -- Another Bounty Board for a guild, with its own work and pay, and removing one. Its heroes go back to the main board.
  if p_method = 'POST' and p_path = '/admin/bounties' then
    v_guild := quest.toint(b->>'guild_id', 1, 2000000000, me.guild_id);
    if not exists (select 1 from quest.guilds where id = v_guild) or not quest.runs(me, v_guild) then raise exception '[404] Guild not found'; end if;
    if (select count(*) from quest.bounties where guild_id = v_guild and active) >= 20 then raise exception '[400] A guild can have up to 20 boards'; end if;
    if trim(coalesce(b->>'name', '')) = '' then raise exception '[400] Give the board a name'; end if;
    -- a new board starts with the main board's numbers; only the owner changes them
    insert into quest.bounties(guild_id, main, name, title, created_by, xp, gold, posters, goal, bonus_xp, bonus_gold)
      select v_guild, false, '', '', me.id, xp, gold, posters, goal, bonus_xp, bonus_gold from quest.bounties where guild_id = v_guild and main returning * into bo;
    if bo.id is null then raise exception '[400] This guild has no main board'; end if;
    return quest.api(p_token, 'PUT', '/master/bounties/' || bo.id, b);
  end if;
  m := regexp_match(p_path, '^/admin/bounties/(\d{1,9})$');
  if p_method = 'DELETE' and m is not null then
    select * into bo from quest.bounties where id = m[1]::int and (main or active) and quest.runs(me, guild_id) for update;
    if bo.id is null then raise exception '[404] Board not found'; end if;
    if bo.main then raise exception '[400] The main board can''t be removed. You can switch the Bounty Board off for the guild instead'; end if;
    update quest.players set board_id = null where board_id = bo.id;
    if exists (select 1 from quest.bounty_turnins where bounty_id = bo.id) then update quest.bounties set active = false where id = bo.id;   -- keeps what was turned in
    else delete from quest.bounties where id = bo.id; end if;
    return jsonb_build_object('ok', true);
  end if;

  -- Who gets what: {"access": {"<hero id>": {"quests": true, "bounties": false, ...}}}
  if p_method = 'PUT' and p_path = '/admin/access' then
    if jsonb_typeof(b->'access') is distinct from 'object' then raise exception '[400] Nothing to save'; end if;
    perform quest.set_access(pl.id, x.value) from jsonb_each(b->'access') x join quest.players pl on pl.id::text = x.key where quest.runs(me, pl.guild_id);
    return jsonb_build_object('ok', true);
  end if;

  m := regexp_match(p_path, '^/admin/players/([0-9a-f-]{36})$');
  if p_method = 'PUT' and m is not null then
    select * into p from quest.players where id::text = m[1] and quest.runs(me, guild_id);
    if p.id is null then raise exception '[404] Player not found'; end if;
    v_role := case when b->>'role' is null then p.role when b->>'role' in ('admin', 'orgadmin', 'gm') then b->>'role' else 'player' end;
    -- only the owner makes admins or changes one; an Org Admin can still rename themselves and change their own PIN
    if me.role <> 'admin' and (v_role in ('admin', 'orgadmin') or p.role in ('admin', 'orgadmin')) and not (p.id = me.id and v_role = p.role) then
      raise exception '[403] Only the owner makes or changes admins';
    end if;
    v_guild := quest.toint(b->>'guild_id', 1, 2000000000, p.guild_id);
    if not exists (select 1 from quest.guilds where id = v_guild) or not quest.runs(me, v_guild) then raise exception '[404] Guild not found'; end if;
    -- someone who just became a Guildmaster needs a Guildmaster's PIN (6+ digits), unless they already had one
    if v_role <> 'player' and p.role = 'player' and coalesce(b->>'pin', '') = '' then raise exception '[400] Set a new PIN of 6 to 12 digits for the new Guildmaster'; end if;
    if p.id = me.id and (v_role <> me.role or (b->>'active')::boolean is false or v_guild <> me.guild_id and me.role = 'orgadmin' and quest.org_of(v_guild) <> quest.org_of(me.guild_id)) then
      raise exception '[400] You cannot remove your own Guildmaster access';
    end if;
    v_name := coalesce(left(trim(b->>'name'), 40), p.name);
    if v_name = '' then raise exception '[400] Enter a name'; end if;
    if exists (select 1 from quest.players where name_key = quest.name_key(v_name) and id <> p.id) then raise exception '[400] Someone already has that name'; end if;
    update quest.players set name = v_name, name_key = quest.name_key(v_name), role = v_role, guild_id = v_guild,
      active = coalesce((b->>'active')::boolean, p.active), suspend_note = case when (b->>'active')::boolean then '' else suspend_note end,
      pin_hash = case when coalesce(b->>'pin', '') <> '' then quest.pin_hash(b->>'pin', v_role <> 'player') else pin_hash end,
      failed_logins = 0, locked_until = null
    where id = p.id;
    -- moved to another guild (or made a Guildmaster): quests they were still working on go back on their old guild's board
    if v_guild <> p.guild_id or (v_role <> 'player' and p.role = 'player') then
      update quest.events set guild_id = p.guild_id where player_id = p.id and guild_id is null;   -- their news stays with the old guild
      update quest.quest_state set claimed_by = null, claimed_at = null, claim_expires_at = null, status = 'active', checked = '[]', note = '', feedback = '', updated_at = now()
       where claimed_by = p.id and status in ('active', 'rejected');
      delete from quest.quest_party qp using quest.quests k1 where qp.player_id = p.id and k1.id = qp.quest_id and k1.guild_id <> v_guild and not k1.limited;
    end if;
    if coalesce(b->>'pin', '') <> '' or (b->>'active')::boolean is false then
      delete from quest.sessions where player_id = p.id and player_id <> me.id;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if p_method = 'POST' and p_path = '/admin/rewards/deliver' then
    update quest.reward_claims set delivered_at = case when coalesce((b->>'undo')::boolean, false) then null else now() end
     where player_id::text = coalesce(b->>'player_id', '') and reward_key = coalesce(b->>'reward_key', '')
    returning reward_key into v_reason;
    if v_reason is null then raise exception '[404] Reward claim not found'; end if;
    if not coalesce((b->>'undo')::boolean, false) then
      insert into quest.events(kind, player_id, text)
        select 'delivered', pl.id, 'The Guildmaster delivered ' || pl.name || '''s ' || r.title
          from quest.players pl, quest.rewards r where pl.id::text = b->>'player_id' and r.key = v_reason;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if p_method = 'POST' and p_path = '/admin/bonus' then
    v_amt := quest.toint(b->>'amount', -100000, 100000, 0);
    v_gold := quest.toint(b->>'gold', -100000, 100000, 0);
    if v_amt = 0 and v_gold = 0 then raise exception '[400] Enter an amount of XP or gold'; end if;
    select * into p from quest.players where id::text = coalesce(b->>'player_id', '');
    if p.id is null then raise exception '[400] Pick a player'; end if;
    v_reason := coalesce(nullif(left(trim(coalesce(b->>'reason', '')), 200), ''), case when v_amt >= 0 then 'Bonus from the Guildmaster' else 'Adjustment' end);
    insert into quest.xp_log(player_id, amount, gold, reason) values (p.id, v_amt, v_gold, v_reason);
    insert into quest.events(kind, player_id, text)
      values ('bonus', p.id, p.name || case when v_amt >= 0 then ' received ' else ' lost ' end || to_char(abs(v_amt), 'FM999,999,999') || ' XP: ' || v_reason);
    return jsonb_build_object('ok', true);
  end if;

  raise exception '[404] Not found';
end $f$;

-- ---------- the quest writer (function "scribe") ----------
-- Guildmasters and admins describe a problem; Claude drafts a quest for them to check and post with the usual quest form.
-- Each message to Claude counts toward a daily limit (resets at midnight Eastern). A message that fails doesn't count.
-- Who is asking, for which guild, and is there a message left today? Books one message and says what the writer needs to know.
create or replace function quest.scribe_begin(p_token text, p_guild int) returns jsonb language plpgsql as $f$
declare me quest.players; g quest.guilds; v_id bigint;
begin
  select pl.* into me from quest.sessions se join quest.players pl on pl.id = se.player_id
   where se.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and se.expires_at > now() and pl.active;
  if me.id is null then raise exception '[401] Sign in again'; end if;
  if me.role = 'player' then raise exception '[403] The quest writer is for Guildmasters and admins'; end if;
  select * into g from quest.guilds where id = coalesce(p_guild, me.guild_id);
  if g.id is null or not quest.runs(me, g.id) then raise exception '[404] Guild not found'; end if;
  perform pg_advisory_xact_lock(hashtext('scribe:' || me.id));
  if quest.scribe_used(me) >= quest.scribe_limit(me) then
    raise exception '[429] You''ve used all % of today''s messages with the quest writer. They come back at midnight Eastern', quest.scribe_limit(me);
  end if;
  insert into quest.scribe_log(player_id) values (me.id) returning id into v_id;
  return jsonb_build_object('log_id', v_id, 'name', me.name, 'role', me.role, 'guild', g.name, 'quest_xp', g.quest_xp, 'quest_gold', g.quest_gold,
    'org', (select name from quest.orgs where id = g.org_id), 'left', quest.scribe_limit(me) - quest.scribe_used(me),
    -- titles already used anywhere in the org, so the writer doesn't repeat one
    'titles', coalesce((select jsonb_agg(t.title) from (select k.title from quest.quests k join quest.guilds kg on kg.id = k.guild_id
                         where kg.org_id = g.org_id order by k.id desc limit 40) t), '[]'::jsonb),
    -- the org's newest quests in full, for the writer to match the house style and pick up the business's own words
    'examples', coalesce((select jsonb_agg(t order by t.id desc) from (
       select k.id, kg.name as guild, k.title, k.giver, k.flavor, k.objectives, left(k.notes, 700) as notes, k.elite, k.reward_title, k.reward_item
         from quest.quests k join quest.guilds kg on kg.id = k.guild_id
        where kg.org_id = g.org_id and k.title <> '' order by k.id desc limit 5) t), '[]'::jsonb),
    -- the org's latest quests that started as writer drafts: the draft as written and the quest as it stands now,
    -- so the writer learns from what managers changed before (or after) posting
    'lessons', coalesce((select jsonb_agg(t order by t.id desc) from (
       select k.id, k.scribe_draft as draft, jsonb_build_object('title', k.title, 'giver', k.giver, 'flavor', k.flavor, 'objectives', k.objectives,
              'notes', left(k.notes, 1500), 'level', k.level, 'claim_hours', k.claim_hours, 'elite', k.elite,
              'reward_title', k.reward_title, 'reward_item', k.reward_item) as posted
         from quest.quests k join quest.guilds kg on kg.id = k.guild_id
        where kg.org_id = g.org_id and k.scribe_draft is not null order by k.id desc limit 8) t), '[]'::jsonb));
end $f$;
-- The same, to rewrite a quest that's already posted: the writer also gets that quest in full, as it stands now.
create or replace function quest.scribe_rewrite(p_token text, p_quest int) returns jsonb language plpgsql as $f$
declare k quest.quests; j jsonb;
begin
  select * into k from quest.quests where id = p_quest;
  if k.id is null then raise exception '[404] Quest not found'; end if;
  j := quest.scribe_begin(p_token, k.guild_id);   -- says no to anyone who doesn't run its guild
  return j || jsonb_build_object('rewrite', jsonb_build_object('title', k.title, 'giver', k.giver, 'flavor', k.flavor, 'objectives', k.objectives, 'notes', k.notes,
    'level', k.level, 'claim_hours', k.claim_hours, 'elite', k.elite, 'reward_title', k.reward_title, 'reward_item', k.reward_item, 'limited', k.limited,
    'claimed', exists (select 1 from quest.quest_state where quest_id = k.id and claimed_by is not null and status <> 'complete')));
end $f$;
-- The owner's numbers for a stretch of time, counted in Eastern time: today, yesterday, week (last 7 days), month, all.
-- Each player counts toward the guild they're in now, so a guild's total is the sum of its players.
-- Quests are counted by the quest, not by who got paid: each one is 1 for every guild it was for, and 1 in the company's total, however many heroes shared it.
create or replace function quest.numbers(p_range text) returns jsonb language sql stable as $f$
  with r as (
    select case p_range when 'yesterday' then d - interval '1 day' when 'week' then d - interval '6 days' when 'month' then date_trunc('month', d)
                        when 'all' then timestamp '2000-01-01' else d end at time zone 'America/New_York' as t0,
           case p_range when 'yesterday' then d when 'all' then timestamp '3000-01-01' else d + interval '1 day' end at time zone 'America/New_York' as t1,
           case when p_range in ('today', 'yesterday', 'week', 'month', 'all') then p_range else 'today' end as name
      from (select date_trunc('day', now() at time zone 'America/New_York') as d) x),
  bt as (select t.player_id, count(*) filter (where t.status <> 'withdrawn') as b_in, count(*) filter (where t.status = 'approved') as b_paid,
                count(*) filter (where t.status = 'rejected') as b_back, count(*) filter (where t.status = 'pending') as b_wait
           from quest.bounty_turnins t, r where t.submitted_at >= r.t0 and t.submitted_at < r.t1 group by 1),
  ev as (select e.player_id, count(*) filter (where e.kind = 'submit') as q_in, count(*) filter (where e.kind = 'reject') as q_back,
                count(*) filter (where e.kind = 'b_bonus') as b_bonus
           from quest.events e, r where e.player_id is not null and e.kind in ('submit', 'reject', 'b_bonus') and e.created_at >= r.t0 and e.created_at < r.t1 group by 1),
  xl as (select x.player_id, count(distinct x.quest_id) as q_done, count(*) filter (where x.reason like 'King''s order:%') as r_done, coalesce(sum(x.amount), 0) as xp,
                coalesce(sum(x.gold) filter (where x.quest_id is not null or x.bounty_id is not null or x.reason like 'Bounty Board:%' or x.reason like 'Daily streak:%' or x.reason like 'King''s order:%' or x.reason like 'King''s call:%'), 0) as gold
           from quest.xp_log x, r where x.created_at >= r.t0 and x.created_at < r.t1 group by 1),
  pl as (select p.id, p.name, p.role, p.active, p.guild_id,
                coalesce(bt.b_in, 0) b_in, coalesce(bt.b_paid, 0) b_paid, coalesce(bt.b_back, 0) b_back, coalesce(bt.b_wait, 0) b_wait,
                coalesce(ev.b_bonus, 0) b_bonus, coalesce(ev.q_in, 0) q_in, coalesce(xl.q_done, 0) q_done, coalesce(xl.r_done, 0) r_done, coalesce(ev.q_back, 0) q_back,
                coalesce(xl.xp, 0) xp, coalesce(xl.gold, 0) gold, quest.streak(p.id) as streak
           from quest.players p left join bt on bt.player_id = p.id left join ev on ev.player_id = p.id left join xl on xl.player_id = p.id
          where p.role <> 'admin' and (p.active or bt.player_id is not null or ev.player_id is not null or xl.player_id is not null)),
  -- every posted quest: when it was made, when it was finished (if it was), and the guilds it was for. A limited-time quest is for each guild in its group;
  -- one open to the whole org is its own guild's until another guild's hero finishes it. Deleted quests are gone from both counts.
  gq as (select k.id, k.created_at as made_at, case when s.status = 'complete' then coalesce(s.reviewed_at, s.updated_at) end as done_at,
                case when k.limited and (cardinality(k.lim_guilds) > 0 or pt.gs is not null) then k.lim_guilds || coalesce(pt.gs, '{}')
                     when k.org_wide and s.status = 'complete' then array[coalesce(h.guild_id, k.guild_id)] else array[k.guild_id] end as gs
           from quest.quests k left join quest.quest_state s on s.quest_id = k.id left join quest.players h on h.id = coalesce(s.claimed_by, s.submitted_by)
           left join lateral (select array_agg(distinct p.guild_id) as gs from quest.quest_party qp join quest.players p on p.id = qp.player_id where qp.quest_id = k.id) pt on true
          where not k.pending),
  -- every quest turned in, by whom, and what became of that turn-in: the first approval or send-back after it
  ti as (select e.id, e.created_at as at, e.player_id, p.name, p.guild_id, e.quest_id, coalesce(k.title, regexp_replace(e.text, '^.*? turned in ', '')) as title, k.xp, coalesce(k.limited, false) as limited,
                case when o.kind = 'complete' and (select u.kind from quest.events u where u.quest_id = e.quest_id and u.kind in ('complete', 'takeback') and u.id > o.id order by u.id limit 1) = 'takeback' then 'takeback' else o.kind end as outcome, o.created_at as reviewed_at, s.status as now_status
           from quest.events e cross join r join quest.players p on p.id = e.player_id
           left join quest.quests k on k.id = e.quest_id left join quest.quest_state s on s.quest_id = e.quest_id
           left join lateral (select o.id, o.kind, o.created_at from quest.events o where o.quest_id = e.quest_id and o.kind in ('complete', 'reject') and o.created_at >= e.created_at order by o.created_at limit 1) o on true
          where e.kind = 'submit' and e.created_at >= r.t0 and e.created_at < r.t1 order by e.created_at desc limit 500),
  -- every quest made, and who made it. Quests from before we kept track (no posted_by) were the owner's: nobody else could post then.
  qm as (select k.id, k.created_at as at, k.title, k.guild_id as for_guild, k.pending, k.limited, k.org_wide, k.xp,
                p.name, coalesce(p.role, 'admin') as role, p.guild_id as from_guild
           from quest.quests k cross join r left join quest.players p on p.id = k.posted_by
          where k.created_at >= r.t0 and k.created_at < r.t1 order by k.created_at desc limit 500),
  -- when each hero used their free spin (Unix seconds, newest first), the owner included, and everyone who has the Shop but didn't
  fs as (select p.id, p.name, p.role, p.guild_id, p.active, coalesce(s.at, '[]'::jsonb) as at
           from quest.players p cross join r
           left join lateral (select jsonb_agg(extract(epoch from x.created_at)::bigint order by x.created_at desc) as at from quest.xp_log x
                 where x.player_id = p.id and x.reason = 'Shop: free daily spin' and x.created_at >= r.t0 and x.created_at < r.t1) s on true
          where s.at is not null or (p.active and quest.can(p, 'shop'))),
  -- every Expedition run. Before runs were kept, only wins were, by when they finished (old). A run the game stopped reporting on was left.
  er as (select e.player_id, e.started_at as at, e.map, e.secs, e.stop, false as old, case when e.result = 'playing' and e.last_at < now() - interval '3 minutes' then 'quit' else e.result end as res
           from quest.exp_runs e cross join r where e.started_at >= r.t0 and e.started_at < r.t1
         union all
         select x.player_id, x.created_at, case when x.reason like 'Expedition: defeated Ny%' then 2 when x.reason like 'Expedition: defeated Hrimvoss%' then 3 else 1 end, null, 5, true, 'won'
           from quest.xp_log x cross join r where x.reason like 'Expedition: defeated %' and x.created_at >= r.t0 and x.created_at < r.t1
            and not exists (select 1 from quest.exp_runs e where e.player_id = x.player_id and x.created_at between e.started_at and e.last_at + interval '10 minutes')),
  ex as (select p.id, p.name, p.role, p.guild_id, p.active, coalesce(s.runs, '[]'::jsonb) as runs
           from quest.players p left join (select er.player_id, jsonb_agg(jsonb_build_object('at', extract(epoch from er.at)::bigint, 'map', er.map, 'res', er.res, 'secs', er.secs, 'stop', er.stop, 'old', er.old) order by er.at desc) as runs
                 from er group by 1) s on s.player_id = p.id
          where s.runs is not null or (p.active and quest.can(p, 'expedition'))),
  -- every King's order sent out, what became of it and who did it. set = a new appointment (waiting: the owner hasn't approved it yet), cant = the customer couldn't do another day,
  -- missed = wiped at 7 am with nobody having handled it, up = still on the board, down = taken down by whoever posted it. again: the owner can put it back up (it's that lead's last order).
  ko as (select q.id, q.created_at as at, q.lead, q.town, q.link_url, p.name as from_name, p.role as from_role, coalesce(q.submitted_at, q.off_at) as end_at, q.status = 'submitted' as waiting,
                case when q.status in ('submitted', 'done') then 'set' when q.status = 'closed' then 'cant' when q.status = 'removed' then 'down' when q.off_at <= now() then 'missed' else 'up' end as res,
                case when q.status in ('submitted', 'done', 'closed') then q.claimed_by end as who_id, case when q.status in ('submitted', 'done', 'closed') then c.name end as who,
                case when q.status in ('submitted', 'done') then q.new_at end as new_at,
                (q.status = 'closed' or (q.status = 'open' and q.off_at <= now())) and not exists (select 1 from quest.rescues z where z.org_id = q.org_id and z.link_url = q.link_url and z.id > q.id and z.status <> 'removed') as again,
                coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'kind', t.kind, 'note', t.note, 'at', t.created_at) order by t.id)
                   from quest.rescue_tries t join quest.players h on h.id = t.player_id where t.rescue_id = q.id), '[]'::jsonb) as log
           from quest.rescues q cross join r left join quest.players p on p.id = q.posted_by left join quest.players c on c.id = q.claimed_by
          where q.created_at >= r.t0 and q.created_at < r.t1 order by q.created_at desc limit 2000)
  select jsonb_build_object('range', r.name, 'from', r.t0, 'to', least(r.t1, now()),
    'q_made', (select count(*) from gq where gq.made_at >= r.t0 and gq.made_at < r.t1), 'q_fixed', (select count(*) from gq where gq.done_at >= r.t0 and gq.done_at < r.t1),
    'orders', coalesce((select jsonb_agg(to_jsonb(ko) order by ko.at desc) from ko), '[]'::jsonb),
    'spins', coalesce((select jsonb_agg(to_jsonb(fs) order by jsonb_array_length(fs.at) desc, fs.name) from fs), '[]'::jsonb),
    'runs', coalesce((select jsonb_agg(to_jsonb(ex) order by jsonb_array_length(ex.runs) desc, ex.name) from ex), '[]'::jsonb),
    'made', coalesce((select jsonb_agg(to_jsonb(qm) order by qm.at desc) from qm), '[]'::jsonb),
    'turnins', coalesce((select jsonb_agg(jsonb_build_object('id', ti.id, 'at', ti.at, 'player_id', ti.player_id, 'name', ti.name, 'guild_id', ti.guild_id, 'quest_id', ti.quest_id,
        'title', ti.title, 'xp', ti.xp, 'limited', ti.limited, 'reviewed_at', ti.reviewed_at,
        'result', case ti.outcome when 'complete' then 'approved' when 'reject' then 'back' when 'takeback' then 'undone' else case when ti.now_status = 'submitted' then 'waiting' else 'gone' end end) order by ti.at desc) from ti), '[]'::jsonb),
    'guilds', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name,
        'q_made', (select count(*) from gq where g.id = any(gq.gs) and gq.made_at >= r.t0 and gq.made_at < r.t1),
        'q_fixed', (select count(*) from gq where g.id = any(gq.gs) and gq.done_at >= r.t0 and gq.done_at < r.t1),
        'players', coalesce((select jsonb_agg(to_jsonb(pl) - 'guild_id' order by pl.b_paid desc, pl.q_done desc, pl.name) from pl where pl.guild_id = g.id), '[]'::jsonb))
        order by g.id) from quest.guilds g), '[]'::jsonb))
    from r
$f$;
-- a writer draft as the page sends it back with a new quest: only the quest's own fields, at a sane size, or nothing
create or replace function quest.scribe_clean(d jsonb) returns jsonb language sql immutable as $f$
  select case when jsonb_typeof(d) = 'object' and length(d::text) < 30000 then (
    select nullif(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(d)
     where key in ('title', 'giver', 'flavor', 'objectives', 'notes', 'level', 'claim_hours', 'elite', 'reward_title', 'reward_item')) end
$f$;
create or replace function quest.scribe_done(p_id bigint, p_in int, p_out int) returns void language sql as $f$
  update quest.scribe_log set done = true, input_tokens = p_in, output_tokens = p_out where id = p_id
$f$;
create or replace function quest.scribe_drop(p_id bigint) returns void language sql as $f$
  delete from quest.scribe_log where id = p_id and not done
$f$;
