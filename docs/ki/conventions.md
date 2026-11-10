---
id: KI-CONVENTIONS
domain: global
category: conventions
---

# Global conventions

- Input: validate all external input (CLI args, API params, files) against a strict allowlist pattern before use; ✗pass unvalidated input to shell, sed/grep, SQL or file paths.
- Secrets & data: never in git (data/, *.env, keys, tokens, pihole.toml, generated pages, WireGuard configs); provide `*.example` instead.
- Privacy: never output or log DoH paths, DoT names, download paths, tokens or personal data.
- Deploy: repo is the single source of truth; owner deploys and verifies on the server.
- Docs: when behavior changes, update the domain KI module, then sync the owner docs (`docs/manual/`: `01-manual.md` and its companion files) with the `update-docs` skill.
