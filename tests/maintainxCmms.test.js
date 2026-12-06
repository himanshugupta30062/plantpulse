import test from 'node:test';
import assert from 'node:assert/strict';
import { syncWorkOrderToCmms } from '../server/cmms.js';

const workOrder = {
  id: 'WO-MX-104',
  machineId: 'PUMP-04',
  machineName: 'Cooling water pump 04',
  title: 'Investigate abnormal vibration',
  priority: 'high',
  status: 'pending_inspection',
  assignedTeam: 'Mechanical Team Alpha',
  sopRef: 'SOP-PUMP-04',
  createdAt: '2026-12-06T10:00:00.000Z',
  txnId: 'TXN-MX-104',
};

test('MaintainX adapter uses an idempotent external-ID upsert and maps PlantPulse fields safely', async () => {
  let request;
  const result = await syncWorkOrderToCmms(workOrder, {
    provider: 'maintainx',
    apiKey: 'test-token',
    organizationId: '42',
    maintainXBaseUrl: 'https://api.getmaintainx.com/v1',
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ id: 98765, externalId: 'WO-MX-104' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.equal(request.url, 'https://api.getmaintainx.com/v1/workorders/external/WO-MX-104');
  assert.equal(request.options.method, 'PATCH');
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  assert.equal(request.options.headers['x-organization-id'], '42');
  assert.equal(request.body.externalId, undefined);
  assert.equal(request.body.title, 'Investigate abnormal vibration');
  assert.equal(request.body.priority, 'HIGH');
  assert.equal(request.body.type, 'REACTIVE');
  assert.equal(request.body.externalData.transactionId, 'TXN-MX-104');
  assert.equal(request.body.assetId, undefined);
  assert.equal(result.synced, true);
  assert.equal(result.mode, 'maintainx_rest');
  assert.equal(result.statusCode, 201);
  assert.equal(result.externalId, '98765');
});

test('MaintainX adapter fails closed when its API key is missing', async () => {
  let called = false;
  const result = await syncWorkOrderToCmms(workOrder, {
    provider: 'maintainx',
    apiKey: '',
    fetchImpl: async () => { called = true; throw new Error('must not be called'); },
  });
  assert.equal(called, false);
  assert.equal(result.synced, false);
  assert.match(result.message, /API key is missing/);
});

test('MaintainX adapter does not mark unsuccessful responses as synced', async () => {
  const result = await syncWorkOrderToCmms(workOrder, {
    provider: 'maintainx',
    apiKey: 'test-token',
    fetchImpl: async () => new Response(JSON.stringify({ message: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    }),
  });
  assert.equal(result.synced, false);
  assert.equal(result.statusCode, 403);
  assert.equal(result.mode, 'maintainx_rest');
});


test('MaintainX adapter fails closed on external-ID endpoint rejection without issuing a non-idempotent POST', async () => {
  const calls = [];
  const result = await syncWorkOrderToCmms(workOrder, {
    provider: 'maintainx',
    apiKey: 'test-token',
    fetchImpl: async (url, options) => {
      calls.push({ url, method: options.method });
      return new Response(JSON.stringify({ message: 'External-ID upsert is unavailable' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'PATCH');
  assert.match(calls[0].url, /\\/workorders\\/external\\/WO-MX-104$/);
  assert.equal(result.synced, false);
  assert.equal(result.statusCode, 404);
  assert.match(result.error, /External-ID upsert is unavailable/);
});
