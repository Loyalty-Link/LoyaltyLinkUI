const iterations = 600_000;
const encoder = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const bytes = (value) => Uint8Array.from(value.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
const associatedData = (record) => encoder.encode(`LoyaltyLink:1:${record.username}:${record.address.toLowerCase()}`);

function cryptography() {
  if (!globalThis.crypto?.subtle) throw new Error('Account encryption requires HTTPS or localhost.');
  return globalThis.crypto;
}

async function encryptionKey(password, salt) {
  const subtle = cryptography().subtle;
  const material = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function encryptAccountKey(username, address, key, password) {
  const crypto = cryptography();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const record = { version: 1, username, address, salt: hex(salt), iv: hex(iv) };
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: associatedData(record) },
    await encryptionKey(password, salt), encoder.encode(key),
  );
  return { ...record, ciphertext: hex(new Uint8Array(encrypted)) };
}

export async function decryptAccountKey(record, password) {
  const plain = await cryptography().subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(record.iv), additionalData: associatedData(record) },
    await encryptionKey(password, bytes(record.salt)), bytes(record.ciphertext),
  );
  return new TextDecoder().decode(plain);
}
