-- =============================================================================
-- TEAM WORDLE ARENA - COMPLETE IDEMPOTENT SUPABASE SCHEMA
-- =============================================================================
-- Run this entire file in the Supabase SQL Editor. It is safe to run repeatedly.
-- Guest gameplay is intentionally permissive because guests have no auth.uid().
-- Move guest writes behind a trusted server endpoint for a hostile/public service.
-- =============================================================================

create extension if not exists "pgcrypto";

-- Registered users and roles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  role text not null default 'player' check (role in ('admin', 'player')),
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists role text not null default 'player';
alter table public.profiles add column if not exists created_at timestamptz not null default now();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, role)
  values (
    new.id,
    new.email,
    case
      when lower(coalesce(new.email, '')) = 'srikavipriyan3@gmail.com' then 'admin'
      when coalesce(new.raw_user_meta_data->>'role', '') = 'admin' then 'admin'
      else 'player'
    end
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Rooms
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  admin_id uuid references public.profiles (id) on delete set null,
  status text not null default 'lobby'
    check (status in ('lobby', 'active', 'finished')),
  game_type text not null default 'wordle'
    check (game_type in ('wordle', 'bingo', 'codenames')),
  bingo_size integer not null default 5
    check (bingo_size between 3 and 10),
  duration_seconds integer not null default 300 check (duration_seconds > 0),
  started_at timestamptz,
  turn_order uuid[] not null default '{}',
  current_turn_index integer not null default 0,
  called_numbers integer[] not null default '{}',
  turn_expires_at timestamptz,
  timer_enabled boolean not null default false,
  codenames_board jsonb not null default '[]'::jsonb,
  codenames_turn_team text not null default 'red',
  codenames_phase text not null default 'clue',
  codenames_clue text,
  codenames_clue_number integer not null default 0,
  codenames_guesses_remaining integer not null default 0,
  codenames_winner text,
  coup_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.rooms add column if not exists code text;
alter table public.rooms add column if not exists admin_id uuid references public.profiles (id) on delete set null;
alter table public.rooms add column if not exists status text not null default 'lobby';
alter table public.rooms add column if not exists game_type text not null default 'wordle';
alter table public.rooms add column if not exists bingo_size integer not null default 5;
alter table public.rooms add column if not exists duration_seconds integer not null default 300;
alter table public.rooms add column if not exists started_at timestamptz;
alter table public.rooms add column if not exists turn_order uuid[] not null default '{}';
alter table public.rooms add column if not exists current_turn_index integer not null default 0;
alter table public.rooms add column if not exists called_numbers integer[] not null default '{}';
alter table public.rooms add column if not exists turn_expires_at timestamptz;
alter table public.rooms add column if not exists timer_enabled boolean not null default false;
alter table public.rooms add column if not exists codenames_board jsonb not null default '[]'::jsonb;
alter table public.rooms add column if not exists codenames_turn_team text not null default 'red';
alter table public.rooms add column if not exists codenames_phase text not null default 'clue';
alter table public.rooms add column if not exists codenames_clue text;
alter table public.rooms add column if not exists codenames_clue_number integer not null default 0;
alter table public.rooms add column if not exists codenames_guesses_remaining integer not null default 0;
alter table public.rooms add column if not exists codenames_winner text;
alter table public.rooms add column if not exists coup_state jsonb not null default '{}'::jsonb;
alter table public.rooms add column if not exists created_at timestamptz not null default now();
alter table public.rooms drop constraint if exists rooms_game_type_check;
alter table public.rooms add constraint rooms_game_type_check check (game_type in ('wordle', 'bingo', 'codenames', 'coup'));
alter table public.rooms drop constraint if exists rooms_bingo_size_check;
alter table public.rooms add constraint rooms_bingo_size_check check (bingo_size between 3 and 10);
create unique index if not exists rooms_code_unique_idx on public.rooms (code);
create index if not exists rooms_admin_id_idx on public.rooms (admin_id);

-- Shared target words per room and level
create table if not exists public.room_words (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  level integer not null check (level >= 1),
  target_word text not null,
  unique (room_id, level)
);

alter table public.room_words add column if not exists room_id uuid references public.rooms (id) on delete cascade;
alter table public.room_words add column if not exists level integer not null default 1;
alter table public.room_words add column if not exists target_word text not null default '';
create unique index if not exists room_words_room_level_unique_idx on public.room_words (room_id, level);
create index if not exists room_words_room_id_idx on public.room_words (room_id);

-- Current multi-level player state and admin telemetry
create table if not exists public.player_game_states (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  player_identifier text not null,
  display_name text not null,
  current_level integer not null default 1,
  total_score integer not null default 0,
  is_finished boolean not null default false,
  is_spectator boolean not null default false,
  bingo_card integer[],
  completed_lines integer not null default 0,
  guesses_json jsonb not null default '{"levels":{}}'::jsonb,
  codenames_team text,
  codenames_role text not null default 'operative',
  updated_at timestamptz not null default now(),
  unique (room_id, player_identifier)
);

alter table public.player_game_states add column if not exists room_id uuid references public.rooms (id) on delete cascade;
alter table public.player_game_states add column if not exists player_identifier text;
alter table public.player_game_states add column if not exists display_name text not null default 'Guest';
alter table public.player_game_states add column if not exists current_level integer not null default 1;
alter table public.player_game_states add column if not exists total_score integer not null default 0;
alter table public.player_game_states add column if not exists is_finished boolean not null default false;
alter table public.player_game_states add column if not exists is_spectator boolean not null default false;
alter table public.player_game_states add column if not exists bingo_card integer[];
alter table public.player_game_states add column if not exists completed_lines integer not null default 0;
alter table public.player_game_states add column if not exists guesses_json jsonb not null default '{"levels":{}}'::jsonb;
alter table public.player_game_states add column if not exists codenames_team text;
alter table public.player_game_states add column if not exists codenames_role text not null default 'operative';
alter table public.player_game_states add column if not exists updated_at timestamptz not null default now();
create unique index if not exists player_game_states_room_player_unique_idx
  on public.player_game_states (room_id, player_identifier);
create index if not exists player_game_states_room_id_idx on public.player_game_states (room_id);

create or replace function public.set_player_game_state_spectator()
returns trigger
language plpgsql
as $$
declare
  room_status text;
begin
  select status into room_status
  from public.rooms
  where id = new.room_id
  for update;

  new.is_spectator := room_status = 'active';
  return new;
end;
$$;

drop trigger if exists player_game_states_set_spectator on public.player_game_states;
create trigger player_game_states_set_spectator
  before insert on public.player_game_states
  for each row execute function public.set_player_game_state_spectator();

create or replace function public.touch_player_game_state()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists player_game_states_touch on public.player_game_states;
create trigger player_game_states_touch
  before update on public.player_game_states
  for each row execute function public.touch_player_game_state();

-- Legacy leaderboard compatibility for components/Leaderboard.jsx
create table if not exists public.player_scores (
  id uuid primary key default gen_random_uuid(),
  player_name text not null,
  session_id text,
  attempts_used integer not null default 0,
  solved boolean not null default false,
  completion_time_ms bigint,
  last_board_state jsonb not null default '{"guesses":[]}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.player_scores add column if not exists player_name text not null default 'Player';
alter table public.player_scores add column if not exists session_id text;
alter table public.player_scores add column if not exists attempts_used integer not null default 0;
alter table public.player_scores add column if not exists solved boolean not null default false;
alter table public.player_scores add column if not exists completion_time_ms bigint;
alter table public.player_scores add column if not exists last_board_state jsonb not null default '{"guesses":[]}'::jsonb;
alter table public.player_scores add column if not exists created_at timestamptz not null default now();
alter table public.player_scores add column if not exists updated_at timestamptz not null default now();
create index if not exists player_scores_session_id_idx on public.player_scores (session_id);

create or replace function public.touch_player_score()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists player_scores_touch on public.player_scores;
create trigger player_scores_touch
  before update on public.player_scores
  for each row execute function public.touch_player_score();

-- Grants
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant usage, select, update on all sequences in schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated;
alter default privileges in schema public
  grant all privileges on tables to service_role;
alter default privileges in schema public
  grant usage, select, update on sequences to anon, authenticated;
alter default privileges in schema public
  grant all privileges on sequences to service_role;

-- RLS
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_words enable row level security;
alter table public.player_game_states enable row level security;
alter table public.player_scores enable row level security;

drop policy if exists profiles_select_all on public.profiles;
drop policy if exists profiles_insert_own on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_select_all on public.profiles
  for select to anon, authenticated using (true);
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (auth.uid() = id and role = 'player');
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and (role = 'player' or exists (
      select 1 from public.profiles current_profile
      where current_profile.id = auth.uid() and current_profile.role = 'admin'
    ))
  );

drop policy if exists rooms_select_all on public.rooms;
drop policy if exists rooms_insert_admin on public.rooms;
drop policy if exists rooms_update_owner on public.rooms;
create policy rooms_select_all on public.rooms
  for select to anon, authenticated using (true);
create policy rooms_insert_admin on public.rooms
  for insert to authenticated
  with check (
    admin_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );
create policy rooms_update_owner on public.rooms
  for update to authenticated
  using (admin_id = auth.uid()) with check (admin_id = auth.uid());

drop policy if exists room_words_select_all on public.room_words;
drop policy if exists room_words_insert_owner on public.room_words;
drop policy if exists room_words_update_owner on public.room_words;
create policy room_words_select_all on public.room_words
  for select to anon, authenticated using (true);
create policy room_words_insert_owner on public.room_words
  for insert to authenticated
  with check (exists (select 1 from public.rooms r where r.id = room_id and r.admin_id = auth.uid()));
create policy room_words_update_owner on public.room_words
  for update to authenticated
  using (exists (select 1 from public.rooms r where r.id = room_id and r.admin_id = auth.uid()))
  with check (exists (select 1 from public.rooms r where r.id = room_id and r.admin_id = auth.uid()));

drop policy if exists pgs_select_all on public.player_game_states;
drop policy if exists pgs_insert_all on public.player_game_states;
drop policy if exists pgs_update_guest on public.player_game_states;
drop policy if exists pgs_update_own on public.player_game_states;
create policy pgs_select_all on public.player_game_states
  for select to anon, authenticated using (true);
create policy pgs_insert_all on public.player_game_states
  for insert to anon, authenticated with check (true);
create policy pgs_update_guest on public.player_game_states
  for update to anon using (true) with check (true);
create policy pgs_update_own on public.player_game_states
  for update to authenticated
  using (
    player_identifier = auth.uid()::text
    or exists (select 1 from public.rooms r where r.id = room_id and r.admin_id = auth.uid())
  )
  with check (
    player_identifier = auth.uid()::text
    or exists (select 1 from public.rooms r where r.id = room_id and r.admin_id = auth.uid())
  );

create or replace function public.leave_room(
  p_room_id uuid,
  p_player_identifier text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  room_status text;
begin
  if auth.uid() is not null
    and p_player_identifier is distinct from auth.uid()::text then
    raise exception 'You can only leave as your own account';
  end if;

  select status into room_status
  from public.rooms
  where id = p_room_id
  for update;
  if not found then
    raise exception 'Room not found';
  end if;
  if room_status <> 'lobby' then
    raise exception 'You can only leave while the room is in the lobby';
  end if;

  delete from public.player_game_states
  where room_id = p_room_id
    and player_identifier = p_player_identifier;
  if not found then
    raise exception 'You are not in this room';
  end if;
end;
$$;

revoke all on function public.leave_room(uuid, text) from PUBLIC;
grant execute on function public.leave_room(uuid, text) to anon, authenticated;

-- Codenames clue, guess, pass, and timer operations.
create or replace function public.codenames_shuffle_teams(p_room_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  current_room public.rooms;
  participant_count integer;
begin
  select * into current_room
  from public.rooms
  where id = p_room_id
  for update;
  if not found
    or current_room.game_type <> 'codenames'
    or current_room.status <> 'lobby'
    or auth.uid() is null
    or current_room.admin_id is distinct from auth.uid() then
    raise exception 'Only the room admin can shuffle teams in a Codenames lobby';
  end if;

  select count(*) into participant_count
  from public.player_game_states
  where room_id = p_room_id and not is_spectator;
  if participant_count < 2 then
    raise exception 'At least two players are needed to shuffle teams';
  end if;

  with randomized_players as (
    select
      id,
      row_number() over (order by random()) as player_number,
      count(*) over () as total_players
    from public.player_game_states
    where room_id = p_room_id and not is_spectator
  ),
  assigned_teams as (
    select
      id,
      case
        when player_number <= ceil(total_players::numeric / 2) then 'red'
        else 'blue'
      end as team
    from randomized_players
  ),
  assigned_roles as (
    select
      id,
      team,
      row_number() over (partition by team order by random()) as team_rank
    from assigned_teams
  )
  update public.player_game_states as player
  set codenames_team = assigned_roles.team,
      codenames_role = case
        when assigned_roles.team_rank = 1 then 'spymaster'
        else 'operative'
      end
  from assigned_roles
  where player.id = assigned_roles.id;

  update public.player_game_states
  set codenames_team = null, codenames_role = 'operative'
  where room_id = p_room_id and is_spectator;

  return participant_count;
end;
$$;

create or replace function public.codenames_set_clue(
  p_room_id uuid,
  p_player_identifier text,
  p_clue text,
  p_number integer
)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  current_room public.rooms;
  player_state public.player_game_states;
begin
  select * into current_room from public.rooms where id = p_room_id for update;
  if current_room.game_type <> 'codenames' or current_room.status <> 'active' then
    raise exception 'Codenames room is not active';
  end if;
  if current_room.codenames_phase <> 'clue' then
    raise exception 'A clue is already active';
  end if;
  if current_room.timer_enabled and current_room.turn_expires_at <= now() then
    raise exception 'The turn timer has expired';
  end if;

  select * into player_state
  from public.player_game_states
  where room_id = p_room_id and player_identifier = p_player_identifier
  for update;
  if player_state.id is null then
    raise exception 'Player has not joined the room';
  end if;
  if player_state.codenames_team <> current_room.codenames_turn_team
    or player_state.codenames_role <> 'spymaster' then
    raise exception 'Only the active team spymaster can give a clue';
  end if;

  if coalesce(trim(p_clue), '') = '' then
    raise exception 'Enter a clue';
  end if;
  if p_clue ~ '[[:space:]]' then
    raise exception 'Clues must be one word';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(current_room.codenames_board) card
    where upper(card->>'word') = upper(trim(p_clue))
  ) then
    raise exception 'A clue cannot be a word on the board';
  end if;
  if p_number < 1 or p_number > 9 then
    raise exception 'Clue number must be between 1 and 9';
  end if;

  update public.rooms
  set codenames_clue = upper(trim(p_clue)),
      codenames_clue_number = p_number,
      codenames_phase = 'guess',
      codenames_guesses_remaining = p_number + 1
  where id = p_room_id;

  select * into current_room from public.rooms where id = p_room_id;
  return current_room;
end;
$$;

create or replace function public.codenames_guess(
  p_room_id uuid,
  p_player_identifier text,
  p_card_index integer
)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  current_room public.rooms;
  player_state public.player_game_states;
  card_type text;
  red_count integer;
  blue_count integer;
  next_team text;
begin
  select * into current_room from public.rooms where id = p_room_id for update;
  if current_room.game_type <> 'codenames' or current_room.status <> 'active' then
    raise exception 'Codenames room is not active';
  end if;
  if current_room.timer_enabled and current_room.turn_expires_at <= now() then
    raise exception 'The turn timer has expired';
  end if;
  if current_room.codenames_phase <> 'guess' then
    raise exception 'Wait for a clue';
  end if;
  if p_card_index < 0 or p_card_index >= jsonb_array_length(current_room.codenames_board) then
    raise exception 'Invalid card';
  end if;

  select * into player_state
  from public.player_game_states
  where room_id = p_room_id and player_identifier = p_player_identifier
  for update;
  if player_state.id is null then
    raise exception 'Player has not joined the room';
  end if;
  if player_state.codenames_team <> current_room.codenames_turn_team
    or player_state.codenames_role <> 'operative' then
    raise exception 'Only active team operatives can make guesses';
  end if;

  card_type := coalesce(current_room.codenames_board->p_card_index->>'type', '');
  if coalesce(current_room.codenames_board->p_card_index->>'revealed', 'false') = 'true' then
    raise exception 'That card has already been revealed';
  end if;

  update public.rooms
  set codenames_board = jsonb_set(
        codenames_board,
        array[p_card_index::text, 'revealed'],
        'true'::jsonb
      )
  where id = p_room_id;

  select * into current_room from public.rooms where id = p_room_id;

  if card_type = 'assassin' then
    next_team := case when current_room.codenames_turn_team = 'red' then 'blue' else 'red' end;
    update public.rooms
    set status = 'finished',
        codenames_phase = 'finished',
        codenames_winner = next_team,
        codenames_clue_number = 0,
        codenames_guesses_remaining = 0,
        turn_expires_at = null
    where id = p_room_id;
  else
    select count(*) into red_count
    from jsonb_array_elements(current_room.codenames_board) card
    where card->>'type' = 'red' and card->>'revealed' = 'true';
    select count(*) into blue_count
    from jsonb_array_elements(current_room.codenames_board) card
    where card->>'type' = 'blue' and card->>'revealed' = 'true';

    if red_count >= 9 then
      update public.rooms
      set status = 'finished', codenames_phase = 'finished',
          codenames_winner = 'red', codenames_guesses_remaining = 0,
          codenames_clue_number = 0,
          turn_expires_at = null
      where id = p_room_id;
    elsif blue_count >= 8 then
      update public.rooms
      set status = 'finished', codenames_phase = 'finished',
          codenames_winner = 'blue', codenames_guesses_remaining = 0,
          codenames_clue_number = 0,
          turn_expires_at = null
      where id = p_room_id;
    elsif card_type <> current_room.codenames_turn_team
      or current_room.codenames_guesses_remaining <= 1 then
      next_team := case when current_room.codenames_turn_team = 'red' then 'blue' else 'red' end;
      update public.rooms
      set codenames_turn_team = next_team,
          codenames_phase = 'clue',
          codenames_clue = null,
          codenames_clue_number = 0,
          codenames_guesses_remaining = 0,
          turn_expires_at = case
            when timer_enabled then now() + (duration_seconds * interval '1 second')
            else null
          end
      where id = p_room_id;
    else
      update public.rooms
      set codenames_guesses_remaining = codenames_guesses_remaining - 1
      where id = p_room_id;
    end if;
  end if;

  select * into current_room from public.rooms where id = p_room_id;
  return current_room;
end;
$$;

drop function if exists public.codenames_pass_turn(uuid);

create or replace function public.codenames_pass_turn(
  p_room_id uuid,
  p_player_identifier text
)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  current_room public.rooms;
  player_state public.player_game_states;
  next_team text;
begin
  select * into current_room from public.rooms where id = p_room_id for update;
  if current_room.game_type <> 'codenames' or current_room.status <> 'active' then
    raise exception 'Codenames room is not active';
  end if;
  if current_room.timer_enabled and current_room.turn_expires_at <= now() then
    raise exception 'The turn timer has expired';
  end if;
  if current_room.codenames_phase <> 'guess'
    or current_room.codenames_clue_number < 1
    or current_room.codenames_guesses_remaining >= current_room.codenames_clue_number + 1 then
    raise exception 'Make at least one guess before ending the turn';
  end if;

  select * into player_state
  from public.player_game_states
  where room_id = p_room_id and player_identifier = p_player_identifier
  for update;
  if player_state.id is null
    or player_state.is_spectator
    or player_state.codenames_team <> current_room.codenames_turn_team
    or player_state.codenames_role <> 'operative' then
    raise exception 'Only active team operatives can end guessing';
  end if;

  next_team := case when current_room.codenames_turn_team = 'red' then 'blue' else 'red' end;
  update public.rooms
  set codenames_turn_team = next_team,
      codenames_phase = 'clue',
      codenames_clue = null,
      codenames_clue_number = 0,
      codenames_guesses_remaining = 0,
      turn_expires_at = case
        when timer_enabled then now() + (duration_seconds * interval '1 second')
        else null
      end
  where id = p_room_id;
  select * into current_room from public.rooms where id = p_room_id;
  return current_room;
end;
$$;

create or replace function public.codenames_advance_turn(p_room_id uuid)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  current_room public.rooms;
begin
  select * into current_room from public.rooms where id = p_room_id for update;
  if current_room.game_type <> 'codenames' or current_room.status <> 'active'
    or not current_room.timer_enabled or current_room.turn_expires_at is null
    or current_room.turn_expires_at > now() then
    return current_room;
  end if;
  update public.rooms
  set codenames_turn_team = case
        when codenames_turn_team = 'red' then 'blue'
        else 'red'
      end,
      codenames_phase = 'clue',
      codenames_clue = null,
      codenames_clue_number = 0,
      codenames_guesses_remaining = 0,
      turn_expires_at = now() + (duration_seconds * interval '1 second')
  where id = p_room_id;
  select * into current_room from public.rooms where id = p_room_id;
  return current_room;
end;
$$;

grant execute on function public.codenames_pass_turn(uuid, text) to anon, authenticated;

-- Coup keeps hands and the undealt deck out of the publicly readable rooms table.
create table if not exists public.coup_private_state (
  room_id uuid primary key references public.rooms (id) on delete cascade,
  deck text[] not null,
  hands jsonb not null,
  exchange_cards text[] not null default '{}'
);
alter table public.coup_private_state enable row level security;
revoke all on public.coup_private_state from anon, authenticated, public;
grant all on public.coup_private_state to service_role;

create table if not exists public.coup_player_tokens (
  room_id uuid not null references public.rooms (id) on delete cascade,
  player_identifier text not null,
  token_hash text not null,
  primary key (room_id, player_identifier)
);
alter table public.coup_player_tokens enable row level security;
revoke all on public.coup_player_tokens from anon, authenticated, public;
grant all on public.coup_player_tokens to service_role;

create or replace function public.coup_token_hash(p_token text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  extension_schema text;
  result text;
begin
  select namespace.nspname into extension_schema
  from pg_extension extension
  join pg_namespace namespace on namespace.oid = extension.extnamespace
  where extension.extname = 'pgcrypto';
  if extension_schema is null then
    raise exception 'The pgcrypto extension is required for Coup guest seats';
  end if;

  execute format(
    'select encode(%I.digest($1, $2), ''hex'')',
    extension_schema
  ) into result using p_token, 'sha256';
  return result;
end;
$$;
revoke all on function public.coup_token_hash(text) from public, anon, authenticated;

create or replace function public.coup_join_room(
  p_room_id uuid,
  p_player_identifier text,
  p_display_name text,
  p_access_token text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  saved_token text;
begin
  if auth.uid() is not null and p_player_identifier is distinct from auth.uid()::text then
    raise exception 'You can only join Coup as your own account';
  end if;
  if coalesce(length(trim(p_display_name)), 0) = 0 or length(trim(p_display_name)) > 24 then
    raise exception 'Enter a display name between 1 and 24 characters';
  end if;
  if auth.uid() is null and (
    p_access_token is null or p_access_token !~ '^[0-9a-f]{64}$'
  ) then
    raise exception 'A valid guest seat key is required';
  end if;

  select * into room_row from public.rooms where id = p_room_id for update;
  if not found or room_row.game_type <> 'coup' or room_row.status = 'finished' then
    raise exception 'This Coup room is not open';
  end if;

  insert into public.player_game_states (
    room_id, player_identifier, display_name, current_level, total_score,
    is_finished, guesses_json, codenames_role
  )
  values (
    p_room_id, p_player_identifier, trim(p_display_name), 1, 0,
    false, '{"levels":{}}'::jsonb, 'operative'
  )
  on conflict (room_id, player_identifier) do update
    set display_name = excluded.display_name;

  if auth.uid() is null then
    insert into public.coup_player_tokens(room_id, player_identifier, token_hash)
    values (p_room_id, p_player_identifier, public.coup_token_hash(p_access_token))
    on conflict (room_id, player_identifier) do nothing;
    select token_hash into saved_token from public.coup_player_tokens
    where room_id = p_room_id and player_identifier = p_player_identifier;
    if saved_token is distinct from public.coup_token_hash(p_access_token) then
      raise exception 'This guest seat is already linked to another browser';
    end if;
  end if;
end;
$$;
revoke all on function public.coup_join_room(uuid, text, text, text) from public;
grant execute on function public.coup_join_room(uuid, text, text, text) to anon, authenticated;

create or replace function public.coup_authorize_player(
  p_room_id uuid,
  p_player_identifier text,
  p_access_token text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    if p_player_identifier is distinct from auth.uid()::text then
      raise exception 'You can only play as your own account';
    end if;
  elsif p_access_token is null or not exists (
    select 1 from public.coup_player_tokens
    where room_id = p_room_id
      and player_identifier = p_player_identifier
      and token_hash = public.coup_token_hash(p_access_token)
  ) then
    raise exception 'This guest seat key is invalid';
  end if;
end;
$$;
revoke all on function public.coup_authorize_player(uuid, text, text) from public, anon, authenticated;

create or replace function public.coup_alive_responders(p_state jsonb, p_excluded text[])
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(player.value->>'id' order by
    mod(
      (player.ordinality - 1) - (p_state->>'turn_index')::integer
        + jsonb_array_length(p_state->'players'),
      jsonb_array_length(p_state->'players')
    )
  ), '[]'::jsonb)
  from jsonb_array_elements(p_state->'players') with ordinality as player(value, ordinality)
  where coalesce((player.value->>'out')::boolean, false) = false
    and not (player.value->>'id' = any(coalesce(p_excluded, '{}'::text[])));
$$;
revoke all on function public.coup_alive_responders(jsonb, text[]) from public, anon, authenticated;

create or replace function public.coup_log(p_state jsonb, p_message text)
returns jsonb
language sql
volatile
set search_path = public
as $$
  select jsonb_set(
    p_state,
    '{history}',
    (coalesce(p_state->'history', '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object('message', p_message, 'at', now())
    ))
  );
$$;
revoke all on function public.coup_log(jsonb, text) from public, anon, authenticated;

create or replace function public.coup_advance_turn(p_state jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  players jsonb := p_state->'players';
  player_count integer := jsonb_array_length(p_state->'players');
  current_index integer := (p_state->>'turn_index')::integer;
  next_index integer;
  offset_index integer;
  alive_count integer := 0;
  winner text;
  result jsonb;
begin
  select count(*), min(player->>'name') into alive_count, winner
  from jsonb_array_elements(players) player
  where coalesce((player->>'out')::boolean, false) = false;

  if alive_count <= 1 then
    result := jsonb_set(p_state, '{phase}', '"finished"'::jsonb);
    result := jsonb_set(result, '{winner}', coalesce(to_jsonb(winner), 'null'::jsonb));
    return result;
  end if;

  for offset_index in 1..player_count loop
    next_index := (current_index + offset_index) % player_count;
    if coalesce((players->next_index->>'out')::boolean, false) = false then
      exit;
    end if;
  end loop;

  result := jsonb_set(p_state, '{turn_index}', to_jsonb(next_index));
  result := jsonb_set(result, '{phase}', '"action"'::jsonb);
  result := jsonb_set(result, '{action}', 'null'::jsonb);
  result := jsonb_set(result, '{responders}', '[]'::jsonb);
  result := jsonb_set(result, '{response_index}', '0'::jsonb);
  result := jsonb_set(result, '{pending_loss}', 'null'::jsonb);
  result := jsonb_set(result, '{after_loss}', 'null'::jsonb);
  return result;
end;
$$;
revoke all on function public.coup_advance_turn(jsonb) from public, anon, authenticated;

create or replace function public.coup_continue_action(p_room_id uuid, p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  action_data jsonb := p_state->'action';
  action_type text := action_data->>'type';
  actor text := action_data->>'actor';
  target text := action_data->>'target';
  blocker_roles text[];
  responders jsonb;
  result jsonb := p_state;
  private_state public.coup_private_state;
  player_index integer;
  player_count integer := jsonb_array_length(p_state->'players');
  actor_coins integer;
  target_coins integer;
  stolen integer;
  drawn text[];
  target_index integer;
  target_name text;
begin
  if action_type in ('foreign_aid', 'assassinate', 'steal')
    and coalesce((action_data->>'block_checked')::boolean, false) = false then
    if action_type = 'foreign_aid' then
      blocker_roles := array['Duke'];
      responders := public.coup_alive_responders(result, array[actor]);
    else
      blocker_roles := case action_type
        when 'assassinate' then array['Contessa']
        else array['Captain', 'Ambassador']
      end;
      responders := jsonb_build_array(target);
    end if;

    result := jsonb_set(result, '{action,block_checked}', 'true'::jsonb);
    result := jsonb_set(result, '{action,block_roles}', to_jsonb(blocker_roles));
    result := jsonb_set(result, '{phase}', '"block"'::jsonb);
    result := jsonb_set(result, '{responders}', responders);
    result := jsonb_set(result, '{response_index}', '0'::jsonb);
    if jsonb_array_length(responders) > 0 then
      return result;
    end if;
  end if;

  if action_type in ('income', 'foreign_aid', 'tax') then
    select ordinality - 1 into player_index
    from jsonb_array_elements(result->'players') with ordinality as player(value, ordinality)
    where player.value->>'id' = actor;
    actor_coins := (result->'players'->player_index->>'coins')::integer
      + case action_type when 'income' then 1 when 'foreign_aid' then 2 else 3 end;
    result := jsonb_set(result, array['players', player_index::text, 'coins'], to_jsonb(actor_coins));
    result := public.coup_log(result, (result->'players'->player_index->>'name') || ' takes '
      || case action_type when 'income' then 'income' when 'foreign_aid' then 'foreign aid' else 'taxes' end || '.');
    return public.coup_advance_turn(result);
  elsif action_type = 'steal' then
    select ordinality - 1, (player.value->>'coins')::integer
      into player_index, target_coins
    from jsonb_array_elements(result->'players') with ordinality as player(value, ordinality)
    where player.value->>'id' = target;
    stolen := least(2, target_coins);
    select ordinality - 1, (player.value->>'coins')::integer
      into player_index, actor_coins
    from jsonb_array_elements(result->'players') with ordinality as player(value, ordinality)
    where player.value->>'id' = actor;
    result := jsonb_set(result, array['players', player_index::text, 'coins'], to_jsonb(actor_coins + stolen));
    select ordinality - 1 into player_index
    from jsonb_array_elements(result->'players') with ordinality as player(value, ordinality)
    where player.value->>'id' = target;
    result := jsonb_set(result, array['players', player_index::text, 'coins'], to_jsonb(target_coins - stolen));
    result := public.coup_log(result, (result->'players'->player_index->>'name') || ' loses ' || stolen || ' coins to a steal.');
    return public.coup_advance_turn(result);
  elsif action_type in ('coup', 'assassinate') then
    select ordinality - 1, value->>'name'
      into target_index, target_name
    from jsonb_array_elements(result->'players') with ordinality player(value, ordinality)
    where value->>'id' = target;
    result := jsonb_set(result, '{phase}', '"lose_influence"'::jsonb);
    result := jsonb_set(result, '{pending_loss}', to_jsonb(target));
    result := jsonb_set(result, '{after_loss}', '"advance"'::jsonb);
    return public.coup_log(result, target_name || ' must lose an influence.');
  elsif action_type = 'exchange' then
    select * into private_state from public.coup_private_state where room_id = p_room_id for update;
    if cardinality(private_state.deck) < 2 then
      raise exception 'The influence deck does not have enough cards to exchange';
    end if;
    drawn := private_state.deck[1:2];
    update public.coup_private_state
    set deck = private_state.deck[3:cardinality(private_state.deck)],
        exchange_cards = drawn
    where room_id = p_room_id;
    result := jsonb_set(result, '{phase}', '"exchange"'::jsonb);
    result := public.coup_log(result, (select value->>'name' from jsonb_array_elements(result->'players') where value->>'id' = actor)
      || ' exchanges influence.');
    return result;
  end if;

  return public.coup_advance_turn(result);
end;
$$;
revoke all on function public.coup_continue_action(uuid, jsonb) from public, anon, authenticated;

create or replace function public.coup_commit(p_room_id uuid, p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.rooms
  set coup_state = p_state,
      status = case when p_state->>'phase' = 'finished' then 'finished' else 'active' end
  where id = p_room_id;
  return p_state;
end;
$$;
revoke all on function public.coup_commit(uuid, jsonb) from public, anon, authenticated;

create or replace function public.coup_start_game(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  player_row record;
  role_deck text[];
  player_hand text[];
  private_hands jsonb := '{}'::jsonb;
  public_players jsonb := '[]'::jsonb;
  result jsonb;
  player_count integer := 0;
begin
  select * into room_row from public.rooms where id = p_room_id for update;
  if not found or room_row.game_type <> 'coup' or room_row.status <> 'lobby'
    or auth.uid() is null or room_row.admin_id is distinct from auth.uid() then
    raise exception 'Only the room admin can start a Coup lobby';
  end if;

  select count(*) into player_count
  from public.player_game_states player_state
  where player_state.room_id = p_room_id and not player_state.is_spectator
    and (
      exists (select 1 from public.profiles profile where profile.id::text = player_state.player_identifier)
      or exists (
        select 1 from public.coup_player_tokens token
        where token.room_id = p_room_id
          and token.player_identifier = player_state.player_identifier
      )
    );
  if player_count < 3 or player_count > 6 then
    raise exception 'Coup needs 3 to 6 players (currently %)', player_count;
  end if;

  select array_agg(card order by random()) into role_deck
  from unnest(array[
    'Duke','Duke','Duke','Assassin','Assassin','Assassin',
    'Captain','Captain','Captain','Ambassador','Ambassador','Ambassador',
    'Contessa','Contessa','Contessa'
  ]) card;

  for player_row in
    select player_state.player_identifier, player_state.display_name
    from public.player_game_states player_state
    where player_state.room_id = p_room_id and not player_state.is_spectator
      and (
        exists (select 1 from public.profiles profile where profile.id::text = player_state.player_identifier)
        or exists (
          select 1 from public.coup_player_tokens token
          where token.room_id = p_room_id
            and token.player_identifier = player_state.player_identifier
        )
      )
    order by random()
  loop
    player_hand := role_deck[1:2];
    role_deck := role_deck[3:cardinality(role_deck)];
    private_hands := private_hands || jsonb_build_object(player_row.player_identifier, to_jsonb(player_hand));
    public_players := public_players || jsonb_build_array(jsonb_build_object(
      'id', player_row.player_identifier,
      'name', player_row.display_name,
      'coins', 2,
      'cards', 2,
      'out', false
    ));
  end loop;

  insert into public.coup_private_state(room_id, deck, hands, exchange_cards)
  values (p_room_id, role_deck, private_hands, '{}')
  on conflict (room_id) do update
    set deck = excluded.deck, hands = excluded.hands, exchange_cards = '{}';

  result := jsonb_build_object(
    'players', public_players,
    'turn_index', 0,
    'phase', 'action',
    'action', null,
    'responders', '[]'::jsonb,
    'response_index', 0,
    'pending_loss', null,
    'after_loss', null,
    'winner', null,
    'history', jsonb_build_array(jsonb_build_object('message', 'The game begins. Each player takes 2 coins.', 'at', now()))
  );
  update public.rooms
  set status = 'active', started_at = now(), coup_state = result
  where id = p_room_id;
  return result;
end;
$$;
revoke all on function public.coup_start_game(uuid) from public;
grant execute on function public.coup_start_game(uuid) to anon, authenticated;

create or replace function public.coup_get_state(
  p_room_id uuid,
  p_player_identifier text,
  p_access_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  private_state public.coup_private_state;
  player_row public.player_game_states;
  result jsonb;
  own_hand jsonb := '[]'::jsonb;
  exchange jsonb := '[]'::jsonb;
begin
  perform public.coup_authorize_player(p_room_id, p_player_identifier, p_access_token);
  select * into room_row from public.rooms where id = p_room_id and game_type = 'coup';
  if not found then raise exception 'Coup room not found'; end if;
  select * into player_row from public.player_game_states
  where room_id = p_room_id and player_identifier = p_player_identifier;
  if not found then raise exception 'Player has not joined this room'; end if;
  if not player_row.is_spectator then
    select * into private_state from public.coup_private_state where room_id = p_room_id;
    own_hand := coalesce(private_state.hands->p_player_identifier, '[]'::jsonb);
    if room_row.coup_state->>'phase' = 'exchange'
      and room_row.coup_state->'action'->>'actor' = p_player_identifier then
      exchange := to_jsonb(private_state.exchange_cards);
    end if;
  end if;
  result := jsonb_build_object('state', room_row.coup_state, 'hand', own_hand, 'exchange', exchange);
  return result;
end;
$$;
revoke all on function public.coup_get_state(uuid, text, text) from public;
grant execute on function public.coup_get_state(uuid, text, text) to anon, authenticated;

create or replace function public.coup_take_action(
  p_room_id uuid,
  p_player_identifier text,
  p_action text,
  p_target text default null,
  p_access_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  result jsonb;
  actor_index integer;
  actor_coins integer;
  target_alive boolean;
  action_claim text;
  responders jsonb;
  action_data jsonb;
begin
  perform public.coup_authorize_player(p_room_id, p_player_identifier, p_access_token);
  select * into room_row from public.rooms where id = p_room_id for update;
  result := room_row.coup_state;
  if room_row.game_type <> 'coup' or room_row.status <> 'active'
    or result->>'phase' <> 'action' then
    raise exception 'Coup is not waiting for an action';
  end if;
  actor_index := (result->>'turn_index')::integer;
  if result->'players'->actor_index->>'id' <> p_player_identifier then
    raise exception 'It is not your turn';
  end if;
  actor_coins := (result->'players'->actor_index->>'coins')::integer;
  if actor_coins >= 10 and p_action <> 'coup' then
    raise exception 'With 10 or more coins, you must launch a coup';
  end if;
  if p_action is null or p_action not in ('income', 'foreign_aid', 'coup', 'tax', 'assassinate', 'steal', 'exchange') then
    raise exception 'Unknown Coup action';
  end if;
  if p_action in ('coup', 'assassinate', 'steal') then
    if p_target is null or p_target = p_player_identifier then raise exception 'Choose another player'; end if;
    select coalesce((player->>'out')::boolean, false) = false into target_alive
    from jsonb_array_elements(result->'players') player
    where player->>'id' = p_target;
    if target_alive is distinct from true then raise exception 'That player is no longer in the game'; end if;
  end if;
  if p_action = 'coup' and actor_coins < 7 then raise exception 'A coup costs 7 coins'; end if;
  if p_action = 'assassinate' and actor_coins < 3 then raise exception 'An assassination costs 3 coins'; end if;

  action_claim := case p_action
    when 'tax' then 'Duke'
    when 'assassinate' then 'Assassin'
    when 'steal' then 'Captain'
    when 'exchange' then 'Ambassador'
    else null
  end;
  action_data := jsonb_build_object(
    'type', p_action, 'actor', p_player_identifier, 'target', p_target,
    'claim', action_claim, 'block_checked', false
  );
  result := jsonb_set(result, '{action}', action_data);

  if p_action in ('coup', 'assassinate') then
    result := jsonb_set(result, array['players', actor_index::text, 'coins'],
      to_jsonb(actor_coins - case p_action when 'coup' then 7 else 3 end));
  end if;
  result := public.coup_log(result, (result->'players'->actor_index->>'name') || ' declares '
    || replace(p_action, '_', ' ') || case when p_target is null then '.' else ' against '
      || (select player->>'name' from jsonb_array_elements(result->'players') player where player->>'id' = p_target) || '.' end);

  if action_claim is not null then
    responders := public.coup_alive_responders(result, array[p_player_identifier]);
    result := jsonb_set(result, '{phase}', '"challenge"'::jsonb);
    result := jsonb_set(result, '{responders}', responders);
    result := jsonb_set(result, '{response_index}', '0'::jsonb);
  else
    result := public.coup_continue_action(p_room_id, result);
  end if;
  return public.coup_commit(p_room_id, result);
end;
$$;
revoke all on function public.coup_take_action(uuid, text, text, text, text) from public;
grant execute on function public.coup_take_action(uuid, text, text, text, text) to anon, authenticated;

create or replace function public.coup_respond(
  p_room_id uuid,
  p_player_identifier text,
  p_response text,
  p_role text default null,
  p_access_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  private_state public.coup_private_state;
  result jsonb;
  action_data jsonb;
  phase_name text;
  claimant text;
  claimed_role text;
  player_hand text[];
  role_index integer;
  replacement text;
  challenger_name text;
  claimant_name text;
  response_index integer;
  response_count integer;
  next_responders jsonb;
begin
  perform public.coup_authorize_player(p_room_id, p_player_identifier, p_access_token);
  select * into room_row from public.rooms where id = p_room_id for update;
  result := room_row.coup_state;
  phase_name := result->>'phase';
  action_data := result->'action';
  response_index := (result->>'response_index')::integer;
  response_count := jsonb_array_length(result->'responders');
  if room_row.game_type <> 'coup' or room_row.status <> 'active'
    or phase_name not in ('challenge', 'block', 'block_challenge')
    or result->'responders'->>response_index is distinct from p_player_identifier then
    raise exception 'It is not your response';
  end if;

  if phase_name = 'block' and p_response = 'block' then
    if p_role is null or not (action_data->'block_roles' ? p_role) then
      raise exception 'That character cannot block this action';
    end if;
    action_data := jsonb_set(action_data, '{blocker}', to_jsonb(p_player_identifier));
    action_data := jsonb_set(action_data, '{block_claim}', to_jsonb(p_role));
    result := jsonb_set(result, '{action}', action_data);
    next_responders := public.coup_alive_responders(result, array[p_player_identifier]);
    result := jsonb_set(result, '{phase}', '"block_challenge"'::jsonb);
    result := jsonb_set(result, '{responders}', next_responders);
    result := jsonb_set(result, '{response_index}', '0'::jsonb);
    result := public.coup_log(result, (select value->>'name' from jsonb_array_elements(result->'players') where value->>'id' = p_player_identifier)
      || ' claims to block with ' || p_role || '.');
    return public.coup_commit(p_room_id, result);
  end if;

  if p_response = 'challenge' and phase_name in ('challenge', 'block_challenge') then
    if phase_name = 'challenge' then
      claimant := action_data->>'actor';
      claimed_role := action_data->>'claim';
    else
      claimant := action_data->>'blocker';
      claimed_role := action_data->>'block_claim';
    end if;
    select * into private_state from public.coup_private_state where room_id = p_room_id for update;
    player_hand := array(select jsonb_array_elements_text(private_state.hands->claimant));
    role_index := array_position(player_hand, claimed_role);
    challenger_name := (select value->>'name' from jsonb_array_elements(result->'players') where value->>'id' = p_player_identifier);
    claimant_name := (select value->>'name' from jsonb_array_elements(result->'players') where value->>'id' = claimant);

    if role_index is not null then
      update public.coup_private_state
      set deck = deck || claimed_role
      where room_id = p_room_id;
      select deck into private_state.deck from public.coup_private_state where room_id = p_room_id;
      select array_agg(card order by random()) into private_state.deck from unnest(private_state.deck) card;
      replacement := private_state.deck[1];
      private_state.deck := private_state.deck[2:cardinality(private_state.deck)];
      player_hand := player_hand[1:role_index - 1] || player_hand[role_index + 1:cardinality(player_hand)];
      player_hand := array_append(player_hand, replacement);
      update public.coup_private_state
      set deck = private_state.deck,
          hands = jsonb_set(hands, array[claimant], to_jsonb(player_hand))
      where room_id = p_room_id;
      result := public.coup_log(result, claimant_name || ' proved ' || claimed_role
        || '; ' || challenger_name || ' loses the challenge.');
      result := jsonb_set(result, '{pending_loss}', to_jsonb(p_player_identifier));
      result := jsonb_set(result, '{after_loss}', to_jsonb(case phase_name when 'challenge' then 'continue' else 'advance' end));
    else
      result := public.coup_log(result, claimant_name || ' was bluffing; they lose the challenge.');
      result := jsonb_set(result, '{pending_loss}', to_jsonb(claimant));
      result := jsonb_set(result, '{after_loss}', to_jsonb(case phase_name when 'challenge' then 'advance' else 'continue' end));
    end if;
    result := jsonb_set(result, '{phase}', '"lose_influence"'::jsonb);
    result := public.coup_commit(p_room_id, result);
    return result;
  end if;

  if p_response <> 'pass' then raise exception 'Choose a valid response'; end if;
  response_index := response_index + 1;
  if response_index < response_count then
    result := jsonb_set(result, '{response_index}', to_jsonb(response_index));
  elsif phase_name = 'block_challenge' then
    result := public.coup_log(result, 'The block stands; the action is stopped.');
    result := public.coup_advance_turn(result);
  elsif phase_name in ('challenge', 'block') then
    if phase_name = 'block' then
      result := public.coup_log(result, 'No one blocks the action.');
    end if;
    result := public.coup_continue_action(p_room_id, result);
  end if;
  return public.coup_commit(p_room_id, result);
end;
$$;
revoke all on function public.coup_respond(uuid, text, text, text, text) from public;
grant execute on function public.coup_respond(uuid, text, text, text, text) to anon, authenticated;

create or replace function public.coup_lose_influence(
  p_room_id uuid,
  p_player_identifier text,
  p_card text,
  p_access_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  private_state public.coup_private_state;
  result jsonb;
  player_hand text[];
  remaining_hand text[] := '{}';
  card_found boolean := false;
  after_loss text;
  player_index integer;
  cards_left integer;
  replacement text;
begin
  perform public.coup_authorize_player(p_room_id, p_player_identifier, p_access_token);
  select * into room_row from public.rooms where id = p_room_id for update;
  result := room_row.coup_state;
  if result->>'phase' <> 'lose_influence'
    or result->>'pending_loss' is distinct from p_player_identifier then
    raise exception 'It is not your turn to lose influence';
  end if;
  select * into private_state from public.coup_private_state where room_id = p_room_id for update;
  player_hand := array(select jsonb_array_elements_text(private_state.hands->p_player_identifier));
  foreach replacement in array player_hand loop
    if replacement = p_card and not card_found then
      card_found := true;
    else
      remaining_hand := array_append(remaining_hand, replacement);
    end if;
  end loop;
  if not card_found then raise exception 'Choose one of your influence cards'; end if;

  update public.coup_private_state
  set hands = jsonb_set(hands, array[p_player_identifier], to_jsonb(remaining_hand))
  where room_id = p_room_id;
  select ordinality - 1 into player_index
  from jsonb_array_elements(result->'players') with ordinality player(value, ordinality)
  where player.value->>'id' = p_player_identifier;
  cards_left := cardinality(remaining_hand);
  result := jsonb_set(result, array['players', player_index::text, 'cards'], to_jsonb(cards_left));
  result := jsonb_set(result, array['players', player_index::text, 'out'], to_jsonb(cards_left = 0));
  result := public.coup_log(result, (result->'players'->player_index->>'name')
    || ' reveals ' || p_card || case when cards_left = 0 then ' and is eliminated.' else '.' end);
  after_loss := result->>'after_loss';
  result := jsonb_set(result, '{pending_loss}', 'null'::jsonb);
  result := jsonb_set(result, '{after_loss}', 'null'::jsonb);

  if (select count(*) from jsonb_array_elements(result->'players') player
      where coalesce((player->>'out')::boolean, false) = false) <= 1 then
    result := public.coup_advance_turn(result);
  elsif after_loss = 'continue' then
    result := public.coup_continue_action(p_room_id, result);
  else
    result := public.coup_advance_turn(result);
  end if;
  return public.coup_commit(p_room_id, result);
end;
$$;
revoke all on function public.coup_lose_influence(uuid, text, text, text) from public;
grant execute on function public.coup_lose_influence(uuid, text, text, text) to anon, authenticated;

create or replace function public.coup_exchange(
  p_room_id uuid,
  p_player_identifier text,
  p_cards text[],
  p_access_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  private_state public.coup_private_state;
  result jsonb;
  candidates text[];
  chosen text[] := '{}';
  discarded text[] := '{}';
  used boolean[];
  card_index integer;
  candidate_index integer;
  replacement text;
begin
  perform public.coup_authorize_player(p_room_id, p_player_identifier, p_access_token);
  if p_cards is null or cardinality(p_cards) <> 2 then raise exception 'Choose exactly two influence cards'; end if;
  select * into room_row from public.rooms where id = p_room_id for update;
  result := room_row.coup_state;
  if result->>'phase' <> 'exchange'
    or result->'action'->>'actor' is distinct from p_player_identifier then
    raise exception 'It is not your turn to exchange influence';
  end if;
  select * into private_state from public.coup_private_state where room_id = p_room_id for update;
  candidates := array(select jsonb_array_elements_text(private_state.hands->p_player_identifier))
    || private_state.exchange_cards;
  used := array_fill(false, array[cardinality(candidates)]);

  foreach replacement in array p_cards loop
    candidate_index := null;
    for card_index in 1..cardinality(candidates) loop
      if candidates[card_index] = replacement and not used[card_index] then
        candidate_index := card_index;
        exit;
      end if;
    end loop;
    if candidate_index is null then raise exception 'Choose from the cards shown to you'; end if;
    used[candidate_index] := true;
    chosen := array_append(chosen, replacement);
  end loop;

  for card_index in 1..cardinality(candidates) loop
    if not used[card_index] then discarded := array_append(discarded, candidates[card_index]); end if;
  end loop;
  select array_agg(card order by random()) into private_state.deck
  from unnest(private_state.deck || discarded) card;
  update public.coup_private_state
  set deck = private_state.deck,
      hands = jsonb_set(hands, array[p_player_identifier], to_jsonb(chosen)),
      exchange_cards = '{}'
  where room_id = p_room_id;
  result := public.coup_log(result, (select value->>'name' from jsonb_array_elements(result->'players') where value->>'id' = p_player_identifier)
    || ' completes an exchange.');
  result := public.coup_advance_turn(result);
  return public.coup_commit(p_room_id, result);
end;
$$;
revoke all on function public.coup_exchange(uuid, text, text[], text) from public;
grant execute on function public.coup_exchange(uuid, text, text[], text) to anon, authenticated;

-- Bingo turn operations are atomic so concurrent clients cannot claim one turn twice.
create or replace function public.bingo_call_number(
  p_room_id uuid,
  p_player_identifier text,
  p_number integer
)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  current_room public.rooms;
  player_state record;
  line_count integer;
  next_room public.rooms;
begin
  select * into current_room from public.rooms where id = p_room_id for update;
  if current_room.game_type <> 'bingo' or current_room.status <> 'active' then
    raise exception 'Bingo room is not active';
  end if;
  if current_room.turn_order is null or array_length(current_room.turn_order, 1) is null then
    raise exception 'Bingo turn order is empty';
  end if;
  if current_room.turn_order[current_room.current_turn_index + 1] <> p_player_identifier::uuid then
    raise exception 'It is not your turn';
  end if;
  if p_number < 1 or p_number > current_room.bingo_size * current_room.bingo_size
    or p_number = any(coalesce(current_room.called_numbers, '{}')) then
    raise exception 'That number has already been called';
  end if;

  update public.rooms
  set called_numbers = array_append(coalesce(called_numbers, '{}'), p_number),
      current_turn_index = (current_turn_index + 1) % array_length(turn_order, 1),
      turn_expires_at = now() + interval '20 seconds'
  where id = p_room_id;

  select * into current_room from public.rooms where id = p_room_id;

  for player_state in
    select id, bingo_card from public.player_game_states
    where room_id = p_room_id and not is_spectator
  loop
    select count(*) into line_count from (
      select rows.row_index
      from generate_series(0, current_room.bingo_size - 1) as rows(row_index)
      where not exists (
        select 1
        from generate_series(
          rows.row_index * current_room.bingo_size + 1,
          rows.row_index * current_room.bingo_size + current_room.bingo_size
        ) as cells(cell_index)
        where not (player_state.bingo_card[cells.cell_index] = any(current_room.called_numbers))
      )
      union all
      select columns.column_index
      from generate_series(0, current_room.bingo_size - 1) as columns(column_index)
      where not exists (
        select 1
        from generate_series(0, current_room.bingo_size - 1) as rows(row_index)
        where not (
          player_state.bingo_card[rows.row_index * current_room.bingo_size + columns.column_index + 1]
          = any(current_room.called_numbers)
        )
      )
      union all
      select 0
      where not exists (
        select 1
        from generate_series(0, current_room.bingo_size - 1) as diagonal(index)
        where not (
          player_state.bingo_card[diagonal.index * (current_room.bingo_size + 1) + 1]
          = any(current_room.called_numbers)
        )
      )
      union all
      select 1
      where not exists (
        select 1
        from generate_series(0, current_room.bingo_size - 1) as diagonal(index)
        where not (
          player_state.bingo_card[diagonal.index * (current_room.bingo_size - 1) + current_room.bingo_size]
          = any(current_room.called_numbers)
        )
      )
    ) completed;

    update public.player_game_states
    set completed_lines = line_count,
        total_score = line_count,
        is_finished = line_count >= 5
    where id = player_state.id;
  end loop;

  if exists (
    select 1 from public.player_game_states
    where room_id = p_room_id and not is_spectator and completed_lines >= 5
  ) then
    update public.rooms set status = 'finished' where id = p_room_id;
  end if;

  select * into next_room from public.rooms where id = p_room_id;
  return next_room;
end;
$$;

create or replace function public.bingo_advance_turn(p_room_id uuid)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  current_room public.rooms;
begin
  select * into current_room from public.rooms where id = p_room_id for update;
  if current_room.game_type <> 'bingo' or current_room.status <> 'active'
    or current_room.turn_expires_at is null or current_room.turn_expires_at > now()
    or array_length(current_room.turn_order, 1) is null then
    return current_room;
  end if;

  update public.rooms
  set current_turn_index = (current_turn_index + 1) % array_length(turn_order, 1),
      turn_expires_at = now() + interval '20 seconds'
  where id = p_room_id;

  select * into current_room from public.rooms where id = p_room_id;
  return current_room;
end;
$$;

grant execute on function public.bingo_call_number(uuid, text, integer) to anon, authenticated;
grant execute on function public.bingo_advance_turn(uuid) to anon, authenticated;

drop policy if exists player_scores_select_all on public.player_scores;
drop policy if exists player_scores_insert_all on public.player_scores;
drop policy if exists player_scores_update_all on public.player_scores;
create policy player_scores_select_all on public.player_scores
  for select to anon, authenticated using (true);
create policy player_scores_insert_all on public.player_scores
  for insert to anon, authenticated with check (true);
create policy player_scores_update_all on public.player_scores
  for update to anon, authenticated using (true) with check (true);

-- Supabase Realtime publications
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms') then
    alter publication supabase_realtime add table public.rooms;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_words') then
    alter publication supabase_realtime add table public.room_words;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'player_game_states') then
    alter publication supabase_realtime add table public.player_game_states;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'player_scores') then
    alter publication supabase_realtime add table public.player_scores;
  end if;
end
$$;

-- Requested admin seed. The auth trigger also promotes this address on signup.
update public.profiles
set role = 'admin'
where lower(email) = 'srikavipriyan3@gmail.com';
