import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loginAccount, listAccounts, registerAccount, restoreAccount, unlockAccount } from '../src/accounts.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

const password = 'my-demo-password';

test('distinct customers, encrypted credentials and password protected login', async () => {
  const storage = memoryStorage();
  const alice = await registerAccount('Alice', password, undefined, storage);
  const bob = await registerAccount('Bob', password, undefined, storage);
  assert.notEqual(alice.account.address, bob.account.address);
  assert.equal(listAccounts(storage).length, 2);
  assert.equal(alice.record.ciphertext.length, 164);
  assert.notEqual(alice.record.salt, bob.record.salt);
  assert.notEqual(alice.record.iv, bob.record.iv);
  assert.equal((await loginAccount('ALICE', password, storage)).account.address, alice.account.address);
  await assert.rejects(loginAccount('alice', 'incorrect password', storage), /Incorrect password/);
  await assert.rejects(registerAccount('Alice', password, undefined, storage), /already exists/);
});

test('backup restores the same account on another device and rejects wrong passwords or tampering', async () => {
  const source = memoryStorage();
  const destination = memoryStorage();
  const original = await registerAccount('alice', password, undefined, source);
  const backup = JSON.stringify(original.record);
  await assert.rejects(restoreAccount(backup, 'wrong password', destination), /Incorrect password/);
  assert.equal(listAccounts(destination).length, 0);
  const restored = await restoreAccount(backup, password, destination);
  assert.equal(restored.account.address, original.account.address);
  await assert.rejects(unlockAccount({ ...original.record, username: 'bob' }, password), /Incorrect password/);
  await assert.rejects(restoreAccount(backup, password, destination), /already exists/);
});

test('partner import preserves the provisioned signing identity', async () => {
  const key = '0x' + '01'.padStart(64, '0');
  const account = await registerAccount('cafe', password, key, memoryStorage());
  assert.equal(account.account.address.toLowerCase(), '0x7e5f4552091a69125d5dfcb7b8c2659029395bdf');
  assert.ok(!JSON.stringify(account.record).includes(key));
});
