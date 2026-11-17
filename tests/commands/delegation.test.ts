// tests/commands/delegation.test.ts — the users/ (S13a), system/
// (S13b) and check/ (S13c) command files are thin wrappers: each `main`
// IS the core function, so a wrapper can never drift from the logic it
// delegates to. file-check.ts and trim-stats.ts are not here — their
// mains are arg-mapping wrappers, not core aliases.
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
import { main as saveAdminLogMain } from '../../commands/system/save-admin-log.ts';
import { main as syncDnsdistCertMain } from '../../commands/system/sync-dnsdist-cert.ts';
import { main as trimCaddyLogMain } from '../../commands/system/trim-caddy-log.ts';
import { main as updateCaddyMain } from '../../commands/system/update-caddy.ts';
import { main as updateCheckMain } from '../../commands/system/update-check.ts';
import { main as addAccountMain } from '../../commands/users/add-account.ts';
import { main as addProfileMain } from '../../commands/users/add-profile.ts';
import { main as addUserMain } from '../../commands/users/add-user.ts';
import { main as allowDomainMain } from '../../commands/users/allow-domain.ts';
import { main as delAccountMain } from '../../commands/users/del-account.ts';
import { main as delDomainMain } from '../../commands/users/del-domain.ts';
import { main as delProfileMain } from '../../commands/users/del-profile.ts';
import { main as delUserMain } from '../../commands/users/del-user.ts';
import { main as denyDomainMain } from '../../commands/users/deny-domain.ts';
import { main as rateLimitMain } from '../../commands/users/rate-limit.ts';
import { main as rotateDohPathMain } from '../../commands/users/rotate-doh-path.ts';
import { main as rotateDotNameMain } from '../../commands/users/rotate-dot-name.ts';
import { main as rotateDownloadPathMain } from '../../commands/users/rotate-download-path.ts';
import { main as setQuotaMain } from '../../commands/users/set-quota.ts';
import { main as setStatsMain } from '../../commands/users/set-stats.ts';
import { main as showAccountMain } from '../../commands/users/show-account.ts';
import { main as showAccountsMain } from '../../commands/users/show-accounts.ts';
import { main as showDomainsMain } from '../../commands/users/show-domains.ts';
import { main as showProfileMain } from '../../commands/users/show-profile.ts';
import { main as showUserMain } from '../../commands/users/show-user.ts';
import { main as showUsersMain } from '../../commands/users/show-users.ts';
import { main as syncClientsMain } from '../../commands/users/sync-pihole-clients.ts';
import { main as updateAllProfilesMain } from '../../commands/users/update-all-profiles.ts';
import { main as updateProfileMain } from '../../commands/users/update-profile.ts';
import { main as usageMain } from '../../commands/users/usage.ts';
import { main as whoEcsMain } from '../../commands/users/who-ecs.ts';
import { addAccount } from '../../core/accounts/add-account.ts';
import { delAccount } from '../../core/accounts/del-account.ts';
import { setQuota } from '../../core/accounts/set-quota.ts';
import { showAccount } from '../../core/accounts/show-account.ts';
import { showAccounts } from '../../core/accounts/show-accounts.ts';
import { checkAll } from '../../core/checks/check-all.ts';
import { checkDetails } from '../../core/checks/check-details.ts';
import { checkPorts } from '../../core/checks/check-ports.ts';
import { debugLog } from '../../core/checks/debug-log.ts';
import { debugUser } from '../../core/checks/debug-user.ts';
import { resetLogs } from '../../core/checks/reset-logs.ts';
import { why } from '../../core/checks/why.ts';
import { rateLimit } from '../../core/dnsdist/rate-limit.ts';
import { usageReport } from '../../core/dnsdist/usage.ts';
import { allowDomain } from '../../core/pihole/allow-domain.ts';
import { delDomain } from '../../core/pihole/del-domain.ts';
import { denyDomain } from '../../core/pihole/deny-domain.ts';
import { showDomains } from '../../core/pihole/show-domains.ts';
import { syncClients } from '../../core/pihole/sync-pihole-clients.ts';
import { updateAllProfiles } from '../../core/profiles/update-all-profiles.ts';
import { updateProfileCmd } from '../../core/profiles/update-profile.ts';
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
import { saveAdminLog } from '../../core/system/save-admin-log.ts';
import { syncDnsdistCert } from '../../core/system/sync-dnsdist-cert.ts';
import { trimCaddyLog } from '../../core/system/trim-caddy-log.ts';
import { updateCaddy } from '../../core/system/update-caddy.ts';
import { updateCheck } from '../../core/system/update-check.ts';
import { addProfile } from '../../core/users/add-profile.ts';
import { addUser } from '../../core/users/add-user.ts';
import { delProfile } from '../../core/users/del-profile.ts';
import { delUser } from '../../core/users/del-user.ts';
import { rotateDohPath } from '../../core/users/rotate-doh-path.ts';
import { rotateDotName } from '../../core/users/rotate-dot-name.ts';
import { rotateDownloadPath } from '../../core/users/rotate-download-path.ts';
import { setStats } from '../../core/users/set-stats.ts';
import { showProfile } from '../../core/users/show-profile.ts';
import { showUser } from '../../core/users/show-user.ts';
import { showUsers } from '../../core/users/show-users.ts';
import { whoEcs } from '../../core/users/who-ecs.ts';

void test('users/ wrappers delegate main to the core function', () => {
  const pairs: [unknown, unknown][] = [
    [addAccountMain, addAccount],
    [addProfileMain, addProfile],
    [addUserMain, addUser],
    [allowDomainMain, allowDomain],
    [delAccountMain, delAccount],
    [delDomainMain, delDomain],
    [delProfileMain, delProfile],
    [delUserMain, delUser],
    [denyDomainMain, denyDomain],
    [rateLimitMain, rateLimit],
    [rotateDohPathMain, rotateDohPath],
    [rotateDotNameMain, rotateDotName],
    [rotateDownloadPathMain, rotateDownloadPath],
    [setQuotaMain, setQuota],
    [setStatsMain, setStats],
    [showAccountMain, showAccount],
    [showAccountsMain, showAccounts],
    [showDomainsMain, showDomains],
    [showProfileMain, showProfile],
    [showUserMain, showUser],
    [showUsersMain, showUsers],
    [syncClientsMain, syncClients],
    [updateAllProfilesMain, updateAllProfiles],
    [updateProfileMain, updateProfileCmd],
    [usageMain, usageReport],
    [whoEcsMain, whoEcs],
  ];
  assert.equal(pairs.length, 26);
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
    [saveAdminLogMain, saveAdminLog],
    [syncDnsdistCertMain, syncDnsdistCert],
    [trimCaddyLogMain, trimCaddyLog],
    [updateCaddyMain, updateCaddy],
    [updateCheckMain, updateCheck],
  ];
  assert.equal(pairs.length, 15);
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
