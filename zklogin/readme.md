# zkLogin Helper

Interactive CLI for executing Sui transactions with zkLogin via EVE Frontier OAuth.

## Usage

pnpm install --ignore-workspace
pnpm zklogin

This demo keeps its own dependency lockfile. `--ignore-workspace` installs that
package when running from inside the parent builder-scaffold checkout.

Run `pnpm typecheck` and `pnpm test` to check the native gRPC integration without
starting OAuth, requesting a proof, or sending a transaction.

## Flow

1. Script generates ephemeral credentials and displays a login URL
2. Open the URL in your browser and log in
3. Copy the `id_token` from the redirect URL (`https://sui.io/#id_token=eyJ...`)
4. Paste the JWT when prompted
5. Optionally provide transaction bytes, or press Enter for a test transaction

## Config

Edit `zkLoginTransaction.ts` to change:
- `AUTH_URL` / `CLIENT_ID` - OAuth provider settings
- `SUI_NETWORK_URL` - Target Sui gRPC endpoint (default: testnet)
- `PROVER_URL` - ZK prover endpoint
