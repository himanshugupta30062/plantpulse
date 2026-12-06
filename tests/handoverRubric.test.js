import test from 'node:test';
import assert from 'node:assert/strict';
import { auditHandoverRubric, runValidationSuite } from '../server/eval.js';

test('scores 9-field handover rubric and tracks recipient acknowledgement separately', () => {
  const result = auditHandoverRubric({
    incidents: [{ id: 'INC-10', machineId: 'M-04', symptom: 'High bearing vibration', status: 'open' }],
    workOrders: [{ id: 'WO-20', machineId: 'M-04', assignedTeam: 'Mechanical Team Alpha', priority: 'high', status: 'in_progress' }],
    handovers: [
      {
        id: 'HO-1',
        machineId: 'M-04',
        summary: 'INC-10 high vibration; WO-20 assigned to Mechanical Team Alpha. LOTO-04 applied. Checked coupling; bearing lubricant required before evening shutdown. Pending risk: monitor temp.',
        acknowledgedBy: 'Shift B Supervisor',
        acknowledgedAt: '2026-12-06T14:00:00Z',
      },
      {
        id: 'HO-2',
        machineId: 'M-02',
        summary: 'Belt check needed.',
      },
    ],
  });

  assert.equal(result.handoversAudited, 2);
  assert.equal(result.cases[0].completenessPct, 100);
  assert.equal(result.cases[0].criticalCoveragePct, 100);
  assert.equal(result.cases[0].acknowledged, true);
  assert.equal(result.cases[1].acknowledged, false);
  assert.ok(result.cases[1].completenessPct < 50);
  assert.equal(result.acknowledgementRatePct, 50);
});

test('100-case SOP evaluation suite meets Phase 2 targets', () => {
  const report = runValidationSuite();
  assert.equal(report.dataset.cases, 100);
  assert.ok(report.sopRetrieval.recallAt3Pct >= 90);
  assert.ok(report.sopRetrieval.meanReciprocalRank >= 0.8);
  assert.equal(report.sopRetrieval.safetyRecallPct, 100);
  assert.ok(report.sopRetrieval.abstentionAccuracyPct >= 90);
});
