import {
  createWalletClient, encodeFunctionData, keccak256, parseTransaction,
  TransactionNotFoundError, TransactionReceiptNotFoundError,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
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

export async function connectLedger() {
  const response = await fetch('/config/loyalty.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('The deployment configuration is unavailable.');
  const config = await response.json();
  const { chain, isBesu, onNode } = connectNetwork(config);
  const contract = { address: config.address, abi: config.abi };
  const pendingKey = `loyaltylink:${config.genesisHash}:${config.address}:pending`;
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
        const [balance, redemptionValue] = await Promise.all([
          read('balanceOf', [config.customer, partner.address]),
          read('redemptionCentsPerPoint', [partner.address]),
        ]);
        return { ...partner, balance, redemptionValue };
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
      logs.push(...await client.getContractEvents({ ...contract, fromBlock, toBlock, strict: true }));
    }
    if (blockNumber > history.blockNumber) history = { blockNumber, logs };
    return logs;
  }

  async function writeHardhat(account, functionName, args) {
    return (await onNode('auto', async ({ client, transport }) => {
      const { request } = await client.simulateContract({ ...contract, account, functionName, args });
      const wallet = createWalletClient({ chain, account, transport });
      const hash = await wallet.writeContract(request);
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error('The transaction reverted.');
      return receipt;
    })).result;
  }

  const savePending = (pending) => {
    if (pending) sessionStorage.setItem(pendingKey, JSON.stringify(pending));
    else sessionStorage.removeItem(pendingKey);
  };
  const loadPending = () => isBesu ? JSON.parse(sessionStorage.getItem(pendingKey)) : null;

  async function prepareWrite(mode, address, functionName, args, success, minimumBlock) {
    const account = privateKeyToAccount(config.demoKeys[address]);
    const { result } = await onNode(mode, async ({ client, transport, stalled }) => {
      if (stalled) throw new Error('The ledger is paused. Wait for new blocks before submitting.');
      await client.simulateContract({ ...contract, account, functionName, args });
      const wallet = createWalletClient({ chain, account, transport });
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

  return { config, isBesu, readState, writeHardhat, loadPending, savePending, prepareWrite, advancePending };
}
