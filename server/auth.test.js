import test from 'node:test';
import assert from 'node:assert/strict';
import { getAuthConfig, requireRole } from './auth.js';

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('Google auth configuration reports disabled until a client ID is configured', () => {
  const previous = process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  assert.deepEqual(getAuthConfig(), { enabled: false, clientId: '', provider: 'google' });
  if (previous === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  else process.env.GOOGLE_OAUTH_CLIENT_ID = previous;
});

test('role guard rejects viewers from operator actions', () => {
  const req = { user: { email: 'viewer@example.com', role: 'viewer' } };
  const res = responseRecorder();
  let continued = false;
  requireRole('operator', 'admin')(req, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'INSUFFICIENT_ROLE');
});

test('role guard allows an admin to perform operator actions', () => {
  const req = { user: { email: 'admin@example.com', role: 'admin' } };
  const res = responseRecorder();
  let continued = false;
  requireRole('operator', 'admin')(req, res, () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(res.statusCode, 200);
});
