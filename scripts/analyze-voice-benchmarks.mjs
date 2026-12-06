#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const METRICS = [
  ['firstTranscriptAfterMicMs', 'first_transcript_p50_ms', 'first_transcript_p95_ms'],
  ['finalTranscriptAfterMicMs', 'final_transcript_p50_ms', 'final_transcript_p95_ms'],
  ['transcriptToAgentResponseMs', 'transcript_to_agent_p50_ms', 'transcript_to_agent_p95_ms'],
  ['recognitionEndToAgentResponseMs', 'transcript_to_agent_p50_ms', 'transcript_to_agent_p95_ms'],
  ['recognitionSessionMs', 'recognition_session_p50_ms', 'recognition_session_p95_ms'],
  ['agentRequestMs', 'agent_request_p50_ms', 'agent_request_p95_ms'],
];

export function percentile(values, percentileValue) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const index = Math.max(0, Math.ceil(percentileValue / 100 * sorted.length) - 1);
  return sorted[index];
}

function getMetric(record, key) {
  const value = record?.[key];
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function getWer(record) {
  const wer = record?.wordErrorRate;
  if (!wer || typeof wer !== 'object') return null;
  const substitutions = Number(wer.substitutions);
  const insertions = Number(wer.insertions);
  const deletions = Number(wer.deletions);
  const referenceWordCount = Number(wer.referenceWordCount);
  if (![substitutions, insertions, deletions, referenceWordCount].every(Number.isFinite)
    || substitutions < 0 || insertions < 0 || deletions < 0 || referenceWordCount <= 0) return null;
  return { errors: substitutions + insertions + deletions, referenceWords: referenceWordCount };
}

export function normalizeExport(value, sourceFile = 'input.json') {
  const records = Array.isArray(value) ? value : Array.isArray(value?.results) ? value.results : [value];
  return records.filter((record) => record && typeof record === 'object').map((record) => {
    const metadata = record.fieldTest ?? record.metadata ?? {};
    const recognizer = record.recognizer || (record.firstTranscriptAfterMicMs !== undefined ? 'Gemini Live' : 'Browser SpeechRecognition');
    return {
      sourceFile,
      studyId: metadata.studyId || '',
      phraseId: metadata.phraseId || '',
      repeatNumber: metadata.repeatNumber ?? '',
      speakerPseudonym: metadata.speakerPseudonym || '',
      condition: metadata.condition || 'unknown',
      recognizer,
      language: record.language || '',
      expectedText: record.expectedText || '',
      recognizedText: record.recognizedText || '',
      wer: getWer(record),
      metrics: Object.fromEntries(METRICS.map(([key]) => [key, getMetric(record, key)]).filter(([, value]) => value !== null)),
      timestamp: record.timestamp || '',
    };
  });
}

export function summarizeRecords(records) {
  const groups = new Map();
  for (const record of records) {
    const key = [record.condition || 'unknown', record.recognizer || 'unknown'].join(' | ');
    if (!groups.has(key)) groups.set(key, { condition: record.condition || 'unknown', recognizer: record.recognizer || 'unknown', trials: 0, werErrors: 0, referenceWords: 0, metricValues: {} });
    const group = groups.get(key);
    group.trials += 1;
    if (record.wer) {
      group.werErrors += record.wer.errors;
      group.referenceWords += record.wer.referenceWords;
    }
    for (const [metric, value] of Object.entries(record.metrics || {})) {
      if (!group.metricValues[metric]) group.metricValues[metric] = [];
      if (Number.isFinite(value)) group.metricValues[metric].push(value);
    }
  }

  return [...groups.values()].map((group) => {
    const summary = {
      condition: group.condition,
      recognizer: group.recognizer,
      trials: group.trials,
      werTrials: group.referenceWords > 0 ? group.trialsWithWer ?? undefined : 0,
      pooledWerPct: group.referenceWords > 0 ? +(group.werErrors / group.referenceWords * 100).toFixed(2) : null,
      referenceWords: group.referenceWords,
      werErrors: group.werErrors,
    };
    for (const [metric, values] of Object.entries(group.metricValues)) {
      const prefix = ({
        firstTranscriptAfterMicMs: 'first_transcript',
        finalTranscriptAfterMicMs: 'final_transcript',
        transcriptToAgentResponseMs: 'transcript_to_agent',
        recognitionEndToAgentResponseMs: 'transcript_to_agent',
        recognitionSessionMs: 'recognition_session',
        agentRequestMs: 'agent_request',
      })[metric] || metric;
      summary[`${prefix}_samples`] = values.length;
      summary[`${prefix}_p50_ms`] = percentile(values, 50);
      summary[`${prefix}_p95_ms`] = percentile(values, 95);
    }
    return summary;
  }).sort((a, b) => a.condition.localeCompare(b.condition) || a.recognizer.localeCompare(b.recognizer));
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows) {
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [headers.join(','), ...rows.map((row) => headers.map((header) => csvCell(row[header])).join(','))].join('\n') + '\n';
}

async function main(args) {
  let csvPath = null;
  const inputs = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--csv') csvPath = args[++index];
    else inputs.push(args[index]);
  }
  if (!inputs.length) {
    console.error('Usage: node scripts/analyze-voice-benchmarks.mjs <export.json ...> [--csv summary.csv]');
    process.exitCode = 1;
    return;
  }

  const records = [];
  for (const inputPath of inputs) {
    const raw = await fs.readFile(inputPath, 'utf8');
    records.push(...normalizeExport(JSON.parse(raw), path.basename(inputPath)));
  }
  const summary = summarizeRecords(records);
  console.log(JSON.stringify({ inputFiles: inputs.length, exportedTrials: records.length, groups: summary }, null, 2));
  if (csvPath) {
    await fs.writeFile(csvPath, toCsv(summary), 'utf8');
    console.log(`Summary CSV written to ${csvPath}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`Voice benchmark analysis failed: ${error.message}`);
    process.exitCode = 1;
  });
}
