import assert from 'node:assert/strict';
import { boundedCloudReads } from '../src/utils/boundedCloudReads';
let pending = 0, peak = 0;
const inputs = [...Array(76).keys()];
const output = await boundedCloudReads(inputs, async n => {
  peak = Math.max(peak, ++pending);
  await Promise.resolve();
  pending--;
  return n * 2;
});
assert.deepEqual(output, inputs.map(n => n * 2));
assert.equal(peak, 8);
let started = 0;
await assert.rejects(boundedCloudReads(inputs, async () => { started++; throw new Error('resource-exhausted'); }), /resource-exhausted/);
assert.equal(started, 8);
console.log('76 reads preserve order, max eight in flight, no more groups start after a quota failure');
