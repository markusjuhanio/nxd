// Tests for core/runtime/cli.ts — isMainModule.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { isMainModule } from '../../../core/runtime/cli.ts';

void test('isMainModule', () => {
  const argv1 = process.argv[1];
  try {
    process.argv[1] = join(process.cwd(), 'commands/users/usage.ts');
    assert.equal(
      isMainModule(
        new URL('../../../commands/users/usage.ts', import.meta.url).href,
      ),
      true,
    );
    assert.equal(
      isMainModule(
        new URL('../../../commands/users/show-users.ts', import.meta.url).href,
      ),
      false,
    );
    process.argv[1] = undefined as unknown as string;
    assert.equal(isMainModule(import.meta.url), false);
  } finally {
    process.argv[1] = argv1;
  }
});
