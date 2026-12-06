import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { syncWorkOrderToCmms } from '../server/cmms.js';

const workOrder = {
  id: 'WO-HTTP-204',
  machineId: 'PUMP-04',
  machineName: 'Cooling water pump 04',
  title: 'Investigate abnormal vibration',
  priority: 'high',
  status: 'approved',
  assignedTeam: 'Mechanical',
  sopRef: 'SOP-PUMP-04',
  createdAt: '2026-12-06T10:00:00.000Z',
  txnId: 'TXN-HTTP-204',
};

async function startEndpoint(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    url: `http://127.0.0.1:${address.port}/cmms/work-orders`,
    close: () => new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve())
    ),
  };
}

test('posts the mapped work order to an HTTP CMMS endpoint and captures its external ID', async (t) => {
  let requestBody;
  let requestHeaders;
  const endpoint = await startEndpoint(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requestBody = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    requestHeaders = req.headers;
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ externalId: 'CMMS-EXT-7781', status: 'accepted' }));
  });
  t.after(endpoint.close);

  const result = await syncWorkOrderToCmms(workOrder, {
    endpoint: endpoint.url,
    apiKey: 'test-only-token',
  });

  assert.equal(result.synced, true);
  assert.equal(result.mode, 'external_webhook');
  assert.equal(result.statusCode, 201);
  assert.equal(result.externalId, 'CMMS-EXT-7781');
  assert.equal(requestHeaders['idempotency-key'], 'TXN-HTTP-204');
  assert.equal(requestHeaders['x-plantpulse-work-order-id'], 'WO-HTTP-204');
  assert.equal(requestHeaders.authorization, 'Bearer test-only-token');
  assert.equal(requestBody.assetCode, 'PUMP-04');
  assert.equal(requestBody.priority, 'HIGH');
  assert.equal(requestBody.transactionId, 'TXN-HTTP-204');
});

test('does not mark a rejected HTTP CMMS response as synced', async (t) => {
  const endpoint = await startEndpoint((_req, res) => {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'maintenance window' }));
  });
  t.after(endpoint.close);

  const result = await syncWorkOrderToCmms(workOrder, { endpoint: endpoint.url });
  assert.equal(result.synced, false);
  assert.equal(result.statusCode, 503);
  assert.equal(result.mode, 'external_webhook');
  assert.equal(result.externalId, null);
});
