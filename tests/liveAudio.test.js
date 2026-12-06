import test from 'node:test';
import assert from 'node:assert/strict';
import { downsampleToPcm16 } from '../src/liveAudio.js';

test('converts 48 kHz float audio to 16 kHz signed PCM', () => {
  const input = new Float32Array(480);
  input.fill(0.5);
  const output = downsampleToPcm16(input, 48000);
  assert.equal(output.length, 160);
  assert.ok(output.every((sample) => sample === 16383));
});

test('preserves silence and clips out-of-range samples safely', () => {
  const output = downsampleToPcm16(new Float32Array([-2, -1, 0, 1, 2]), 16000);
  assert.deepEqual(Array.from(output), [-32768, -32768, 0, 32767, 32767]);
});

test('rejects invalid sample rates', () => {
  assert.throws(() => downsampleToPcm16(new Float32Array([0]), 0), /valid sample rates/);
});

import { calculateLiveVoiceTimings } from '../src/voiceMetrics.js';

test('calculates client-side Gemini Live stage timings from monotonic timestamps', () => {
  assert.deepEqual(calculateLiveVoiceTimings({
    startedAt: 100,
    tokenReceivedAt: 180,
    setupCompleteAt: 260,
    microphoneStartedAt: 310,
    firstAudioFrameAt: 330,
    firstTranscriptAt: 910,
    finalTranscriptAt: 1450,
  }), {
    tokenProvisionMs: 80,
    websocketSetupMs: 80,
    microphoneStartupMs: 50,
    firstAudioFrameAfterMicMs: 20,
    firstTranscriptAfterMicMs: 600,
    finalTranscriptAfterMicMs: 1140,
  });
});

test('leaves unavailable Live timing stages null and clamps negative clock deltas', () => {
  assert.deepEqual(calculateLiveVoiceTimings({
    startedAt: 100,
    tokenReceivedAt: 90,
  }), {
    tokenProvisionMs: 0,
    websocketSetupMs: null,
    microphoneStartupMs: null,
    firstAudioFrameAfterMicMs: null,
    firstTranscriptAfterMicMs: null,
    finalTranscriptAfterMicMs: null,
  });
});
