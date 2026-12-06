import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWordErrorRate, normalizeTranscript, summarizeAudioLevels } from '../src/voiceMetrics.js';

test('normalizes Devanagari digits and punctuation without losing Hindi words', () => {
  assert.equal(normalizeTranscript('मशीन नंबर ३ में vibration है।'), 'मशीन नंबर 3 में vibration है');
});

test('returns zero WER for an exact Hinglish transcript', () => {
  const result = calculateWordErrorRate(
    'मशीन नंबर 3 में बार-बार vibration हो रही है',
    'मशीन नंबर 3 में बार-बार vibration हो रही है।'
  );
  assert.equal(result.wordErrorRatePct, 0);
  assert.equal(result.substitutions + result.insertions + result.deletions, 0);
});

test('counts substitutions, insertions and deletions in WER', () => {
  const result = calculateWordErrorRate('machine three abnormal vibration', 'machine 3 vibration noise');
  assert.equal(result.substitutions + result.insertions + result.deletions, 2);
  assert.equal(result.wordErrorRatePct, 50);
});

test('returns null WER when the reference is empty', () => {
  const result = calculateWordErrorRate('', 'some recognised words');
  assert.equal(result.wordErrorRate, null);
  assert.equal(result.insertions, 3);
});

test('summarizes relative microphone levels in dBFS', () => {
  const result = summarizeAudioLevels([
    { rms: 0.1, peak: 0.2 },
    { rms: 0.1, peak: 0.4 },
  ]);
  assert.equal(result.meanDbfs, -20);
  assert.equal(result.peakDbfs, -8);
  assert.equal(result.frameCount, 2);
});

test('returns null when no audio frames are available', () => {
  assert.equal(summarizeAudioLevels([]), null);
});
