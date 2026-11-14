// core/bin.ts — absolute paths of external programs (ts-core plan Q11: no
// PATH lookups, argv arrays only). /usr/bin/{pihole-FTL,journalctl,grep,
// tail,sudo} verified on mini 2026-11-14 via `command -v`; caddy is the
// update-caddy.sh:30 install target; find/xargs/sha256sum/awk are the
// file-check.sh:10-12,27 pipeline tools (findutils/coreutils, merged /usr);
// dig is the safesearch-update.sh:13 lookup (path owner-verified).

export const bin = {
  awk: '/usr/bin/awk',
  caddy: '/usr/bin/caddy',
  dig: '/usr/bin/dig',
  find: '/usr/bin/find',
  grep: '/usr/bin/grep',
  journalctl: '/usr/bin/journalctl',
  piholeFtl: '/usr/bin/pihole-FTL',
  sha256sum: '/usr/bin/sha256sum',
  sudo: '/usr/bin/sudo',
  tail: '/usr/bin/tail',
  xargs: '/usr/bin/xargs',
} as const;
