# BattleKrypt — Setup Instructions

This project was scaffolded with Next.js 16 (App Router, TypeScript, Tailwind v4).
Two things failed to run in the sandbox that built this **only due to network
restrictions there** — both will work immediately on your machine or in CI.

## 1. Install dependencies
```
npm install
```

## 2. Environment variables
Copy `.env.local.example` to `.env.local` and fill in real values from:
- Supabase project settings (DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL, keys)
- Google Cloud Console (OAuth client for Google login)
- Discord Developer Portal (OAuth client for Discord login)

## 3. Generate the Prisma client
This step needs real internet access to download Prisma's query engine binaries
(blocked in the sandbox that built this scaffold):
```
npx prisma generate
npx prisma migrate dev --name init
```

## 4. Run the dev server
```
npm run dev
```
Fonts (Hanken Grotesk, JetBrains Mono) load from Google Fonts automatically via
`next/font/google` — this needs internet access too, which your local machine
and Vercel both have, unlike the sandbox that built this.

## What's already wired up
- `app/globals.css` — real BattleKrypt design tokens (colors, gold gradient) as
  Tailwind v4 `@theme` values — use classes like `bg-bk-surface`, `text-bk-heading`,
  `text-bk-gold-light`, `border-bk-border`
- `app/layout.tsx` — Hanken Grotesk + JetBrains Mono self-hosted via next/font
- `components/layout/Nav.tsx` — real nav with Donate added
- `components/ui/` — AuthModal, VerifiedBadge, CurrencyInput, ClubGameRatings
- `prisma/schema.prisma` — full data model (all 9 phases; Phase 1 tables are the
  ones to actually migrate first — see esports-platform-spec.md for scope)

## Next steps
Build out the route groups already scaffolded under `app/`:
- `(auth)` — login/signup pages using AuthModal
- `(public)/tournaments` — browse + detail pages
- `(player)/dashboard` — "My Matches"
- `(organizer)/dashboard` — tournament management
- `(admin)/admin` — approval queues

Match these against `api-contract-phase1.md` for the API routes each page needs.

## Auth is now real (Supabase, Google + Discord)

