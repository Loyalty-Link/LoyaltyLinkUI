// QR codes contain only the public customer address, never account credentials.
export function customerIdFromQr(value, partnerAddresses = []) {
  if (typeof value !== 'string') return null;
  const address = value.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  const lower = address.toLowerCase();
  if (lower === '0x' + '0'.repeat(40)) return null;
  if (partnerAddresses.some((partner) => partner.toLowerCase() === lower)) return null;
  return address;
}
