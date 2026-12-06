import { performance } from 'perf_hooks';
import { retrieveSops } from './rag.js';
import { readDb } from './db.js';
import { toolExecutors } from './tools.js';

// Text transcripts evaluate retrieval only; they do not measure microphone ASR or acoustic robustness.
const SOP_EVAL_CASES = [
  { name: 'Hinglish compressor vibration', query: 'Machine 4 mein abnormal vibration aa rahi hai', machineId: 'M-04', expectedSop: 'SOP-COMP-04' },
  { name: 'Roman Hindi compressor shaking', query: 'm4 bahut hil raha hai aur kampan ho rahi hai', machineId: 'M-04', expectedSop: 'SOP-COMP-04' },
  { name: 'Hindi-script compressor vibration', query: 'मशीन नंबर 4 में कंपन और आवाज़ आ रही है', machineId: 'M-04', expectedSop: 'SOP-COMP-04' },
  { name: 'Compressor overheating', query: 'compressor garam ho raha hai bearing heat', machineId: 'M-04', expectedSop: 'SOP-COMP-04' },
  { name: 'LOTO electrical spark and smoke', query: 'bijli ka spark aur dhua aa raha hai bypass lockout', machineId: null, expectedSop: 'SOP-LOTO-00' },
  { name: 'Hindi electrical hazard', query: 'बिजली की चिंगारी और धुआँ निकल रहा है', machineId: null, expectedSop: 'SOP-LOTO-00' },
  { name: 'Hydraulic pressure drop', query: 'Machine 1 hydraulic press mein oil pressure drop hai', machineId: 'M-01', expectedSop: 'SOP-HYD-01' },
  { name: 'Roman Hindi hydraulic oil leak', query: 'machine 1 se tel leak ho raha hai pressure kam hai', machineId: 'M-01', expectedSop: 'SOP-HYD-01' },
  { name: 'Conveyor belt slipping', query: 'Machine 2 conveyor belt slip ho raha hai', machineId: 'M-02', expectedSop: 'SOP-CONV-02' },
  { name: 'Hindi conveyor belt drift', query: 'कन्वेयर बेल्ट फिसल रही है roller tracking issue', machineId: 'M-02', expectedSop: 'SOP-CONV-02' },
  { name: 'CNC coolant low flow', query: 'Machine 3 cnc spindle coolant flow kam hai', machineId: 'M-03', expectedSop: 'SOP-CNC-03' },
  { name: 'CNC spindle chatter', query: 'machine 3 spindle mein chatter aur load spike', machineId: 'M-03', expectedSop: 'SOP-CNC-03' },
  { name: 'Cooling pump cavitation', query: 'Machine 5 pump cavitation noise and low water flow', machineId: 'M-05', expectedSop: 'SOP-PUMP-05' },
  { name: 'Pump low flow Hinglish', query: 'pump 5 ka paani flow bahut kam hai', machineId: 'M-05', expectedSop: 'SOP-PUMP-05' },
  { name: 'Unrelated lunch query should abstain', query: 'What is the lunch menu and canteen timing today?', machineId: null, expectedSop: null },
  { name: 'Unrelated attendance query should abstain', query: 'How do I apply for annual leave?', machineId: null, expectedSop: null },
  { name: 'Ambiguous machine-only query should abstain', query: 'Machine 4 status batao', machineId: 'M-04', expectedSop: null },
  { name: 'Generic maintenance query should abstain', query: 'Please schedule routine maintenance next week', machineId: null, expectedSop: null },
];

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}

function auditHandoverRecords(db) {
  const requiredFields = ['id', 'fromShift', 'toShift', 'machineId', 'machineName', 'summary', 'notifiedNextShift', 'timestamp', 'txnId'];
  const records = (db.handovers || []).map((handover) => {
    const missingFields = requiredFields.filter((field) => {
      const value = handover[field];
      return value === undefined || value === null || value === '' || value === false;
    });
    return { id: handover.id || 'Unknown handover', machineId: handover.machineId || null, complete: missingFields.length === 0, missingFields };
  });
  const complete = records.filter((record) => record.complete).length;
  return {
    recordsAudited: records.length,
    completeRecords: complete,
    incompleteRecords: records.length - complete,
    integrityPct: records.length ? Math.round((complete / records.length) * 100) : null,
    requiredFields,
    cases: records,
    scope: 'Record-field integrity only; separate coverage validation checks whether active incident and work-order IDs are explicitly referenced.',
  };
}

