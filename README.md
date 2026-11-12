<p align="center">
  <img src="public/chaticons/logo_chat.png" width="88" height="88" alt="Paradox logo">
</p>

<h1 align="center">Paradox</h1>

<p align="center">
  An AI workspace for long-horizon work — chat, research, documents, and connected apps.
</p>

Paradox is one place to ask a question, hand over a task that runs for minutes rather than seconds, or point an agent at your tools and let it work. You pick the model, it picks up the web, your files, and your apps, and the work comes back as an answer, a document, or a report you can open and share.

## What it does

- **Ask anything.** Conversation across several model providers, with the model you want on each chat.
- **Long-horizon tasks.** A single request can plan, search, read pages, run commands, and write a report over many minutes. Start it, move on, come back — the work keeps going and the result is waiting.
- **Deep Research.** A question becomes a plan — search, read, map a site, gather, synthesize — executed step by step into a cited report, with a timeline you can open to see what was read and why.
- **Web-grounded answers.** Live search with inline citations, page reads, screenshots, and source groups you can open beside the answer.
- **Documents.** Answers and research can become artifacts you refine over the conversation, then export to Markdown, PDF, or DOCX.
- **Your files.** Upload images, PDFs, and attachments, and keep everything you generate in a searchable library.
- **Your apps.** Connect tools over MCP, with OAuth, bearer, or public endpoints, and enable them per conversation.
- **A computer.** Each chat can get a Linux machine that runs commands, reads and writes files, and shares what it finds back into the conversation.

## Get started

**Requirements:** Node.js 24.22.1 or newer, and a Supabase project (Postgres, Auth, Storage).

```bash
git clone https://github.com/iamakchavan/Paradox.git
cd Paradox
npm install
```

**Configure.** Copy `.env.example` to `.env.local` and fill in the Supabase values:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe key |
| `SUPABASE_SECRET_KEY` | Server-only key |
| `PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION` | Key version used to wrap stored provider keys |
| `PARADOX_CREDENTIAL_WRAPPING_KEYS` | JSON map of version → 32-byte base64url key |

**Set up the database.** Apply the migrations in `drizzle/` in filename order:

```bash
for f in drizzle/*.sql; do psql "$DATABASE_URL" -f "$f"; done
```

They create the schema, the functions the app calls, row-level security, rate-limit counters, and the private storage bucket.

**Run.**

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), sign up, and add provider keys under **Settings → Cloud BYOK** — Google, Mistral, Perplexity, ZenMux, Inception, NVIDIA, OpenRouter, plus Tavily, Exa, and Firecrawl for search. If you prefer to supply keys server-side, set `PARADOX_PLATFORM_*_API_KEY` and accounts can choose per provider.

**Optional services.** The app runs without these and turns the matching features off:

| Service | Variable | Enables |
| --- | --- | --- |
| Redis | `REDIS_URL` | Conversations that survive a refresh or a closed tab mid-answer |
| Trigger.dev | `TRIGGER_SECRET_KEY` | Deep Research |
| Instabox | `AGENT_COMPUTER_ENABLED`, `INSTABOX_API_KEY` | The agent computer |
| Maintenance secret | `CRON_SECRET` | Scheduled cleanup and recovery routes |

## Project layout

```
app/(main)/chat/      Chat workspace: transcript, composer, sidebar
app/(auth)/           Sign in, sign up, password reset
app/api/              Chat, chats, connectors, files, library, health
components/chat/      Message rendering, composer, sidebar, connectors
lib/                  Chat persistence, streaming, research, tools, connectors,
                      credentials, sandbox, security, observability
trigger/              Trigger.dev workers (Deep Research)
drizzle/              SQL migrations and snapshots
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Serve the build |
| `npm run lint` | ESLint |
| `npm test` | Test suite |
| `npx tsc --noEmit -p tsconfig.json` | Type check |
| `npx drizzle-kit generate` | New migration after a schema change |

## Contributing

- Read `AGENTS.md` first; it records the conventions and framework constraints this project follows.
- Keep `npm test`, `npm run lint`, and the type check green, and add a test next to the logic you change. Tests are plain `node --test` files beside the code.
- Never commit secrets. Provider keys belong in the credential store or the deployment environment.
- For deployment, `next.config.ts` disables compression on purpose — a proxy that buffers `/api/chat` will break streaming. The chat route runs with `maxDuration = 3600`; match it before shipping long tasks.

## License

MIT — see [LICENSE](LICENSE).
