# LoyaltyLink UI

LoyaltyLink is a course prototype for exchanging loyalty points across a café, a gym and a cinema. A shared Solidity contract tracks balances, purchases and the simulated amounts owed between partners. The web app provides customer and partner views with preconfigured demo accounts.

## Run on one computer

Clone the UI and chain repositories into sibling directories:

```text
Project/
├── LoyaltyLinkUI/      # this UI repository
└── LoyaltyLinkChain/   # Solidity, Besu configuration and contract tests
```

Start Docker Desktop (or Docker Engine with Compose). Node.js and npm run inside Docker during the build. Open a terminal in `LoyaltyLinkUI` and run:

```sh
docker compose up --build --wait
```

Open [http://localhost:3000](http://localhost:3000). Four Besu validators (`cafe`, `cinema`, `gym`, `operator`) maintain one QBFT chain. The `web` container serves the app and proxies requests to the selected validator. Two one-shot jobs, `init` and `deploy`, prepare the network and deploy the contract. Their **Exited (0)** status means they completed successfully.

Run `docker compose down` when done. Docker volumes preserve the contract, balances and history across restarts. The first Besu start begins with an empty points ledger. Set `LOYALTY_WEB_PORT` if port 3000 is taken by an existing installation. If the Docker subnet overlaps another network, set `LOYALTY_BESU_SUBNET` to an unused three-octet prefix (for example `172.30.46`) before starting.

## Demonstration

1. As Café, create a €10 purchase and mark it complete in the partner portal. The customer earns 100 café points.
2. Switch to Customer. Preview and confirm an exchange from 100 café points to 50 cinema points.
3. As Cinema, create a €6 purchase. Switch to Customer and apply the 50 cinema points. The resulting discount is €1 and the amount due is €5.
4. As Cinema, complete the purchase. Use “Show completed” to see the €5 simulated payment. The audit trail shows the points earned, and the reconciliation view shows that Café owes Cinema €1.
5. To show full coverage, repeat the café purchase and exchange, then create a €1 cinema purchase. Apply 50 cinema points and confirm the remaining amount is €0. Finish the purchase as Cinema.

## Local development

Use Node.js 24 and npm. Run `npm ci` in each repository. In a PowerShell terminal in `LoyaltyLinkChain`, start Hardhat and set the output path for the UI configuration:

```powershell
$env:LOYALTY_CONFIG_FILE = '../LoyaltyLinkUI/public/config/loyalty.json'
npm run dev:chain
```

In the UI repository, run `npm run dev` and open the URL printed by Vite. Run `npm test` in the chain repository to verify the contract. Its `docs/spec.md` defines the contract interface, business rules and runtime configuration.

The demo simulates purchases, payments and reconciliation. Only the single-node Hardhat development setup uses unlocked accounts through the local RPC endpoint.