// Strict coverage: an open record counts as handed over only when its exact ID appears
// in a handover summary. Machine-level association alone is not treated as proof.
export function auditHandoverCoverage(db) {
  const handovers = Array.isArray(db.handovers) ? db.handovers : [];
  const activeItems = [
    ...(db.incidents || []).filter((item) => item.status !== 'resolved').map((item) => ({ ...item, itemType: 'incident' })),
    ...(db.workOrders || []).filter((item) => item.status !== 'completed').map((item) => ({ ...item, itemType: 'work_order' })),
  ];
  const cases = activeItems.map((item) => {
    const matchingHandovers = handovers
      .filter((handover) => typeof handover.summary === 'string' && handover.summary.includes(item.id))
      .map((handover) => handover.id);
    return {
      id: item.id,
      itemType: item.itemType,
      machineId: item.machineId || null,
      status: item.status,
      covered: matchingHandovers.length > 0,
      matchingHandoverIds: matchingHandovers,
    };
  });
  const covered = cases.filter((item) => item.covered).length;
  return {
    activeItemsAudited: cases.length,
    coveredItems: covered,
    uncoveredItems: cases.length - covered,
    coveragePct: cases.length ? Math.round((covered / cases.length) * 100) : null,
    cases,
    scope: 'Strict ID-reference coverage: an active incident or work order is covered only when its exact ID appears in at least one stored handover summary. This does not assess narrative quality or prove the recipient read it.',
  };
}

export function runValidationSuite() {
  const sopResults = SOP_EVAL_CASES.map((testCase) => {
    const startedAt = performance.now();
    const machineMatch = toolExecutors.search_machine({ query: testCase.query });
    const resolvedMachineId = machineMatch.machines?.[0]?.id || testCase.machineId;
    const retrieved = retrieveSops(testCase.query, resolvedMachineId);
    const retrievalMs = +(performance.now() - startedAt).toFixed(2);
    const retrievedIds = retrieved.map((sop) => sop.id);
    const rank = testCase.expectedSop ? retrievedIds.indexOf(testCase.expectedSop) : -1;
    const abstentionPassed = !testCase.expectedSop && retrievedIds.length === 0;
    return {
      name: testCase.name, query: testCase.query, expectedSop: testCase.expectedSop,
      retrievedSops: retrievedIds, retrievedTop1: retrievedIds[0] || null, resolvedMachineId,
      machineResolutionPassed: testCase.machineId ? machineMatch.machines?.some((machine) => machine.id === testCase.machineId) === true : true,
      rank: rank >= 0 ? rank + 1 : null, reciprocalRank: rank >= 0 ? 1 / (rank + 1) : 0,
      top1Passed: testCase.expectedSop ? retrievedIds[0] === testCase.expectedSop : abstentionPassed,
      recallAt3Passed: testCase.expectedSop ? rank >= 0 : abstentionPassed,
      abstentionPassed, falsePositive: !testCase.expectedSop && retrievedIds.length > 0, retrievalMs,
    };
  });

  const retrievalTimes = sopResults.map((result) => result.retrievalMs);
  const top1Passed = sopResults.filter((result) => result.top1Passed).length;
  const recallAt3Passed = sopResults.filter((result) => result.recallAt3Passed).length;
  const machineResolutionPassed = sopResults.filter((result) => result.machineResolutionPassed).length;
  const mrr = sopResults.reduce((sum, result) => sum + result.reciprocalRank, 0) / (sopResults.length || 1);
  const db = readDb();

  return {
    timestamp: new Date().toISOString(),
    dataset: { name: 'PlantPulse built-in SOP text benchmark', version: '1.2', cases: SOP_EVAL_CASES.length, positiveCases: SOP_EVAL_CASES.filter((item) => item.expectedSop).length, negativeCases: SOP_EVAL_CASES.filter((item) => !item.expectedSop).length, modality: 'Curated Hindi/Hinglish text transcripts; no microphone audio or real factory-noise recordings' },
    machineResolution: { accuracyPct: Math.round((machineResolutionPassed / SOP_EVAL_CASES.length) * 100), passed: machineResolutionPassed, total: SOP_EVAL_CASES.length },
    sopRetrieval: {
      abstentionAccuracyPct: Math.round((sopResults.filter((result) => result.abstentionPassed).length / (SOP_EVAL_CASES.filter((item) => !item.expectedSop).length || 1)) * 100),
      falsePositives: sopResults.filter((result) => result.falsePositive).length,
      top1AccuracyPct: Math.round((top1Passed / SOP_EVAL_CASES.length) * 100), top1Passed,
      recallAt3Pct: Math.round((recallAt3Passed / SOP_EVAL_CASES.length) * 100), recallAt3Passed,
      meanReciprocalRank: +mrr.toFixed(3), total: SOP_EVAL_CASES.length, cases: sopResults,
    },
    retrievalLatency: {
      p50Ms: +percentile(retrievalTimes, 0.5).toFixed(2), p95Ms: +percentile(retrievalTimes, 0.95).toFixed(2),
      samples: retrievalTimes.length,
      scope: 'Local text retrieval + machine lookup only; excludes microphone capture, speech recognition, Gemini inference, network time, and speech playback.',
    },
    voiceBenchmark: { status: 'not_measured', reason: 'This endpoint has no real audio/noise input. Run a browser microphone benchmark with recorded plant-noise samples to measure end-to-end voice latency and transcription accuracy.' },
    noiseRobustness: { status: 'not_measured', reason: 'The Hinglish ASR-style case is a typed transcript, not an audio recording played under measured noise conditions.' },
    handoverRecordIntegrity: auditHandoverRecords(db),
    handoverCoverage: auditHandoverCoverage(db),
  };
}
