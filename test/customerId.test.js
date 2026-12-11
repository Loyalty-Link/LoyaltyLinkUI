import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customerIdFromQr } from '../src/customerId.js';

const customer = '0x7e5f4552091a69125d5dfcb7b8c2659029395bdf';
const cafe = '0x' + 'a'.repeat(40);

test('a customer QR contains a public address and preserves the scanned ID', () => {
  assert.equal(customerIdFromQr(customer, [cafe]), customer);
  assert.equal(customerIdFromQr(` ${customer} \n`, [cafe]), customer);
});

test('rejects non-address QR content, keys, zero and partner addresses', () => {
  for (const value of [null, '', 'https://example.com', 'ethereum:' + customer,
    '0x' + '1'.repeat(64), '0x' + '0'.repeat(40), cafe, '0x' + 'A'.repeat(40)]) {
    assert.equal(customerIdFromQr(value, [cafe]), null);
  }
});
