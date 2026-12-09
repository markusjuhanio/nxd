import type { DotQuery } from '../dnsdist/dot.ts';
import type { ListFetch } from '../lists/fetch.ts';
import type { ListCategory } from '../store/tables/lists.ts';
import type { DynamicDnsFetch } from '../system/dyndns.ts';
import type { UpdateCheckFetch } from '../system/updates.ts';
import type { Runner } from './exec.ts';

export interface ServerDependencies {
  dohProbe?: (sni: string) => Promise<number>;
  dotQuery?: DotQuery;
  dynamicDnsFetch?: DynamicDnsFetch;
  listFetch?: ListFetch;
  listMaxBytes?: number;
  listSources?: ReadonlyMap<string, ListCategory>;
  nowMilliseconds?: number;
  runner?: Runner;
  sleep?: (ms: number) => Promise<void>;
  updateFetch?: UpdateCheckFetch;
}

export interface ServerContext {
  adminAuditDir: string;
  backupMountDir: string;
  backupRecipient: string;
  backupRoot: string;
  binDir: string;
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
  dnsdistBundleVersion: string;
  dnsdistConf: string;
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
  dnsdistBundleVersion: '/run/dnsdist/bundle.version',
  dnsdistConf: '/etc/dnsdist/dnsdist.conf',
  dnsdistDoh: '/run/dnsdist/doh',
  dnsdistTlsDir: '/etc/dnsdist/tls',
  dnsdistUpstream: '/run/dnsdist/upstream',
  // Fixed list: the root file check must not be steered by environment
  // variables.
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
  statsDir: '/var/lib/nxd-stats',
  threatsDir: '/var/lib/nxd-threats',
  wireguardDir: '/etc/wireguard',
  wireguardTransferDir: '/home/markus/configs',
};
