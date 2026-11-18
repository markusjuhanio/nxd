// tests/commands/delegation.test.ts — the users/ (S13a), system/
// (S13b) and checks/ (S13c) command files still shaped as thin wrappers:
// each `main` IS the core function, so a wrapper can never drift from the
// logic it delegates to. who-ecs.ts left the list at core/commands step 0,
// the six read commands at step 1, the eleven write commands at step 2
// (real mains calling typed core functions). file-check.ts and
// trim-stats.ts are not here — their mains are arg-mapping wrappers,
// not core aliases.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main as checkAllMain } from '../../commands/checks/check-all.ts';
import { main as checkDetailsMain } from '../../commands/checks/check-details.ts';
import { main as checkPortsMain } from '../../commands/checks/check-ports.ts';
import { main as debugLogMain } from '../../commands/checks/debug-log.ts';
import { main as debugUserMain } from '../../commands/checks/debug-user.ts';
import { main as resetLogsMain } from '../../commands/checks/reset-logs.ts';
import { main as whyMain } from '../../commands/checks/why.ts';
import { main as backupDiskMain } from '../../commands/system/backup-disk.ts';
import { main as backupInfraMain } from '../../commands/system/backup-infra.ts';
import { main as buildPublicPageMain } from '../../commands/system/build-public-page.ts';
import { main as commandsMain } from '../../commands/system/commands.ts';
import { main as liveMain } from '../../commands/system/live.ts';
import { main as ovhDynMain } from '../../commands/system/ovh-dyn.ts';
import { main as publicPageMain } from '../../commands/system/public-page.ts';
import { main as publicStatsMain } from '../../commands/system/public-stats.ts';
import { main as restoreTestMain } from '../../commands/system/restore-test.ts';
import { main as safesearchUpdateMain } from '../../commands/system/safesearch-update.ts';
import { main as syncDnsdistCertMain } from '../../commands/system/sync-dnsdist-cert.ts';
import { main as updateCaddyMain } from '../../commands/system/update-caddy.ts';
import { main as updateCheckMain } from '../../commands/system/update-check.ts';
import { main as addAccountMain } from '../../commands/users/add-account.ts';
import { main as allowDomainMain } from '../../commands/users/allow-domain.ts';
import { main as delAccountMain } from '../../commands/users/del-account.ts';
import { main as delDomainMain } from '../../commands/users/del-domain.ts';
import { main as denyDomainMain } from '../../commands/users/deny-domain.ts';
import { main as setQuotaMain } from '../../commands/users/set-quota.ts';
import { main as showDomainsMain } from '../../commands/users/show-domains.ts';
import { main as syncClientsMain } from '../../commands/users/sync-pihole-clients.ts';
import { addAccount } from '../../core/accounts/add-account.ts';
import { delAccount } from '../../core/accounts/del-account.ts';
import { setQuota } from '../../core/accounts/set-quota.ts';
import { checkAll } from '../../core/checks/check-all.ts';
import { checkDetails } from '../../core/checks/check-details.ts';
import { checkPorts } from '../../core/checks/check-ports.ts';
import { debugLog } from '../../core/checks/debug-log.ts';
import { debugUser } from '../../core/checks/debug-user.ts';
import { resetLogs } from '../../core/checks/reset-logs.ts';
import { why } from '../../core/checks/why.ts';
import { allowDomain } from '../../core/pihole/allow-domain.ts';
import { delDomain } from '../../core/pihole/del-domain.ts';
import { denyDomain } from '../../core/pihole/deny-domain.ts';
import { showDomains } from '../../core/pihole/show-domains.ts';
import { syncClients } from '../../core/pihole/sync-pihole-clients.ts';
import { backupDisk } from '../../core/system/backup-disk.ts';
import { backupInfra } from '../../core/system/backup-infra.ts';
import { buildPublicPage } from '../../core/system/build-public-page.ts';
import { commands } from '../../core/system/commands.ts';
import { live } from '../../core/system/live.ts';
import { ovhDyn } from '../../core/system/ovh-dyn.ts';
import { publicPage } from '../../core/system/public-page.ts';
import { publicStats } from '../../core/system/public-stats.ts';
import { restoreTest } from '../../core/system/restore-test.ts';
import { safesearchUpdate } from '../../core/system/safesearch-update.ts';
import { syncDnsdistCert } from '../../core/system/sync-dnsdist-cert.ts';
import { updateCaddy } from '../../core/system/update-caddy.ts';
import { updateCheck } from '../../core/system/update-check.ts';

void test('users/ wrappers delegate main to the core function', () => {
  const pairs: [unknown, unknown][] = [
    [addAccountMain, addAccount],
    [allowDomainMain, allowDomain],
    [delAccountMain, delAccount],
    [delDomainMain, delDomain],
    [denyDomainMain, denyDomain],
    [setQuotaMain, setQuota],
    [showDomainsMain, showDomains],
    [syncClientsMain, syncClients],
  ];
  assert.equal(pairs.length, 8);
  for (const [wrapper, core] of pairs) {
    assert.equal(wrapper, core);
  }
});

void test('system/ wrappers delegate main to the core function', () => {
  const pairs: [unknown, unknown][] = [
    [backupDiskMain, backupDisk],
    [backupInfraMain, backupInfra],
    [buildPublicPageMain, buildPublicPage],
    [commandsMain, commands],
    [liveMain, live],
    [ovhDynMain, ovhDyn],
    [publicPageMain, publicPage],
    [publicStatsMain, publicStats],
    [restoreTestMain, restoreTest],
    [safesearchUpdateMain, safesearchUpdate],
    [syncDnsdistCertMain, syncDnsdistCert],
    [updateCaddyMain, updateCaddy],
    [updateCheckMain, updateCheck],
  ];
  assert.equal(pairs.length, 13);
  for (const [wrapper, core] of pairs) {
    assert.equal(wrapper, core);
  }
});

void test('checks/ wrappers delegate main to the core function', () => {
  const pairs: [unknown, unknown][] = [
    [checkAllMain, checkAll],
    [checkDetailsMain, checkDetails],
    [checkPortsMain, checkPorts],
    [debugLogMain, debugLog],
    [debugUserMain, debugUser],
    [resetLogsMain, resetLogs],
    [whyMain, why],
  ];
  assert.equal(pairs.length, 7);
  for (const [wrapper, core] of pairs) {
    assert.equal(wrapper, core);
  }
});
