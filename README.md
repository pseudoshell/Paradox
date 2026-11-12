<p align="center">
  <img src="public/chaticons/logo_chat.png" width="96" height="96" alt="Paradox logo">
</p>

<h1 align="center">Paradox</h1>

<p align="center">
  A multi-model AI workspace — streaming chat, web-grounded answers, deep research, artifacts, files, and connected apps.
</p>

<p align="center">
  <a href="#getting-started">Getting started</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#operations">Operations</a> ·
  <a href="#deployment">Deployment</a>
</p>

---

## What Paradox is

Paradox is a Next.js application that puts several model providers, live web tools, a durable research worker, and a per-chat Linux computer behind one chat interface. Conversations are stored in Postgres and cached in the browser, so a chat opened on another device — or after a crash — picks up where it left off.

The defining constraint is **durability**. A turn is not just a stream of tokens: it can be stopped, interrupted by a provider failure, disconnected by a sleeping laptop, or orphaned by a dead server process, and in every case the answer that was already produced has to survive. The streaming layer is built around that requirement rather than bolted onto it.

## Features

**Chat and models**

- Streaming answers from several providers (Google, Mistral, Perplexity, NVIDIA, Inception, OpenRouter, ZenMux) with reasoning, tool activity, and citations streamed alongside the text.
- Model switching per chat, remembered across reloads and chat switches and reflected on other devices.
- Conversation branching from any assistant answer.
- Structured generative-UI components rendered inline with Markdown — tables, math, and syntax-highlighted code continue to render around them.
- Stop keeps the partial answer; failures keep it too.

**Search and research**

- Web search with Exa as the primary provider and Firecrawl as the fallback, streaming results and citations into the answer.
- Deep Research runs a planned, multi-step investigation on a durable worker: search, page reads, and site maps, streamed into an expandable timeline, then synthesized into a cited report.
- Source inspectors on desktop and a bottom sheet on mobile, grouped per answer.

**Workspace**

- Artifacts: documents created during a conversation, versioned, rendered beside the chat.
- Library and files: uploads and generated files live in Supabase Storage and are indexed in Postgres, with downloads, filters, and navigation back to the originating chat.
- Exports to Markdown, PDF, and DOCX.
- Agent computer: an optional Linux machine per chat that can run commands, read and write files, and share screenshots into the conversation.

**Connected apps**

- Preset connectors plus custom MCP endpoints.
- OAuth with PKCE, bearer tokens, and public endpoints; automatic auth detection and per-tool discovery.
- Tools are cached, namespaced to avoid collisions, and enabled per conversation.

**Accounts and isolation**

- Supabase Auth (email and password) with per-workspace membership checks on server routes.
- Row-level security on workspace data, workspace-scoped credentials, and per-request rate limits.
- Cross-account cache isolation in the browser so a second login never sees the first account's history.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js App Router UI"]
    Cache[("IndexedDB + chat cache")]
    Transport["Resumable stream transport"]
  end

  subgraph Vercel
    Chat["/api/chat"]
    Stream["/api/chat/:id/stream"]
    Stop["/api/chat/:id/stop"]
    Chats["/api/chats"]
    Connectors["/api/connectors"]
    Reap["/api/internal/streams/reap"]
  end

  subgraph Managed
    SB[("Supabase: Postgres, Auth, Storage")]
    Redis[("Redis: stream buffers, pub/sub")]
    TD["Trigger.dev: research workers"]
    IB["Instabox: agent computer"]
    LLM["Model providers"]
    Search["Exa / Firecrawl"]
  end

  UI --> Chat
  UI --> Chats
  UI --> Connectors
  Transport --> Stream
  Transport -.->|reconnect with cursor| Stream
  Cache --> UI

  Chat --> LLM
  Chat --> Search
  Chat --> SB
  Chat --> Redis
  Chats --> SB
  Connectors --> SB
  Stop --> Redis
  Stream --> Redis
  Reap --> Redis
  Reap --> SB
  Chat --> TD
  TD --> Search
  Chat --> IB
