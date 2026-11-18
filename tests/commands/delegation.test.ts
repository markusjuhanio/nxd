// tests/commands/delegation.test.ts — the system/ command files still
// shaped as thin wrappers: each `main` IS the core function, so a
// wrapper can never drift from the logic it delegates to. who-ecs.ts left
// the list at core/commands step 0, the six read commands at step 1, the
// eleven write commands at step 2 (real mains calling typed core
// functions), the five own-domain/Pi-hole commands at step 3, the three
// account commands at step 4, and the seven checks/ commands at step 5a
// (real mains rendering typed core data — file-check.ts and trim-stats.ts
// were already arg-mapping wrappers, not core aliases).
import assert from 'node:assert/strict';
import { test } from 'node:test';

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
import { checkUpdates } from '../../core/system/update-check.ts';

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
    [updateCheckMain, checkUpdates],
  ];
  assert.equal(pairs.length, 13);
  for (const [wrapper, core] of pairs) {
    assert.equal(wrapper, core);
  }
});
