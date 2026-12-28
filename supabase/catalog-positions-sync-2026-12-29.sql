-- Run the whole file in the Supabase SQL editor.
--
-- The catalog import now also copies positions onto every linked owned
-- player, like price and stats. Before this, a player who lost or gained a
-- position in the catalog kept the old ones on every roster. Positions edited
-- on the Players page last until the next import that includes the player.
-- Safe to re-run.
create or replace function apply_catalog_import(rows jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  import_row jsonb;
  catalog_id uuid;
begin
  if not exists (select 1 from profiles where user_id = auth.uid() and is_admin) then
    raise exception 'not authorized';
  end if;

  for import_row in select * from jsonb_array_elements(rows)
  loop
    insert into player_catalog (name, positions, price, offense, defense, team, updated_at)
    values (
      import_row->>'name',
      (select array_agg(value::text) from jsonb_array_elements_text(import_row->'positions')),
      (import_row->>'price')::numeric,
      (import_row->>'offense')::numeric,
      (import_row->>'defense')::numeric,
      import_row->>'team',
      now()
    )
    on conflict (lower(name)) do update
      set positions = excluded.positions,
          price = excluded.price,
          offense = excluded.offense,
          defense = excluded.defense,
          team = coalesce(excluded.team, player_catalog.team),
          updated_at = now()
    returning id into catalog_id;

    update players
    set positions = (select c.positions from player_catalog c where c.id = catalog_id),
        current_salary = (import_row->>'price')::numeric,
        offense = (import_row->>'offense')::numeric,
        defense = (import_row->>'defense')::numeric
    where catalog_player_id = catalog_id
      and not is_x_player;
  end loop;
end;
$$;

revoke execute on function apply_catalog_import(jsonb) from anon;

-- One-time catch-up: owned players whose positions already drifted from the
-- catalog. Lists every roster row it changed.
with drifted as (
  select p.id, p.name, p.positions as old_positions, c.positions as new_positions
  from players p
  join player_catalog c on c.id = p.catalog_player_id
  where not p.is_x_player
    and not (p.positions @> c.positions and p.positions <@ c.positions)
), fixed as (
  update players p
  set positions = d.new_positions
  from drifted d
  where p.id = d.id
  returning p.id
)
select d.name, d.old_positions, d.new_positions
from drifted d
join fixed f on f.id = d.id
order by d.name;
