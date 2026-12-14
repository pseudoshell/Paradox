# Wink

An AI workspace for long-horizon work: multi-model chat, web research, documents, a Linux VM per chat, generative UI, and MCP tools.

Ask a question and Wink answers with the pages it read, cited as it goes. Give it a task and it plans, searches, runs commands on its VM, and returns a document you can refine, export to PDF, DOCX, or Markdown, and publish as a link. Models, search, and the machine run on keys you bring, or on the ones a deployment provides.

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

## Configuration

Wink reads its services from the environment. `.env.example` carries the full list, including the keys that wrap stored credentials.

- `REDIS_URL` keeps answers streaming through a refresh or a closed tab.
- `TRIGGER_SECRET_KEY` runs Deep Research on Trigger.dev.
- `INSTABOX_API_KEY` provisions the Linux VM a chat works in.
- `CRON_SECRET` authorizes the scheduled cleanup and recovery routes.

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

Curious how it works? Ask [pseudoshell/wink | DeepWiki](https://deepwiki.com/pseudoshell/wink).

Licensed under the [MIT License](LICENSE).
