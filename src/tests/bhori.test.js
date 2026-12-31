import assert from 'node:assert/strict';
import { it } from 'node:test';
import { perGram } from '../utils/goldRate.js';
import { goldValue } from '../utils/weight.js';

it('prices from the bhori rate without gram rounding drift', () => {
  assert.equal(goldValue(960, 199454), 199454);
  assert.equal(goldValue(60, 199454), 12465.88);
  assert.equal(goldValue(10, 199454), 2077.65);
  assert.equal(goldValue(1, 199454), 207.76);
  assert.equal(perGram(199454), 17099.97);
});
