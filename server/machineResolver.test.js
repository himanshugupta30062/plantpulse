import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMachineNumber } from './machineResolver.js';

test('extracts numeric and spoken English machine numbers', () => {
  assert.equal(extractMachineNumber('Machine 1 is overheating'), 1);
  assert.equal(extractMachineNumber('Machine number one is overheating'), 1);
  assert.equal(extractMachineNumber('Machine won is vibrating'), 1);
  assert.equal(extractMachineNumber('Machine too has stopped'), 2);
  assert.equal(extractMachineNumber('Machine tree is noisy'), 3);
  assert.equal(extractMachineNumber('Machine for has a fault'), 4);
  assert.equal(extractMachineNumber('Machine five is offline'), 5);
});

test('extracts machine IDs and Hindi number variants', () => {
  assert.equal(extractMachineNumber('M-04 compressor fault'), 4);
  assert.equal(extractMachineNumber('मशीन नंबर चार में vibration है'), 4);
  assert.equal(extractMachineNumber('मशीन ५ बंद है'), 5);
});

test('does not infer a machine number from unrelated numbers', () => {
  assert.equal(extractMachineNumber('Temperature is 140 degrees'), null);
  assert.equal(extractMachineNumber('The pump is vibrating'), null);
});