- `lib/supabase/client.ts` / `lib/supabase/server.ts` — browser and server Supabase clients
- `proxy.ts` (Next.js 16's replacement for middleware.ts) — refreshes sessions on every request, redirects unauthenticated users away from `/dashboard` and `/admin` to `/login?redirectTo=<original path>`
- `app/auth/callback/route.ts` — exchanges the OAuth/magic-link code for a session, honors `redirectTo`
- `app/(auth)/login/page.tsx` — real login page, wires AuthModal's Google/Discord buttons to `supabase.auth.signInWithOAuth`, email to `signInWithOtp` (magic link)

### To make Google/Discord login actually work
1. In Supabase Dashboard → Authentication → Providers, enable Google and Discord
2. Create OAuth apps in Google Cloud Console and Discord Developer Portal, add their client ID/secret into Supabase's provider settings (not your own .env — Supabase holds these)
3. Set the OAuth redirect URI in both consoles to: `https://[YOUR_SUPABASE_PROJECT].supabase.co/auth/v1/callback`

This was verified to build cleanly (TypeScript, routing, Suspense boundaries all correct) using placeholder Supabase credentials — connect a real project and it works immediately.

## Tournament browse/detail — real service-backed pages

- `lib/services/tournaments.ts` — shared logic (list, detail, create, publish).
  Both the API routes below AND the web pages call this directly — the web
  app doesn't fetch its own API over HTTP, but mobile/external clients get
  the identical contract through the routes.
- `app/api/tournaments/route.ts` — GET (browse/filter/search) + POST (organizer create)
- `app/api/tournaments/[id]/route.ts` — GET detail
- `app/api/tournaments/[id]/publish/route.ts` — POST, enforces the organizer-approval
  gate (checks `User.kycStatus === "approved"` before allowing publish)
- `app/(public)/tournaments/page.tsx` — real browse page, server-rendered
- `app/(public)/tournaments/[id]/page.tsx` — real detail page, server-rendered

### Important — this could not be verified in the sandbox that built it
`npx prisma generate` needs to download engine binaries from `binaries.prisma.sh`,
which this sandbox cannot reach (network allowlist only permits npm/GitHub).
This means:
1. `@prisma/client` has no generated types right now — TypeScript will show
   errors on any file importing it until you run `npx prisma generate` locally.
2. The build could not be fully verified end-to-end here.

**First thing to do after extracting this**: run `npx prisma generate` (needs
a real internet connection, works fine outside this sandbox), then
`npm run build` to confirm everything compiles before continuing.

## Schema — trimmed to Phase 1

`prisma/schema.prisma` now contains **only Phase 1 tables** (User, Game,
GameRequest, PlayerProfile, OrganizerProfile, Tournament, Stage,
TournamentRule, TeamEntry, TeamMember, Registration, AdminActionLog).

The full 9-phase version (Club, Merch, Ratings, Donations, Subscription
Plans, etc.) is preserved at `prisma/schema.full.prisma` — when you're ready
to build a later phase, copy the relevant models back into `schema.prisma`
and run a new migration. Don't migrate everything up front; add tables as
each phase is actually built.

Rules are plain free-text at Phase 1 (`TournamentRule.description` only) —
the structured type/severity/rule-set/template system is in the Phase 3
section of `schema.full.prisma`.

### Setup order, now that the schema is finalized for Phase 1:
```
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

## Registration & Room Reveal — full loop implemented

- `POST /api/tournaments/:id/register` — player joins (solo or team), enforces
  capacity, duplicate-registration, and payment-proof-required-if-paid checks
- `GET /api/tournaments/:id/registrations` — organizer views registrations for
  their own tournament (ownership enforced)
- `POST /api/registrations/:id/approve` / `.../reject` — organizer actions
- `GET /api/stages/:id/room` — **time-gated server-side**: returns 403 with
  `revealAt` until the countdown is actually over, and confirms the caller has
  an approved registration first. This can't be bypassed by inspecting network
  requests or editing client-side JS.
- `app/(player)/dashboard/page.tsx` — real "My Matches" page pulling live
  registration status from the database

The full Phase 1 core loop (browse → join → organizer approves → room reveal)
is now implemented end-to-end. Same sandbox limitation applies as before —
verify with `npx prisma generate && npm run build` once you have real
Supabase credentials.

## Fixed — Prisma 7 config migration

This project was originally written for Prisma 6's schema-based config
(`datasource { url = env(...) }`). A fresh `npm install` pulls **Prisma 7**,
which moved connection config out of `schema.prisma` entirely. Fixed:

- **`prisma.config.ts`** (new file, project root) — the CLI (`generate`,
  `migrate`, `studio`) now reads `DATABASE_URL` from here
- **`prisma/schema.prisma`** — the datasource block no longer has a `url`
  field (Prisma 7 rejects it there)
- **`lib/prisma.ts`** — the runtime client now requires an explicit driver
  adapter (`@prisma/adapter-pg`), passed to `new PrismaClient({ adapter })`
  instead of Prisma reading the URL implicitly

New dependencies added: `@prisma/adapter-pg`, `pg`, `@types/pg`, `dotenv`.

This was verified against Prisma's official v7 config reference — the config
now loads correctly (confirmed: "Loaded Prisma config from prisma.config.ts").
The only remaining failure in this sandbox is the same external network
restriction as before (`binaries.prisma.sh` blocked) — this will work
normally wherever you actually run `npx prisma generate`.

## Fixed — DATABASE_URL not resolving in prisma.config.ts

If you saw `PrismaConfigEnvError: Cannot resolve environment variable:
DATABASE_URL`, that was because `prisma.config.ts` used the bare
`import "dotenv/config"`, which only auto-loads a file literally named
`.env` — but this project (like all Next.js apps) uses `.env.local`.

Fixed by loading `.env.local` explicitly in `prisma.config.ts`. Verified
working in this sandbox: `npx prisma generate` now prints
`injected env (1) from .env.local` and `Loaded Prisma config from
prisma.config.ts` before failing only on the sandbox's unrelated network
restriction (blocked access to binaries.prisma.sh) — that step will
succeed normally on your machine.

## Organizer onboarding, dashboard, and tournament creation — now built

- `POST /api/organizer/onboard` — self-upgrade from Player to Organizer
- `GET /api/games` — powers the game dropdown on tournament creation
- `app/organizer/onboard/page.tsx` — real onboarding form
- `app/organizer/dashboard/page.tsx` — shows approval status banner + live
  tournament list with status dots
- `app/organizer/dashboard/tournaments/new/page.tsx` — full creation form
  using the real CurrencyInput component, posts to `POST /api/tournaments`

### Important fix — route collision avoided
Organizer routes moved from a `(organizer)` route group to a real `/organizer`
URL segment. Route groups `(name)` don't appear in the URL — so
`(organizer)/dashboard` and `(player)/dashboard` would have both resolved to
the identical path `/dashboard` and failed to build. Player dashboard stays
at `/dashboard`; organizer dashboard is now at `/organizer/dashboard`.
`proxy.ts` updated to protect `/organizer` too.

### Important fix — passwordHash removed from schema
`User.passwordHash` was a leftover from before this project committed to
Supabase Auth for all credentials. Since Supabase owns authentication
entirely, this project's own `User` table should never store or fake a
password. Removed from both `schema.prisma` and `schema.full.prisma`;
`User.id` now explicitly matches Supabase's `auth.users.id` rather than
generating its own UUID.

### New: ensureUserRecord helper
`lib/ensure-user.ts` — creates/updates the local `User` row from a Supabase
auth user. Called centrally in `app/auth/callback/route.ts` right after
login/signup, with defensive fallbacks in the onboard and register routes
for edge cases (e.g. a session that predates this fix).

### New: seed script
`prisma/seed.ts` seeds 6 launch games (PUBG Mobile, BGMI, Free Fire, MLBB,
Valorant, League of Legends) per the spec's "start small, expand via Request
a Game" approach. Run after migrating:
```
npx prisma db seed
```

## Admin panel, game requests, and file uploads — now built

### Admin panel (`/admin`)
- `lib/admin-helpers.ts` — `requireAdmin()`, checks `User.isAdmin`
- `POST /api/admin/organizers/:id/approve` / `.../reject` — flips `kycStatus`,
  which is the exact gate `publishTournament` checks. This is the missing
  link that makes the whole approval flow real, not just described.
- `POST /api/admin/game-requests/:id/approve` / `.../reject` — approving
  auto-creates the actual `Game` row
- Every admin action writes an `AdminActionLog` row — a real audit trail
- `app/(admin)/admin/page.tsx` + `AdminQueues.tsx` — real UI, optimistic
  removal from the list on approve/reject

**To make yourself an admin**: there's intentionally no self-service way to
do this (an admin flag should never be user-settable). Set it directly in
Supabase's Table Editor: find your row in `User`, set `isAdmin` to `true`.

### Game requests
- `POST /api/games/request` — organizers can now actually submit these,
  which is what populates the admin queue above

### File uploads (Supabase Storage)
- `components/ui/FileUpload.tsx` — uploads directly from the browser to
  Supabase Storage, returns a public URL
- Wired into: tournament banner (creation form) and payment proof
  (new join-tournament flow, `/tournaments/:id/join` — this page didn't
  exist before; the "Join tournament" button was previously a dead end)

**Required Supabase setup**: create a Storage bucket named
`tournament-assets` (Dashboard → Storage → New bucket, make it **public**
for now since Phase 1 doesn't yet require signed URLs). Without this bucket,
uploads will fail with a "bucket not found" error.

### New page: `/tournaments/:id/join`
Real registration form — team name (if not solo), the tournament's
organizer-defined custom fields, and payment proof upload if paid. This
closes the last major gap in the click-through demo: a player can now go
browse → view → join → get approved → see the room, entirely through the UI.

## Organizer management UI + room reveal — Phase 1 core loop is now complete

### Organizer tournament management (`/organizer/dashboard/tournaments/:id`)
- **Registration queue** — approve/reject with one click, view payment proof
  screenshots inline, status badges update live without a page reload
- **Stage manager** — add stages (Qualifiers/Semis/Finals), set room ID/
  password/reveal time per stage — this was previously only reachable by
  hand-crafting API requests
- **Publish button** — the missing UI for `POST /tournaments/:id/publish`.
  Correctly disabled-by-status, and surfaces the exact "pending admin
  approval" error message if the organizer isn't approved yet

### Room reveal, on the actual tournament page
`app/(public)/tournaments/[id]/RoomReveal.tsx` — approved registrants can
click "Reveal room" and get either the real room ID/password, or a
"Reveals at [time]" message if the countdown hasn't finished. This calls
the already-time-gated `GET /api/stages/:id/room` endpoint — the enforcement
was already real, it just had no UI in front of it until now.

### What's now fully clickable, start to finish
Sign up → become organizer → (wait for admin approval) → create tournament
→ add a stage → publish → player finds it on `/tournaments` → joins with
payment proof → organizer approves in the queue → organizer sets the room
→ player reveals the room once the countdown passes.

Every step in that sentence is now a real page backed by a real API route —
this is the complete Phase 1 loop from the original spec.

## Signup route fixed + real search/filter UI added

### Fixed: /signup was a dead route
`app/(auth)/signup/page.tsx` was an empty folder left over from the original
scaffold — clicking "Sign Up" in the Nav would 404. Since this project's auth
model (magic link / OAuth) creates an account automatically on first login —
there's no separate registration step — `/signup` now just redirects to
`/login`, preserving `redirectTo` if present.

### Added: real filter UI on the browse page
Previously `listTournaments` supported filtering by game/search/type/
entryType, but the actual page only ever passed `game` and `search` — `type`
and `entryType` filters existed in the backend with no way to use them.

- `app/(public)/tournaments/FilterBar.tsx` (new) — search input, game
  dropdown (populated from `/api/games`), and pill buttons for entry type
  (free/paid) and tournament type (tournament/league/scrim). Writes to the
  URL as query params, so filtered views are shareable links, not just
  client-side state.
- `app/(public)/tournaments/page.tsx` (modified) — now passes all four
  filters through to `listTournaments`, wraps `FilterBar` in `Suspense`
  (same `useSearchParams` requirement that came up with the login page
  earlier), and fixes a real bug: an empty-string filter value (meaning "no
  filter") was being passed straight to Prisma, which would have filtered
  for `type: ""` and matched nothing instead of matching everything.

## Correction — the previous "Phase 1 completion" entry was based on a bad gap analysis

The "what's left in Phase 1" review two turns ago was answered from
conversation memory instead of checking the actual code, and was wrong —
most of what was listed as "missing" was already built earlier in this
session, including a proper `TournamentFlag` database model. Blindly
rebuilding it created **11 duplicate function definitions** in
`lib/services/tournaments.ts`, which would have failed to compile.

Fixed by:
- Truncating the file back to its original 30 functions, zero duplicates
- Rewriting every new route/page this "completion" pass touched to call the
  **real** function names and signatures instead of invented ones:
  - `players/me` now calls `getPlayerProfileByUserId` (not `getPlayerProfile`)
  - `organizer/me` now calls `getOrganizerByUserId` / the real
    `updateOrganizerProfile(organizerId, userId, input)` signature
  - The public organizer profile page now renders the real return shape
    (`_count.tournaments`, `completedTournaments`) instead of fields that
    were never actually returned
  - **Real bug fixed**: `getPublicOrganizerProfile` never selected
    `user.kycStatus`, so the Verified badge would have shown for every
    organizer unconditionally regardless of approval status — added the
    missing field and made the badge conditional
  - Disqualify now correctly requires a `reason` (the real function doesn't
    make it optional) — added validation server-side and a prompt in the UI
  - Cancel route error code fixed (`invalid_status`, not `already_final`)
  - Flagged-tournaments admin UI rewritten to match the real shape (full
    `Tournament` objects with nested `.flags[]`, using the dedicated
    `TournamentFlag` model — not flat records off `AdminActionLog`)

## Confirmed still genuinely missing (small, honest gap)

- `GET /api/players/:id` exists as a route but has no actual page —
  there's no public player profile UI yet, just the API

## Final gap closed — GET /api/players/me/registrations

A programmatic check against every endpoint listed in `api-contract-phase1.md`
(not a memory-based review, an actual script comparing the contract against
real files) found exactly one gap: `GET /api/players/me/registrations`
existed as underlying logic (`getMyRegistrations`, used internally by the
`/dashboard` page) but was never exposed as an HTTP route — the same
"web works, mobile has nothing to call" gap already fixed once for
organizers.

Added `app/api/players/me/registrations/route.ts`. Re-ran the same
verification script afterward: **all 35 custom endpoints from the contract
now exist**, and the duplicate-function check remains clean at 30 functions.


## Phase 8.1 — Institution verification

Players verify their institution once on **Dashboard → Profile settings**; admins review on **/admin/institutions**. Run `npx prisma migrate dev` to apply `20261002200000_phase8_1_institution_verification`.

> **Superseded.** This admin-reviewed student verification was replaced by institutes and co-hosts (see **Institutes and co-hosts** below). The `institution-ids` bucket and its policies are **no longer used**: there is nothing to set up for 8.1, and if you created them earlier you can leave them or delete them.

## Phase 8.2 — Students-only tournaments

Run `npx prisma migrate dev` to apply `20261002210000_phase8_2_audience_scope`.

Organizers choose **Everyone / Students only** when creating or editing a draft (and optionally require a valid student ID: see **Student ID** below). It's saved in templates too. Once active registrations exist, the setting can't change.

**Supabase setup** (only if you require a student ID): see **Supabase storage for ID photos** in the next section. It is one block that covers the host and co-hosts.

## Institutes and co-hosts (replaces the admin-reviewed student verification)

Run `npx prisma migrate deploy` (or `migrate dev`) to apply `20261007000000_institutes_cohosts`, `20261007010000_institute_quotas` and `20261007020000_challenge_institutes`.

**How it works now**

- An organization registers the institute it runs (**Organizer → My institute**). An admin verifies the institute once (**Admin → Institutes**).
- A player belongs to **one** verified institute, chosen from their profile. They can change it once every 7 days, after confirming a warning.
- Institution-only tournaments are open to the host institute's members, plus any **co-host** or **guest** institutes the host adds. The institute, not the admin, approves each entry for each tournament.
  - **Co-host:** must accept the invite; approves or rejects **only its own institute's** players. The host still sees every request (**All requests** / **My requests**).
  - **Guest:** its players may enter, but the host approves them.
  - On a **paid** tournament a co-host confirms eligibility only; the host still confirms the payment before the entry becomes approved.
- **One institute per team.** In an institution-only tournament every player on a team must belong to the same institute; mixed teams are refused (also when a club edits its roster afterwards). Open tournaments are unaffected.
- **Entry quotas.** The host sets how many entries (solo players or teams) each institute may send: a default for all institutes plus an optional override per co-host/guest institute (**Manage tournament → Participating institutes**). Pending and approved entries count; rejecting one frees the slot. Organizer manual-add can't bypass the quota.
- **Institute lock.** While a player has a live entry — a pending/approved registration (as registrant or team member) in a tournament that isn't completed or cancelled, or an applied/selected challenge application — they can't change institute. Their institute approved them and is responsible for them until it ends.
- Existing students who typed an institute name before this change keep their name but must pick their institute from the list again before entering institution-only tournaments. Old admin-review fields on `PlayerInstitution` are legacy and unused.

**Institution-only challenges.** An organization with a verified institute can post a challenge as "Participating institutes only" (**Post a challenge → Who can apply**). It works like a tournament:

- The host adds **co-host** institutes (they accept the invite, then approve/reject **only their own** institute's applicants) and **guest** institutes (the host approves them). The host sees **All requests** / **My requests** on the challenge page; co-hosts use **My institute → Challenge co-host invitations**.
- An applicant (a solo player, or a club team whose whole roster belongs to ONE institute) is "waiting for institute approval" until their institute approves them. **The poster can only pick approved applicants.** A rejected applicant can't re-apply to the same challenge.
- The host can cap applications per institute (a default plus per-institute overrides). Rejected, withdrawn and not-selected applications free the slot.
- A live challenge application (including a club team's, for every player on its roster) also stops a player changing institute.

### Cheating and no-shows

- **Cheating = disqualification.** The host organizer can disqualify any entry; an accepted co-host institute can disqualify entries from **its own** institute. A reason is required and the player is told. A disqualified entry leaves the tournament and frees its slot (including the institute's entry limit).
- **No-shows: the organizer decides the penalty.** On the tournament page, **No-show penalty** sets it: no automatic penalty, a warning, a point deduction (you choose the points) or disqualification. It is applied automatically when a no-show is marked at on-site check-in, and it is what a co-host institute applies when it uses **Report no-show**. A co-host can never choose a different penalty; the host can choose one for a single case.
- **Point deductions are recorded** next to the entry. They don't change standings by themselves, because standings are entered by hand.
- Co-hosts can also mark **their own** entries as checked in or no-show at an on-site tournament.
- **Every consequence is logged** (who, when, why, which institute). A penalty can be **revoked**: the host can revoke any, a co-host only the ones it issued. Revoking a disqualification puts the entry back (approved again, or pending if it was never approved). Un-marking an on-site no-show takes its penalty back too.
- The player is notified of each penalty and each revoke; the host is told when a co-host acts, and a co-host is told when the host acts on its player.
- Challenges keep their own dispute and report flow; this applies to tournaments.

### Student ID (stored once, reused everywhere)

A player adds their student ID **once** on **Profile → My student ID**: a photo, the expiry date printed on the card (or "my card has no expiry date"), and optionally the student number. It's kept until the player removes it, so they never upload it again when joining tournaments. They only add a new one when it expires (or after switching institute, since the card belongs to the institute it was added for).

- A tournament that **requires a student ID** attaches the player's stored one to the entry automatically. If it's missing or expired, the join page sends the player to their profile and brings them back afterwards.
- The host, an accepted co-host (for its own players) and admins can open the photo from the entry. Admins use **Admin → ID photos**, which logs every view.
- The player can remove it any time, except while one of their entries in a running tournament still uses it (the host needs it to review the entry).
- A card is valid **through** its printed expiry date (compared in UTC). The profile warns 30 days ahead.

### Private payment proofs

Payment screenshots (entry fees, plan payments, club fees, invoices) and the evidence uploaded on payment disputes live in a PRIVATE bucket named `payment-proofs`. Nobody opens a file by its link: the app checks who is asking (the person who paid, the organizer team of that event, a co-host it was routed to, the two sides of a dispute, or an admin with the right permission) and then redirects to a link that works for 5 minutes. Who may open what is in `lib/services/proof-access.ts`.

**1. Run this once in the Supabase SQL editor** (safe to run again). There is deliberately **no read policy**: files are only opened by the server.

```sql
-- private bucket: 10 MB, images only
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-proofs', 'payment-proofs', false, 10485760,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- signed-in users may upload, but only into their own folder (<their user id>/...)
drop policy if exists "users upload own payment proofs" on storage.objects;
create policy "users upload own payment proofs"
on storage.objects for insert to authenticated
with check (bucket_id = 'payment-proofs' and (storage.foldername(name))[1] = auth.uid()::text);
```

**2. `SUPABASE_SERVICE_ROLE_KEY` must be set** on the server (Vercel project settings). The app uses it to read a proof after it has checked who is asking, to make the 5-minute link, and to check proofs for duplicates. Without it, proofs can't be opened (the link answers "Private files aren't set up") and duplicate checking by screenshot is skipped; the transaction ID check still works.

**3. Move the old proofs** (the ones uploaded before this change are public links). From the project folder:

```
npx tsx scripts/migrate-proofs-to-private.ts --dry-run     # shows what would move, changes nothing
npx tsx scripts/migrate-proofs-to-private.ts --delete-old  # moves them and deletes the public copies
```

It reads `.env.local`. Per proof it copies the file, updates the database, and only then deletes the public copy, so a failure leaves the old link working. It is safe to run again. Until it has run, old proofs still open (through the same checked route, which redirects an old public link as it is) but remain reachable by anyone who has the link.

The same private bucket and the same checked route also hold **challenge** match screenshots, payout receipts and dispute evidence (only the poster, the challenger of that entry, and admins with Approvals can open them) **ledger expense receipts and tax payment slips** (only admins with the Ledger permission) and **donation screenshots** (the donor, and admins with the Donations permission). The migration script moves all of their old public files too.

**Still public, on purpose:** logos, banners, branding images, carousel slides and avatars.

### Supabase storage for ID photos

Only needed if organizers require a student ID. The photos live in a PRIVATE bucket, and only the player themself, the host organizer, an accepted co-host (for its own players) and admins can read them. Admins open them from **Admin → ID photos**, which writes an audit-log row before every view. Run this once in the SQL editor (after the migrations above, because it reads the `TournamentInstitution` table). It is safe to run again.

**Why functions?** A storage policy runs as the signed-in user, and that role usually can't read your Prisma tables directly, so a policy that queries `Registration` or `User` inline silently matches nothing and every photo link fails. Each policy below calls a small `security definer` function instead; it runs with the owner's rights, has a fixed empty `search_path`, and is only executable by signed-in users.

```sql
-- 1. private bucket
insert into storage.buckets (id, name, public)
values ('institution-proofs', 'institution-proofs', false)
on conflict (id) do nothing;

-- 2. a player may only upload into their own folder: <userId>/<file>
drop policy if exists "players upload own institution proof" on storage.objects;
create policy "players upload own institution proof"
on storage.objects for insert to authenticated
with check (bucket_id = 'institution-proofs' and (storage.foldername(name))[1] = auth.uid()::text);

-- 3. the host organizer of the tournament can read the photo
create or replace function public.bk_organizes_proof(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public."Registration" r
    join public."Tournament" t on t.id = r."tournamentId"
    join public."OrganizerProfile" o on o.id = t."organizerId"
    where r."institutionProofPath" = object_name
      and o."userId" = auth.uid()::text
  );
$$;
revoke all on function public.bk_organizes_proof(text) from public, anon;
grant execute on function public.bk_organizes_proof(text) to authenticated;

drop policy if exists "organizers read proofs for their tournaments" on storage.objects;
create policy "organizers read proofs for their tournaments"
on storage.objects for select to authenticated
using (bucket_id = 'institution-proofs' and public.bk_organizes_proof(name));

-- 4. an ACCEPTED co-host can read the photos of the players routed to its own institute
create or replace function public.bk_cohosts_proof(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public."Registration" r
    join public."TournamentInstitution" ti
      on ti."tournamentId" = r."tournamentId"
     and ti."institutionId" = r."routedInstitutionId"
     and ti."role" = 'cohost'
     and ti."status" = 'accepted'
    join public."Institution" i on i.id = ti."institutionId"
    join public."OrganizerProfile" o on o.id = i."organizerId"
    where r."institutionProofPath" = object_name
      and o."userId" = auth.uid()::text
  );
$$;
revoke all on function public.bk_cohosts_proof(text) from public, anon;
grant execute on function public.bk_cohosts_proof(text) to authenticated;

drop policy if exists "co-host institutes read proofs of their players" on storage.objects;
create policy "co-host institutes read proofs of their players"
on storage.objects for select to authenticated
using (bucket_id = 'institution-proofs' and public.bk_cohosts_proof(name));
-- 5. admins can open a photo (the app only offers this on Admin -> ID photos, and logs each view)
create or replace function public.bk_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public."User" u where u.id = auth.uid()::text and u."isAdmin");
$$;
revoke all on function public.bk_is_admin() from public, anon;
grant execute on function public.bk_is_admin() to authenticated;

