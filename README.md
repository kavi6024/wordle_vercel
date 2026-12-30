# Team Wordle (Next.js + Supabase + Vercel)

A beginner-friendly Wordle clone for ~100 teammates with a **live** leaderboard.
Updates use Supabase Realtime WebSockets — **no polling**.

The app also includes multiplayer Bingo, Codenames, and Coup rooms. Coup is a
3–6 player bluffing game: claim character abilities, challenge other players,
protect your influence, and be the last player standing. Each player receives
two private influence cards; server-side database functions keep hands and the
undealt deck hidden while public moves sync through Supabase Realtime. The
influence deck has three copies each of the Duke, Assassin, Captain, Ambassador,
and Contessa. At 10 coins, a coup is mandatory.
An Ambassador exchange returns your current influences to the deck, shuffles,
and randomly deals you the same number of cards; you do not choose which cards
to keep.

Codenames uses
`codenames.txt` for the 25-word board, gives Red 9 cards and Blue 8 cards, and
supports an optional timer for each turn. Admins can join and assign teams,
spymasters, and operatives from the room admin page.

In Codenames, spymasters give a one-word clue that is not a board word and a
number from 1–9.
Operatives may guess up to that number plus one; a wrong-color or neutral card
ends the turn, and the assassin immediately awards the opposing team the win.
Operatives may end guessing early, but only after making at least one guess.

Players who join after a room starts are spectators: they can follow the live
board but won't receive a hand or take turns in Coup.

## What's in this repo

| Path | Purpose |
|------|---------|
| `app/page.jsx` | Main game UI (name prompt, grid, keyboard) |
| `components/WordleGrid.jsx` | 6×5 colored tile board |
| `components/Keyboard.jsx` | On-screen keyboard |
| `components/Leaderboard.jsx` | Live Realtime leaderboard |
| `lib/supabase.js` | Supabase browser client + env var comments |
| `lib/wordleLogic.js` | Coloring + ranking helpers |
| `lib/words.js` | Shared secret word + guess dictionary |
| `supabase/schema.sql` | Table + Realtime + RLS + game operations (paste into Supabase) |
| `.env.local.example` | Env var template |

---

## Beginner checklist

### 1. Create a free Supabase project and copy the URL + Anon Key

1. Go to [https://supabase.com](https://supabase.com) and sign in (GitHub is fine).
2. Click **New project** → pick an org → name it (e.g. `team-wordle`).
3. Set a database password (save it somewhere safe — you rarely need it for this app).
4. Wait until the project finishes provisioning.
5. Open **Project Settings** (gear icon) → **API**.
6. Copy:
   - **Project URL** → this becomes `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public** key → this becomes `NEXT_PUBLIC_SUPABASE_ANON_KEY`
7. Do **not** use the `service_role` key in this app (it bypasses security).

### 2. Run the SQL script in Supabase

1. In your Supabase project, open **SQL Editor** → **New query**.
2. Open `supabase/schema.sql` from this repo, copy **everything**, paste into the editor.
3. Click **Run**.
4. Confirm success (no red errors).
5. Optional check: **Table Editor** should show a `player_scores` table.
6. Optional check: **Database → Publications** (or Realtime settings) should include `player_scores`.

### 3. Run locally (optional but recommended)

```bash
cp .env.local.example .env.local
# Edit .env.local and paste your real URL + anon key

npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> Need Node **20+** (Next.js 16 requirement). Check with `node -v`.

### Password recovery

Use **Forgot password?** on the sign-in form to request a reset link. Add your deployed app's `/update-password` URL to Supabase **Authentication → URL Configuration → Redirect URLs**. The recovery link returns to a form where you can choose and confirm a new password.

### 4. Paste API keys into Vercel, then deploy

1. Push this repo to GitHub (or import the folder in the Vercel dashboard).
2. Go to [https://vercel.com](https://vercel.com) → **Add New…** → **Project** → import the repo.
3. Before deploying, open **Environment Variables** and add:
   - `NEXT_PUBLIC_SUPABASE_URL` = your Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = your anon key  
   Apply them to **Production**, **Preview**, and **Development**.
4. Click **Deploy**.
5. After deploy, open your `*.vercel.app` URL and play — open a second browser/incognito window to watch the leaderboard update live.

---

## Customize the secret word

Edit `lib/words.js`:

```js
export const TARGET_WORD = "REACT"; // shared answer for everyone
```

Leave it as `null` to auto-pick a daily shared word from the list.

---

## Security note (team events)

RLS policies in `schema.sql` allow **public** read/write with the anon key so setup stays simple for a friendly internal game. Anyone who has your anon key + URL can write scores. That is OK for a casual team Wordle; do not store private data this way.
