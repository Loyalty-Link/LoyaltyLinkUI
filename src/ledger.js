import {
  createWalletClient, encodeFunctionData, keccak256, parseTransaction,
  TransactionNotFoundError, TransactionReceiptNotFoundError,
} from 'viem';
import { connectNetwork, isConnectionError } from './network.js';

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

export async function connectLedger(account) {
  const response = await fetch('/config/loyalty.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('The deployment configuration is unavailable.');
  const config = await response.json();
  if (config.demoKeys) throw new Error('Outdated demo configuration exposes signing keys. Rebuild the deployment before signing in.');
  const { chain, isBesu, onNode } = connectNetwork(config);
  const contract = { address: config.address, abi: config.abi };
  const address = account.address;
  const partnerAccount = config.partners.some((partner) => addressEquals(partner.address, address));
  const pendingKey = `loyaltylink:${config.chainId}:${config.genesisHash ?? 'dev'}:${config.address}:${address.toLowerCase()}:pending`;
  let history = { blockNumber: BigInt(config.deploymentBlock) - 1n, logs: [] };

  async function readState(mode = 'auto', minimumBlock) {
    const { result, node, stalled } = await onNode(mode, ({ client, head }) =>
      readSnapshot(client, head.number), minimumBlock);
    return { ...result, node, stalled };
  }

  async function readSnapshot(client, blockNumber) {
    // Read every field at the same block so the amounts match the audit trail.
    const read = (functionName, args) => client.readContract({ ...contract, functionName, args, blockNumber });
    const routes = config.partners.flatMap((from) =>
      config.partners.filter((to) => to.id !== from.id).map((to) => ({ from, to })),
    );
    const [partners, exchanges, logs] = await Promise.all([
      Promise.all(config.partners.map(async (partner) => {
        const [balance, redemptionValue, [expiresAt, expiringPoints], validity] = await Promise.all([
          read('balanceOf', [address, partner.address]),
          read('redemptionCentsPerPoint', [partner.address]),
          config.abi.some((entry) => entry.type === 'function' && entry.name === 'nextExpiry')
              ? read('nextExpiry', [address, partner.address]) : [0n, 0n],
          read('pointValidity', [partner.address]),
        ]);

        return {
          ...partner,
          balance,
          redemptionValue,
          expiresAt,
          expiringPoints,
          validityDays: Number(validity / 86400n),
        };
      })),
      Promise.all(routes.map(async ({ from, to }) => {
        const args = [from.address, to.address];
        const [[numerator, denominator], obligation] = await Promise.all([
          read('rateOf', args),
          read('obligationOf', args),
        ]);
        return [routeKey(from, to), { numerator, denominator, obligation, from, to }];
      })),
      readHistory(client, blockNumber),
    ]);
    const purchases = await Promise.all(logs.filter((log) => log.eventName === 'PurchaseCreated')
      .map(async ({ args: { purchaseId } }) => {
        const [partner, customer, price, discount, redeemed, completed] = await read('purchaseOf', [purchaseId]);
        return { id: purchaseId, partner, customer, price, discount, redeemed, completed };
      }));

    return { partners, exchanges: Object.fromEntries(exchanges), purchases: purchases.reverse(), logs: logs.toReversed(), blockNumber };
  }

  async function readHistory(client, blockNumber) {
    const previous = history;
    if (blockNumber <= previous.blockNumber) return previous.logs.filter((log) => log.blockNumber <= blockNumber);
    const logs = [...previous.logs];
    for (let fromBlock = previous.blockNumber + 1n; fromBlock <= blockNumber; fromBlock += 1000n) {
      const end = fromBlock + 999n;
      const toBlock = end < blockNumber ? end : blockNumber;
      const filters = ['PurchaseCreated', 'PointsRedeemed', 'PurchaseCompleted'].map((eventName) => ({
        eventName, args: partnerAccount ? { partner: address } : { customer: address },
      }));
      filters.push(...(partnerAccount
        ? [{ eventName: 'PointsExchanged', args: { fromPartner: address } }, { eventName: 'PointsExchanged', args: { toPartner: address } }]
        : [{ eventName: 'PointsExchanged', args: { customer: address } }]));
      const batches = await Promise.all(filters.map((filter) => client.getContractEvents({
        ...contract, ...filter, fromBlock, toBlock, strict: true,
      })));
      logs.push(...batches.flat().sort((a, b) => a.blockNumber === b.blockNumber
        ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1));
    }
    if (blockNumber > history.blockNumber) history = { blockNumber, logs };
    return logs;
  }

  const savePending = (pending) => {
    if (pending) sessionStorage.setItem(pendingKey, JSON.stringify(pending));
    else sessionStorage.removeItem(pendingKey);
  };
  const loadPending = () => JSON.parse(sessionStorage.getItem(pendingKey));

  async function prepareWrite(mode, functionName, args, success, minimumBlock, skipFunding = false) {
    const { result } = await onNode(mode, async ({ client, transport, stalled }) => {
      if (stalled) throw new Error('The ledger is paused. Wait for new blocks before submitting.');
      await client.simulateContract({ ...contract, account, functionName, args });
      const wallet = createWalletClient({ chain, account, transport });
      // A new customer needs test ETH to sign redemptions and exchanges.
      // The partner tops up the customer before opening a purchase, without a central faucet.
      if (functionName === 'createPurchase' && !skipFunding) {
        const [customer, price] = args;
        const [balance, gasPrice] = await Promise.all([client.getBalance({ address: customer }), client.getGasPrice()]);
        const target = gasPrice * 2_000_000n > 1_000_000_000_000_000n
          ? gasPrice * 2_000_000n : 1_000_000_000_000_000n;
        if (balance < target / 4n) {
          const request = await wallet.prepareTransactionRequest({ to: customer, value: target - balance, type: 'legacy' });
          const raw = await account.signTransaction(request);
          return { raw, hash: keccak256(raw), address, success: 'Customer transaction allowance funded.',
            next: { customer, price: price.toString(), success } };
        }
      }
      const data = encodeFunctionData({ abi: contract.abi, functionName, args });
      const request = await wallet.prepareTransactionRequest({ to: contract.address, data, type: 'legacy' });
      const raw = await account.signTransaction(request);
      return { raw, hash: keccak256(raw), address, success };
    }, minimumBlock);
    savePending(result);
    return result;
  }

  async function advancePending(mode, pending, minimumBlock) {
    const { hash, raw, address } = pending;
    const { result, node, stalled } = await onNode(mode, async ({ client }) => {
      try {
        return { receipt: await client.getTransactionReceipt({ hash }) };
      } catch (error) {
        if (!(error instanceof TransactionReceiptNotFoundError)) throw error;
      }
      try {
        const transaction = await client.getTransaction({ hash });
        if (transaction.blockNumber === null) return {};
        return { receipt: await client.getTransactionReceipt({ hash }) };
      } catch (error) {
        if (!(error instanceof TransactionNotFoundError || error instanceof TransactionReceiptNotFoundError)) throw error;
      }

      const nonce = parseTransaction(raw).nonce;
      const confirmedNonce = await client.getTransactionCount({ address, blockTag: 'latest' });
      if (confirmedNonce > nonce) {
        try {
          return { receipt: await client.getTransactionReceipt({ hash }) };
        } catch (error) {
          if (!(error instanceof TransactionReceiptNotFoundError)) throw error;
          return { rejected: 'Another confirmed transaction used the same nonce.' };
        }
      }
      try {
        await client.sendRawTransaction({ serializedTransaction: raw });
      } catch (error) {
        if (isConnectionError(error)) throw error;
        return { detail: error.shortMessage ?? error.message };
      }
      return {};
    }, minimumBlock);
    return { ...result, node, stalled };
  }

  return { config, isBesu, readState, loadPending, savePending, prepareWrite, advancePending };
}