drop policy if exists "admins read institution proofs" on storage.objects;
create policy "admins read institution proofs"
on storage.objects for select to authenticated
using (bucket_id = 'institution-proofs' and public.bk_is_admin());

-- 6. a player can open and delete their OWN stored student ID (their own folder only)
drop policy if exists "players read own institution proof" on storage.objects;
create policy "players read own institution proof"
on storage.objects for select to authenticated
using (bucket_id = 'institution-proofs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "players delete own institution proof" on storage.objects;
create policy "players delete own institution proof"
on storage.objects for delete to authenticated
using (bucket_id = 'institution-proofs' and (storage.foldername(name))[1] = auth.uid()::text);
```
```

Policies on the same table combine with OR, so the host, co-host and admin policies together give each person access through whichever one matches. Challenges don't use ID photos, so they need no storage setup.

**Check it:** as a player from a co-host institute, add your student ID on your profile, join a tournament that requires one, then open the photo link as the host and as the co-host. Both should work; a different organizer should get an access error.

## Phase 8.3 — LAN venues and check-in

Run `npx prisma migrate dev` to apply `20261006030000_phase8_3_venue_checkin`. No new Supabase setup.

Organizers pick **Online / LAN** when creating or editing a draft. LAN needs a venue name, address and city before it can be published, has no Room ID/password, and gets a 6-character check-in code that only the organizer sees. Players with an approved entry check in by typing the code in the check-in window; the organizer can also check people in, mark no-shows, or undo, at any time before the event ends. Five wrong codes lock a player's self check-in (the organizer can still check them in). Online ↔ LAN can't be switched once anyone has registered; venue details can still be corrected.

Security fix included: public tournament pages and `GET /api/tournaments/:id` used to return each stage's room ID and password to anyone, bypassing the timed reveal. They are now stripped from every public response (`toPublicTournament`) and only come from `/api/stages/:id/room` after the reveal time.

## Phase 8.4 — Hybrid tournaments (online qualifiers → LAN finals)

Run `npx prisma migrate dev` to apply `20261006040000_phase8_4_hybrid_stages`. No new Supabase setup.

Pick **Hybrid** as the venue when creating a tournament, then on the tournament page set each stage to **Online** or **LAN**. A hybrid tournament needs at least one online and one complete LAN stage to publish.

- **Advancing:** each stage lists the approved entries with a checkbox, plus "Advance the top N by points". Only advanced entries can use a *restricted* stage.
- **LAN stages** are always restricted, have their own venue and check-in code, and no room credentials. Players who advanced check in with the code; the organizer can check in / mark no-shows / undo per entry.
- **Online stages** can optionally be restricted ("only entries I advance can see its room").
- Venue type of a stage is locked once someone has checked in to it. Switching the tournament away from Hybrid is only possible before anyone registers and resets all stages to plain online.

## Phase 8.5 — More currencies and regions

Run `npx prisma migrate dev` to apply `20261006050000_phase8_5_currencies_regions`. No new Supabase setup.

**Currencies.** The platform now knows 26 currencies (the original five plus BDT, LKR, NPR, QAR, KWD, BHD, OMR, EGP, TRY, MYR, IDR, PHP, THB, VND, SGD, EUR, GBP, CAD, AUD, ZAR, NGN). Only the original five are switched on after the migration. Turn more on or off at **/admin/currencies**; organizers' currency pickers and the API follow it. A tournament keeps its currency if it is switched off later; USD can't be switched off (tier floors are measured in it). Adding a brand-new currency to the platform is one line in `lib/money.ts` plus switching it on.

**Exchange rates — bug fix.** `lib/currency-fx.ts` used `api.frankfurter.app`, which only carried the ECB's 31 currencies, so PKR, SAR and AED lookups could not have worked and any tournament with a competitive tier in those currencies would have been stuck on "try again shortly". It now uses Frankfurter v2 (`api.frankfurter.dev`), which carries them. If the lookup is down, SAR and AED (hard-pegged to the dollar) fall back to the peg; every other currency still fails open rather than guessing. Please check one PKR tier tournament on your deployed site: my sandbox couldn't reach the live API, so this was tested against a mock of its documented response.

**Regions.** Tournaments have an optional `country` (ISO code; empty = worldwide), set in the create/edit forms and defaulting to the organizer's own country when it is recognisable. Existing tournaments were backfilled for Pakistan, India, Saudi Arabia and the UAE only; the rest stay worldwide. The browse page has an "Everywhere / region / country" filter. Filtering by a country or region also shows worldwide tournaments, since those are open to everyone. Regions are derived from the country in `lib/geo-data.ts` (not stored).

## Phase 8.6 — Mobile layout and notched phones

No migration, no setup. Checked in a real headless browser at 320, 375, 390, 430 px, landscape (844×390) and tablet (768×1024), with a simulated iPhone notch (47 px top, 34 px home bar, 47 px landscape sides): no sideways scrolling on any public page, and content and the nav clear the notch.

- **Notch / safe areas:** the page now declares `viewport-fit=cover` (plus a browser-bar colour) in `app/layout.tsx`, and `globals.css` keeps content clear of the notch, rounded corners and home indicator with `env(safe-area-inset-*)` (all zero on phones without a notch). The top bar grows under the notch and stays edge to edge in landscape. New fixed or sticky elements should use the same insets (see `MobileMenu.tsx`).
- **Navigation:** the desktop bar needs about 1000 px, so below the `lg` breakpoint (phones and tablets) it becomes a menu button with a slide-in drawer; signed-in users keep their avatar menu in the bar.
- **Forms and cards:** two- and three-column form grids stack on phones; fixed-width cards (login, forgot/reset password, onboarding, club register, sign-in popup) now shrink to the screen; the tournament filter bar wraps into one row per filter with 44 px touch targets; the tournament header stacks with a full-width Join button; prize amounts no longer break mid-number.
- **iOS zoom:** every text field is forced to 16 px on phones. Below that, iOS Safari zooms the page when you tap a field and doesn't zoom back, which looks like the layout being cut off.
- **Not covered:** signed-in screens (dashboards, organizer tools, admin) could not be opened in my test setup because there is no Supabase login there; they got the same grid/width fixes from a code audit but have not been viewed on a phone.

## Design system (D1) — themes, tokens, shared components

The app has two themes, **dark** (default, matches the design mockup) and **light**, switched by the sun/moon button in the top bar. The choice is stored in the browser (`localStorage` key `bk-theme`) and applied before the page paints, so there is no flash.

- **Colors live in one place:** `app/globals.css`. `:root` is the dark theme and `:root[data-theme="light"]` overrides it. Components use the Tailwind names (`bg-bk-bg`, `bg-bk-surface`, `text-bk-heading`, `text-bk-body`, `text-bk-muted`, `text-bk-gold-light`, `border-bk-border`, `bg-bk-primary text-bk-on-primary`, `text-bk-amber`, `text-bk-teal`, `text-bk-live`, ...). **Never write a raw hex color or `bg-white` in a component:** it will not follow the theme. For a tint use an opacity, e.g. `bg-bk-live/15`.
- **Contrast:** every text/background pair in both themes was checked against WCAG AA (4.5:1). `text-bk-faint` is deliberately below AA and is only for decorative or "not yet" states.
- **Shared components:** `components/ui/Button.tsx` (primary / outline / ghost / danger, 44 px touch targets on phones), `Badge.tsx` (tier and status chips), `Panel.tsx` (card, gold-bar section heading, small uppercase label), and `components/layout/ThemeToggle.tsx`.
- Brand colors (Google, Discord) and the verified-badge gold stay fixed on purpose.

## Tournament page redesign + prize distribution (D3)

Run `npx prisma migrate deploy` (or `migrate dev`) to apply `20261008010000_d3_prize_tiers`. No Supabase setup.

- **New tournament page** (`/tournaments/[slug]`): hero with tier badge, date range, title, description and the details row (game, mode, format, entry fee, teams); the total prize pool and the main button on the right; then the **Stage Rail**, **Rules & conduct** cards, **Prize distribution** and **Organized by** panels. Phone layout is a single column with a vertical stage timeline. The venue / check-in / room-reveal blocks from Phase 8 sit under the Stage Rail.
- **Stage Rail** is worked out in `lib/tournament-view.ts`: Registration is "Open" or "Closed"; a stage is **Live now** when its status is `live`/`in_progress`, or, once the tournament is in progress, when it is the latest stage whose start time has passed. Earlier stages show as done, later ones as "Starts {date}". Dates are shown in the visitor's own time zone.
- **Main button:** "Enter now" while registration is open; otherwise a disabled label ("Full", "Registration closed", "Live now", "Completed", "Cancelled").
- **Prize distribution:** organizers split the prize pool by finishing place in the create/edit forms ("From place", optional "To", and what each team in that range wins). The split can't overlap places or exceed the prize pool, needs a prize pool, and — like the pool and tier — is locked once players have registered. The panel only appears when a split exists.
- Not included yet: templates don't copy the prize split, and the page doesn't track payouts per place.

## Parental consent and email (off until you turn it on)

Players under 18 can need a parent or guardian's consent for tournaments that ask for it. It is **off by default**: nothing is gated and the organizer option is hidden.

### Environment variables

| Variable | What it does |
|---|---|
| `NEXT_PUBLIC_PARENTAL_CONSENT_ENABLED` | Set to `true` to switch the feature on. Leave unset or `false` to keep it off. Restart / rebuild after changing it. |
| `RESEND_API_KEY` | Your Resend API key. Without it, development logs the email to the console and production refuses to send. |
| `EMAIL_FROM` | Sender, for example `BattleKrypt <notifications@yourdomain.com>`. Defaults to Resend's test sender `onboarding@resend.dev`. |
| `EMAIL_TEST_TO` | While set, **every** email goes to this address instead (with the real recipient shown in the subject). Use your own Resend account email until a domain is verified. |
| `EMAIL_REPLY_TO` | Optional reply-to address (a Gmail is fine until you have a business mailbox). |
| `NEXT_PUBLIC_SITE_URL` | Your public URL, for example `https://battlekrypt.com`, used in the emailed links. Falls back to the request URL. |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Already used by the footer; the waiver tells guardians to write here to withdraw consent. |

### Before real parents can get emails

1. Buy a domain and add it in Resend (use a subdomain such as `notifications.yourdomain.com`), then add the DNS records Resend shows. Without a verified domain Resend only delivers to your own account email.
2. Set `EMAIL_FROM` to an address on that domain and remove `EMAIL_TEST_TO`.
3. Have a lawyer review the waiver in `lib/consent-waiver.ts` and the Terms and Privacy Policy.
4. Set `NEXT_PUBLIC_PARENTAL_CONSENT_ENABLED=true`.

### Testing without a domain

Set `RESEND_API_KEY` and `EMAIL_TEST_TO=<your Resend account email>` and switch the feature on. Every guardian email arrives in your own inbox with a "Test mode" note naming the intended recipient, so you can click the link and sign it yourself.

### Tests

`npx tsx scripts/consent-test.ts` (no database needed) and `npx tsx scripts/consent-db-test.ts` (needs a database with all migrations).

## Games, genres and roster rules

The 24 launch games, their genre and their roster rules (players on the field, most substitutes, coach slot) live in `lib/game-catalog.ts`. `npx prisma migrate deploy` (migration `20261020000000_game_rules`) adds any of them that are missing and fills in the rules; `npx prisma db seed` does the same on a fresh database. Neither one renames, recategorises or removes a game that already exists, and neither overwrites rules that have already been filled in.

Where the rules are used:
- **Games page:** games are grouped by genre, with a line such as "5 players + 1 sub".
- **Create tournament:** picking a game pre-fills team mode and team size (players + substitutes). Organizers can still change both.
- **Club teams:** a team can't hold more players or substitutes than the game allows (the stricter of that and the club's plan limit applies), and a game with no coach slot (Chess) can't have a coach named.
- A game with no rules (for example one added through "Request a game", or BGMI) has no limits beyond a club's plan and appears under "Other games".

