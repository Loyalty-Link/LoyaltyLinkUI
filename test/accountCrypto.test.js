import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encryptAccountKey, decryptAccountKey } from '../src/accountCrypto.js';

const privateKey = '0x' + '01'.padStart(64, '0');
const address = '0x7e5f4552091a69125d5dfcb7b8c2659029395bdf';
const password = 'a-demo-password';

test('encrypted account key can be recovered, uses random salt and IV, and never stores the plaintext', async () => {
  const record = await encryptAccountKey('alice', address, privateKey, password);
  const other = await encryptAccountKey('alice', address, privateKey, password);
  assert.notEqual(record.salt, other.salt);
  assert.notEqual(record.iv, other.iv);
  assert.equal(record.ciphertext.length, 164);
  assert.ok(!JSON.stringify(record).includes(privateKey));
  assert.equal(await decryptAccountKey(JSON.parse(JSON.stringify(record)), password), privateKey);
});

test('wrong passwords and tampered identity metadata or ciphertext are rejected', async () => {
  const record = await encryptAccountKey('alice', address, privateKey, password);
  await assert.rejects(decryptAccountKey(record, 'wrong password'));
  await assert.rejects(decryptAccountKey({ ...record, username: 'bob' }, password));
  await assert.rejects(decryptAccountKey({ ...record, address: '0x' + '2'.repeat(40) }, password));
  const ciphertext = (record.ciphertext[0] === '0' ? '1' : '0') + record.ciphertext.slice(1);
  await assert.rejects(decryptAccountKey({ ...record, ciphertext }, password));
});
