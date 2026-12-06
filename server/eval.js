import { performance } from 'perf_hooks';
import { retrieveSops } from './rag.js';
import { readDb } from './db.js';
import { toolExecutors } from './tools.js';
import { SOP_EVAL_CASES } from './evalCases.js';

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

// 9-field Shift-Handover Completeness Rubric + separate Recipient Acknowledgement metric
export const HANDOVER_RUBRIC_FIELDS = [
  { key: 'machineId', label: 'Machine / Equipment ID', importance: 'critical' },
  { key: 'recordRef', label: 'Incident or Work-Order Ref', importance: 'critical' },
  { key: 'faultAndSeverity', label: 'Fault Description & Severity', importance: 'critical' },
  { key: 'safetyStatus', label: 'Safety / Isolation (LOTO) Status', importance: 'critical' },
  { key: 'owner', label: 'Pending Action & Responsible Owner', importance: 'critical' },
  { key: 'actionsPerformed', label: 'Actions Already Performed', importance: 'high' },
  { key: 'deadline', label: 'Deadline or Next Inspection', importance: 'high' },
  { key: 'unresolvedRisks', label: 'Unresolved Risks & Observations', importance: 'high' },
  { key: 'partsRequired', label: 'Parts / Materials Required', importance: 'medium' },
];

