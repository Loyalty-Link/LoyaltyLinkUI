import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { encryptAccountKey, decryptAccountKey } from './accountCrypto.js';

const storageKey = 'loyaltylink:accounts:v1';
const validHex = (value, length) => typeof value === 'string' && value.length === length && /^[0-9a-f]+$/i.test(value);
const normalize = (name) => name.trim().toLowerCase();

function validateRecord(record) {
  if (!record || record.version !== 1 || typeof record.username !== 'string'
    || !/^[a-z0-9_.-]{3,40}$/.test(record.username)
    || !/^0x[0-9a-f]{40}$/i.test(record.address)
    || !validHex(record.salt, 32) || !validHex(record.iv, 24)
    || !validHex(record.ciphertext, 164)) throw new Error('Invalid account backup.');
  const { version, username, address, salt, iv, ciphertext } = record;
  return { version, username, address, salt, iv, ciphertext };
}

export function listAccounts(storage = localStorage) {
  const records = JSON.parse(storage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(records)) throw new Error('Invalid local account storage.');
  return records.map(validateRecord);
}

function saveAccount(record, storage) {
  const records = listAccounts(storage);
  if (records.some((entry) => entry.username === record.username)) throw new Error('This username already exists in this browser.');
  if (records.some((entry) => entry.address.toLowerCase() === record.address.toLowerCase())) throw new Error('This account is already stored in this browser.');
  storage.setItem(storageKey, JSON.stringify([...records, record]));
}

export async function registerAccount(username, password, privateKey, storage = localStorage) {
  username = normalize(username);
  if (!/^[a-z0-9_.-]{3,40}$/.test(username)) throw new Error('Use 3–40 letters, digits, dots, underscores or hyphens for your username.');
  if (password.length < 10) throw new Error('Use a password of at least 10 characters.');
  const key = privateKey || generatePrivateKey();
  if (!/^0x[0-9a-f]{64}$/i.test(key)) throw new Error('Invalid private key.');
  const account = privateKeyToAccount(key);
  const record = await encryptAccountKey(username, account.address, key, password);
  saveAccount(record, storage);
  return { username, account, record };
}

export async function unlockAccount(record, password) {
  validateRecord(record);
  try {
    const account = privateKeyToAccount(await decryptAccountKey(record, password));
    if (account.address.toLowerCase() !== record.address.toLowerCase()) throw new Error('Address mismatch');
    return { username: record.username, account, record };
  } catch {
    throw new Error('Incorrect password or damaged account backup.');
  }
}

export async function loginAccount(username, password, storage = localStorage) {
  const record = listAccounts(storage).find((entry) => entry.username === normalize(username));
  if (!record) throw new Error('Account not found in this browser. Restore its backup to sign in.');
  return unlockAccount(record, password);
}

export async function restoreAccount(json, password, storage = localStorage) {
  const record = validateRecord(JSON.parse(json));
  const session = await unlockAccount(record, password);
  saveAccount(record, storage);
  return session;
}

export function downloadBackup(record) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `loyaltylink-${record.username}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
