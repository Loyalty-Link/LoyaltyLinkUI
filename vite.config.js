import { defineConfig } from 'vite';

const rpc = process.env.LOYALTY_RPC_TARGET || 'http://127.0.0.1:8545';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    proxy: {
      '/rpc': { target: rpc, rewrite: () => '/' },
    },
  },
});