To change a rule later, edit the game in `lib/game-catalog.ts` for new databases, and update the `Game` row in the database for the live one.

## Admin -> Games (descriptions, pictures, visibility)

Staff manage how games look to players from **Admin -> Games**: description, short description, developer, platforms (PC / Mobile / Console), a cover picture, a gallery of up to 12 pictures, a Visible/Hidden switch, a Featured flag and an order number. Players see the cover on the Games page and the rest on each game's own page (`/games/<slug>`). **Team size, substitutes, coach and region rules are not edited here**: they stay in `lib/game-catalog.ts` and `lib/game-regions.ts`.

**Who can do what** (Admin -> Staff, area **Games**, in the Platform group):
- *View*: open the list and any game, change nothing.
- *Edit*: add games, change details and pictures, switch a game Visible/Hidden.
- *Delete*: **super admin only**, with no switch for it. A game is refused while any tournament, challenge, club roster/team/invite, rating, template or request uses it, and the built-in games (the ones in `lib/game-catalog.ts` and `lib/game-regions.ts`) can only be hidden, never deleted or renamed, because the seed would bring them back.
- New staff get Games by their role (admin: edit, manager: view). Staff added **before** this update have no Games row, so a super admin turns it on for them under Admin -> Staff.

**Setup**: run `npx prisma migrate deploy` (migration `20261106100000_game_details`; it also gives every existing game its address), then create the picture bucket once in the Supabase SQL editor. It needs `public.bk_is_admin()` from the *Institutes and co-hosts* section above. Safe to run again.

