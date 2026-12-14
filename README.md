<p align="center">
  <img src="public/chaticons/logo_chat.png" width="88" height="88" alt="Wink logo">
</p>

<h1 align="center">Wink</h1>

<p align="center">
  An AI workspace for long-horizon work: chat, research, documents, and connected apps.
</p>

<p align="center">
  <img src=".github/assets/home-background.jpg" alt="A new chat with a background image" width="900">
</p>

Wink takes a question and comes back with either an answer or the work itself: a plan, a set of sources, a document, or a report. The same chat can hold a one-line reply or a task that runs for hours while you are somewhere else.

## What it does

Ask a question and Wink answers with the pages it read. Hand it a job and it keeps working after you close the tab: planning, searching, running commands on its machine, then writing the result up as a document you can edit, export, or share.

- **One composer, any model.** Choose the model per chat, and the thread keeps its place when you switch.
- **Answers you can check.** Claims link to the page they came from, with the sources open beside the answer.
- **Deep Research.** A question becomes a plan of searches and reads, and returns a cited report with the timeline behind it.
- **Documents, not chat bubbles.** Long answers become artifacts you refine over the conversation, then export to Markdown, PDF, or DOCX.
- **A Linux machine per chat.** It runs commands, reads files, drives a browser, and sends screenshots back into the thread.
- **Your tools.** Connect services over MCP and enable them per conversation.
- **Your keys.** Model and search keys are encrypted with your account, or use the ones the deployment provides.

## Quick start

Requirements: Node.js 24.22.1 or newer, and a Supabase project for Postgres, Auth, and Storage.

```bash
git clone https://github.com/pseudoshell/wink.git
cd wink
npm install
cp .env.example .env.local
```

Fill in the Supabase values, then apply the migrations in `drizzle/` in filename order:

```bash
for f in drizzle/*.sql; do psql "$DATABASE_URL" -f "$f"; done
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), create an account, and add model and search keys under **Settings → Cloud BYOK**. A deployment can supply its own keys server-side instead.

## Optional services

Wink runs without these. Each one turns a feature on.

| Service | Variable | Turns on |
| --- | --- | --- |
| Redis | `REDIS_URL` | Streams that survive a refresh or a closed tab |
| Trigger.dev | `TRIGGER_SECRET_KEY` | Deep Research |
| Instabox | `INSTABOX_API_KEY` | The agent computer |

`CRON_SECRET` authorizes the scheduled maintenance routes. The full list of variables, including credential wrapping keys, is in `.env.example`.

## Project layout

```
app/(main)/   Chat workspace and share pages
app/(auth)/   Sign in and account flows
app/api/      Chat, files, shares, connectors
components/   Chat, artifacts, settings, shared views
lib/          Persistence, streaming, research, tools, security
trigger/      Durable workers
drizzle/      SQL migrations
```

## Contributing

- Keep changes focused, and keep `npm test`, lint, and the type check green.
- Tests are plain `node --test` files beside the code they cover.
- Never commit secrets. Keys belong in the credential store or the deployment environment.

## License

MIT, see [LICENSE](LICENSE).
