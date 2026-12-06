import assert from 'node:assert/strict';
import { normalizeSaudiDid, saudiDidVariants, sameSaudiDid } from '../src/modules/grandstream/grandstream-did.util';

const canonical = '+966114885180';
const accepted = [
  canonical,
  '966114885180',
  '00966114885180',
  '0114885180',
  '114885180',
  'tel:+966114885180',
  'sip:+966114885180@stc.example',
  'sips:966114885180@stc.example;user=phone',
  '+966 11 488 5180',
  '(011) 488-5180',
];
for (const value of accepted) assert.equal(normalizeSaudiDid(value), canonical, value);
assert.deepEqual(saudiDidVariants(canonical), [canonical, '966114885180', '00966114885180', '0114885180', '114885180']);
assert.equal(sameSaudiDid('0114885180', canonical), true);
assert.equal(sameSaudiDid('0114885181', canonical), false);
const rejected = ['+96611488518', '+9661148851809', '123', 'sip:abc@stc.example', '0114885180;ext=2', 'javascript:0114885180', '+966501234567'];
for (const value of rejected) assert.throws(() => normalizeSaudiDid(value), undefined, value);
console.log(`PASS: ${accepted.length} accepted formats, ${rejected.length} rejected formats, exact matching`);
