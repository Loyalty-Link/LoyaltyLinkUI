import { createPublicClient, createWalletClient, defineChain, http } from 'viem';

export const addressEquals = (left, right) => left?.toLowerCase() === right?.toLowerCase();

export function euros(cents) {
  return `€${(cents / 100n).toLocaleString('en-IE')}.${String(cents % 100n).padStart(2, '0')}`;
}

export function wholePoints(input) {
  return /^\d{1,12}$/.test(input) ? BigInt(input) : 0n;
}

export function priceInCents(input) {
  const [whole, fraction = ''] = input.trim().replace(',', '.').split('.');
  if (!/^\d{1,9}([.,]\d{1,2})?$/.test(input.trim())) return 0n;
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function routeKey(from, to) {
  return `${from.id}:${to.id}`;
}

export async function connectLedger() {
  const response = await fetch('/config/loyalty.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('The deployment configuration is unavailable.');
  const config = await response.json();
  const endpoint = new URL('/rpc', window.location.origin).href;
  const chain = defineChain({
    id: config.chainId,
    name: 'LoyaltyLink Local',
    nativeCurrency: { name: 'Test Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [endpoint] } },
  });
  const client = createPublicClient({ chain, transport: http(endpoint) });
  const contract = { address: config.address, abi: config.abi };

  async function read(functionName, args, blockNumber) {
    return client.readContract({ ...contract, functionName, args, blockNumber });
  }

  async function readState() {
    // Read every field at the same block so the amounts match the audit trail.
    const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
    if (blockNumber < BigInt(config.deploymentBlock)) {
      throw new Error('The local chain has restarted. Reload the page after deploying the contract.');
    }
    const routes = config.partners.flatMap((from) =>
      config.partners.filter((to) => to.id !== from.id).map((to) => ({ from, to })),
    );
    const [partners, exchanges, logs] = await Promise.all([
      Promise.all(config.partners.map(async (partner) => {
        const [balance, redemptionValue] = await Promise.all([
          read('balanceOf', [config.customer, partner.address], blockNumber),
          read('redemptionCentsPerPoint', [partner.address], blockNumber),
        ]);
        return { ...partner, balance, redemptionValue };
      })),
      Promise.all(routes.map(async ({ from, to }) => {
        const args = [from.address, to.address];
        const [[numerator, denominator], obligation] = await Promise.all([
          read('rateOf', args, blockNumber),
          read('obligationOf', args, blockNumber),
        ]);
        return [routeKey(from, to), { numerator, denominator, obligation, from, to }];
      })),
      client.getContractEvents({
        ...contract, fromBlock: BigInt(config.deploymentBlock), toBlock: blockNumber, strict: true,
      }),
    ]);
    const purchases = await Promise.all(logs.filter((log) => log.eventName === 'PurchaseCreated')
      .map(async ({ args: { purchaseId } }) => {
        const [partner, customer, price, discount, redeemed, completed] = await read('purchaseOf', [purchaseId], blockNumber);
        return { id: purchaseId, partner, customer, price, discount, redeemed, completed };
      }));

    return { partners, exchanges: Object.fromEntries(exchanges), purchases: purchases.reverse(), logs: logs.reverse(), blockNumber };
  }

  async function write(account, functionName, args) {
    const { request } = await client.simulateContract({ ...contract, account, functionName, args });
    const wallet = createWalletClient({ chain, account, transport: http(endpoint) });
    const hash = await wallet.writeContract(request);
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error('The transaction was not confirmed.');
    return receipt;
  }

  return { config, readState, write };
}