```sql
-- public bucket (pictures are shown to everyone): images only, 5 MB each
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('game-assets', 'game-assets', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- only admins may upload. Everyone can read a public bucket's files; deleting is done by the
-- server (with the service role key) when a picture is removed or a game is deleted.
drop policy if exists "admins upload game pictures" on storage.objects;
create policy "admins upload game pictures"
on storage.objects for insert to authenticated
with check (bucket_id = 'game-assets' and public.bk_is_admin());
```

Staff with *view* only can still reach the upload box through the browser, because the storage rule only asks "is an admin". That is harmless: an uploaded file does nothing until someone with *edit* saves it onto a game, and the server only accepts links into this bucket.

Every add, change and delete is written to the admin log (`game_created`, `game_updated`, `game_deleted`). `npx prisma db seed` also gives any game without an address one (it never changes an existing address).

## Regional game versions (India and others)

Some games are blocked in a country and replaced there by a local version. The site shows each visitor only the version that applies to them, using three columns on `Game`: `onlyInCountries` (only people in those countries see the game), `blockedInCountries` (people in those countries don't see it) and `localVersionOf` (which global game a local version stands in for, for admins).

What is set up now (India, checked October 2026), in `lib/game-regions.ts`:

| Global game (hidden in India) | India's version (shown only in India) |
|---|---|
| Mobile Legends: Bang Bang | Moba Legends: 5v5! |
| Free Fire | Free Fire MAX |
| PUBG Mobile | BGMI |

Honor of Kings launched in India on 11 March 2026, so it is shown everywhere. "Free Fire India" has been announced but has not launched; add it in `lib/game-regions.ts` when it does.

- **Who counts as being in a country:** the country on their player profile; then their organization's country; then where their request came from (Vercel's country header). Unknown visitors see the global versions and never a local one.
- **Where it applies:** the Games page, home, tournament browse, Live, the game pickers (create tournament, challenges, club teams, filters) and the public tournament list API.
- **Admins** see every game, with each country's local versions listed under that country, and can use "Preview as India" on the Games page to see what a visitor there sees.
- **Direct links still work:** someone who opens a tournament link for a game that isn't listed for them can still view it. This change hides games from lists and pickers; it does not block anyone.
- **Adding another country:** add the entries to `BLOCKED_RULES` and `LOCAL_VERSIONS` in `lib/game-regions.ts`, run `npx tsx scripts/gen-region-migration.ts` to produce a new migration, and run the tests.