```

| Subsystem | Where | Responsibility |
| --- | --- | --- |
| Chat turn | `app/api/chat/route.ts` | Auth, rate limits, provider selection, tool loop, streaming response |
| Stream transport | `lib/streaming/` | Redis-backed buffers, pub/sub fan-out, resume by cursor, liveness, stale-turn recovery |
| Persistence | `lib/cloud/`, `lib/chats/` | Drizzle schema, repositories, workspace-scoped queries, RPC-backed mutations |
| Research | `lib/research/`, `trigger/research.ts` | Durable planning, execution, checkpoints, event streaming |
| Tools | `lib/tools/`, `lib/agent-loop/` | Web search, page reads, screenshots, turn budgets, step pruning |
| Connectors | `lib/connectors/` | MCP discovery, OAuth, tool execution, egress policy |
| Credentials | `lib/credentials/` | Envelope-encrypted provider keys with key-version rotation |
| Agent computer | `lib/sandbox/` | Provisioning, command execution, file sharing from the sandbox |
| Security | `lib/security/` | Rate limits, same-origin enforcement, bearer maintenance auth, audit log |

### Durable streaming, in one paragraph

A turn publishes frames to a per-chat Redis buffer and to a pub/sub channel. The browser consumes the response with sequence numbers, so a reconnect asks for everything after the last frame it saw. A heartbeat keeps a live-but-quiet stream distinguishable from a dead one: the client reattaches when frames stop arriving, and a maintenance sweep finds turns whose process died, rebuilds what they produced from the buffer, and persists it. Stop and provider failures persist the partial answer through the same path, which is why an interrupted turn is still in the conversation when you come back to it.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript 5.4 |
| Styling | Tailwind CSS 3.4, Radix primitives, Framer Motion |
| Data | Supabase Postgres + Drizzle ORM (`lib/cloud/schema.ts`), Supabase Auth, Supabase Storage |
| Local cache | Dexie (IndexedDB) with a bounded in-memory LRU |
| Streaming | Native `ReadableStream` + optional Redis (buffers, pub/sub, liveness) |
| Background work | Trigger.dev 4 |
| Agent computer | Instabox |
| AI SDK | Vercel AI SDK 6 with per-provider adapters |
| Rendering | react-markdown + remark-gfm/remark-math, KaTeX, Prism |

## Getting started

### Requirements

- **Node.js 24.22.1 or newer** (`engines` in `package.json`)
- npm
- A Supabase project (Postgres, Auth, and Storage)
- Optional: Redis for crash- and refresh-surviving streams
- Optional: Trigger.dev for Deep Research
- Optional: Instabox for the agent computer

### 1. Install

```bash
git clone https://github.com/iamakchavan/Paradox.git
cd Paradox
npm install
```

### 2. Configure the environment

Copy `.env.example` to `.env.local` and fill in what you need. The app boots without the optional services and degrades deliberately: no Redis means streams are consumed directly (no resume), no Trigger.dev means Deep Research cannot start, no Instabox means the agent computer tools stay off.

**Required**

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (HTTPS outside local development) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe anon/publishable key |
| `SUPABASE_SECRET_KEY` | Server-only key; never exposed to the browser |

**Required for stored credentials**

Accounts can bring their own provider keys, and connectors store OAuth and API secrets server-side. Both are envelope-encrypted, so these two must be set before anything is saved:

| Variable | Purpose |
| --- | --- |
| `PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION` | Version label of the key currently wrapping stored credentials |
| `PARADOX_CREDENTIAL_WRAPPING_KEYS` | JSON map of version → 32-byte base64url key |

**Strongly recommended**

| Variable | Purpose |
| --- | --- |
| `REDIS_URL` | Resumable streams: refresh, reconnect, and crash recovery |
| `CRON_SECRET` | Bearer secret for maintenance routes (32–128 base64url characters) |
| `PARADOX_PUBLIC_ORIGIN` | Canonical origin used to derive connector OAuth callbacks |
| `PARADOX_OAUTH_SIGNING_SECRET` | Signs connector OAuth state tokens |

**Feature-specific**

| Variable | Enables |
| --- | --- |
| `TRIGGER_SECRET_KEY` | Deep Research dispatch |
| `AGENT_COMPUTER_ENABLED`, `INSTABOX_API_KEY` | Agent computer (`INSTABOX_MACHINE_ID`, `INSTABOX_TEMPLATE`, and limits are optional) |
| `PARADOX_PLATFORM_*_API_KEY` | Server-side model and search keys, so users do not need their own |
| `PARADOX_OAUTH_PRE_REGISTERED_CLIENTS` | Pre-registered OAuth clients for connectors that require them |

Optional tuning lives in the same file: `NEXT_PUBLIC_DEFAULT_MODEL`, `NEXT_PUBLIC_DEFAULT_THEME`, `PARADOX_STREAM_TTL_SECONDS`, and `CHAT_STREAM_VERBOSE` for local token logging.

### 3. Set up the database

The schema lives in `lib/cloud/schema.ts` and the SQL migrations live in `drizzle/`. Apply them **in filename order** to your Supabase Postgres database:

```bash
for f in drizzle/*.sql; do psql "$DATABASE_URL" -f "$f"; done
```

The migrations create the tables, the RPC functions the app calls, the row-level security policies, the rate-limit counters, and the private `private-files` storage bucket. If you prefer the Supabase dashboard, paste the files in the same order into the SQL editor.

After schema changes, regenerate the next migration:

```bash
npx drizzle-kit generate
```

`drizzle/drizzle-snapshot-parity.test.mjs` fails if the snapshot chain drifts from `lib/cloud/schema.ts`, so treat a red parity test as a schema bug, not a test bug.

### 4. Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), sign up, and start a chat. Model and search provider keys can come from the server (`PARADOX_PLATFORM_*`) or from each account under **Settings → Cloud BYOK**, which stores Google, Mistral, Perplexity, ZenMux, Inception, NVIDIA and OpenRouter keys alongside Tavily, Exa, and Firecrawl. Accounts choose per provider whether to use their own key or the platform's.

## Project layout

```
app/
  (auth)/                 Sign in, sign up, password reset
  (main)/chat/            Chat workspace: transcript, composer, sidebar, hooks
  (main)/apps/            Connected apps and MCP endpoints
  (main)/library/         Files, artifacts, and exports
  api/chat/               Turn execution, stop, resume stream, titles, research
  api/chats/              Chat CRUD, messages, branches, turns, artifacts
  api/connectors/         Connector catalog, inspection, OAuth, tool execution
  api/files/, api/library/, api/artifacts/   Storage and artifact access
  api/internal/           Maintenance sweeps (bearer-authorized)
  api/health/cloud/       Liveness and readiness
components/chat/          Message rendering, composer, sidebar, connectors
lib/
  cloud/                  Drizzle schema and shared cloud types
  chats/                  Repositories, services, validation, client cache
  streaming/              Resumable streams, liveness, reaper
  research/               Deep Research planning, execution, events
  tools/                  Web search, page reads, screenshots
  agent-loop/             Tool-loop budgets and step management
  connectors/             MCP discovery, OAuth, egress policy
  credentials/            Envelope encryption and provider resolution
  sandbox/                Agent computer provisioning and I/O
  security/               Rate limits, same-origin, audit logging
  observability/          Structured logs, request ids, health, metrics
trigger/                  Trigger.dev worker definitions
drizzle/                  SQL migrations, snapshots, verification scripts
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint (0 errors expected; warnings are tracked repo-wide) |
| `npm test` | Full test suite (`node --test`, 147 files) |
| `npx tsc --noEmit -p tsconfig.json` | Type check |
| `npx drizzle-kit generate` | Generate a migration after a schema change |

## Testing

Tests are plain `node --test` files that sit next to the code they cover. They run against the TypeScript sources directly, with fakes where the real dependency is a database, Redis, or a network call — the streaming tests, for example, exercise resume and recovery against an in-memory Redis stand-in rather than grepping the source.

Areas with real behavioural coverage: resumable streams and stale-turn recovery, chat persistence and deduplication, model selection precedence, research execution and checkpoints, connector OAuth and tool discovery, credential encryption, rate limiting, and exports.

```bash
npm test                       # everything
node --test lib/streaming/*.test.mjs   # one area
```

## Operations

**Health.** `GET /api/health/cloud` returns a shallow liveness summary to anonymous callers and a full composite readiness report when called with the maintenance bearer secret. Use the shallow form for uptime monitors and the authorized form for dashboards.

**Stale-turn recovery.** `POST /api/internal/streams/reap` (also accepts `GET`) sweeps active stream indexes for turns whose process is gone, rebuilds their output from the buffered frames, and persists the answer. The chat route also runs the sweep opportunistically on a throttle, so recovery happens without external scheduling — but a five-minute cron hitting this route with `CRON_SECRET` makes recovery deterministic rather than incidental.

```bash
curl -X POST https://your-app.example/api/internal/streams/reap \
  -H "Authorization: Bearer $CRON_SECRET"
```

**File cleanup.** `vercel.json` schedules `/api/internal/files/cleanup` daily at 03:00 UTC to remove orphaned storage objects and expired upload grants.

**Rate limits.** Every user-facing mutating route runs through `enforceRequestSecurity`, which checks same-origin, resolves the actor, and enforces a Postgres-backed per-actor bucket; maintenance routes use the maintenance bearer instead. Denials are written to `security_audit_logs`.

**Credential rotation.** Stored provider keys are envelope-encrypted with the version named by `PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION`. Rotate by adding a new key to `PARADOX_CREDENTIAL_WRAPPING_KEYS`, switching the active version, and re-wrapping existing credentials at your own pace — old versions stay readable until you remove them.

**Observability.** Requests carry an `x-request-id` and produce structured logs, and `lib/observability/` ships a bounded latency histogram plus the composite health report. The histogram is a building block for wiring SLIs into your own dashboard, not a pre-built exporter.

## Deployment

Paradox is built for Vercel with Supabase, but nothing in the app requires Vercel specifically.

- **Streaming must not be compressed.** `next.config.ts` sets `compress: false` on purpose: framework-level gzip buffers chunks and destroys incremental delivery for `/api/chat`. If you put a proxy in front of the app, make sure it does not buffer or recompress those routes.
- **Long turns.** The chat route declares `maxDuration = 3600`. Match that on your platform, or long tool-heavy turns will be cut off (and recovered by the reaper rather than lost).
- **Environment validation.** On Vercel, `next.config.ts` fails the build when the Supabase identity boundary is missing or an elevated key leaks into a public variable. Local development only requires the variables at runtime.
- **Migrations** are applied out-of-band. Run them before deploying code that depends on them.
- **Trigger.dev** deploys its worker from `trigger/` with its own CLI and project id in `trigger.config.ts`; set `TRIGGER_SECRET_KEY` in the app environment as well.
- **Storage** needs the `private-files` bucket from the migrations, plus the standard Supabase storage limits for object size.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Redirected to `/login` on every route | Supabase URL/key missing or wrong, or the auth cookie cannot be set for the origin |
| Answers arrive all at once instead of streaming | A proxy is buffering or compressing `/api/chat` |
| A refresh mid-answer loses the partial text | `REDIS_URL` is unset — streams fall back to direct delivery with no resume |
| Deep Research never starts | `TRIGGER_SECRET_KEY` is unset, or the worker in `trigger/` was not deployed |
| Connector OAuth callback rejects | `PARADOX_PUBLIC_ORIGIN` does not match the origin the callback returns to |
| Agent computer tools are missing | `AGENT_COMPUTER_ENABLED` / `INSTABOX_API_KEY` are unset |
| `npm run build` fails on route types | Delete `.next/dev` and rebuild; a stale dev manifest can survive a scratch route |

## Contributing

- Read `AGENTS.md` before changing code; it records project conventions and framework constraints.
- Keep the test suite green and add behavioural coverage next to the logic you change.
- Never commit secrets. Provider keys belong in the credential store or the deployment environment.

## License

MIT — see [LICENSE](LICENSE). Copyright © 2025 AK CHAVAN.
