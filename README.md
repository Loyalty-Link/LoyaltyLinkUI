# LoyaltyLink

LoyaltyLink is a course prototype for exchanging loyalty points across a café, a gym and a cinema. A shared Solidity contract tracks balances, purchases and the simulated amounts owed between partners. The web app provides customer and partner views with preconfigured demo accounts.

## Run on one computer

Start Docker Desktop (or a Docker Engine with Compose), open a terminal in this repository and run:

```sh
docker compose up --build --wait
```

Open [http://localhost:3000](http://localhost:3000). The `chain` container starts Hardhat, deploys the contract and writes the app configuration. The `web` container serves the interface and proxies requests to the development chain. The web port binds to the local computer. Each installation has its own test balances and history.

Run `docker compose down` when done. Stopping and restarting the chain recreates the demo ledger. Change the web port with `LOYALTY_WEB_PORT` if port 3000 is taken.

## Demonstration

1. As Café, create a €10 purchase and mark it complete in the partner portal. The customer earns 100 café points.
2. Switch to Customer. Preview and confirm an exchange from 100 café points to 50 cinema points.
3. As Cinema, create a €6 purchase. Switch to Customer and apply the 50 cinema points. The resulting discount is €1 and the amount due is €5.
4. As Cinema, complete the purchase. Use “Show completed” to see the €5 simulated payment. The audit trail shows the points earned, and the reconciliation view shows that Café owes Cinema €1.
5. To show full coverage, repeat the café purchase and exchange, then create a €1 cinema purchase. Apply 50 cinema points and confirm the remaining amount is €0. Finish the purchase as Cinema.

## Local development

Use Node.js 24 and npm. From the repository root, run `npm ci`, then use two terminals for `npm run dev:chain` and `npm run dev:web`. Open the URL printed by Vite. Run `npm test` to compile the contract and verify the business rules.

The [prototype specification](docs/spec.md) defines the exchange, redemption and settlement rules, the contract interface and the configuration consumed by the web app. Purchases, payments and reconciliation use demo data. The local Hardhat node is intended for development. It uses publicly known test accounts, and the browser has access to those accounts via the local RPC endpoint. Keep this configuration local.