Tests: `npx tsx scripts/game-region-test.ts` (no database needed).

## East and Southeast Asia: regional games, countries and currencies

**Regional game versions** (added to the India set above; see `lib/game-regions.ts`). The sources for these are older than the India ones, so re-check each before relying on it.

| Hidden in | Global game | Shown only in | Local version |
|---|---|---|---|
| China, South Korea, Japan, Vietnam, Taiwan (and India) | PUBG Mobile | China | Game for Peace |
| | | South Korea, Japan | PUBG Mobile KRJP |
| | | Vietnam | PUBG Mobile VN |
| | | Taiwan | PUBG Mobile TW |
| Thailand, Vietnam, Taiwan | Honor of Kings | Thailand, Vietnam, Taiwan | Arena of Valor |

Thailand still sees the global PUBG Mobile. Nothing else changes for visitors elsewhere.

**Countries.** Taiwan was added (East Asia). China, Japan, South Korea, Thailand and Vietnam were already listed.

**Currencies.** Four were added to the catalog in `lib/money.ts`: CNY (`CN¥`), JPY (`¥`), KRW (`₩`) and TWD (`NT$`). THB and VND were already in the catalog. All six are switched on for organizers by migration `20261021000000_east_asia_currencies` (you can switch any of them off again in Admin, Currencies). Each country now suggests its own currency in the create-tournament form.
- **Whole numbers only for JPY, KRW and VND** (no cents): the server refuses 1500.50 in those currencies. CNY and TWD keep two decimals.
- **Tier prize-pool floors** for these currencies convert to USD through the same live exchange-rate service as the rest.
- **Plans** can now be priced in any currency that is switched on, not only the original five.

Tests: `npx tsx scripts/east-asia-currency-test.ts` and `npx tsx scripts/game-region-test.ts` (neither needs a database). Migrations: `20261021000000_east_asia_currencies` and `20261021010000_east_asia_game_regions`.

## Sign up, login and password rules

Sign up, login, forgot password and reset password now go through the server
(`/api/auth/*`). Every rule lives in `lib/validation/auth.ts` and is enforced there; the
form just shows the server's answer at the top, one tick or cross per check.

**1. Run the migration** (adds `username`, consent records, `guardianEmail`, the Twitch switch):

```
npx prisma migrate deploy
npx prisma generate
```

**2. Supabase backstop (important).** Your Supabase public key lets anyone call Supabase
directly and skip our server. Set the same password policy there too, in the dashboard
under Authentication (Providers > Email, or Attack Protection in newer dashboards):
minimum length 8, and require lowercase, uppercase, digits and symbols. Keep "Confirm email"
ON. Our server re-checks everything it reads from sign-up data, so a forged request can't
smuggle in a bad username, country or date of birth.

**3. Redirect URLs.** In Authentication > URL Configuration, the site URL and
`<your-domain>/auth/callback` must be allowed. Password recovery links also go through
`/auth/callback`.

**4. Twitch (optional, off until you switch it on).**

1. Whoever owns the Twitch app needs 2FA on their Twitch account (Twitch requires it to
   register apps; players logging in never need it).
2. dev.twitch.tv/console > Applications > Register. OAuth Redirect URL:
   `https://<your-project-ref>.supabase.co/auth/v1/callback`. Category: Website Integration.
3. Copy the Client ID, generate a Client Secret.
4. Supabase > Authentication > Sign In / Providers > Twitch: enable, paste both.
5. BattleKrypt Admin > Settings > Sign-in options: tick Twitch and Save. The button
   appears on /login and /signup, and the server refuses Twitch sign-ins while it's off.

**5. Tests** (no database needed): `npx tsx scripts/auth-rules-test.ts`

Notes:
- Usernames are stored lowercase. People who sign in with Google/Discord/Twitch have no
  username until they choose one (profile settings).
- Under-18 sign-ups store the guardian email on the profile. Sending the consent email and
  limiting the account until approval is the next patch.
- Rate limits on the auth routes are in memory per server instance (`lib/rate-limit.ts`).
  Enough to slow scripts down; swap in Redis if abuse becomes real.
- `/terms` and `/privacy` are placeholders. Bump `TERMS_VERSION` in
  `lib/validation/auth.ts` when the real text goes live.

## Under-18 players: guardian approval, withdrawal and prize payments

**The rule.** A player under 18 can browse everything, but can't join a tournament, scrim,
league or challenge until a parent/guardian has approved. This is enforced on the server
in `checkAgeGate` (all four tournament entry paths, including organizer manual-add and
club entries) and in challenge applications. It only applies while the consent switch is
on (below).

**How it works.**
1. At sign up a player aged 13 to 17 gives a guardian email. After they confirm their own
   email (or log in), we email the guardian a link to read and sign the waiver.
2. When the guardian approves, they get a second email with a **manage link** that never
   expires while the consent is valid. From it they can add where prizes are paid and
   **withdraw** permission at any time.
3. Withdrawing cancels the child's entries in tournaments that haven't started (the slot
   reopens), tells the organizer of any tournament already running (the entry is left for
   them and an admin to decide), blocks new entries, and emails the guardian a
   confirmation. Results already recorded stay.
4. Consent also lapses by itself after 365 days, and stops being needed when the player
   turns 18.

**Prizes.** For a player under 18, **cash** prizes (tournament prize pools and cash
challenges) are paid to the **guardian's** account, never to the child. The guardian
enters it on the manage page, and minors can't enter cash-prize events until they have.
Organizers see it as "Prize payees" on the tournament page, and challenge posters see it
in the payout details. In-game prizes (like UC) still go to the child's game ID.
Players 18 and over add their own method under Profile settings. A guardian method stops
being used on the player's 18th birthday and they are asked to add their own.

**Set up before turning it on.**

