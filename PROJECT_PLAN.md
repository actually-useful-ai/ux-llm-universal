# Project Plan

## Current objective

Keep Universal Chat as the full, canonical `/io/chat/` application while the
smaller Geepers product remains independent at `geepers.ai` and `/geepers/`.

## Recovered architecture

- Canonical source: `actually-useful-ai/ux-llm-universal`
- Selected commit: `58982ad6331d0cc81aea72f6ecce2a9e01c626df`
- Public route: `https://dr.eamer.dev/io/chat/`
- Runtime: Express/tRPC behind a reverse proxy
- Example release root: `/srv/universal-chat`
- Example mutable uploads path: `/var/lib/universal-chat/uploads`

The selected source was verified against the July 8 production capture: all 75
rescued assets and the original server index matched the rebuilt output.

## Completed recovery

- Recovered the canonical GitHub repository.
- Preserved the older checkout's complete Git object database and
  historical environment in separate encrypted off-host archives.
- Passed type checks, the full test suite, and production build.
- Deployed the selected commit as a write-protected release.
- Restored every documented route and all 471 build files.
- Restored provider discovery, tools, tRPC, Ollama health, and xAI streaming.

## Next work

1. Locate and restore any surviving MySQL artifact/gallery database. The current
   deployment works without `DATABASE_URL` but begins with empty persistence.
2. Add contract tests for each configured provider and expensive media route.
3. Add an explicit deployment rollback command and exercise it after a second
   release exists.
4. Review the older checkout's dangling Git objects before retiring it.
5. Reconcile stale repository URLs and deployment prose in remaining historical
   documents.
