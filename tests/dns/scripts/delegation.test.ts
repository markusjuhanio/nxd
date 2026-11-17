// tests/dns/scripts/delegation.test.ts — the users/ command files are thin
// wrappers since S13a: each `main` IS the core function, so a wrapper can
// never drift from the logic it delegates to.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addAccount } from '../../../core/accounts/add-account.ts';
import { delAccount } from '../../../core/accounts/del-account.ts';
import { setQuota } from '../../../core/accounts/set-quota.ts';
import { showAccount } from '../../../core/accounts/show-account.ts';
import { showAccounts } from '../../../core/accounts/show-accounts.ts';
import { rateLimit } from '../../../core/dnsdist/rate-limit.ts';
import { usageReport } from '../../../core/dnsdist/usage.ts';
import { allowDomain } from '../../../core/pihole/allow-domain.ts';
import { delDomain } from '../../../core/pihole/del-domain.ts';
import { denyDomain } from '../../../core/pihole/deny-domain.ts';
import { showDomains } from '../../../core/pihole/show-domains.ts';
import { syncClients } from '../../../core/pihole/sync-pihole-clients.ts';
import { updateAllProfiles } from '../../../core/profiles/update-all-profiles.ts';
import { updateProfileCmd } from '../../../core/profiles/update-profile.ts';
import { addProfile } from '../../../core/users/add-profile.ts';
import { addUser } from '../../../core/users/add-user.ts';
import { delProfile } from '../../../core/users/del-profile.ts';
import { delUser } from '../../../core/users/del-user.ts';
import { rotateDohPath } from '../../../core/users/rotate-doh-path.ts';
import { rotateDotName } from '../../../core/users/rotate-dot-name.ts';
import { rotateDownloadPath } from '../../../core/users/rotate-download-path.ts';
import { setStats } from '../../../core/users/set-stats.ts';
import { showProfile } from '../../../core/users/show-profile.ts';
import { showUser } from '../../../core/users/show-user.ts';
import { showUsers } from '../../../core/users/show-users.ts';
import { whoEcs } from '../../../core/users/who-ecs.ts';
import { main as addAccountMain } from '../../../dns/scripts/users/add-account.ts';
import { main as addProfileMain } from '../../../dns/scripts/users/add-profile.ts';
import { main as addUserMain } from '../../../dns/scripts/users/add-user.ts';
import { main as allowDomainMain } from '../../../dns/scripts/users/allow-domain.ts';
import { main as delAccountMain } from '../../../dns/scripts/users/del-account.ts';
import { main as delDomainMain } from '../../../dns/scripts/users/del-domain.ts';
import { main as delProfileMain } from '../../../dns/scripts/users/del-profile.ts';
import { main as delUserMain } from '../../../dns/scripts/users/del-user.ts';
import { main as denyDomainMain } from '../../../dns/scripts/users/deny-domain.ts';
import { main as rateLimitMain } from '../../../dns/scripts/users/rate-limit.ts';
import { main as rotateDohPathMain } from '../../../dns/scripts/users/rotate-doh-path.ts';
import { main as rotateDotNameMain } from '../../../dns/scripts/users/rotate-dot-name.ts';
import { main as rotateDownloadPathMain } from '../../../dns/scripts/users/rotate-download-path.ts';
import { main as setQuotaMain } from '../../../dns/scripts/users/set-quota.ts';
import { main as setStatsMain } from '../../../dns/scripts/users/set-stats.ts';
import { main as showAccountMain } from '../../../dns/scripts/users/show-account.ts';
import { main as showAccountsMain } from '../../../dns/scripts/users/show-accounts.ts';
import { main as showDomainsMain } from '../../../dns/scripts/users/show-domains.ts';
import { main as showProfileMain } from '../../../dns/scripts/users/show-profile.ts';
import { main as showUserMain } from '../../../dns/scripts/users/show-user.ts';
import { main as showUsersMain } from '../../../dns/scripts/users/show-users.ts';
import { main as syncClientsMain } from '../../../dns/scripts/users/sync-pihole-clients.ts';
import { main as updateAllProfilesMain } from '../../../dns/scripts/users/update-all-profiles.ts';
import { main as updateProfileMain } from '../../../dns/scripts/users/update-profile.ts';
import { main as usageMain } from '../../../dns/scripts/users/usage.ts';
import { main as whoEcsMain } from '../../../dns/scripts/users/who-ecs.ts';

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
