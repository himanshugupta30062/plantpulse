import test from 'node:test';
import assert from 'node:assert/strict';
import { auditHandoverCoverage } from '../server/eval.js';

test('counts active incidents and work orders only when exact IDs appear in a handover', () => {
  const result = auditHandoverCoverage({
    incidents: [
      { id: 'INC-10', machineId: 'M-01', status: 'open' },
      { id: 'INC-11', machineId: 'M-02', status: 'resolved' },
    ],
    workOrders: [
      { id: 'WO-20', machineId: 'M-01', status: 'in_progress' },
      { id: 'WO-21', machineId: 'M-03', status: 'completed' },
    ],
    handovers: [
      { id: 'HO-1', summary: 'INC-10 escalated; WO-20 assigned to Team Alpha.' },
    ],
  });

  assert.equal(result.activeItemsAudited, 2);
  assert.equal(result.coveredItems, 2);
  assert.equal(result.uncoveredItems, 0);
  assert.equal(result.coveragePct, 100);
});

test('does not treat a machine mention as proof that its active records were handed over', () => {
  const result = auditHandoverCoverage({
    incidents: [{ id: 'INC-10', machineId: 'M-01', status: 'open' }],
    workOrders: [],
    handovers: [{ id: 'HO-1', machineId: 'M-01', summary: 'Machine 1 requires attention.' }],
  });

  assert.equal(result.coveragePct, 0);
  assert.deepEqual(result.cases[0].matchingHandoverIds, []);
});

test('returns null coverage when there are no active records', () => {
  const result = auditHandoverCoverage({
    incidents: [{ id: 'INC-10', status: 'resolved' }],
    workOrders: [{ id: 'WO-20', status: 'completed' }],
    handovers: [],
  });

  assert.equal(result.activeItemsAudited, 0);
  assert.equal(result.coveragePct, null);
});
