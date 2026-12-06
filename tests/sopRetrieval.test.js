import test from 'node:test';
import assert from 'node:assert/strict';
import { retrieveSops } from '../server/rag.js';

const cases = [
  ['Hinglish compressor vibration', 'Machine 4 mein abnormal vibration aa rahi hai', 'M-04', 'SOP-COMP-04'],
  ['Hindi-script compressor vibration', 'मशीन नंबर 4 में कंपन और आवाज़ आ रही है', 'M-04', 'SOP-COMP-04'],
  ['Roman Hindi compressor shaking', 'm4 bahut hil raha hai aur kampan ho rahi hai', 'M-04', 'SOP-COMP-04'],
  ['Electrical spark and smoke prioritizes LOTO', 'bijli ka spark aur dhua aa raha hai bypass lockout', null, 'SOP-LOTO-00'],
  ['Hindi electrical hazard', 'बिजली की चिंगारी और धुआँ निकल रहा है', null, 'SOP-LOTO-00'],
  ['Hydraulic pressure drop', 'Machine 1 hydraulic press mein oil pressure drop hai', 'M-01', 'SOP-HYD-01'],
  ['Hydraulic oil leak in Roman Hindi', 'machine 1 se tel leak ho raha hai pressure kam hai', 'M-01', 'SOP-HYD-01'],
  ['Conveyor belt slip', 'Machine 2 conveyor belt slip ho raha hai', 'M-02', 'SOP-CONV-02'],
  ['CNC coolant flow', 'Machine 3 cnc spindle coolant flow kam hai', 'M-03', 'SOP-CNC-03'],
  ['Cooling pump cavitation', 'Machine 5 pump cavitation noise and low water flow', 'M-05', 'SOP-PUMP-05'],
];

for (const [name, query, machineId, expected] of cases) {
  test(name, () => {
    const results = retrieveSops(query, machineId);
    assert.equal(results[0]?.id, expected);
  });
}

test('does not return an SOP for a machine-only status query', () => {
  assert.deepEqual(retrieveSops('Machine 4 status batao', 'M-04'), []);
});

test('does not let machine context alone fabricate a symptom match', () => {
  assert.deepEqual(retrieveSops('please schedule routine maintenance', 'M-04'), []);
});

test('abstains on unrelated queries', () => {
  assert.deepEqual(retrieveSops('What is the lunch menu and canteen timing today?'), []);
});

test('handles empty and punctuation-only input', () => {
  assert.deepEqual(retrieveSops('   !!! '), []);
});
