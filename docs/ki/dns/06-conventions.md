---
id: KI-DNS-06
domain: dns
category: conventions
tags: [bash, scripts, validation, deploy, manifest]
related_files:
  - dns/scripts/lib/resolve-user.inc
  - dns/manifest
  - dns/links
  - dns/scripts/system/commands.sh
---

# dns conventions

Extends `docs/ki/conventions.md`.

- Scripts: bash, `set -e`, self-elevate with `[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"`.
- Output: lowercase messages, correct punctuation; proper names/acronyms as written (DoH, DoT, Pi-hole); prompts `(y/n)`.
- Validation: user names via `resolve_user`, profile/account names via `valid_name` (`dns/scripts/lib/resolve-user.inc`).
- Registration: new files → `dns/manifest` (`repo|server|owner:group|mode|after`), commands → `dns/links` + `dns/scripts/system/commands.sh`.
- Owner flow: `deploy` → `file-check accept` → `check`; server-side work (Pi-hole settings, tests) step by step.