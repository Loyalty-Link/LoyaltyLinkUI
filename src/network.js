import { createPublicClient, defineChain, http } from 'viem';

export const rpcNodes = {
  cafe: 'Café',
  cinema: 'Cinema',
  gym: 'Gym',
  operator: 'Operator',
};

const blockStallSeconds = 15;

export class LedgerUnavailable extends Error {
  constructor(node, message) {
    super(message ?? (node ? `${rpcNodes[node]} node is unavailable.` : 'No ledger node is available.'));
    this.node = node;
  }
}

export function isConnectionError(error) {
  return ['HttpRequestError', 'TimeoutError', 'SocketClosedError'].some((name) =>
    error.name === name || Boolean(error.walk?.((cause) => cause.name === name)?.name === name));
}

export function connectNetwork(config) {
  const isBesu = Boolean(config.genesisHash);
  const endpoints = isBesu ? Object.keys(rpcNodes) : ['hardhat'];
  const chain = defineChain({
    id: config.chainId,
    name: 'LoyaltyLink Local',
    nativeCurrency: { name: 'Test Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [new URL('/rpc', window.location.origin).href] } },
  });
  const nodes = new Map(endpoints.map((id) => {
    const url = new URL(isBesu ? `/rpc/${id}` : '/rpc', window.location.origin).href;
    const transport = http(url, { retryCount: 0, timeout: 3500 });
    return [id, { id, transport, client: createPublicClient({ chain, transport }) }];
  }));
  const verified = new Set();
  let autoNode = endpoints[0];

  async function onNode(mode, action, minimumBlock = BigInt(config.deploymentBlock)) {
    const choices = isBesu && mode !== 'auto'
      ? [mode] : [autoNode, ...endpoints.filter((id) => id !== autoNode)];
    for (const id of choices) {
      const { client, transport } = nodes.get(id);
      let head;
      try {
        head = await client.getBlock();
        if (!verified.has(id) && isBesu) {
          const [chainId, genesis] = await Promise.all([client.getChainId(), client.getBlock({ blockNumber: 0n })]);
          if (chainId !== config.chainId || genesis.hash !== config.genesisHash) continue;
          verified.add(id);
        }
        if (head.number < minimumBlock) continue;
      } catch {
        continue;
      }

      const node = isBesu ? id : null;
      const stalled = isBesu && Date.now() / 1000 - Number(head.timestamp) > blockStallSeconds;
      try {
        const result = await action({ client, transport, head, stalled });
        if (mode === 'auto') autoNode = id;
        return { result, node, stalled };
      } catch (error) {
        if (!isConnectionError(error)) throw error;
      }
    }

    throw new LedgerUnavailable(mode === 'auto' ? null : mode,
      isBesu ? undefined : 'Unable to connect to the local Hardhat ledger.');
  }

  return { chain, isBesu, onNode };
}
