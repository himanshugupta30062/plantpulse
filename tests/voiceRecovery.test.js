import test from 'node:test';
import assert from 'node:assert/strict';
import { extractStructuredIntent } from '../server/intentExtractor.js';
import { retrieveSops } from '../server/rag.js';
import { handleAgentTurn } from '../server/agent.js';

test('Phase 6: extracts structured intent for Machine 1 is overheating and retrieves SOP-HYD-01 (not SOP-COMP-04)', () => {
  const ext = extractStructuredIntent('Machine 1 is overheating');
  assert.equal(ext.machine_number, 1);
  assert.equal(ext.machine_id, 'M-01');
  assert.equal(ext.fault, 'overheating');
  assert.equal(ext.language, 'en');
  assert.deepEqual(ext.missing_fields, []);

  const sops = retrieveSops('Machine 1 is overheating', ext.machine_id);
  assert.equal(sops[0]?.id, 'SOP-HYD-01');
});

test('Phase 6: identifies spoken Machine one with abnormal vibration', () => {
  const ext = extractStructuredIntent('Machine one has abnormal vibration');
  assert.equal(ext.machine_number, 1);
  assert.equal(ext.machine_id, 'M-01');
  assert.equal(ext.fault, 'abnormal vibration');
});

test('Phase 6: identifies Machine 4 making unusual noise', () => {
  const ext = extractStructuredIntent('Machine 4 is making unusual noise');
  assert.equal(ext.machine_number, 4);
  assert.equal(ext.machine_id, 'M-04');
  assert.equal(ext.fault, 'unusual noise');
});

test('Phase 6: resolves Compressor is overheating to M-04', () => {
  const ext = extractStructuredIntent('Compressor is overheating');
  assert.equal(ext.machine_number, 4);
  assert.equal(ext.machine_name, 'Rotary Compressor Unit 4');
  assert.equal(ext.fault, 'overheating');
});

test('Phase 6: identifies Machine 2 has stopped', () => {
  const ext = extractStructuredIntent('Machine 2 has stopped');
  assert.equal(ext.machine_number, 2);
  assert.equal(ext.machine_id, 'M-02');
  assert.equal(ext.fault, 'stopped');
});

test('Phase 6: classifies status query for Machine 3', () => {
  const ext = extractStructuredIntent('What is the status of Machine 3?');
  assert.equal(ext.machine_number, 3);
  assert.equal(ext.intent, 'check_status');
});

test('Phase 6: preserves machine_number from sessionContext without re-asking', () => {
  const ext = extractStructuredIntent('It is overheating now', { machineId: 'M-01' });
  assert.equal(ext.machine_number, 1);
  assert.equal(ext.fault, 'overheating');
  assert.deepEqual(ext.missing_fields, []);
});

test('Phase 6: Machine 1 is fine now clears pending confirmation and creates no work order', async () => {
  const turn1 = await handleAgentTurn({ message: 'Machine 1 is overheating.' });
  assert.equal(turn1.machineId, 'M-01');
  assert.ok(turn1.pendingAction?.confirmationId);

  const turn2 = await handleAgentTurn({
    message: 'Machine 1 is fine now',
    sessionContext: { confirmationId: turn1.pendingAction.confirmationId, machineId: 'M-01' },
  });
  assert.equal(turn2.pendingAction, null);
  assert.match(turn2.reply, /fine now/i);
});
