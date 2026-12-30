# Remixloft plan

Scanned 30 December 2026: all server code, all social pages, and 20 pages at computer and phone width (signed out).
Pages had no layout overflow and no console errors. The gaps below were found by reading the code, so reproduce each one before fixing it.

## Rules for whoever builds a piece

- Work on a copy or branch. Touch only the files listed for your piece. Do not deploy, commit to main or change live data.
- Keep the current look: neutral greys, 8px corners, no pills, no explanatory filler text, nothing paywalled.
- No new packages, no new downloads, no fake users or songs.
- Use test accounts on localhost only.
- Finish with: `npx tsc --noEmit`, `npx vitest run`, and a check at 390 and 1280 wide. List what you did not test.
- Claude reviews every piece before it goes live.

## 0. Save a first version — done, live 30 Dec 2026

Nothing is committed yet, so there is no way back from a bad change and nothing for helpers to branch from. Make one commit first.

## 1. People and songs (biggest gap) — done, live 30 Dec 2026

Files: `worker/social.ts`, `worker/posts.ts`, `src/pages/listen.tsx`, `src/ui/post.tsx`, `src/lib/types.ts`

- Followers and following: the profile shows counts, but nothing opens. Make both open a list with Follow buttons. Add `GET /users/:username/followers` and `/following`, in pages. Hide banned accounts, and anyone in a block with the viewer.
- Only the first 20 songs show on profiles, albums, groups and search, though albums allow 60. The server already sends `next`; the pages ignore it. Add "Show more". "Play all" on an album must play every song.
- Profile play count adds up only those first 20 songs. Count on the server, without revealing private songs.
- Songs can't be edited after posting. Let the owner change title, description, genre, cover and who can see it.
- Comments from people you blocked still show. Hide them.

Done when: a test account with 25 songs and 25 followers shows all of both, on phone and computer.

## 2. Account and safety — done, live 30 Dec 2026

Files: `worker/auth.ts`, `src/pages/you.tsx`

- No way to change a password while signed in. Add it, asking for the current one, and sign out other devices.
- No list of people you've blocked, so you must remember names to unblock. Add one in Settings (put its route in `auth.ts`).

Done when: the old password fails, the new one works, and a second browser is signed out.

## 3. Shared links — done, live 30 Dec 2026

Files: `worker/index.ts`, a new `worker/preview.ts`, `cloudflare.config.ts`, `index.html`

- Every link shared to Discord, iMessage or X shows the same plain "Remixloft" text. Song and profile links should show the title, artist and cover.
- Private songs must never appear. Keep the security headers from `public/_headers` on these pages, because pages served by the Worker don't get them automatically. Keep offline use working. Escape all user text.

Done when: song pages return the right tags, private ones return none, and headers match the home page.

## 4. More real sounds

Files: `scripts/`, `src/audio/`, `src/studio/starter.ts`, `src/pages/more.tsx` (credits)

- Still synths: most melody loops, Trap chords, and Synthwave bass and chords. Some should stay synths. Pick by ear.
- Add guitar amps, and more loop styles and patterns.
- Any new download needs its files, size and licence approved first. Public domain or CC BY only.

## 5. Groups and messages (after piece 1, same files)

- Edit a group's name and description, and hand it to a new owner.
- Messages show only the latest 200. Load older ones.
- Delete your own message.

## 6. Stop fake sign-ups (after piece 2, same files)

Sign-up is limited to 10 tries a minute per address, with no bot check. Each account gets 100 MB and the site has no total limit, so bots could run up storage. Add Cloudflare Turnstile. This needs a security-header change and a key made by the owner.

## Only the owner can do these

- Set a billing alert in Cloudflare.
- Choose a contact email for copyright notices. The Copyright page says there isn't one.
- Choose a donation link. The Support page says donations aren't set up.
- Have someone qualified read the terms, privacy and copyright pages.
- Try recording on a real phone, and importing a real BandLab zip, before 22 January 2027.

## Order

0 first. Then 1, 2 and 3 at the same time, since they share no files. Then 5 and 6. Piece 4 can run any time.
