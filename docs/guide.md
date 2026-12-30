# Host it yourself

Remixloft runs on Cloudflare: a Worker, a D1 database, R2 for audio and Durable Objects for live projects.

### Put it online

```bash
npx cf auth login
npx cf d1 create --name remixloft
npx cf r2 buckets create --name remixloft-audio
npx cf d1 migrations apply <database ID>
```

In `cloudflare.config.ts`, change `domains` and the sender address to your own, then set the values below. Deploy, and register your admin username straight away so nobody else can take it.

```bash
npm run deploy
```

### Settings

| Name | Now | What it does |
| --- | --- | --- |
| `USER_QUOTA_MB` | `100` | Cloud space for each person |
| `MAX_FILE_MB` | `60` | Largest single file |
| `STORAGE_CAP_GB` | `0` | Total for the whole site; `0` means no limit |
| `ADMIN_USERNAMES` | `jscreator` | Who can open `/admin` |
| `CONTACT_EMAIL` | `legal@remixloft.com` | Where copyright notices go |
| `DONATE_URL` | empty | Donation page; empty hides the button |

At a limit, uploads are refused, while making music, playing songs and exporting keep working. With no total limit, set a billing alert. `/admin` can pause uploads at any time.

### Work on it

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site on your computer |
| `npm run check` | Checks types |
| `npm test` | Runs the tests |
| `npm run build` | Makes a production build |

```text
src/audio      sound engine, instruments, effects, export
src/studio     the studio
src/pages, ui  everything else on screen
worker         accounts, posts, sync, storage limits, moderation
migrations     database tables
android        the Android app
```

### Before you open it to the public

* Have a lawyer read the terms, privacy and copyright pages. They are drafts.
* Name someone to handle copyright notices and reports.
