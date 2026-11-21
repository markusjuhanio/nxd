// core/runtime/context.ts — every server path in one object. Commands take a
// ServerContext so tests run against a temp-dir copy; entry points never
// construct one, they get serverContext from runEntry (core/runtime/cli.ts).
import type { ListCategory } from '../store/db.ts';
import type { ListFetch } from '../system/lists-update.ts';
import type { DynFetch } from '../system/ovh-dyn.ts';
import type { UpdateFetch } from '../system/update-check.ts';
import type { Runner } from './exec.ts';

export interface ServerContext {
  adminAuditDir: string;
  backupMountDir: string;
  backupOutDir: string;
  backupRecipient: string;
  // backup-infra.sh:32,34 — the `[ -e "/$p" ]` filter and `tar -C /` share
  // one root; tests point it at a temp-dir fixture tree
  backupRoot: string;
  binDir: string;
  // roadmap 2b A4 — the versioned cdb bundle (v<n>/ dirs + `current`)
  bundleDir: string;
  caddyAcmeDir: string;
  caddyfile: string;
  caddyLogDir: string;
  caddyOvhEnv: string;
  checkReset: string;
  configEnv: string;
  dataDb: string;
  debugDir: string;
  debugLua: string;
  deployLog: string;
  deployStateDir: string;
  // stage C1 — the bundle version dnsdist's maintenance() reports it
  // loaded (check's Bundle row compares it with currentBundleVersion)
  dnsdistBundleVersion: string;
  dnsdistConf: string;
  dnsdistTlsDir: string;
  // test hooks for the lifecycle commands' injected deps (production
  // defaults: fetch / the node:https DoH probe / timers setTimeout)
  dohProbe?: (domain: string, dohPath: string) => Promise<number>;
  // test hook: updateDynHost's OVH fetcher (production default fetch —
  // same pattern as updateFetch)
  dynFetch?: DynFetch;
  fileCheckPaths: string[];
  gravityDb: string;
  limitsLua: string;
  // test hook: listsUpdate's fetcher (production default fetch —
  // same pattern as dynFetch/updateFetch)
  listFetch?: ListFetch;
  listsDir: string;
  // test hook: listsUpdate's source catalog (production default
  // LIST_SOURCES in core/lists/sources.ts)
  listSources?: ReadonlyMap<string, ListCategory>;
  listsSrcDir: string;
  nowMs?: number; // test hook: fixes "now" for date-dependent commands
  nxdPublicDir: string;
  nxdUpdatesDir: string;
  ovhDynhostEnv: string;
  ovhDynLog: string;
  piholeVersions: string;
  profileRoot: string;
  profileStateDir: string;
  publicBuiltDir: string;
  publicFontsDir: string;
  publicIndex: string;
  publicPageTemplate: string;
  ratelimitStats: string;
  rebootRequired: string;
  repoDir: string;
  runner?: Runner; // test hook: fake child_process for exec.run/pipe/stream
  safesearchLua: string;
  sbinDir: string;
  sleep?: (ms: number) => Promise<void>;
  statsDir: string;
  threatsDir: string;
  // test hook: checkUpdates' GitHub/versions fetcher (production default
  // fetch — same pattern as dynFetch/dohProbe)
  updateFetch?: UpdateFetch;
  usersLua: string;
}

export const serverContext: ServerContext = {
  adminAuditDir: '/var/lib/admin-audit',
  backupMountDir: '/mnt/backup',
  backupOutDir: '/home/markus',
  backupRecipient: '/opt/nxd/dns/backup-recipient.txt',
  backupRoot: '/',
  binDir: '/usr/local/bin',
  bundleDir: '/var/lib/nxd/bundle',
  caddyAcmeDir:
    '/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory',
  caddyfile: '/etc/caddy/Caddyfile',
  caddyLogDir: '/var/log/caddy',
  caddyOvhEnv: '/etc/caddy/ovh.env',
  checkReset: '/etc/check-reset',
  configEnv: '/opt/nxd/dns/config.env',
  dataDb: '/var/lib/nxd/data.sqlite',
  debugDir: '/run/nxd-debug',
  debugLua: '/opt/nxd/dns/data/debug.lua',
  deployLog: '/var/log/nxd-deploy.log',
  deployStateDir: '/var/lib/nxd-deploy',
  dnsdistBundleVersion: '/run/dnsdist/bundle.version',
  dnsdistConf: '/etc/dnsdist/dnsdist.conf',
  dnsdistTlsDir: '/etc/dnsdist/tls',
  // file-check.sh:4 FC_PATHS default — env overrides are not ported (the
  // root tool must not be steered by env); tests set ctx.fileCheckPaths.
  fileCheckPaths: [
    '/etc/ssh',
    '/etc/caddy',
    '/opt/nxd/commands',
    '/opt/nxd/core',
    '/opt/nxd/dns',
    '/opt/nxd/package.json',
    '/usr/local/sbin',
    '/usr/local/bin',
    '/etc/systemd/system',
    '/etc/sudoers',
    '/etc/sudoers.d',
    '/etc/ufw',
    '/etc/dnsdist',
    '/etc/unbound',
    '/etc/wireguard',
    '/var/spool/cron/crontabs',
    '/etc/logrotate.d/pihole',
    '/etc/logrotate.d/admin-audit',
    '/etc/rsyslog.d/00-nxd.conf',
    '/etc/ovh-dynhost.env',
  ],
  gravityDb: '/etc/pihole/gravity.db',
  limitsLua: '/opt/nxd/dns/data/limits.lua',
  listsDir: '/var/lib/nxd/lists',
  listsSrcDir: '/opt/nxd/dns/lists',
  nxdPublicDir: '/run/nxd-public',
  nxdUpdatesDir: '/var/lib/nxd-updates',
  ovhDynhostEnv: '/etc/ovh-dynhost.env',
  ovhDynLog: '/var/log/ovh-dyn.log',
  piholeVersions: '/etc/pihole/versions',
  profileRoot: '/srv/profile',
  profileStateDir: '/opt/nxd/dns/data/profiles',
  publicBuiltDir: '/srv/public-built',
  publicFontsDir: '/opt/nxd/dns/public/fonts',
  publicIndex: '/srv/public-root/index.html',
  publicPageTemplate: '/opt/nxd/dns/public/public-page.template.html',
  ratelimitStats: '/run/dnsdist/ratelimit.stats',
  rebootRequired: '/var/run/reboot-required',
  repoDir: '/opt/nxd/repo',
  safesearchLua: '/opt/nxd/dns/data/safesearch.lua',
  sbinDir: '/usr/local/sbin',
  statsDir: '/var/lib/nxd-stats',
  threatsDir: '/var/lib/nxd-threats',
  usersLua: '/opt/nxd/dns/data/users.lua',
};
