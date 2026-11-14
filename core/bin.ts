// core/bin.ts — absolute paths of external programs (ts-core plan Q11: no
// PATH lookups, argv arrays only). Verified on mini 2026-11-14 via
// `command -v pihole-FTL journalctl grep tail sudo` → all /usr/bin/*.

export const bin = {
  grep: '/usr/bin/grep',
  journalctl: '/usr/bin/journalctl',
  piholeFtl: '/usr/bin/pihole-FTL',
  sudo: '/usr/bin/sudo',
  tail: '/usr/bin/tail',
} as const;
