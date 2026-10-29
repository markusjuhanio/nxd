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

- Scripts: bash, `set -e`, self-elevate with `[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"`.
- Output: lowercase messages, correct punctuation; proper names/acronyms as written (DoH, DoT, Pi-hole); prompts `(y/n)`.
- Input: validate user names with `resolve_user`, profile/account names with `valid_name` (`dns/scripts/lib/resolve-user.inc`); ✗unvalidated input to sed/grep.
- Deploy: new files → `dns/manifest` (`repo|server|owner:group|mode|after`), commands → `dns/links` + `dns/scripts/system/commands.sh`; owner runs `deploy`, `file-check accept`, `check`.
- Never in git: data/, *.env, keys, pihole.toml, generated pages, WireGuard configs.
- Server-side work (Pi-hole settings, tests) is done by the owner step by step.