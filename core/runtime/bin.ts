// core/runtime/bin.ts — absolute paths of external programs (ts-core plan Q11: no
// PATH lookups, argv arrays only). /usr/bin/{pihole-FTL,journalctl,grep,
// tail,sudo} verified on mini 2026-11-14 via `command -v`; caddy is the
// update-caddy.sh:30 install target; find/xargs/sha256sum/awk are the
// file-check.sh:10-12,27 pipeline tools (findutils/coreutils, merged /usr);
// dig is the safesearch-update.sh:13 lookup (path owner-verified);
// getent/ip/logger/ping are the ovh-dyn.sh:16-17 failure probes
// (owner `command -v` 2026-11-15, all /usr/bin/*);
// chown/install/systemctl are the sync-dnsdist-cert.sh:8-12 file ops and
// restart (owner `command -v` 2026-11-15, all /usr/bin/*);
// openssl is the update-profile.sh:72,83 sign + cert-date probe
// (owner `command -v` 2026-11-15, /usr/bin/openssl);
// pihole is the reloadlists/gravity CLI at /usr/local/bin/pihole — the
// path dns/cron/nxd:8 already runs daily on mini (/usr/local/bin/pihole -g);
// cp/xcaddy are the update-caddy.sh:28 backup copy and :10 build tool
// (owner `command -v` 2026-11-15: /usr/bin/cp, /home/markus/go/bin/xcaddy);
// dnsdist is the rate-limit.sh:52 --check-config binary (owner
// `command -v` 2026-11-15: /usr/bin/dnsdist).

export const bin = {
  awk: '/usr/bin/awk',
  caddy: '/usr/bin/caddy',
  chown: '/usr/bin/chown',
  cp: '/usr/bin/cp',
  dig: '/usr/bin/dig',
  dnsdist: '/usr/bin/dnsdist',
  find: '/usr/bin/find',
  getent: '/usr/bin/getent',
  grep: '/usr/bin/grep',
  install: '/usr/bin/install',
  ip: '/usr/bin/ip',
  journalctl: '/usr/bin/journalctl',
  logger: '/usr/bin/logger',
  openssl: '/usr/bin/openssl',
  pihole: '/usr/local/bin/pihole',
  piholeFtl: '/usr/bin/pihole-FTL',
  ping: '/usr/bin/ping',
  sha256sum: '/usr/bin/sha256sum',
  sudo: '/usr/bin/sudo',
  systemctl: '/usr/bin/systemctl',
  tail: '/usr/bin/tail',
  xargs: '/usr/bin/xargs',
  xcaddy: '/home/markus/go/bin/xcaddy',
} as const;
