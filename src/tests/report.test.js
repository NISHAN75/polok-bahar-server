import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupStock, sumMoney } from '../utils/report.js';

describe('reports', () => {
  it('adds money without float errors', () => assert.equal(sumMoney([{ a: 0.1 }, { a: 0.2 }], 'a'), 0.3));
  it('groups stock by product and purity', () => {
    const product = { _id: 'p', nameEn: 'Ring', sku: 'R1' };
    const rows = groupStock([{ product, purity: '22K', netPoints: 960 }, { product, purity: '22K', netPoints: 960 }]);
    assert.deepEqual([rows.length, rows[0].pieces, rows[0].grams], [1, 2, 23.328]);
  });
});
