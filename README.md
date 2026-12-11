# LoyaltyLink UI

LoyaltyLink is a course prototype for exchanging loyalty points across a café, a gym and a cinema. A shared Solidity contract tracks balances, purchases and the simulated amounts owed between partners. The web app supports independent customer accounts and pre-provisioned partner accounts without a central authentication database.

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

## Accounts

Open the app and select **Register**. A fresh signing identity is generated in the browser. The username and password are local to that browser; the private key is encrypted with AES-GCM using a password-derived key. No password or private key is written to the blockchain or sent via RPC. Signing takes place locally.

Select **Save backup** after signing in. To use the same account in another browser or device, select **Restore backup** and supply the encrypted JSON file and password. Without a backup, clearing browser storage or forgetting the password may permanently lose access to the account. The browser must be running on localhost or HTTPS for account encryption.

Customers can select **Show QR code** to display their public customer ID at checkout. In the partner portal, select **Scan QR code** and allow camera access. A valid code fills the Customer ID field automatically; it does not authorize a purchase or reveal a private key. If no camera is available, upload an image of the QR code or enter the ID manually. The camera and image decoder run locally in the browser, and camera access is stopped after a successful scan or when the scanner is closed. Camera access also requires localhost or HTTPS.

Partner portals are available only to addresses configured in the contract. A trusted operator can retrieve the provisioned key for each partner on the host:

```sh
docker compose run --rm --no-deps deploy node scripts/show-account-key.mjs cafe
docker compose run --rm --no-deps deploy node scripts/show-account-key.mjs cinema
docker compose run --rm --no-deps deploy node scripts/show-account-key.mjs gym
```

Use **Partner sign-in setup** to import that key under a local username and password. Store the key securely and never share it with customers. In Hardhat development, use the private keys printed by the local Hardhat node, matching the partner addresses in the deployment config. The old Besu demo customer can be imported by passing `customer` to the same command if its historical points are needed.

**Existing deployments:** rebuild/restart using `docker compose up --build --wait` so the published configuration no longer contains demo keys. Existing Docker volumes and on-chain records are preserved. Previously published demo keys must be considered compromised if the old app was exposed to untrusted users; do not use those keys in a real deployment. This remains a local course prototype, not a production wallet. Participants with RPC access can read the public on-chain records.

## Demonstration

1. Register a customer and copy their customer ID. Sign out or open the partner portal in a separate browser profile. Sign in as Café and create a €10 purchase for that ID; mark it complete. When necessary, the partner first sends a small amount of test ETH to the customer to pay network fees.
2. Sign in as the customer. Preview and confirm an exchange from 100 café points to 50 cinema points.
3. As Cinema, create a €6 purchase for the same customer ID. Sign in as the customer and apply the 50 cinema points. The resulting discount is €1 and the amount due is €5.
4. As Cinema, complete the purchase. Use "Show completed" to see the €5 simulated payment. The audit trail shows the points earned, and the reconciliation view shows that Café owes Cinema €1.
5. To show full coverage, repeat the café purchase and exchange, then create a €1 cinema purchase. Apply 50 cinema points and confirm the remaining amount is €0. Finish the purchase as Cinema.
6. Register a second customer. Verify they see zero balances and no purchases, and that purchases opened for their ID do not appear in the first customer's history.

## Local development

Use Node.js 24 and npm. Run `npm ci` in each repository. In a PowerShell terminal in `LoyaltyLinkChain`, start Hardhat and set the output path for the UI configuration:

```powershell
$env:LOYALTY_CONFIG_FILE = '../LoyaltyLinkUI/public/config/loyalty.json'
npm run dev:chain
```

In the UI repository, run `npm run dev` and open the URL printed by Vite. Run `npm test` in both repositories to verify encryption/account handling and the contract. Its `docs/spec.md` defines the contract interface, business rules and runtime configuration.

The demo simulates purchases, payments and reconciliation. Only the single-node Hardhat development setup uses unlocked accounts through the local RPC endpoint.
