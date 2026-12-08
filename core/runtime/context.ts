import type { DotQuery } from '../dnsdist/dot.ts';
import type { ListFetch } from '../lists/fetch.ts';
import type { DiscoverFetch } from '../scamwatch/discovery.ts';
import type { DevinFetch } from '../scamwatch/scanner.ts';
// Every server path in one object. Commands take a ServerContext so tests
// run against a temp-dir copy; entry points never construct one, they get
// serverContext from runEntry (core/runtime/cli.ts).
import type { ListCategory } from '../store/db.ts';
import type { DynamicDnsFetch } from '../system/dyndns.ts';
import type { UpdateCheckFetch } from '../system/updates.ts';
import type { Runner } from './exec.ts';

// Test-only overrides — production (serverContext) sets none; each use
// site falls back to its real default with `??`, so the fallback stays
// next to the code that owns it.
export interface ServerDependencies {
  // test hook: scanDomain's Devin API fetcher (production default fetch —
  // same pattern as dynamicDnsFetch/listFetch)
  devinFetch?: DevinFetch;
  // test hook: scan-discover's source fetcher (production default fetch —
  // same pattern as listFetch/devinFetch)
  discoverFetch?: DiscoverFetch;
  // test hooks for the lifecycle commands' injected dependencies (production
  // defaults: fetch / the node:http2 DoH probe / timers setTimeout)
  dohProbe?: (sni: string) => Promise<number>;
  // test hook: the in-process DoT probe (production default dotQuery in
  // core/dnsdist/dot.ts — the profile SNI stays out of child argv)
  dotQuery?: DotQuery;
  // test hook: updateDynHost's OVH fetcher (production default fetch —
  // same pattern as updateFetch)
  dynamicDnsFetch?: DynamicDnsFetch;
  // test hook: the updateLists fetcher (production default fetch —
  // same pattern as dynamicDnsFetch/updateFetch)
  listFetch?: ListFetch;
  // test hook: the updateLists per-list download cap (production default
  // MAX_LIST_BYTES in core/lists/fetch.ts)
  listMaxBytes?: number;
  // test hook: the updateLists source catalog (production default
  // LIST_SOURCES in core/lists/sources.ts)
  listSources?: ReadonlyMap<string, ListCategory>;
  nowMilliseconds?: number; // test hook: fixes "now" for date-dependent commands
  runner?: Runner; // test hook: fake child_process for exec.run/pipe/stream
  sleep?: (ms: number) => Promise<void>;
  // test hook: refreshUpdateStatus' GitHub/versions fetcher (production default
  // fetch — same pattern as dynamicDnsFetch/dohProbe)
  updateFetch?: UpdateCheckFetch;
}

export interface ServerContext {
  adminAuditDir: string;
  backupMountDir: string;
  backupRecipient: string;
  // the backup-path existence filter and the tar extraction share one
  // root; tests point it at a temp-dir fixture tree
  backupRoot: string;
  binDir: string;
  // the versioned cdb bundle (v<n>/ dirs + `current`)
  bundleDir: string;
  caddyAcmeDir: string;
  caddyfile: string;
  caddyLogDir: string;
  caddyOvhEnv: string;
  checkReset: string;
  configEnv: string;
  dataDb: string;
  debugDir: string;
  dependencies: ServerDependencies;
  deployLog: string;
  deployStateDir: string;
  devinApiEnv: string;
  // the bundle version dnsdist's maintenance() reports it loaded
  // (check's Bundle row compares it with readCurrentBundleVersion)
  dnsdistBundleVersion: string;
  dnsdistConf: string;
  // dnsdist's DoH usage dump (`last=` + per-minute req buckets),
  // maintenance()-written like bundle.version/upstream — check's USAGE row
  dnsdistDoh: string;
  dnsdistTlsDir: string;
  dnsdistUpstream: string;
  fileCheckPaths: string[];
  listsDir: string;
  listsSrcDir: string;
  nxdPublicDir: string;
  nxdUpdatesDir: string;
  ovhDynhostEnv: string;
  ovhDynLog: string;
  profileRoot: string;
  profileStateDir: string;
  publicBuiltDir: string;
  publicFontsDir: string;
  publicIndex: string;
  publicPageTemplate: string;
  ratelimitStats: string;
  rebootRequired: string;
  repoDir: string;
  sbinDir: string;
  scanDir: string;
  statsDir: string;
  threatsDir: string;
  wireguardDir: string;
  wireguardTransferDir: string;
}

export const serverContext: ServerContext = {
  adminAuditDir: '/var/lib/admin-audit',
  backupMountDir: '/mnt/backup',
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
  dependencies: {},
  deployLog: '/var/log/nxd-deploy.log',
  deployStateDir: '/var/lib/nxd-deploy',
  devinApiEnv: '/etc/devin-api.env',
  dnsdistBundleVersion: '/run/dnsdist/bundle.version',
  dnsdistConf: '/etc/dnsdist/dnsdist.conf',
  dnsdistDoh: '/run/dnsdist/doh',
  dnsdistTlsDir: '/etc/dnsdist/tls',
  dnsdistUpstream: '/run/dnsdist/upstream',
  // fixed list — no env override (the root tool must not be steered by
  // env); tests set context.fileCheckPaths.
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
    '/etc/logrotate.d/admin-audit',
    '/etc/rsyslog.d/00-nxd.conf',
    '/etc/ovh-dynhost.env',
  ],
  listsDir: '/var/lib/nxd/lists',
  listsSrcDir: '/opt/nxd/dns/lists',
  nxdPublicDir: '/run/nxd-public',
  nxdUpdatesDir: '/var/lib/nxd-updates',
  ovhDynhostEnv: '/etc/ovh-dynhost.env',
  ovhDynLog: '/var/log/ovh-dyn.log',
  profileRoot: '/srv/profile',
  profileStateDir: '/opt/nxd/dns/data/profiles',
  publicBuiltDir: '/srv/public-built',
  publicFontsDir: '/opt/nxd/dns/public/fonts',
  publicIndex: '/srv/public-root/index.html',
  publicPageTemplate: '/opt/nxd/dns/public/public-page.template.html',
  ratelimitStats: '/run/dnsdist/ratelimit.stats',
  rebootRequired: '/var/run/reboot-required',
  repoDir: '/opt/nxd/repo',
  sbinDir: '/usr/local/sbin',
  scanDir: '/var/lib/nxd-scan',
  statsDir: '/var/lib/nxd-stats',
  threatsDir: '/var/lib/nxd-threats',
  wireguardDir: '/etc/wireguard',
  wireguardTransferDir: '/home/markus/configs',
};