1. Run the migration: `npx prisma migrate deploy && npx prisma generate`.
2. Payout details are encrypted. Create a key and add it to your environment (keep a
   backup: without it saved details can't be read):
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   `PAYOUT_ENCRYPTION_KEY=<that value>`. Without it, saving payment details is refused.
3. Email: consent emails go out through Resend (`RESEND_API_KEY`, a verified sending
   domain, `EMAIL_FROM`). Remove `EMAIL_TEST_TO` when live, or every email goes to you.
4. Have a lawyer review the waiver text (`lib/consent-waiver.ts`, now version
   `2026-10-v2`), then switch it on with `NEXT_PUBLIC_PARENTAL_CONSENT_ENABLED=true`.
   While it is off, nothing is gated and no consent emails are sent.
5. Set `NEXT_PUBLIC_SITE_URL` so the links in emails point at your real domain.

**Tests** (no database needed): `npx tsx scripts/consent-guardian-test.ts` and
`npx tsx scripts/payout-crypto-test.ts`.

## Rankings

`/rankings` (also in the top nav, and the "Ranking" tab on phones): pick a game, then
**Players** or **Clubs**, then a mode.

- **The game list follows the visitor's country**, exactly like the Games page, so someone
  in India doesn't see Free Fire rankings, and admins can preview with `?as=IN`.
- **Players** are ranked per game *and per mode*. Modes are only offered when someone has a
  rating in them, and are named from the game: Solo / Duo / Squad for battle royales,
  `5v5` for Valorant, Dota 2 and Mobile Legends, `4v4` for Black Ops 7, `3v3` for Rocket
  League, `1v1` for one-on-one games (`lib/ranking-modes.ts`).
- **Clubs** rank club *teams* (the unit that has a rating), with the club's name beside
  each. A team shows up once it has placed in a tournament.
- Equal ratings share a rank. Usernames are shown; a player under 18 without one is just
  "Player", never their real name.

**Ratings are now stored per mode.** A player has a separate rating for solo, duo and squad
in each game; a finished tournament updates the mode it was played in, and tier entry
gates check the rating for the tournament's own mode.

The migration moves every existing rating into the game's *main* mode (solo for 1-player
games, duo for 2, squad for 3 or more), because old ratings didn't record a mode. If you
have real tournament history and want exact per-mode ratings, tell us before launch; they
can be rebuilt by replaying completed tournaments.

```
npx prisma migrate deploy
npx prisma generate
```

**Tests** (no database needed): `npx tsx scripts/rankings-test.ts`

**Database-backed tests** (need a throwaway Postgres with every migration applied and an
empty database; no email key needed): `npx tsx scripts/guardian-db-test.ts` covers the
join gate, guardian approval, encrypted payouts, withdrawal side effects and rankings
against a real database, and `npx tsx scripts/consent-db-test.ts` covers the consent
request flow.

## Follow-ups: organizer sign-up, usernames, withdrawals mid-tournament

**Organizer sign-up** now uses the same server-side rules as players (`/api/auth/org-signup`):
strong password with a confirm field and live rule hints, Terms and Privacy ticked, ticks and
crosses at the top of the form. The organization details are re-validated on the server and
the name is checked *before* the login is created. The "already have an account" case shows
the same message as a new email, so the form can't be used to find out who is registered.

**Usernames for Google, Discord and Twitch sign-ins.** Anyone without a username is sent to
the profile step after signing in, where choosing one is required (3 to 20 letters, numbers
or underscores; unique ignoring case; reserved words blocked). Once chosen it is fixed,
because rankings show it. Profile settings shows it read-only. People who signed up before
usernames existed are asked the next time they save their profile.

**Guardian withdrawals mid-tournament** (Admin > Approvals, with a count in the sidebar).
When a guardian withdraws consent:
- tournaments that haven't started: the entry is cancelled and the slot reopens (as before);
- a tournament already running: the entry stays and a **case** is opened. An admin chooses
  *Let them finish* or *Remove the entry* (the entry is disqualified), with an optional note.
  Both the organizer and the player are told. Results already recorded stay either way, and
  the player can't join anything new until the guardian approves again.

Run `npx prisma migrate deploy && npx prisma generate` for the new `ConsentCase` table.

## Onboarding

Everyone goes through onboarding **once**, right after their first sign-in (password sign-ups
after confirming their email, social logins straight away). It is a step-by-step flow with a
progress bar at `/onboarding`:

1. **About you** (only if something is missing): name, username, date of birth and country as
   pickers, and a guardian email if the player is 13 to 17. Password sign-ups already gave
   these on the sign-up form, so they skip it. For a minor, the guardian is emailed as soon
   as this step is saved.
2. **Your games**: tiles from the catalog, filtered to the player's country like the Games
   page, up to 10. Skippable.
3. **Play style**: casual or competitive, plus gender and hobbies. All optional. Skippable.
4. **Done**: shows guardian-approval status for minors, then sends them where they were headed.

The "about you" step can't be skipped: without a username and date of birth the player is sent
back to it at their next sign-in. Everything else can be skipped, and every step is saved as
they go. Organizer accounts are not sent through it. Players already on the platform when
this shipped count as done (the migration backfills them), so only new players see it.

Profile settings now uses the same game picker, and has a play style field, so none of this
is locked in. Tests: `npx tsx scripts/onboarding-test.ts` (no database) and the onboarding
section of `scripts/guardian-db-test.ts` (needs the throwaway Postgres described above).

## Email links that work on any device (Supabase email templates)