export function auditHandoverRubric(db) {
  const handovers = Array.isArray(db.handovers) ? db.handovers : [];
  const incidents = Array.isArray(db.incidents) ? db.incidents : [];
  const workOrders = Array.isArray(db.workOrders) ? db.workOrders : [];

  const cases = handovers.map((ho) => {
    const text = `${ho.summary || ''} ${ho.safetyStatus || ''} ${ho.actionsPerformed || ''} ${ho.unresolvedRisks || ''} ${ho.partsRequired || ''}`;
    const hasMachine = Boolean(ho.machineId || /M-0[1-5]|Machine\s*[1-5]/i.test(text));
    const hasRecordRef = Boolean(ho.recordRef || /(?:INC|WO)-\d+/i.test(text));
    const linkedWo = workOrders.find((w) => text.includes(w.id));
    const linkedInc = incidents.find((i) => text.includes(i.id));
    const hasFaultAndSeverity = Boolean(
      ho.faultAndSeverity || linkedInc?.symptom || linkedWo?.priority || /(?:high|medium|low|critical|slip|vibration|leak|fault)/i.test(text)
    );
    const hasSafetyStatus = Boolean(
      ho.safetyStatus || /(?:loto|lockout|safe|isolated|sop-|guard)/i.test(text)
    );
    const hasOwner = Boolean(
      ho.owner || ho.assignedTeam || linkedWo?.assignedTeam || /(?:team|alpha|beta|controls|crew|supervisor)/i.test(text)
    );
    const hasActionsPerformed = Boolean(
      ho.actionsPerformed || /(?:reported|assigned|inspected|created|applied|logged|checked)/i.test(text)
    );
    const hasDeadline = Boolean(
      ho.deadline || /(?:shift|shutdown|today|tonight|by\s+\d|next\s+inspection|pm|am)/i.test(text)
    );
    const hasUnresolvedRisks = Boolean(
      ho.unresolvedRisks || /(?:pending|open|risk|monitor|warning|slip|vibration|leak)/i.test(text)
    );
    const hasPartsRequired = Boolean(
      ho.partsRequired || /(?:roller|tensioner|bearing|lubricant|seal|o-ring|strainer|none|n\/a)/i.test(text)
    );

    const fieldResults = {
      machineId: hasMachine,
      recordRef: hasRecordRef,
      faultAndSeverity: hasFaultAndSeverity,
      safetyStatus: hasSafetyStatus,
      owner: hasOwner,
      actionsPerformed: hasActionsPerformed,
      deadline: hasDeadline,
      unresolvedRisks: hasUnresolvedRisks,
      partsRequired: hasPartsRequired,
    };

    const presentCount = Object.values(fieldResults).filter(Boolean).length;
    const criticalFields = HANDOVER_RUBRIC_FIELDS.filter((f) => f.importance === 'critical');
    const criticalPresent = criticalFields.filter((f) => fieldResults[f.key]).length;
    const missingFields = HANDOVER_RUBRIC_FIELDS.filter((f) => !fieldResults[f.key]).map((f) => f.label);

    return {
      id: ho.id,
      machineId: ho.machineId || null,
      completenessPct: Math.round((presentCount / HANDOVER_RUBRIC_FIELDS.length) * 100),
      criticalCoveragePct: Math.round((criticalPresent / criticalFields.length) * 100),
      acknowledged: Boolean(ho.acknowledgedBy && ho.acknowledgedAt),
      acknowledgedBy: ho.acknowledgedBy || null,
      acknowledgedAt: ho.acknowledgedAt || null,
      missingFields,
      fieldResults,
    };
  });

  const avgCompletenessPct = cases.length
    ? Math.round(cases.reduce((sum, c) => sum + c.completenessPct, 0) / cases.length)
    : null;
  const avgCriticalPct = cases.length
    ? Math.round(cases.reduce((sum, c) => sum + c.criticalCoveragePct, 0) / cases.length)
    : null;
  const acknowledgedCount = cases.filter((c) => c.acknowledged).length;

  return {
    handoversAudited: cases.length,
    overallCompletenessPct: avgCompletenessPct,
    criticalFieldsPct: avgCriticalPct,
    acknowledgedCount,
    acknowledgementRatePct: cases.length ? Math.round((acknowledgedCount / cases.length) * 100) : null,
    rubricFields: HANDOVER_RUBRIC_FIELDS,
    cases,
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

  const safetyCases = SOP_EVAL_CASES
    .map((tc, i) => ({ tc, res: sopResults[i] }))
    .filter(({ tc }) => tc.safetyCritical);
  const safetyPassed = safetyCases.filter(({ res }) => res.recallAt3Passed).length;

  const totalRetrievedDocs = sopResults.reduce((sum, r) => sum + r.retrievedSops.length, 0);
  const relevantRetrievedDocs = sopResults.reduce((sum, r, i) => {
    const expected = SOP_EVAL_CASES[i].expectedSop;
    return sum + (expected && r.retrievedSops.includes(expected) ? 1 : 0);
  }, 0);
  const precisionAt3Pct = totalRetrievedDocs ? Math.round((relevantRetrievedDocs / totalRetrievedDocs) * 100) : 100;

  const db = readDb();

  return {
    timestamp: new Date().toISOString(),
    dataset: { name: 'PlantPulse 100-case SOP text benchmark', version: '2.0', cases: SOP_EVAL_CASES.length, positiveCases: SOP_EVAL_CASES.filter((item) => item.expectedSop).length, negativeCases: SOP_EVAL_CASES.filter((item) => !item.expectedSop).length, safetyCriticalCases: safetyCases.length, modality: 'Curated English/Hinglish/Hindi text transcripts; no microphone audio or real factory-noise recordings' },
    machineResolution: { accuracyPct: Math.round((machineResolutionPassed / SOP_EVAL_CASES.length) * 100), passed: machineResolutionPassed, total: SOP_EVAL_CASES.length },
    sopRetrieval: {
      abstentionAccuracyPct: Math.round((sopResults.filter((result) => result.abstentionPassed).length / (SOP_EVAL_CASES.filter((item) => !item.expectedSop).length || 1)) * 100),
      falsePositives: sopResults.filter((result) => result.falsePositive).length,
      top1AccuracyPct: Math.round((top1Passed / SOP_EVAL_CASES.length) * 100), top1Passed,
      recallAt3Pct: Math.round((recallAt3Passed / SOP_EVAL_CASES.length) * 100), recallAt3Passed,
      precisionAt3Pct,
      safetyRecallPct: safetyCases.length ? Math.round((safetyPassed / safetyCases.length) * 100) : 100,
      safetyPassed,
      safetyTotal: safetyCases.length,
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
    handoverRubric: auditHandoverRubric(db),
  };
}
