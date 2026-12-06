import test from 'node:test';
import assert from 'node:assert/strict';
import { createEphemeralLiveToken } from './live.js';

test('creates Gemini Live ephemeral tokens through the v1alpha API', async () => {
  let requestUrl;
  let requestOptions;
  const result = await createEphemeralLiveToken({
    apiKey: 'test-key',
    model: 'gemini-3.5-transcribe-live',
    now: 1_800_000_000_000,
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return {
        ok: true,
        status: 200,
        json: async () => ({ name: 'auth_tokens/test-token' }),
      };
    },
  });

  assert.equal(
    requestUrl,
    'https://generativelanguage.googleapis.com/v1alpha/auth_tokens'
  );
  assert.equal(requestOptions.method, 'POST');
  const body = JSON.parse(requestOptions.body);
  assert.equal(body.uses, 1);
  assert.equal(body.liveConnectConstraints.model, 'models/gemini-3.5-transcribe-live');
  assert.deepEqual(body.liveConnectConstraints.config.responseModalities, ['TEXT']);
  assert.deepEqual(body.liveConnectConstraints.config.inputAudioTranscription, {});
  assert.equal(result.token, 'auth_tokens/test-token');
  assert.equal(result.apiVersion, 'v1alpha');
});

test('rejects token creation when the Gemini API key is missing', async () => {
  await assert.rejects(
    () => createEphemeralLiveToken({ apiKey: '' }),
    /GEMINI_API_KEY is not configured/
  );
});
