# Universal Chat

Universal Chat brings streaming chat, image and video generation, text-to-speech, research, and artifact sharing into one app for Ollama and cloud providers.

## What is this

This repo is the canonical language-model interface mounted at `https://dr.eamer.dev/io/chat/*`. It is the consolidation target for the older `/io/images`, `/io/vision`, `/io/voice`, `/io/media`, and `/io/studio` surfaces.

It provides one shared React + Express app for:
- conversational chat
- media creation
- live voice
- artifact gallery, collections, favorites, and presets
- public share/showcase pages

The whole thing is a React + Express monorepo with tRPC for type-safe communication, real-time SSE streaming, and a tool-calling system that hooks into external data sources.

## Features

**Chat**
- Streaming responses with thinking/reasoning display
- Conversation history with local persistence
- System prompt customization per conversation
- Tool calling -- models can fetch live data from 17+ external sources
- Vision -- attach images and let the model describe or analyze them
- Keyboard shortcuts throughout

**Create**
- Image generation (DALL-E, Grok Imagine, FLUX, Stable Diffusion)
- Video generation with batch support and polling
- Text-to-speech with multi-voice and batch options
- Image editing panel
- Provider comparison -- run the same prompt across multiple image providers side by side
- Preset management route for reusable generation settings

**Research**
- Tool catalog route for research and tool-calling workflows

**Evaluate**
- Content safety classification with streaming reasoning
- Dual-panel view: live reasoning stream + structured verdict

**UX**
- Three themes: Lumen (light), Slate (dark), Nebula (neon/cyberpunk)
- Responsive -- works on desktop and mobile
- Collapsible sidebar, settings panel, command palette
- Prompt library for saving and reusing prompts
- Artifact gallery with collections
- Favorites route
- Public showcase route
- Public share pages for persisted artifacts

## Canonical routes

Current route surface inside `/io/chat`:

- `/` -- converse
- `/create` -- image, video, TTS, edit, compare
- `/voice` -- realtime voice session bootstrap UI
- `/research` -- canonical tool catalog (alias of `/research/tools`)
- `/research/tools` -- canonical tool catalog
- `/evaluate` -- safety evaluation
- `/gallery` -- artifact browser
- `/gallery/collections` -- collections manager
- `/favorites` -- starred artifacts
- `/templates` -- curated prompt templates
- `/presets` -- reusable media settings
- `/models` -- model browser
- `/analytics` -- usage dashboard
- `/tokenizer` -- token inspection
- `/batches` -- batch operations
- `/showcase` -- public showcase
- `/share/:token` -- public artifact page

The app is built with a production base path of `/io/chat/`, so all routes above are intended to live under that prefix.

## Providers

| Provider | Chat | Vision | Image Gen | Video Gen | TTS | STT | Embeddings |
|----------|------|--------|-----------|-----------|-----|-----|------------|
| Ollama | x | x | | | | | |
| Anthropic (Claude) | x | x | | | | | |
| OpenAI (GPT) | x | x | x | x | x | x | x |
| xAI (Grok) | x | x | x | x | x | | |
| Google Gemini | x | x | x | | x | | x |
| Mistral | x | x | | | | | x |
| Cohere | x | | | | | | x |
| Perplexity | x | | | | | | |
| HuggingFace | x | | x | | | | |
| Manus | x | | | | | | |

Manus uses an async task-based workflow instead of streaming chat -- submit a task, poll for status, get structured results with artifacts.

## Quick start

```bash
# Clone and install
git clone https://github.com/actually-useful-ai/ux-llm-universal.git
cd ux-llm-universal
pnpm install

# Set up environment
cp .env.example .env
# Add your provider API keys to .env (see Environment section below)

# Dev server (Vite HMR + tsx watch)
pnpm dev

# Production build
pnpm build
pnpm start
```

## Commands

```bash
pnpm dev          # Dev server with hot reload
pnpm build        # Production build (Vite + esbuild)
pnpm start        # Run production build
pnpm check        # TypeScript type checking
pnpm test         # Self-contained tests (Vitest; no external services)
pnpm test:integration # Opt-in live provider checks; credentials and network required
pnpm format       # Prettier
pnpm db:push      # Generate and run Drizzle migrations
```

## Current status

Canonicalization work already shipped in this repo:

- dedicated utility routes for voice, favorites, templates, presets, models, analytics, tokenizer, batches, research tools, showcase, and share pages
- public share/showcase backend over existing artifact records
- direct gallery and favorites share actions
- direct add-to-collection actions from gallery and favorites
- presets persistence in `ux-glm-chat`

## Running and storing media

The server defaults to port 3000 and tries the next available port if it is busy.
Development serves the app at `/`; production builds use `/io/chat/` and need a
reverse proxy that strips that prefix before forwarding requests to Express.

Generated images and videos default to `./generated` relative to the process's
working directory. Set `GENERATED_ROOT` to a writable directory outside the release
when deploying immutable builds. Set `GENERATED_PUBLIC_PREFIX` to its public URL
prefix (default `/generated`) and configure a reverse proxy to serve that directory
at the same prefix. Express does not serve this directory automatically. Uploaded
media uses the separate `uploads` directory served at `/uploads`.

