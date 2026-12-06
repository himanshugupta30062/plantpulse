const DEFAULT_LIVE_MODEL = 'gemini-3.5-transcribe-live';
// Ephemeral auth tokens and constrained Live sessions are supported on v1alpha.
const LIVE_API_VERSION = 'v1alpha';

export function buildLiveTokenRequest({ model = DEFAULT_LIVE_MODEL, now = Date.now() } = {}) {
  const safeModel = String(model || DEFAULT_LIVE_MODEL).trim();
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(safeModel)) {
    throw new Error('Invalid Gemini Live model identifier.');
  }

  return {
    uses: 1,
    expireTime: new Date(now + 15 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
    liveConnectConstraints: {
      model: safeModel.startsWith('models/') ? safeModel : `models/${safeModel}`,
      config: {
        responseModalities: ['TEXT'],
        inputAudioTranscription: {}
      }
    }
  };
}

export async function createEphemeralLiveToken({
  apiKey,
  model,
  fetchImpl = fetch,
  now = Date.now(),
} = {}) {
  if (!apiKey) {
    const error = new Error('GEMINI_API_KEY is not configured on the server.');
    error.statusCode = 503;
    throw error;
  }

  const response = await fetchImpl(
    `https://generativelanguage.googleapis.com/${LIVE_API_VERSION}/auth_tokens`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(buildLiveTokenRequest({ model, now })),
      signal: AbortSignal.timeout(10000),
    }
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.name) {
    const error = new Error(payload.error?.message || `Gemini Live token request failed (HTTP ${response.status}).`);
    error.statusCode = response.status >= 400 && response.status < 500 ? 502 : 503;
    throw error;
  }

  return {
    token: payload.name,
    model: String(model || DEFAULT_LIVE_MODEL).replace(/^models\//, ''),
    expiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
    newSessionExpiresAt: new Date(now + 60 * 1000).toISOString(),
    apiVersion: LIVE_API_VERSION,
  };
}
