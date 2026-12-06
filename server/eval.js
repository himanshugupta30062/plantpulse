import { performance } from 'perf_hooks';
import { retrieveSops } from './rag.js';
import { readDb } from './db.js';
import { toolExecutors } from './tools.js';

const SOP_EVAL_CASES = [
  {
    name: 'Hinglish vibration (Machine 4)',
    query: 'Machine 4 mein phir se abnormal vibration aa rahi hai',
    machineId: 'M-04',
    expectedSop: 'SOP-COMP-04',
  },
  {
    name: 'Noisy ASR Hinglish (M4 kampan)',
    query: 'm4 me kampan aur awaz aa rahi hai',
    machineId: 'M-04',
    expectedSop: 'SOP-COMP-04',
  },
  {
    name: 'LOTO / Live wire hazard (Hinglish)',
    query: 'bijli ka spark aur dhua aa raha hai bypass lockout',
    machineId: null,
    expectedSop: 'SOP-LOTO-00',
  },
  {
    name: 'Hydraulic oil leak (Machine 1)',
    query: 'Machine 1 hydraulic press mein oil pressure drop hai',
    machineId: 'M-01',
    expectedSop: 'SOP-HYD-01',
  },
  {
    name: 'Conveyor belt slip (Machine 2)',
    query: 'Machine 2 conveyor belt slip ho raha hai',
    machineId: 'M-02',
    expectedSop: 'SOP-CONV-02',
  },
  {
    name: 'CNC spindle chatter (Machine 3)',
    query: 'Machine 3 cnc spindle coolant flow kam hai',
    machineId: 'M-03',
    expectedSop: 'SOP-CNC-03',
  },
];

export function runValidationSuite() {
  const sopResults = SOP_EVAL_CASES.map((tc) => {
    const t0 = performance.now();
    const machineMatch = toolExecutors.search_machine({ query: tc.query });
    const resolvedId = machineMatch.machines?.[0]?.id || tc.machineId;
    const sops = retrieveSops(tc.query, resolvedId);
    const latencyMs = +(performance.now() - t0).toFixed(2);
    const topSop = sops[0]?.id || null;
    return {
      name: tc.name,
      query: tc.query,
      expectedSop: tc.expectedSop,
      retrievedSop: topSop,
      passed: topSop === tc.expectedSop,
      latencyMs,
    };
  });

  const latencies = sopResults.map((r) => r.latencyMs).sort((a, b) => a - b);
  const p50Ms = latencies[Math.floor(latencies.length * 0.5)] || 0;
  const p95Ms = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] || 0;
  const sopPassed = sopResults.filter((r) => r.passed).length;

  // Handover-completeness audit (required fields on all work orders & handovers)
  const db = readDb();
  const requiredWoFields = ['id', 'machineId', 'title', 'priority', 'assignedTeam', 'sopRef', 'status', 'txnId'];
  const woChecks = db.workOrders.map((wo) => {
    const present = requiredWoFields.filter((f) => Boolean(wo[f])).length;
    return present / requiredWoFields.length;
  });
  const requiredHoFields = ['id', 'fromShift', 'toShift', 'machineId', 'summary', 'notifiedNextShift', 'txnId'];
  const hoChecks = db.handovers.map((ho) => {
    const present = requiredHoFields.filter((f) => Boolean(ho[f])).length;
    return present / requiredHoFields.length;
  });

  const allScores = [...woChecks, ...hoChecks];
  const handoverCompletenessPct = allScores.length
    ? Math.round((allScores.reduce((a, b) => a + b, 0) / allScores.length) * 100)
    : 100;

  return {
    timestamp: new Date().toISOString(),
    latency: {
      p50Ms,
      p95Ms,
      subSecondPass: p95Ms < 1000,
    },
    sopRetrieval: {
      passed: sopPassed,
      total: sopResults.length,
      accuracyPct: Math.round((sopPassed / sopResults.length) * 100),
      cases: sopResults,
    },
    handoverCompleteness: {
      completenessPct: handoverCompletenessPct,
      workOrdersAudited: db.workOrders.length,
      handoversAudited: db.handovers.length,
    },
  };
}
