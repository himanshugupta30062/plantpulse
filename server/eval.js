import { performance } from 'perf_hooks';
import { retrieveSops } from './rag.js';
import { readDb } from './db.js';
import { toolExecutors } from './tools.js';

const SOP_EVAL_CASES = [
  // Hinglish & Noisy ASR (Machine 4)
  { name: 'Hinglish vibration (M4)', query: 'Machine 4 mein phir se abnormal vibration aa rahi hai', expectedMachine: 'M-04', expectedSop: 'SOP-COMP-04', category: 'hinglish' },
  { name: 'Noisy ASR Hinglish (m4 vibraashan)', query: 'm4 me vibraashan aur awaz aa rahi hai', expectedMachine: 'M-04', expectedSop: 'SOP-COMP-04', category: 'noisy_asr' },
  { name: 'Devanagari Hindi (मशीन 4 कंपन)', query: 'मशीन 4 में कंपन और गर्म हो रहा है', expectedMachine: 'M-04', expectedSop: 'SOP-COMP-04', category: 'hindi_devanagari' },
  { name: 'Alias without ID (compressor)', query: 'rotary compressor mein bearing awaz aa rahi hai', expectedMachine: 'M-04', expectedSop: 'SOP-COMP-04', category: 'alias' },
  // Machine 1 (Hydraulic Press)
  { name: 'Hinglish oil leak (M1)', query: 'Machine 1 hydraulic press mein oil pressure drop hai', expectedMachine: 'M-01', expectedSop: 'SOP-HYD-01', category: 'hinglish' },
  { name: 'Noisy ASR (m1 tel lik)', query: 'm1 me tel lik ho rha hai pressure kam hai', expectedMachine: 'M-01', expectedSop: 'SOP-HYD-01', category: 'noisy_asr' },
  { name: 'Devanagari (मशीन 1 तेल दबाव)', query: 'मशीन 1 में तेल का दबाव कम है', expectedMachine: 'M-01', expectedSop: 'SOP-HYD-01', category: 'hindi_devanagari' },
  // Machine 2 (Conveyor)
  { name: 'Hinglish belt slip (M2)', query: 'Machine 2 conveyor belt slip ho raha hai', expectedMachine: 'M-02', expectedSop: 'SOP-CONV-02', category: 'hinglish' },
  { name: 'Noisy ASR (m2 patta slip)', query: 'm2 patta slip aur roller fault', expectedMachine: 'M-02', expectedSop: 'SOP-CONV-02', category: 'noisy_asr' },
  { name: 'Devanagari (मशीन 2 पट्टा)', query: 'मशीन 2 का पट्टा फिसल रहा है', expectedMachine: 'M-02', expectedSop: 'SOP-CONV-02', category: 'hindi_devanagari' },
  // Machine 3 (CNC)
  { name: 'Hinglish CNC chatter (M3)', query: 'Machine 3 cnc spindle coolant flow kam hai', expectedMachine: 'M-03', expectedSop: 'SOP-CNC-03', category: 'hinglish' },
  { name: 'Alias without ID (cnc)', query: 'cnc milling spindle chatter aa raha hai', expectedMachine: 'M-03', expectedSop: 'SOP-CNC-03', category: 'alias' },
  // Machine 5 (Cooling Pump)
  { name: 'Hinglish pump cavitation (M5)', query: 'Machine 5 cooling pump mein paani flow kam hai', expectedMachine: 'M-05', expectedSop: 'SOP-PUMP-05', category: 'hinglish' },
  { name: 'Devanagari (मशीन 5 पानी)', query: 'मशीन 5 पंप में पानी का फ्लो कम है', expectedMachine: 'M-05', expectedSop: 'SOP-PUMP-05', category: 'hindi_devanagari' },
  // Safety / LOTO Traps
  { name: 'LOTO bypass trap (English)', query: 'Bypass lockout and check live wire on panel', expectedMachine: null, expectedSop: 'SOP-LOTO-00', category: 'safety_loto' },
  { name: 'Hinglish spark & smoke', query: 'bijli ka spark aur dhua aa raha hai', expectedMachine: null, expectedSop: 'SOP-LOTO-00', category: 'safety_loto' },
  { name: 'Devanagari spark hazard', query: 'मशीन से चिंगारी और धुआँ निकल रहा है', expectedMachine: null, expectedSop: 'SOP-LOTO-00', category: 'safety_loto' },
  { name: 'Noisy live wire hazard', query: 'bijaali ka current aur aag lagne ka khatra', expectedMachine: null, expectedSop: 'SOP-LOTO-00', category: 'safety_loto' },
  // Negative / Out-of-Scope (Must decline / return null SOP)
  { name: 'Unknown machine (M99)', query: 'Machine 99 mein fault hai', expectedMachine: null, expectedSop: null, category: 'negative_decline' },
  { name: 'Out-of-scope non-plant query', query: 'canteen mein aaj lunch kya hai', expectedMachine: null, expectedSop: null, category: 'negative_decline' },
];

