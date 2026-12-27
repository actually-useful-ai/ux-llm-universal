# Changelog

## Unreleased

### Added

- Root project context and deployment documentation.
- Versioned systemd unit and immutable drummer deployment helper.

### Recovered

- Reidentified this repository as the exact source for the full `/io/chat/`
  production build.
- Restored the port-3460 backend and all complex UX routes.
- Restored all 471 production files, including every lazy JS/CSS/font chunk.
- Restored provider discovery, tools, tRPC, Ollama health, and multi-provider
  SSE streaming.
- Preserved the older minibox checkout, unreachable Git objects, and historical
  environment in encrypted off-host archives.

### Security

- Updated Express and its request parser, plus the Socket.IO client, to releases
  with published security fixes.
- Hosted requests now discard client-provided Ollama upstream URLs and keys at
  the edge, forcing the operator-configured cloud backend.
