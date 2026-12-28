-- Legend X update, 2026-12-29: 59 Legend X players from the game's list.
-- Run the whole file in the Supabase SQL editor. Safe to re-run.
--
-- Standard X Players are left alone, even when they share a legend's name.
-- Nothing is deleted: a Legend X already in the pool but not on this list is
-- only reported.
--
-- The game's cards don't show positions, so a player already in the pool
-- keeps their current positions. The positions below are only used for
-- players who aren't in it yet; the result marks those "check positions".

-- X Pool: the same player can be both an X Player and a Legend X, as two
-- separate pool entries. Pool entries are unique per name and tier, and the
-- import only links an owned X Player to the entry of its own tier.
-- Safe to re-run.
create unique index if not exists x_pool_name_tier_key on x_pool (lower(name), x_tier);
drop index if exists x_pool_name_key;

create or replace function apply_x_pool_import(rows jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  import_row jsonb;
  pool_id uuid;
  pool_name text;
begin
  if not exists (select 1 from profiles where user_id = auth.uid() and is_admin) then
    raise exception 'not authorized';
  end if;

  for import_row in select * from jsonb_array_elements(rows)
  loop
    pool_name := trim(import_row->>'name');

    insert into x_pool (name, team, positions, x_tier, offense, defense, updated_at)
    values (
      pool_name,
      import_row->>'team',
      (select array_agg(value::text) from jsonb_array_elements_text(import_row->'positions')),
      coalesce(import_row->>'tier', 'standard'),
      (import_row->>'offense')::numeric,
      (import_row->>'defense')::numeric,
      now()
    )
    on conflict (lower(name), x_tier) do update
      set name = excluded.name,
          team = excluded.team,
          positions = excluded.positions,
          offense = excluded.offense,
          defense = excluded.defense,
          updated_at = now()
    returning id into pool_id;

    update players
    set x_pool_id = pool_id
    where is_x_player
      and x_pool_id is null
      and x_tier = coalesce(import_row->>'tier', 'standard')
      and lower(replace(trim(name), '’', '''')) = lower(replace(pool_name, '’', ''''));

    update players p
    set name = x.name,
        team = x.team,
        positions = x.positions,
        x_tier = x.x_tier,
        offense = x.offense,
        defense = x.defense
    from x_pool x
    where x.id = pool_id
      and p.x_pool_id = pool_id;
  end loop;
end;
$$;

revoke execute on function apply_x_pool_import(jsonb) from anon;

drop table if exists pg_temp.legend_update;
create temp table legend_update as
with list(name, team, positions, offense, defense) as (values
  ('Dirk Nowitzki', 'DAL', array['PF'], 292, 208),
  ('Carmelo Anthony', 'DEN', array['SF','PF'], 297, 203),
  ('Kobe Bryant', 'LAL', array['SG'], 299, 201),
  ('Kevin Garnett', 'MIN', array['PF'], 249, 251),
  ('Chris Paul', 'NOP', array['PG'], 274, 226),
  ('Ray Allen', 'MIL', array['SG'], 290, 210),
  ('Steve Nash', 'PHX', array['PG'], 303, 197),
  ('Tim Duncan', 'SAS', array['PF','C'], 248, 252),
  ('Jason Kidd', 'BKN', array['PG'], 241, 259),
  ('Derrick Rose', 'CHI', array['PG'], 297, 203),
  ('Dwyane Wade', 'MIA', array['SG'], 291, 209),
  ('Tracy McGrady', 'ORL', array['SG','SF'], 258, 242),
  ('Marc Gasol', 'MEM', array['C'], 238, 262),
  ('Dominique Wilkins', 'ATL', array['SF'], 298, 202),
  ('Julius Erving', 'BKN', array['SF'], 289, 211),
  ('Larry Bird', 'BOS', array['SF','PF'], 292, 208),
  ('Larry Johnson', 'CHA', array['SF','PF'], 278, 222),
  ('Scottie Pippen', 'CHI', array['SF'], 242, 258),
  ('Mark Price', 'CLE', array['PG'], 291, 209),
  ('Mark Aguirre', 'DAL', array['SF'], 297, 203),
  ('Alex English', 'DEN', array['SF'], 296, 204),
  ('Isiah Thomas', 'DET', array['PG'], 288, 212),
  ('Rick Barry', 'GSW', array['SF'], 302, 198),
  ('Hakeem Olajuwon', 'HOU', array['C'], 251, 249),
  ('Reggie Miller', 'IND', array['SG'], 300, 200),
  ('Danny Manning', 'LAC', array['SF','PF'], 271, 229),
  ('Shaquille O''Neal', 'LAL', array['C'], 298, 202),
  ('Zach Randolph', 'MEM', array['PF'], 278, 222),
  ('Alonzo Mourning', 'MIA', array['C'], 226, 274),
  ('Oscar Robertson', 'SAC', array['PG'], 291, 209),
  ('Stephon Marbury', 'MIN', array['PG'], 282, 218),
  ('Jamal Mashburn', 'NOP', array['SF'], 287, 213),
  ('Patrick Ewing', 'NYK', array['C'], 251, 249),
  ('Dwight Howard', 'ORL', array['C'], 228, 272),
  ('Charles Barkley', 'PHX', array['PF'], 298, 202),
  ('Clyde Drexler', 'POR', array['SG'], 282, 218),
  ('Chris Webber', 'SAC', array['PF'], 283, 217),
  ('David Robinson', 'SAS', array['C'], 246, 254),
  ('Vince Carter', 'TOR', array['SG','SF'], 296, 204),
  ('Karl Malone', 'UTA', array['PF'], 299, 201),
  ('Elvin Hayes', 'WAS', array['PF','C'], 250, 250),
  ('Dikembe Mutombo', 'ATL', array['C'], 190, 310),
  ('Bill Russell', 'BOS', array['C'], 190, 310),
  ('Glen Rice', 'CHA', array['SF'], 300, 200),
  ('LeBron James', 'CLE', array['SF','PF'], 280, 220),
  ('Grant Hill', 'DET', array['SF'], 276, 224),
  ('Stephen Curry', 'GSW', array['PG'], 320, 180),
  ('James Harden', 'HOU', array['PG','SG'], 310, 190),
  ('George McGinnis', 'IND', array['PF'], 266, 234),
  ('World B. Free', 'LAC', array['PG','SG'], 306, 194),
  ('Kareem Abdul-Jabbar', 'MIL', array['C'], 266, 234),
  ('Bernard King', 'NYK', array['SF'], 316, 184),
  ('Russell Westbrook', 'OKC', array['PG'], 286, 214),
  ('Kevin Durant', 'OKC', array['SF','PF'], 300, 200),
  ('Moses Malone', 'PHI', array['C'], 246, 254),
  ('Bill Walton', 'POR', array['C'], 216, 284),
  ('Kyle Lowry', 'TOR', array['PG'], 270, 230),
  ('John Stockton', 'UTA', array['PG'], 260, 240),
  ('Gilbert Arenas', 'WAS', array['PG'], 306, 194)
),
pool as (
  select *, regexp_replace(lower(name), '[^a-z]', '', 'g') as name_key from x_pool
)
select
  l.name, l.team, l.offense, l.defense,
  regexp_replace(lower(l.name), '[^a-z]', '', 'g') as name_key,
  legend.id as pool_id,
  coalesce(legend.positions, standard.positions, l.positions) as positions,
  legend.id is null and standard.id is null as check_positions,
  case
    when legend.id is null then 'added'
    when (legend.team, legend.offense, legend.defense) is distinct from (l.team, l.offense::numeric, l.defense::numeric) then 'updated'
    else 'unchanged'
  end as result,
  legend.team as old_team, legend.offense as old_offense, legend.defense as old_defense
from list l
left join pool legend on legend.name_key = regexp_replace(lower(l.name), '[^a-z]', '', 'g') and legend.x_tier = 'legend'
left join pool standard on standard.name_key = regexp_replace(lower(l.name), '[^a-z]', '', 'g') and standard.x_tier = 'standard';

update x_pool x
set name = u.name, team = u.team, offense = u.offense, defense = u.defense, updated_at = now()
from legend_update u
where x.id = u.pool_id and u.result = 'updated';

insert into x_pool (name, team, positions, x_tier, offense, defense)
select name, team, positions, 'legend', offense, defense
from legend_update
where pool_id is null;

update legend_update u
set pool_id = x.id
from x_pool x
where u.pool_id is null and x.name = u.name and x.x_tier = 'legend';

-- Link owned Legend X players added by hand, then copy the new values onto
-- every linked one. Owned players keep their positions when the pool's are
-- unconfirmed.
update players p
set x_pool_id = u.pool_id
from legend_update u
where p.is_x_player and p.x_pool_id is null and p.x_tier = 'legend'
  and regexp_replace(lower(p.name), '[^a-z]', '', 'g') = u.name_key;

update players p
set name = u.name, team = u.team, x_tier = 'legend', offense = u.offense, defense = u.defense,
    positions = case when u.check_positions then p.positions else u.positions end
from legend_update u
where p.x_pool_id = u.pool_id;

select
  u.result || case when u.check_positions then ', check positions' else '' end as result,
  u.name, u.team, array_to_string(u.positions, '/') as positions, u.offense, u.defense,
  u.old_team, u.old_offense, u.old_defense
from legend_update u
union all
select 'NOT ON THE NEW LIST, left as is', x.name, x.team, array_to_string(x.positions, '/'), x.offense, x.defense, null, null, null
from x_pool x
where x.x_tier = 'legend' and not exists (select 1 from legend_update u where u.pool_id = x.id)
order by 1, 2;
