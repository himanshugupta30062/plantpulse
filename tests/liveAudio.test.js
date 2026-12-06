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
