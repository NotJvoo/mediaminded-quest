-- The Raid: functions used by the live raid server (raid/index.mjs). Safe to run again. Run after schema.sql and logic.sql.
-- The fight itself runs in raid/core.mjs; Postgres holds the schedule, the loot rules and the "who runs the fight" lease.
-- None of these functions are reachable through quest.api(), so a player can't call them.

-- A hero as the raid server needs them: class, level, learned abilities and worn gear.
create or replace function quest.raid_hero(pid uuid) returns jsonb language sql stable as $f$
  select jsonb_build_object('id', p.id, 'name', p.name, 'cls', p.class, 'admin', p.role = 'admin',
    'L', quest.level((select coalesce(sum(x.amount), 0) from quest.xp_log x where x.player_id = p.id)),
    'abil', coalesce((select jsonb_agg(pa.ability_key order by pa.tier) from quest.player_abilities pa where pa.player_id = p.id and pa.class = p.class), '[]'::jsonb),
    'gear', coalesce((select jsonb_agg(jsonb_build_object('stats', g.stats, 'special', g.special)) from quest.gear g where g.player_id = p.id and g.equipped is not null), '[]'::jsonb)) || quest.raid_today(p.id)
    from quest.players p where p.id = pid and p.active
$f$;

create or replace function quest.raid_auth(p_token text) returns jsonb language sql stable as $f$
  select jsonb_build_object('hero', (select quest.raid_hero(p.id) from quest.players p where p.id = se.player_id and (p.role = 'admin' or quest.has(p.guild_id, 'raid'))),   -- nobody, if their guild has no Raid
                            'window', quest.raid_window(), 'now', now(),
                            -- a fight that outlives the window can be rejoined, but only by the heroes who are in it
                            'running', (select until > now() from quest.raid_lease where id = 1)
                                       and exists (select 1 from quest.raid_tries t where t.player_id = se.player_id and t.created_at > now() - interval '20 minutes'))
    from quest.sessions se
   where se.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and se.expires_at > now()
$f$;

-- One round trip for a server copy: renew or take the lease, post messages, collect the messages waiting for it.
-- dst is a copy's id, or 'lead' for whichever copy runs the fight.
create or replace function quest.raid_sync(me text, outbox jsonb default '[]', want boolean default true) returns jsonb language plpgsql as $f$
declare own text; box jsonb; w jsonb;
begin
  if want then
    update quest.raid_lease set owner = me, until = now() + interval '6 seconds' where id = 1 and (owner = me or until < now());
  else
    update quest.raid_lease set until = now() where id = 1 and owner = me;
  end if;
  select case when until > now() then owner else '' end into own from quest.raid_lease where id = 1;
  insert into quest.raid_bus(dst, body) select m->>'dst', m->'body' from jsonb_array_elements(outbox) m;
  with got as (delete from quest.raid_bus where dst = me or (dst = 'lead' and own = me) returning id, body)
    select coalesce(jsonb_agg(body order by id), '[]'::jsonb) into box from got;
  delete from quest.raid_bus where at < now() - interval '1 minute';
  w := quest.raid_window();
  return jsonb_build_object('lead', own = me, 'owner', own, 'box', box, 'window', w, 'now', now(),
    'wipes', coalesce((select wipes from quest.raid_slots where starts_at = (w->>'starts_at')::timestamptz), 0));
end $f$;

-- A fight begins: it costs everyone in it one of the day's two attempts, so leaving a lost fight doesn't save one.
create or replace function quest.raid_start(slot timestamptz, pids uuid[]) returns void language sql as $f$
  insert into quest.raid_tries(player_id, starts_at)
    select p.id, slot from quest.players p where p.id = any(pids) and (quest.raid_today(p.id, slot)->>'left')::int > 0
$f$;

-- The server broke during a fight: give that attempt back.
create or replace function quest.raid_void(slot timestamptz, pids uuid[]) returns void language sql as $f$
  delete from quest.raid_tries where id in (select max(id) from quest.raid_tries where player_id = any(pids) and starts_at = slot group by player_id)
$f$;

create or replace function quest.raid_wipe(slot timestamptz) returns void language sql as $f$
  insert into quest.raid_slots(starts_at, wipes) values (slot, 1) on conflict (starts_at) do update set wipes = quest.raid_slots.wipes + 1
$f$;

-- The boss is down: everyone in the party who hasn't won yet that day gets one piece of gear, already opened.
-- quality (0 to 1) is how cleanly the party played. It slides the odds between the two rows in `odds`.
create or replace function quest.raid_win(slot timestamptz, pids uuid[], quality numeric, boss text) returns jsonb language plpgsql as $f$
declare
  rar text[] := array['common','uncommon','rare','epic','legendary','radiant','mystique'];
  lo numeric[] := array[0, 0, 72, 18, 7.5, 1.9, 0.6];       -- sloppy kill: rare is the worst a raid can drop
  hi numeric[] := array[0, 0, 52, 29, 13, 4.4, 1.6];        -- flawless kill
  q numeric := greatest(0, least(1, coalesce(quality, 0)));
  pl record; r numeric; i int; v_rar text; v_slot text; roll jsonb; it quest.gear; res jsonb := '{}'; names text;
begin
  insert into quest.raid_slots(starts_at, kills) values (slot, 1) on conflict (starts_at) do update set kills = quest.raid_slots.kills + 1, wipes = 0;
  for pl in select id, name from quest.players where id = any(pids) and active order by name loop
    if (quest.raid_today(pl.id, slot)->>'looted')::boolean then continue; end if;
    insert into quest.raid_loot(player_id, starts_at, quality) values (pl.id, slot, q) on conflict do nothing;
    if not found then continue; end if;
    r := random() * 100; i := 1;
    while i < 7 and r >= lo[i] + (hi[i] - lo[i]) * q loop r := r - (lo[i] + (hi[i] - lo[i]) * q); i := i + 1; end loop;
    v_rar := rar[i];
    v_slot := (array['weapon','offhand','head','chest','legs','hands','feet','neck','ring'])[1 + floor(random() * 9)::int];
    roll := quest.roll_gear(v_slot, v_rar);
    insert into quest.gear(player_id, slot, rarity, opened, opened_at, name, stats, special)
      values (pl.id, v_slot, v_rar, true, now(), roll->>'name', roll->'stats', coalesce(roll->>'special', '')) returning * into it;
    update quest.raid_loot set gear_id = it.id where player_id = pl.id and starts_at = slot;
    res := res || jsonb_build_object(pl.id::text, to_jsonb(it));
    if v_rar in ('legendary', 'radiant', 'mystique') then
      insert into quest.events(kind, player_id, text) values ('loot', pl.id, pl.name || ' looted ' || it.name || ' (' || initcap(v_rar) || ') from ' || boss || '!');
    end if;
  end loop;
  select string_agg(name, ', ' order by name) into names from quest.players where id = any(pids);
  insert into quest.events(kind, text) values ('raid', names || ' brought down ' || boss || ' in the raid!');
  return res;
end $f$;
