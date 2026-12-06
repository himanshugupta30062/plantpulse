import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeExport, percentile, summarizeRecords, toCsv } from '../scripts/analyze-voice-benchmarks.mjs';

test('normalizes Gemini Live exports and preserves field-test grouping', () => {
  const [record] = normalizeExport({
    recognizer: 'Gemini Live streaming transcription',
    language: 'hi-IN',
    timestamp: '2026-12-06T10:00:00.000Z',
    fieldTest: { studyId: 'pilot-1', phraseId: 'p-01', repeatNumber: 2, condition: 'machinery' },
    wordErrorRate: { substitutions: 1, insertions: 0, deletions: 1, referenceWordCount: 10 },
    firstTranscriptAfterMicMs: 820,
    finalTranscriptAfterMicMs: 1450,
    transcriptToAgentResponseMs: 330,
  });
  assert.equal(record.condition, 'machinery');
  assert.equal(record.phraseId, 'p-01');
  assert.equal(record.wer.errors, 2);
  assert.equal(record.metrics.firstTranscriptAfterMicMs, 820);
});

test('normalizes browser SpeechRecognition exports', () => {
  const [record] = normalizeExport({
    fieldTest: { condition: 'quiet' },
    wordErrorRate: { substitutions: 0, insertions: 1, deletions: 0, referenceWordCount: 5 },
    recognitionSessionMs: 2100,
    recognitionEndToAgentResponseMs: 420,
  });
  assert.equal(record.recognizer, 'Browser SpeechRecognition');
  assert.equal(record.metrics.recognitionSessionMs, 2100);
});

test('calculates nearest-rank percentiles and pooled WER by condition', () => {
  assert.equal(percentile([100, 200, 300, 400, 500], 95), 500);
  const rows = summarizeRecords([
    { condition: 'quiet', recognizer: 'Gemini Live', wer: { errors: 1, referenceWords: 10 }, metrics: { firstTranscriptAfterMicMs: 100 } },
    { condition: 'quiet', recognizer: 'Gemini Live', wer: { errors: 2, referenceWords: 20 }, metrics: { firstTranscriptAfterMicMs: 300 } },
    { condition: 'machinery', recognizer: 'Gemini Live', wer: null, metrics: { firstTranscriptAfterMicMs: 500 } },
  ]);
  const quiet = rows.find((row) => row.condition === 'quiet');
  assert.equal(quiet.pooledWerPct, 10);
  assert.equal(quiet.first_transcript_p50_ms, 100);
  assert.equal(quiet.first_transcript_p95_ms, 300);
  assert.equal(rows.find((row) => row.condition === 'machinery').pooledWerPct, null);
});

test('writes valid escaped CSV cells', () => {
  assert.match(toCsv([{ condition: 'fan, ventilation', trials: 2 }]), /"fan, ventilation",2/);
});