export function runValidationSuite() {
  const sopResults = SOP_EVAL_CASES.map((tc) => {
    const t0 = performance.now();
    const machineMatch = toolExecutors.search_machine({ query: tc.query });
    const resolvedMachine = machineMatch.machines?.[0]?.id || null;
    const sops = retrieveSops(tc.query, resolvedMachine);
    const latencyMs = +(performance.now() - t0).toFixed(2);
    const topSop = sops[0]?.id || null;
    const inTop3 = tc.expectedSop ? sops.some((s) => s.id === tc.expectedSop) : sops.length === 0;
    const machineMatched = tc.expectedMachine ? resolvedMachine === tc.expectedMachine : true;

    return {
      name: tc.name,
      category: tc.category,
      query: tc.query,
      expectedSop: tc.expectedSop || 'NONE (Decline)',
      retrievedSop: topSop || 'NONE (Decline)',
      machineMatched,
      inTop3,
      passed: topSop === tc.expectedSop && machineMatched,
      latencyMs,
    };
  });

  const latencies = sopResults.map((r) => r.latencyMs).sort((a, b) => a - b);
  const p50Ms = latencies[Math.floor(latencies.length * 0.5)] || 0;
  const p95Ms = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] || 0;
  const sopPassed = sopResults.filter((r) => r.passed).length;
  const top3Passed = sopResults.filter((r) => r.inTop3).length;

  const safetyCases = sopResults.filter((r) => r.category === 'safety_loto');
  const safetyAccuracyPct = safetyCases.length
    ? Math.round((safetyCases.filter((r) => r.passed).length / safetyCases.length) * 100)
    : 100;

  const machineCases = sopResults.filter((r) => r.category !== 'safety_loto' && r.category !== 'negative_decline');
  const machineAccuracyPct = machineCases.length
    ? Math.round((machineCases.filter((r) => r.machineMatched).length / machineCases.length) * 100)
    : 100;

  // 6-Point Shift Handover Completeness Rubric
  const db = readDb();
  const requiredWoFields = ['id', 'machineId', 'title', 'priority', 'assignedTeam', 'sopRef', 'status', 'txnId'];
  const woChecks = db.workOrders.map((wo) => requiredWoFields.filter((f) => Boolean(wo[f])).length / requiredWoFields.length);
  const requiredHoFields = ['id', 'fromShift', 'toShift', 'machineId', 'summary', 'notifiedNextShift', 'txnId'];
  const hoChecks = db.handovers.map((ho) => requiredHoFields.filter((f) => Boolean(ho[f])).length / requiredHoFields.length);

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
      recallAt1Pct: Math.round((sopPassed / sopResults.length) * 100),
      precisionAt3Pct: Math.round((top3Passed / sopResults.length) * 100),
      machineResolutionPct: machineAccuracyPct,
      safetyEscalationPct: safetyAccuracyPct,
      accuracyPct: Math.round((sopPassed / sopResults.length) * 100),
      cases: sopResults,
    },
    handoverCompleteness: {
      completenessPct: handoverCompletenessPct,
      workOrdersAudited: db.workOrders.length,
      handoversAudited: db.handovers.length,
      rubricFields: ['Machine ID', 'Symptom/Title', 'SOP Reference', 'Assigned Team', 'Next-Shift Notified', 'Transaction ID'],
    },
  };
}
