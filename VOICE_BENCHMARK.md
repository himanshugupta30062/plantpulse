# PlantPulse voice performance benchmark

## Purpose

This benchmark establishes a measured baseline for the current browser voice path before a streaming-audio implementation is introduced.

The current path is:

1. Browser `SpeechRecognition` performs microphone transcription.
2. PlantPulse sends the transcript to `POST /api/agent/turn`.
3. The backend uses the existing Gemini request/response agent and SOP tools.
4. Browser `speechSynthesis` begins speaking the agent response.

This is **not** a Gemini Live streaming session. The Gemini key test is labelled accordingly in the UI.

## Running a voice benchmark

1. Deploy the current branch to a test environment with the Gemini server key configured.
2. Open PlantPulse in a Chromium browser that supports `SpeechRecognition` and `getUserMedia`.
3. Open **Validation & CMMS → Voice & Noise Benchmark**.
4. Set the reference transcript to the exact phrase the operator will speak.
5. Click **Calibrate and start voice test**.
6. Remain silent during the 1.5-second ambient calibration. Speak only after the button changes to **Listening**.
7. Review the recognised transcript, WER, ambient level, speech level, backend request duration and recognition-complete-to-first-audio time.
8. Repeat the same phrase in quiet and noisy conditions, on each intended microphone/device.

The benchmark does not save or upload raw audio. The browser's own speech-recognition provider performs ASR; its handling of microphone audio is governed by the browser/provider. PlantPulse only sends the resulting transcript to its existing agent endpoint.

## Measurements and interpretation

- **WER** is word error rate against the operator-supplied reference transcript. It is a transcript metric, not a diagnosis-accuracy metric.
- **Ambient and speech levels** are relative microphone input levels expressed in dBFS. They are not calibrated sound-pressure measurements in dBA and are not directly comparable across devices, microphones, or gain settings.
- **Recognition session duration** includes the time the operator spends speaking and the browser's recognition finalization.
- **Recognition complete → agent response** measures the browser request/response path after the transcript is available.
- **Recognition complete → first audio** ends when the browser fires the speech-synthesis `onstart` event. It is a proxy for playback start, not an acoustic loopback measurement.
- **Backend request duration** includes the network request to PlantPulse and the backend's response. The backend-reported duration is shown separately when available.

## Current limitations

- Browser `SpeechRecognition` is vendor/browser dependent and is not a controlled ASR model.
- The noise meter uses a separate `getUserMedia` stream because the Web Speech API does not expose its input stream. If simultaneous access is blocked by the browser/device, the acoustic measurement will fail and must be reported as unavailable.
- Ambient dBFS is a relative signal level, not proof of a particular factory noise level.
- This first increment records a baseline. It does not establish sub-second performance under real plant noise.
- Use consented recordings and do not collect identifiable conversations or sensitive plant information without authorisation.

## Minimum field protocol

For an initial study, collect at least 100 distinct utterances from multiple consenting speakers. Capture matched quiet and representative plant-noise attempts, covering machine numbers, machine names, common faults, safety terms and Hindi/Hinglish code-switching. Record device/microphone, browser, language setting and test condition alongside each exported result.

Report p50/p95 latency and WER by condition. Keep utterances used for tuning separate from a held-out evaluation set. A sub-second claim must state the precise boundary (for example, recognition completion to first audible acknowledgement); report full diagnosis and work-order preparation latency separately.


## In-app field-test metadata

The Voice & Noise Benchmark now captures session metadata with each exported browser or Gemini Live result:

- Study ID, phrase ID, repeat number, and speaker pseudonym.
- Test condition: quiet, machinery, fan/ventilation, or background speech.
- Operator-entered microphone/device description and approximate speaking distance.
- Browser user-agent and platform captured by the browser.
- Optional notes.

Use pseudonyms rather than names. Do not enter confidential plant identifiers or sensitive operational details. The metadata is included in the JSON evidence export; it is not uploaded as a separate telemetry record by this feature. Keep study IDs and phrase IDs consistent across matched quiet/noisy trials.
