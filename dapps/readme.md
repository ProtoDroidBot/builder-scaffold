# Smart Assembly Control dApp

A React, TypeScript, and Sui template hosted from `builder-scaffold/dapps` for
bringing Smart Assemblies online and taking them offline. It reads the selected
assembly from Sui and requests a wallet signature for each state change. The
wallet controls signing; this app never needs a private key.

## Configure and run

Use Node.js 24 or newer and pnpm 11.19 (pinned in `package.json`). From this directory:

```sh
pnpm install
pnpm configure:local
pnpm dev
```

Open [the local dApp](http://localhost:5173). The configuration command reads the
public `extracted-object-ids.json` and `world-features.v1.json` artifacts under
`../../world-contracts/deployments/localnet` and creates `.env.local`. The file
contains the core world IDs plus independent package, type-origin, and registry
IDs for NPC identity, catapult, Smart Industry, transponder, and assembly access.
Historical `npc-deployment.json` is accepted only as a compatibility fallback.
Deploy and configure the world first using the
[world setup instructions](../setup-world/readme.md).

For another checkout or deployment:

```sh
pnpm configure:local --world-dir /path/to/world-contracts --network localnet --rpc-url http://127.0.0.1:9000 --tenant dev
```

Use `--force` to replace an existing `.env.local` after reviewing any manual
settings. Alternatively, copy `.env.example` to `.env.local` and fill in the
public IDs yourself. Every `VITE_` value is published in the browser bundle.
Never put keys or credentials there. The generator does not read `.env`, a
keystore, or signing keys and does not copy the entire deployment artifact.

After a chain reset or redeployment, regenerate the configuration and restart
development hosting. Production output must be rebuilt after configuration
changes. `localnet`, `testnet`, `devnet`, and `mainnet` are supported; package and
shared object IDs must belong to the selected network.

Feature configuration is intentionally grouped by package. `*_PACKAGE_ID` is
used to build Move-call targets, while `*_TYPE_ORIGIN` is used in struct tags
and derived-object keys. They are equal on an initial publish but may diverge
after an upgrade. `*_REGISTRY_ID` always names that feature's shared registry;
it must not be replaced with the core ObjectRegistry.

## Select and operate an assembly

Open a game item using its tenant and decimal item ID:

```text
http://localhost:5173/client/root/?tenant=dev&itemId=9999000005
```

Or select an existing Sui object with `?objectId=0x...`. The URL selection takes
precedence over optional `VITE_OBJECT_ID` / `VITE_ITEM_ID` defaults. A game item ID
must resolve through the configured ObjectRegistry on the same tenant and chain;
it is different from the Sui object ID.

Connect a Sui wallet on the matching network, review the selected assembly and
its current state, then use **Bring online** or **Take offline**. Rejecting the
wallet request leaves the state unchanged. Each completed request is followed
by a fresh chain read.

Inside the game, the app detects the embedded EVE Frontier wallet. In a regular
browser, install a Sui Wallet Standard wallet and select it from the wallet menu.
If no wallet is detected, assembly inspection is still available. Signing pins
the configured network and RPC and checks for account changes during approval.
Submitted digests remain visible in Activity if confirmation fails; inspect the
digest before retrying. No action is retried automatically.

Supported types are Assembly, StorageUnit, Gate, Turret, and NetworkNode. The
assembly must already be deployed and anchored on chain. The connected wallet
must own its Character and be entitled to borrow the assembly's OwnerCap. It
also needs gas for the transaction. Ordinary assemblies need their matching
Network Node online before they can come online; the contract enforces energy
and fuel rules. Taking a Network Node offline also takes its connected
assemblies offline in the same transaction. Review this effect before signing.

## Host the built template

```sh
pnpm test
pnpm build
pnpm start
```

`start` serves `dist` at [localhost:5173](http://localhost:5173), binding to
`127.0.0.1`. An alternative local port is supported with
`pnpm start --port 5180`. Keep the process running while using the dApp.
The server has no third-party runtime dependencies and supports `GET` and
`HEAD`, correct asset content types, and the three game document routes:

- `/client/root/`
- `/client/behaviour/`
- `/client/networknode/monitor/`

Those routes render the same control template and preserve `tenant` / `itemId`
query parameters. Missing asset URLs return 404. HTML is served with
`Cache-Control: no-store`; hashed Vite assets are cacheable. Hosting is restricted
to loopback addresses and never serves source or environment files outside
`dist`.

If the existing `efctl-frontend` Docker container already occupies port 5173,
it serves this same source tree. Restart only that frontend after dependency or
environment changes; leave the Sui node running. Development file watching uses
polling so edits propagate through Docker Desktop bind mounts. Use an unused
port when running the standalone production host alongside Docker.

This template can also be served from a static HTTP(S) host configured with
those document-route fallbacks. The bundled local server does not publish a
public site. A remote browser needs an RPC endpoint reachable from that browser;
`127.0.0.1:9000` always refers to the browser user's own computer.

## EveJS integration

EveJS advertises `smartAssemblyBaseDappUrl` (environment override:
`EVEJS_smartAssemblyBaseDappUrl`) with a default of
`http://localhost:5173`. The game appends the document routes above and
`?tenant=...&itemId=...`. Restart EveJS and the game after changing the base URL,
because the client caches it when its Smart Assembly service starts.

EveJS also has assemblies stored only in its local game database. Those records
do not automatically exist in Sui's ObjectRegistry. Such an item will not resolve
in this template until a corresponding on-chain object has been provisioned.
This dApp changes Sui contract state; it does not call the EveJS
`smartAssemblyService` or update local game database records. Synchronizing those
records requires a separate server integration.