By default Supabase's confirm/reset emails use a link that only works in the **same browser**
that asked for it: sign up on a laptop, tap the email on a phone, and it fails. The app now
supports a different link, built on a one-time token the server checks, which works anywhere.
It needs a one-time change in the Supabase dashboard (the app can't do this for you).

In **Authentication > Email Templates**, set these. Copy them exactly, including
`{{ .SiteURL }}` and `{{ .TokenHash }}`; Supabase fills those in.

**Confirm signup**

```html
<h2>Confirm your email</h2>
<p>Press the button to finish creating your BattleKrypt account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&redirect_to={{ .RedirectTo }}">Confirm my email</a></p>
```

**Reset password**

```html
<h2>Reset your password</h2>
<p>Press the button to choose a new password.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password">Reset password</a></p>
```

Also check **Authentication > URL Configuration**: *Site URL* must be your real domain (for
local testing, `http://localhost:3000`), since `{{ .SiteURL }}` becomes the start of every
link. Until the templates are changed, sign-up still works exactly as before (same-browser
links); nothing breaks, it just isn't cross-device yet.

How it works: the email opens `/auth/confirm`, which shows a **Confirm** button and does
*not* use the token. Only pressing the button (a POST to `/api/auth/confirm`) verifies it.
That matters because some email systems (Outlook's link scanning, for one) open every link
automatically, which would otherwise use up a one-time token before the person ever saw the
email. If the link is old or already used, they land on login (or on "forgot password" for a
reset link) with a clear message and can get a new one. The sign-up "check your email" screen
and the login page both offer **Send it again**, with a 60-second wait between sends.

Tests: `npx tsx scripts/auth-rules-test.ts` (link parsing) and the sign-in section of
`scripts/guardian-db-test.ts`.

## Organizer identity verification (NIC / passport)

Level 2 of organizer trust. Level 1 is the approved organization application (`User.kycStatus`, which really means "organizer approved"). An approved **identity check** earns the Verified badge (with a paid plan) and lifts the new-organizer starter limits. Clubs do not use it. An organizer whose application was approved before this shipped keeps hosting, but their Verified badge pauses until an admin approves their ID.

Run `npx prisma migrate dev` to apply `20261027100000_organizer_identity` and `20261028000000_identity_keep_details`.

**Organizer:** Dashboard → "Verify your identity" (`/organizer/dashboard/verification`). **Admin:** Approvals → Identity checks. **Retention settings:** Admin → Organizer trust (days to keep images after approval / rejection, months a verification stays valid).

### 1. Environment variables

| Variable | Used for |
|---|---|
| `IDENTITY_HASH_SECRET` | Long random string (32+ chars). Keys the fingerprint of ID numbers. **Never change it once organizers have verified**, or old fingerprints stop matching. Submissions are refused until it is set. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side only (`lib/supabase/admin.ts`), no `NEXT_PUBLIC_` prefix, never expose it. Used by the scheduled deletion job, creating organizer logins, and **private payment proofs** (opening them after a permission check, and checking them for duplicates). |
| `CRON_SECRET` | Authorizes the scheduled job. Vercel Cron sends it automatically. |
| `PAYOUT_ENCRYPTION_KEY` | Already used for payout details; now also encrypts the verified ID number and address. Submissions are refused without it. |

### 2. Private storage bucket (Supabase → SQL editor)

Depends on `public.bk_is_admin()` from the Student ID section above.

```sql
-- private bucket: images only, 8 MB each
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('identity-documents', 'identity-documents', false, 8388608,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- an organizer may upload only into their own folder: <userId>/<file>. No read, no delete.
drop policy if exists "organizers upload own identity documents" on storage.objects;
create policy "organizers upload own identity documents"
on storage.objects for insert to authenticated
with check (bucket_id = 'identity-documents' and (storage.foldername(name))[1] = auth.uid()::text);

-- admins may upload into ANY folder: used when an admin adds an organization or institute and
-- does the identity check for the organizer (Admin → Organizations → Add). Insert only; no delete.
drop policy if exists "admins upload identity documents" on storage.objects;
create policy "admins upload identity documents"
on storage.objects for insert to authenticated
with check (bucket_id = 'identity-documents' and public.bk_is_admin());

-- admins can open a file (the app only offers this on Approvals → Identity checks and logs every view)
drop policy if exists "admins read identity documents" on storage.objects;
create policy "admins read identity documents"
on storage.objects for select to authenticated
using (bucket_id = 'identity-documents' and public.bk_is_admin());
```

### 3. Scheduled deletion of the photos

`vercel.json` runs `/api/cron/identity-retention` daily at 03:00 UTC. It deletes identity **photos** (never the kept details, see 4):

- **Rejected** checks: `idRejectedRetentionDays` after the decision (default 7).
- **Approved** checks: as soon as the organizer has built a track record (at least `graduationEvents` fully confirmed prize events, or an admin lifted their limits) AND they have no payout hold and no active ban; otherwise at the latest `idRetentionDays` after approval (default 365).
- Never while an admin has set **Keep longer**, and never while a check is still pending.
- Abandoned uploads (older than 2 days and not attached to a check).

If photos pass their latest date without being deleted, Approvals → Identity checks shows a red warning. Test by hand:

```
curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR-SITE/api/cron/identity-retention
```

### 4. What is kept, and why

If an organizer scams people we must be able to report them to the authorities. So an **approved** check keeps, for as long as the account exists (plus the retention period you set in the privacy policy once account deletion exists): the verified full name, document type, the document number and home address (the number and address are AES-256-GCM encrypted), the decision date and admin, "18+ confirmed", the validity date, and a keyed fingerprint of the number. A **rejected** check keeps only the fingerprint (typed details are cleared at the decision).

Admins find an organizer under Approvals → Identity checks → "Find an organizer" (exact document number via the fingerprint, or name / organization / email). Showing the kept number and address is a separate click and is logged (`identity_details_viewed`).

Checks approved BEFORE `20261028000000_identity_keep_details` only have the fingerprint (their name and number were cleared at approval, by the earlier rule). Ask those organizers to verify again if you want the full details on file.

### 5. Admin log

Every opening of an image is written to `AdminActionLog` as `identity_document_viewed` (notes = which image). Showing the kept details is logged as `identity_details_viewed`. Decisions are logged as `identity_approved`, `identity_rejected`, `identity_retention_hold`, `identity_retention_release`.

### 6. Privacy policy wording (draft: have a lawyer review before publishing)

> **Identity verification (organizers).** To verify an organizer we collect a photo of a government ID (NIC or passport), a selfie holding it, and the name, document number and home address of the person. We use them to confirm that a real adult runs the organization and, if an organizer is involved in fraud, to report it to the authorities and to stop the same person opening another organizer account. Only platform administrators can see them, and each viewing is logged. The photos are deleted once the organizer has completed enough events whose winners confirmed payment, or at the latest [12] months after approval, and never while a payout problem, a ban or a dispute is open ([7] days after a rejection). After an approval we keep the verified name, address and document number (the number and address are stored encrypted) for as long as the account exists and for [3 years] afterwards, together with the result of the check, its date, and an irreversible fingerprint of the document number. We do not use them for anything else and never show them to players or other organizers.

## Visit-log retention (privacy)

Every session is logged with an IP address, city, browser string and (when signed in) the account. `/api/cron/visit-retention` runs daily (see `vercel.json`, needs `CRON_SECRET`) and, for visits older than `VISIT_DETAIL_RETENTION_DAYS` (90, in `lib/visit-retention.ts`), erases the IP, city, browser string and account link. The row stays as an anonymous count (day, country, region, device, page), so the traffic page and dashboard keep their history. Effects: the admin Users page shows no "last visit" for someone who has not visited in 90+ days, and "Unique IPs" on the traffic page only covers the last 90 days (its longest range anyway). Test by hand:

```
curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR-SITE/api/cron/visit-retention
```


## Going live: region, database connections and image size

These three settings decide how smoothly the site copes with many people at once.

### 1. Server region (`vercel.json`)
`"regions": ["sin1"]` runs the server code in Singapore, next to the Supabase database
(`ap-southeast-1`). Without it Vercel's default region is far from the database and every page pays
for several round trips across the world. If you ever move the database, move this too.
A region set in the Vercel dashboard is overridden by `vercel.json`.

### 2. Database connections (`DATABASE_URL`, `DATABASE_POOL_MAX`)
- On Vercel, set `DATABASE_URL` to Supabase's **transaction pooler** address (port **6543**, host
  `...pooler.supabase.com`), not the session pooler (5432) or the direct connection. Test the app
  after the change: log in, register for a tournament, upload a proof.
- Keep the direct/session address (5432) only for migrations (`prisma migrate deploy`), which
  `prisma.config.ts` uses.
- Each serverless instance keeps its own pool. `lib/prisma.ts` allows 5 connections per instance in
  production (10 locally). Override with `DATABASE_POOL_MAX` in the Vercel environment variables.
  Lower it if Supabase reports "too many connections" under load.

### 3. Pictures are shrunk before upload (`lib/image-compress.ts`)
- `FileUpload` re-encodes JPEG/PNG/WebP pictures in the browser (WebP, or JPEG on older Safari).
  Presets: `photo` 1600 px, `avatar` 512 px, `logo` 2400 px with transparency kept, `proof` (payment
  screenshots), `id` (ID documents). Re-encoding also removes GPS data hidden in photos.
- Payment proofs under 1.5 MB are uploaded untouched, because duplicate-screenshot detection
  compares the exact file. Only larger screenshots are re-encoded.
- Anything still over 10 MB (50 MB for video) after shrinking is refused with a clear message.
- Public files are uploaded with a one-year cache header (their names are random and never reused).

## Result-screenshot import (patch 10)

An organizer uploads the in-game results screenshots of a match; a vision model (Claude Haiku) reads rank, player name and kills; the names are matched to the match's teams; the organizer reviews and applies. Applying saves results through the same path as typing them in.

Run `npx prisma migrate deploy` to apply `20261214120000_result_import` and `20261214130000_result_import_overrides`.

### Environment variables

| Variable | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | Server-side only, never `NEXT_PUBLIC_`. Reading is refused with "isn't set up yet" until it is set. |
| `CRON_SECRET` | Also authorizes `/api/cron/import-reservations` (daily, gives back scans whose read never finished). |

### How scans are counted
- One scan = one screenshot that reached the model. A plan gives `maxImportScansPerMonth` per calendar month (UTC); scans bought in packs (`OrganizerProfile.packScans`) never expire and are spent after the plan's. Admin edits the monthly number per plan under Plans; a custom plan can set its own.
- A scan is reserved before the call and given back if our side fails (model down, answer cut off, image refused). A screenshot the model read but that held no results stays counted. A copy of a file already in the same import is refused before anything is reserved.
- Every read stores its tokens and cost (`ResultImportImage.costUsd`, from the prices in `lib/result-import-model.ts`: update them there when Anthropic's list changes).
- `SiteSettings.importEnabled` switches the whole feature off.
- Per-match tracking is not kept: only the monthly total per organizer.

### Endpoints (organizer)
`POST /api/organizer/match-rooms/:id/import` (start or reopen), `POST /api/organizer/imports/:id/screenshots` (one screenshot, multipart field `image`, at most 3.5 MB, JPEG/PNG/WebP), `GET|PATCH|DELETE /api/organizer/imports/:id` (review table / corrections / discard), `POST /api/organizer/imports/:id/apply`, `GET /api/organizer/import-balance`.

### Tests
`npx tsx scripts/result-import-test.ts` and `npx tsx scripts/result-import-model-test.ts` need no database.
