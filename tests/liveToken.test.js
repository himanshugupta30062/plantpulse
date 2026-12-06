import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLiveTokenRequest, createEphemeralLiveToken } from '../server/live.js';

test('locks the ephemeral token to one audio-only PlantPulse Live model', () => {
  const request = buildLiveTokenRequest({ model: 'gemini-3.1-flash-live-preview', now: 0 });
  assert.equal(request.uses, 1);
  assert.equal(request.liveConnectConstraints.model, 'models/gemini-3.1-flash-live-preview');
  assert.deepEqual(request.liveConnectConstraints.config.responseModalities, ['TEXT']);
  assert.ok(request.liveConnectConstraints.config.inputAudioTranscription);
  assert.equal(request.liveConnectConstraints.config.outputAudioTranscription, undefined);
  assert.equal(request.liveConnectConstraints.config.sessionResumption, undefined);
  assert.match(request.liveConnectConstraints.config.systemInstruction.parts[0].text, /explicit confirmation/);
  assert.equal(request.expireTime, '1970-01-01T00:15:00.000Z');
  assert.equal(request.newSessionExpireTime, '1970-01-01T00:01:00.000Z');
});

test('rejects unsafe model identifiers', () => {
  assert.throws(() => buildLiveTokenRequest({ model: 'model?key=secret' }), /Invalid Gemini Live model/);
});

test('requires the server Gemini API key', async () => {
  await assert.rejects(() => createEphemeralLiveToken({ apiKey: '' }), {
    message: 'GEMINI_API_KEY is not configured on the server.',
    statusCode: 503,
  });
});

test('requests a short-lived token and never returns the permanent API key', async () => {
  let requestUrl;
  let requestOptions;
  const result = await createEphemeralLiveToken({
    apiKey: 'server-secret-test-key',
    model: 'gemini-3.1-flash-live-preview',
    now: 0,
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return { ok: true, status: 200, json: async () => ({ name: 'auth_tokens/short-lived-test-token' }) };
    },
  });

  assert.equal(requestUrl, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens');
  assert.equal(requestOptions.headers['x-goog-api-key'], 'server-secret-test-key');
  assert.equal(JSON.parse(requestOptions.body).uses, 1);
  assert.deepEqual(result, {
    token: 'auth_tokens/short-lived-test-token',
    model: 'gemini-3.1-flash-live-preview',
    expiresAt: '1970-01-01T00:15:00.000Z',
    newSessionExpiresAt: '1970-01-01T00:01:00.000Z',
    apiVersion: 'v1beta',
  });
  assert.equal(JSON.stringify(result).includes('server-secret-test-key'), false);
});

test('returns a safe upstream error when token creation fails', async () => {
  await assert.rejects(() => createEphemeralLiveToken({
    apiKey: 'server-secret-test-key',
    fetchImpl: async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'Model is not available for this API key.' } }),
    }),
  }), {
    message: 'Model is not available for this API key.',
    statusCode: 502,
  });
});
