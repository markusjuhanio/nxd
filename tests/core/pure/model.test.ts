// Tests for core/pure/model.ts — ECS numbering cases cite
// ee5edbc:dns/scripts/users/add-profile.sh:37-49.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ECS_MAX_PROFILES,
  ECS_MAX_USERS,
  ecsParts,
  ecsUserNumber,
  ecsXYOfUserNumber,
  nextProfileOctet,
  nextUserEcsXY,
} from '../../../core/pure/model.ts';

void test('ecsParts', () => {
  assert.deepEqual(ecsParts('10.200.1.5/32'), { x: 200, y: 1, z: 5 });
  assert.deepEqual(ecsParts('10.200.1.5'), { x: 200, y: 1, z: 5 });
  assert.deepEqual(ecsParts('10.232.254.254/32'), { x: 232, y: 254, z: 254 });
  assert.equal(ecsParts('10.200.1'), null);
  assert.equal(ecsParts('10.200.1.5.6'), null);
  assert.equal(ecsParts('garbage'), null);
});

// ee5edbc:dns/scripts/users/add-profile.sh:41 — n = (X-200)*254 + Y.
void test('ecsUserNumber / ecsXYOfUserNumber', () => {
  assert.equal(ecsUserNumber(200, 1), 1);
  assert.equal(ecsUserNumber(200, 254), 254);
  assert.equal(ecsUserNumber(201, 1), 255);
  assert.equal(ecsUserNumber(232, 254), ECS_MAX_USERS); // 8382
  assert.deepEqual(ecsXYOfUserNumber(1), { x: 200, y: 1 });
  assert.deepEqual(ecsXYOfUserNumber(254), { x: 200, y: 254 });
  assert.deepEqual(ecsXYOfUserNumber(255), { x: 201, y: 1 });
  assert.deepEqual(ecsXYOfUserNumber(ECS_MAX_USERS), { x: 232, y: 254 });
  assert.equal(ecsXYOfUserNumber(0), null);
  assert.equal(ecsXYOfUserNumber(ECS_MAX_USERS + 1), null);
  assert.equal(ecsXYOfUserNumber(-5), null);
});

// ee5edbc:dns/scripts/users/add-profile.sh:40-44 — next free user over existing ecs values.
void test('nextUserEcsXY', () => {
  assert.deepEqual(nextUserEcsXY([]), { x: 200, y: 1 });
  assert.deepEqual(nextUserEcsXY(['10.200.1.5/32']), { x: 200, y: 2 });
  assert.deepEqual(nextUserEcsXY(['10.200.1.5/32', '10.200.254.9/32']), {
    x: 201,
    y: 1,
  });
  assert.deepEqual(nextUserEcsXY(['10.232.254.1/32']), null); // user space full
  // unparseable rows are ignored, like grep -oP finding no match
  assert.deepEqual(nextUserEcsXY(['garbage']), { x: 200, y: 1 });
});

// ee5edbc:dns/scripts/users/add-profile.sh:46-48 — next free profile octet Z for one user's X.Y prefix.
void test('nextProfileOctet', () => {
  assert.equal(nextProfileOctet([], 200, 1), 1);
  assert.equal(
    nextProfileOctet(['10.200.1.5/32', '10.200.1.9/32'], 200, 1),
    10,
  );
  // other users' rows do not count
  assert.equal(nextProfileOctet(['10.200.2.5/32'], 200, 1), 1);
  assert.equal(nextProfileOctet(['10.200.1.5/32'], 200, 2), 1);
  const full = Array.from(
    { length: ECS_MAX_PROFILES },
    (_, i) => `10.200.1.${i + 1}/32`,
  );
  assert.equal(nextProfileOctet(full, 200, 1), null); // "out of addresses"
});
