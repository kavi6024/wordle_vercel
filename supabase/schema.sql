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
alter table public.rooms add column if not exists created_at timestamptz not null default now();
alter table public.rooms drop constraint if exists rooms_game_type_check;
alter table public.rooms add constraint rooms_game_type_check check (game_type in ('wordle', 'bingo', 'codenames'));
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
