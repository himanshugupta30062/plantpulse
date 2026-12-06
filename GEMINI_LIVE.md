# Gemini Live microphone streaming

PlantPulse uses the dedicated `gemini-3.5-transcribe-live` model as a streaming speech-to-text transport. The browser streams mono signed 16-bit PCM at 16 kHz over a WebSocket using a short-lived ephemeral token minted by `POST /api/live/token`.

The Live session returns text transcription only (VERBATIM mode with server-side voice activity detection). Its completed transcript is forwarded to the existing `POST /api/agent/turn` workflow, which remains responsible for machine resolution, SOP retrieval, safety checks, work-order preparation, and the explicit `POST /api/agent/confirm` approval gate. The transcription model does not create work orders or provide operational advice.

## Browser flow

1. Request a one-use token from the PlantPulse backend.
2. Open the Gemini Live `v1beta` WebSocket with that ephemeral token.
3. Wait for `setupComplete`, then request microphone permission.
4. Resample browser audio to mono PCM 16 kHz and stream `realtimeInput.audio` frames.
5. Read interim/final `serverContent` transcription events; dispatch the finalized transcript when the Live server marks generation complete.
6. The existing PlantPulse browser speech synthesis reads the operations agent response.

Raw microphone audio is processed in memory and streamed to Gemini; PlantPulse does not persist the audio. The standard browser SpeechRecognition MIC remains available as a fallback.

## Limitations

- This is a browser prototype using ScriptProcessorNode; production should migrate to AudioWorklet.
- No real factory-noise or sub-second benchmark is claimed until field measurements are collected.
- The current application has no operator authentication. The token endpoint's in-memory IP limiter is only a prototype safeguard.
- Live sessions are short-lived; stop and reconnect to obtain a fresh one-use token.
