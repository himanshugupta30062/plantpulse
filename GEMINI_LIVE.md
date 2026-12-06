# Gemini Live streaming voice — secure token provisioning

## Scope of this increment

This change adds a server-side endpoint that provisions a short-lived Gemini Live API token. It does not yet replace the current browser SpeechRecognition microphone path or route Live voice intents into PlantPulse's maintenance-agent action workflow.

## Endpoint

`POST /api/live/token`

The endpoint:
- Reads the permanent `GEMINI_API_KEY` only on the server.
- Requests an ephemeral token from the Gemini Developer API `v1beta/auth_tokens` endpoint.
- Locks the token to one configured Live model, audio input/output, input/output transcription and session resumption.
- Uses one session, a 60-second new-session window and a 15-minute overall expiry.
- Returns only the ephemeral token name, model and expiry metadata. It never returns the permanent API key.
- Applies an in-memory per-IP issuance limit of five tokens per ten minutes.

The current app does not yet have user authentication. The IP limit is a prototype safeguard, not a substitute for authenticated operator sessions, durable distributed rate limiting or abuse monitoring.

## Configuration

`GEMINI_LIVE_MODEL` defaults to `gemini-3.1-flash-live-preview`. Set it in the Cloud Run service environment if the model is not enabled for the API key/project. The existing `GEMINI_API_KEY` Secret Manager binding is reused; no new secret is required.

## Next implementation

The frontend will use the ephemeral token to open a constrained Live WebSocket session, stream microphone PCM audio, play returned audio and collect transcription/latency events. The existing `/api/agent/turn` workflow remains authoritative for SOP retrieval, work-order preparation and explicit action confirmation. Live audio itself must not bypass that action gate.
