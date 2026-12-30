# Remixloft

A free music studio and community in the browser. Recording, instruments, effects, mastering and exports all run on the user's own device. Cloudflare only stores what people sync or post.

## Run it

    npm install
    npm run db:local
    npm run dev

`npm run check` type-checks, `npm test` runs the tests, `npm run build` makes a production build.

## Put it online

Live at remixloft.com. These are the steps for a fresh account.

1. `npx cf auth login`
2. `npx cf d1 create --name remixloft` and `npx cf r2 buckets create --name remixloft-audio`
3. `npx cf d1 migrations apply <the database ID from step 2>`
4. In `cloudflare.config.ts`, set `ADMIN_USERNAMES`, `CONTACT_EMAIL` and, if you want donations, `DONATE_URL`.
5. `npm run deploy`, then register the admin username straight away.

## Staying inside the budget

`cloudflare.config.ts` holds the limits: no total for the whole site (`STORAGE_CAP_GB` is `0`; set a number to add one), 100 MB per person, 60 MB per file. Uploads are refused at the limit; making music, playing tracks and exporting keep working. `/admin` can also pause uploads. Storage can grow without a ceiling, so set a billing alert and a Workers spending limit before going public.

## Where things are

- `src/audio`: sound engine, instruments, effects, export
- `src/studio`: the studio screen
- `src/pages`, `src/ui`: everything else on screen
- `worker`: accounts, posts, sync, storage limits, moderation
- `migrations`: database tables

## Before launch

- Have a lawyer read the terms, privacy and copyright pages. They are drafts.
- Name someone to handle copyright notices and reports.
- Check that the name is free to use.

## Android app

`android/` is the native app (Kotlin and Compose). Listening, profiles, groups and messages are native screens; the studio is this site's studio, opened inside the app through `src/lib/host.ts`.

A release needs `android/key.properties` (`file`, `alias`, `password`) and the signing key it names. Neither is in Git. Every update has to be signed with the same key, and `public/.well-known/assetlinks.json` holds its fingerprint so remixloft.com links open in the app.

    cd android && gradle assembleRelease

Needs JDK 21, Gradle 8.11 and Android SDK 36.
