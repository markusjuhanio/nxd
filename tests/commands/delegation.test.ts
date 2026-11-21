// tests/commands/delegation.test.ts — the system/ command files still
// shaped as thin wrappers: each `main` IS the core function, so a
// wrapper can never drift from the logic it delegates to. who-ecs.ts left
// the list at core/commands step 0, the six read commands at step 1, the
// eleven write commands at step 2 (real mains calling typed core
// functions), the five own-domain/Pi-hole commands at step 3 (four
// survived C2-1 — sync-pihole-clients went), the three
// account commands at step 4, the seven checks/ commands at step 5a,
// backup-infra/backup-disk/restore-test at step 5b-1,
// build-public-page/public-page/public-stats/commands at step 5b-2,
// live at step 5b-3 and the four updaters ovh-dyn/update-caddy/
// sync-dnsdist-cert/safesearch-update at step 5b-4 (real mains rendering
// typed core data — file-check.ts and trim-stats.ts were already
// arg-mapping wrappers, not core aliases; update-check stays the last
// alias, shared with check).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main as updateCheckMain } from '../../commands/system/update-check.ts';
import { checkUpdates } from '../../core/system/update-check.ts';

void test('system/ wrappers delegate main to the core function', () => {
  const pairs: [unknown, unknown][] = [[updateCheckMain, checkUpdates]];
  assert.equal(pairs.length, 1);
  for (const [wrapper, core] of pairs) {
    assert.equal(wrapper, core);
  }
});
