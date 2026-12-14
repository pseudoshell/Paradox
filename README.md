# Wink

An AI workspace for long-horizon work: chat, research, documents, and connected apps. Ask a question and Wink answers with the pages it read; hand it a job and it keeps working after you close the tab, then writes the result up as a document you can edit, export, or share.

![A new chat with a background image](.github/assets/home-background.jpg)

## Run it locally

Wink is a Next.js app on Supabase for Postgres, auth, and storage. Node.js 24.22.1 or newer.

```bash
git clone https://github.com/pseudoshell/wink.git
cd wink
npm install
cp .env.example .env.local   # Supabase URL, publishable key, secret key
```

Apply the migrations in filename order, then start the dev server:

```bash
for f in drizzle/*.sql; do psql "$DATABASE_URL" -f "$f"; done
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), create an account, and add model and search keys under **Settings → Cloud BYOK**. A deployment can supply its own keys instead.

## Optional services

Everything here can be left out; each one turns a feature on.

- **Redis** (`REDIS_URL`) for answers that survive a refresh or a closed tab.
- **Trigger.dev** (`TRIGGER_SECRET_KEY`) for Deep Research.
- **Instabox** (`INSTABOX_API_KEY`) for the computer a chat can use.
- **`CRON_SECRET`** for the scheduled cleanup and recovery routes.

The full list, including the keys that wrap stored credentials, is in `.env.example`.

## Where things live

```
app/(main)/   chat workspace and share pages
app/api/      turns, files, shares, connectors
components/   interface, artifacts, settings
lib/          streaming, research, tools, credentials
trigger/      durable workers
drizzle/      SQL migrations
```

## Development

```bash
npm run dev        # development server
npm run build      # production build
npm test           # node --test files beside the code
npm run lint       # eslint
npx tsc --noEmit   # type check
```

Keep the tests, lint, and type check green, and never commit secrets: keys belong in the credential store or the deployment environment.

---

Curious how it works? The turn loop starts in `app/api/chat`, resumable streams live in `lib/streaming`, and published chats in `lib/sharing`.

Licensed under the [MIT License](LICENSE).
