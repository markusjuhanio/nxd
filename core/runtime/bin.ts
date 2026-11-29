// core/runtime/bin.ts — absolute paths of external programs (ts-core Q11: no
// PATH lookups, argv arrays only). /usr/bin/{journalctl,
// tail,sudo} verified on mini 2026-11-14 via `command -v`; caddy is the
// install target; find/xargs/sha256sum/awk are the
// pipeline tools (findutils/coreutils, merged /usr);
// dig is the safesearch-update lookup (path owner-verified);
// getent/ip/logger/ping are the failure probes
// (owner `command -v` 2026-11-15, all /usr/bin/*);
// chown/install/systemctl are the file ops and
// restart (owner `command -v` 2026-11-15, all /usr/bin/*);
// openssl is the sign + cert-date probe
// (owner `command -v` 2026-11-15, /usr/bin/openssl);
// cp/xcaddy are the update-caddy backup copy and build tool
// (owner `command -v` 2026-11-15: /usr/bin/cp, /home/markus/go/bin/xcaddy);
// dnsdist is the --check-config binary (owner
// `command -v` 2026-11-15: /usr/bin/dnsdist);
// clear/df/du/ps/sensors/ss/top/wg are the S8 monitoring tools and
// smartctl the SSD probe (owner `command -v` on mini 2026-11-16:
// /usr/sbin/smartctl, the rest /usr/bin/*);
// age/apt-mark/crontab/dpkg/mount/mountpoint/nmcli/rsync/tar/ufw/
// umount/uname/unbound are the S9 backup tools (owner `command -v` on
// mini 2026-11-16: /usr/sbin/{ufw,unbound}, the rest /usr/bin/*);
// apt-get/git/sshd/stat/unbound-checkconf/visudo are the S11
// deploy.ts tools (deploy fetch/checkout, node --check,
// visudo/stat, linter + action binaries — Debian standard locations,
// same merged-/usr class as the rest); npm is the npm-ci
// post-action (owner `command -v` on mini 2026-11-28: /usr/bin/npm,
// the NodeSource symlink).

export const bin = {
  age: '/usr/bin/age',
  aptGet: '/usr/bin/apt-get',
  aptMark: '/usr/bin/apt-mark',
  awk: '/usr/bin/awk',
  caddy: '/usr/bin/caddy',
  chown: '/usr/bin/chown',
  clear: '/usr/bin/clear',
  cp: '/usr/bin/cp',
  crontab: '/usr/bin/crontab',
  df: '/usr/bin/df',
  dig: '/usr/bin/dig',
  dnsdist: '/usr/bin/dnsdist',
  dpkg: '/usr/bin/dpkg',
  du: '/usr/bin/du',
  find: '/usr/bin/find',
  getent: '/usr/bin/getent',
  git: '/usr/bin/git',
  install: '/usr/bin/install',
  ip: '/usr/bin/ip',
  journalctl: '/usr/bin/journalctl',
  logger: '/usr/bin/logger',
  mount: '/usr/bin/mount',
  mountpoint: '/usr/bin/mountpoint',
  nmcli: '/usr/bin/nmcli',
  npm: '/usr/bin/npm',
  openssl: '/usr/bin/openssl',
  ping: '/usr/bin/ping',
  ps: '/usr/bin/ps',
  rsync: '/usr/bin/rsync',
  sensors: '/usr/bin/sensors',
  sha256sum: '/usr/bin/sha256sum',
  smartctl: '/usr/sbin/smartctl',
  ss: '/usr/bin/ss',
  sshd: '/usr/sbin/sshd',
  stat: '/usr/bin/stat',
  sudo: '/usr/bin/sudo',
  systemctl: '/usr/bin/systemctl',
  tail: '/usr/bin/tail',
  tar: '/usr/bin/tar',
  top: '/usr/bin/top',
  ufw: '/usr/sbin/ufw',
  umount: '/usr/bin/umount',
  uname: '/usr/bin/uname',
  unbound: '/usr/sbin/unbound',
  unboundCheckconf: '/usr/sbin/unbound-checkconf',
  visudo: '/usr/sbin/visudo',
  wg: '/usr/bin/wg',
  xargs: '/usr/bin/xargs',
  xcaddy: '/home/markus/go/bin/xcaddy',
} as const;