The example systemd unit uses a generic `universal-chat` account, releases under
`/srv/universal-chat`, and `/etc/universal-chat/universal-chat.env` for configuration.
The deployment helper requires `UNIVERSAL_CHAT_REMOTE` (for example,
`deploy@example.com`). Its optional `UNIVERSAL_CHAT_RELEASE_ROOT`,
`UNIVERSAL_CHAT_UPLOADS_ROOT`, and `UNIVERSAL_CHAT_ENV_FILE` overrides must match
the paths in the unit and reverse proxy. `UNIVERSAL_CHAT_HEALTH_URL` defaults to
`http://127.0.0.1:3000/api/providers`; adjust it if `PORT` differs. Review and adapt
the example before use.
For local production runs, use `pnpm build` followed by `pnpm start`.

The smaller Geepers research companion is a separate product at `geepers.ai`
and `/geepers/`; it does not replace this application.

## Environment variables

Copy `.env.example` to `.env` and set only the providers you use. The example
includes database, optional OAuth, provider keys, gateway, and media-storage settings.
MySQL via `DATABASE_URL` is required for persisted artifacts, collections, presets,
and share links. Run `pnpm db:push` to generate and apply the Drizzle migrations
against your configured database.

Ollama requests accept only `https://ollama.com` and exact origins configured with
`OLLAMA_URL` or `OLLAMA_HOST`, including their scheme and port. For a local server,
set `OLLAMA_URL=http://localhost:11434`. The server key (`OLLAMA_API_KEY`, or
`OLLAMA_KEY_ID` plus `OLLAMA_KEY_SECRET`) is sent only to `OLLAMA_URL`, falling back
to `OLLAMA_HOST` when no URL is set, or to cloud when neither is set. Other approved
origins require their own client key if authentication is needed. Redirects are
rejected. Browser settings must select an approved upstream; the default is cloud.

Provider availability is driven by configured API keys. Live provider operations
require network access and may incur provider charges. `pnpm test` uses local mock
servers; `pnpm test:integration` explicitly enables live Ollama Cloud and gateway
checks with their required credentials. The Ollama checks require the two-part key
and expect the `glm-5` model to be available.

## Stack

| Layer | Tech |
|-------|------|
| Frontend | React 19, TypeScript, Vite 7, wouter (routing) |
| Styling | Tailwind CSS 4, shadcn/ui (Radix primitives), Framer Motion |
| API | tRPC 11 (type-safe RPC), Express |
| Database | MySQL via Drizzle ORM |
| Streaming | Server-Sent Events (SSE) |
| State | React Context + useReducer, localStorage persistence |
| Testing | Vitest |
| Package manager | pnpm |

## Architecture

```
client/          React SPA
  src/
    components/  Chat, media panels, settings, Manus task UI, shadcn/ui
    contexts/    ChatContext, Provider, Settings, Theme, Artifact, Job, Tool
    pages/       Converse, Create, Voice, ResearchTools, Evaluate, Gallery, utility routes
    lib/         API clients (ollama, dreamer, manus), types, tool service
server/          Express backend
  _core/         tRPC setup, auth context, Express bootstrap
  routers/       artifacts, collections, prompts, presets, analytics
  *-proxy.ts     Ollama, Dreamer, Manus, Safeguard, xAI utility, public artifact
shared/          Types and constants shared between client and server
drizzle/         MySQL schema and migrations
```

The server holds configured provider keys and proxies requests. The Ollama proxy also accepts a client-supplied key for an approved upstream. Provider discovery happens at startup: the server checks which env keys exist, fetches live model lists (with 5-minute cache and fallback lists), and exposes a `/api/providers` endpoint the client polls.

Additional app-specific proxy surfaces:

- `/api/voice/realtime/session` -- realtime voice bootstrap
- `/api/tokenize` -- tokenizer helper
- `/api/xai/batches/*` -- batch operations
- `/api/share/:token` -- public artifact load
- `/api/showcase` -- public showcase listing

## Tool system

Tools come from two sources:

1. **Built-in** -- simple utilities like current time and calculator, executed client-side
2. **Remote** -- fetched from a gateway API, organized by module (arXiv, Census, GitHub, NASA, News, Weather, Wikipedia, YouTube, etc.)

When a model requests a tool call during chat, the UI shows the tool execution state, the server runs it, and the result goes back to the model for a final response.

## Current limits and next steps

Presets already apply inside the image, video, and TTS panels. Persisted share-link
records coexist with legacy artifact links, showcase sharing is opt-in, and video
edit/extend workflows have been ported. See `todo.md` for the consolidation status.

Legacy `/io/images`, `/io/vision`, `/io/voice`, and `/io/studio` entrypoints still need
to be repointed or retired after deployment review. Research currently provides a
tool catalog; search and hive workflows are not implemented.

## License

[MIT](LICENSE).

## Related

- [Live app](https://dr.eamer.dev/io/chat/)
