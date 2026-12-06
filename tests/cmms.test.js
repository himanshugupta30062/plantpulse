import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCmmsPayload, createSandboxCmmsResult } from '../server/cmms.js';

const workOrder = {
  id: 'WO-9901',
  machineId: 'M-04',
  machineName: 'Machine 4',
  title: 'Inspect compressor vibration',
  priority: 'high',
  status: 'pending_inspection',
  assignedTeam: 'Mechanical Team Alpha',
  sopRef: 'SOP-COMP-04 §4.2',
  createdAt: '2026-12-06T10:00:00.000Z',
  txnId: 'TXN-9901-ABCDE',
};

test('builds a stable CMMS payload with a transaction-backed idempotency key', () => {
  const payload = buildCmmsPayload(workOrder);
  assert.equal(payload.externalId, 'WO-9901');
  assert.equal(payload.idempotencyKey, 'TXN-9901-ABCDE');
  assert.equal(payload.assetCode, 'M-04');
  assert.equal(payload.priority, 'HIGH');
});

test('sandbox accepts a work order and assigns a stable external ID', () => {
  const result = createSandboxCmmsResult(workOrder, []);
  assert.equal(result.synced, true);
  assert.equal(result.statusCode, 201);
  assert.equal(result.externalId, 'SBX-WO-9901');
  assert.equal(result.sandboxRecord.sourceWorkOrderId, 'WO-9901');
  assert.equal(result.sandboxRecord.status, 'accepted');
});

test('replaying the same work order does not create a second sandbox record', () => {
  const first = createSandboxCmmsResult(workOrder, []);
  const replay = createSandboxCmmsResult(workOrder, [first.sandboxRecord]);
  assert.equal(replay.synced, true);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.externalId, first.externalId);
  assert.equal(replay.sandboxRecord.externalId, first.sandboxRecord.externalId);
});

test('same idempotency key prevents a duplicate even if source work-order ID differs', () => {
  const first = createSandboxCmmsResult(workOrder, []);
  const replay = createSandboxCmmsResult(
    { ...workOrder, id: 'WO-OTHER' },
    [first.sandboxRecord]
  );
  assert.equal(replay.duplicate, true);
  assert.equal(replay.externalId, first.externalId);
});

import { persistCmmsSync } from '../server/cmms.js';

test('persists sandbox mapping and an audit event against the work-order transaction', () => {
  const result = createSandboxCmmsResult(workOrder, []);
  const db = { cmmsRecords: [], auditLog: [] };
  const order = { ...workOrder };
  const metadata = persistCmmsSync(db, order, result);
  assert.equal(metadata.synced, true);
  assert.equal(metadata.externalId, 'SBX-WO-9901');
  assert.equal(db.cmmsRecords.length, 1);
  assert.equal(db.auditLog.length, 1);
  assert.equal(db.auditLog[0].txnId, workOrder.txnId);
  assert.deepEqual(db.auditLog[0].sources, ['WO-9901', 'SBX-WO-9901']);
});
