import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMachineNumber } from '../server/machineResolver.js';
import { toolExecutors } from '../server/tools.js';
import { resetDb } from '../server/db.js';

test('extracts numeric, spoken English, and Hindi machine identifiers', () => {
  const cases = [
    ['Machine 1 is vibrating', 1],
    ['machine one is vibrating', 1],
    ['Machine number one', 1],
    ['मशीन एक में कंपन है', 1],
    ['machine two', 2],
    ['Machine 3 abnormal noise', 3],
    ['machine four', 4],
    ['मशीन पाँच', 5],
    ['M-01 fault', 1],
    ['M 5 fault', 5],
    ['the machine is noisy', null],
  ];
  for (const [input, expected] of cases) assert.equal(extractMachineNumber(input), expected, input);
});

test('resolves spoken Machine One to the registered Machine 1 record', () => {
  resetDb();
  const result = toolExecutors.search_machine({ query: 'machine one has abnormal vibration' });
  assert.equal(result.found, true);
  assert.equal(result.machines[0].id, 'M-01');
  assert.equal(result.machines[0].name, 'Machine 1');
});
