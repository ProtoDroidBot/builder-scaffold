import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import {
  buildAssemblyTransaction,
  configFromEnv,
  FEATURE_PACKAGES,
  loadAssembly,
  resolveAssemblyId,
  validateAssemblyAction,
} from "./assembly/index.ts";
import type { AssemblyAction, AssemblySnapshot } from "./assembly/index.ts";
import {
  connectWallet,
  listWallets,
  watchWallets,
  TransactionSubmissionError,
} from "./wallet.ts";
import type { WalletSession } from "./wallet.ts";
import { ConfirmDialog } from "./components/ConfirmDialog.tsx";

const labels = {
  assembly: "Smart Assembly",
  gate: "Smart Gate",
  storage_unit: "Smart Storage Unit",
  turret: "Smart Turret",
  network_node: "Network Node",
};
const featureLabels = {
  npc: "NPC identity",
  catapult: "Catapult",
  smartIndustry: "Smart industry",
  transponder: "Transponder",
  assemblyAccess: "Assembly access",
};
const initialParams = new URLSearchParams(window.location.search);
const initialInput =
  initialParams.get("objectId") ||
  initialParams.get("object_id") ||
  initialParams.get("itemId") ||
  initialParams.get("item_id") ||
  import.meta.env.VITE_OBJECT_ID ||
  import.meta.env.VITE_ITEM_ID ||
  "";
function readConfig() {
  try {
    return { config: configFromEnv(import.meta.env), error: "" };
  } catch (error) {
    return { config: configFromEnv({}), error: message(error) };
  }
}
const initial = readConfig();
const config = initial.config;
function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function short(value?: string) {
  return value ? `${value.slice(0, 8)}…${value.slice(-6)}` : "—";
}
function affected(snapshot: AssemblySnapshot) {
  return snapshot.connectedAssemblies
    .map((a) => `${a.id}:${a.state}`)
    .sort()
    .join("|");
}
type Activity = {
  time: string;
  title: string;
  digest: string;
  failed?: boolean;
};

function AssemblyGraphic({ state }: { state: string }) {
  return (
    <div className={`assembly-graphic ${state}`} aria-hidden="true">
      <svg viewBox="0 0 380 300" fill="none">
        <defs>
          <pattern
            id="grid"
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <path d="M28 0H0V28" stroke="currentColor" strokeOpacity=".08" />
          </pattern>
        </defs>
        <rect width="380" height="300" fill="url(#grid)" />
        <ellipse
          cx="190"
          cy="239"
          rx="118"
          ry="34"
          stroke="currentColor"
          strokeOpacity=".2"
          strokeDasharray="4 7"
        />
        <path
          d="M190 25V275M30 150H350"
          stroke="currentColor"
          strokeOpacity=".15"
          strokeDasharray="3 6"
        />
        <path
          d="M124 219 190 256 257 219 190 181Z"
          fill="#171d1b"
          stroke="currentColor"
        />
        <path
          d="M190 60 231 84 231 212 190 238 149 212 149 84Z"
          fill="#151b18"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="m149 84 41 24 41-24M190 108v130M149 120l41 24 41-24M149 161l41 24 41-24"
          stroke="currentColor"
        />
        <path
          d="m124 147-27 15v56l27 15 25-14v-57ZM256 147l27 15v56l-27 15-25-14v-57Z"
          fill="#151b18"
          stroke="currentColor"
        />
        <path
          d="m163 91 27 16 27-16-27-16Z"
          className="core"
          fill="currentColor"
          fillOpacity=".22"
          stroke="currentColor"
        />
        <path
          d="m161 121 18 11v24l-18-11ZM202 131l17-10v24l-17 10Z"
          fill="currentColor"
          fillOpacity=".35"
        />
        <path
          d="M83 75h28M97 61v28M280 222h26M293 209v26"
          stroke="currentColor"
          strokeOpacity=".4"
        />
      </svg>
      <span className="diagram-tag">
        {state === "unknown"
          ? "AWAITING TELEMETRY"
          : `SYSTEM ${state.toUpperCase()}`}
      </span>
    </div>
  );
}

function App() {
  const [input, setInput] = useState(initialInput);
  const [tenant, setTenant] = useState(
    initialParams.get("tenant") || config.defaultTenant || "dev",
  );
  const [assembly, setAssembly] = useState<AssemblySnapshot | null>(null);
  const [error, setError] = useState(initial.error);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [stale, setStale] = useState(false);
  const [wallets, setWallets] = useState(listWallets);
  const [walletId, setWalletId] = useState("");
  const [wallet, setWallet] = useState<WalletSession | null>(null);
  const currentWallet = useRef<WalletSession | null>(null);
  currentWallet.current = wallet;
  const [review, setReview] = useState<{
    action: AssemblyAction;
    snapshot: AssemblySnapshot;
  } | null>(null);
  const currentReview = useRef(review);
  currentReview.current = review;
  const [activity, setActivity] = useState<Activity[]>([]);
  const [tab, setTab] = useState(
    window.location.pathname.includes("monitor") ? "network" : "overview",
  );
  const [connected, setConnected] = useState(navigator.onLine);
  const request = useRef(0);
  const lock = useRef(false);
  const configured = !!config.world.packageId && !initial.error;
  const canReachNetwork = config.network === "localnet" || connected;

  useEffect(() => watchWallets(() => setWallets(listWallets())), []);
  useEffect(() => {
    if (!wallet) return;
    return wallet.subscribe((reason) => {
      setWallet(null);
      setReview(null);
      setError(reason);
    });
  }, [wallet]);
  useEffect(() => {
    const update = () => {
      setConnected(navigator.onLine);
      if (!navigator.onLine && config.network !== "localnet") {
        setStale(true);
        setReview(null);
      }
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const refresh = useCallback(async (id: string) => {
    const token = ++request.current;
    setBusy("Reading chain state");
    setError("");
    setReview(null);
    try {
      const snapshot = await loadAssembly(config, id);
      if (token === request.current) {
        setAssembly(snapshot);
        setStale(false);
      }
    } catch (err) {
      if (token === request.current) {
        setError(message(err));
        setStale(true);
      }
    } finally {
      if (token === request.current) setBusy("");
    }
  }, []);

  useEffect(() => {
    if (!initialInput || !configured) return;
    try {
      void refresh(resolveAssemblyId(config, initialParams));
    } catch (err) {
      setError(message(err));
    }
  }, [configured, refresh]);

  async function openAssembly(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setNotice("");
    setAssembly(null);
    try {
      const params = new URLSearchParams({ tenant });
      params.set(
        input.trim().startsWith("0x") ? "objectId" : "itemId",
        input.trim(),
      );
      const id = resolveAssemblyId(config, params);
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}?${params}`,
      );
      await refresh(id);
    } catch (err) {
      setError(message(err));
    }
  }

  async function toggleWallet() {
    if (busy) return;
    setError("");
    setBusy("Connecting wallet");
    try {
      if (wallet) {
        await wallet.disconnect();
        setWallet(null);
        setReview(null);
      } else {
        setWallet(
          await connectWallet(walletId || wallets[0]?.id || "", config),
        );
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy("");
    }
  }

  async function prepare(action: AssemblyAction) {
    if (!assembly || !wallet || busy || lock.current) return;
    lock.current = true;
    setBusy("Checking assembly");
    setError("");
    setNotice("");
    try {
      const fresh = await loadAssembly(config, assembly.id);
      if (currentWallet.current !== wallet) return;
      setAssembly(fresh);
      setStale(false);
      validateAssemblyAction(config, fresh, action, wallet.address);
      setReview({ action, snapshot: fresh });
    } catch (err) {
      setError(message(err));
      setStale(true);
    } finally {
      lock.current = false;
      setBusy("");
    }
  }

  async function execute() {
    if (!review || !wallet || busy || lock.current || !canReachNetwork) return;
    lock.current = true;
    setBusy("Awaiting wallet approval and confirmation");
    setError("");
    try {
      const fresh = await loadAssembly(config, review.snapshot.id);
      if (
        currentReview.current !== review ||
        currentWallet.current !== wallet
      ) {
        throw new Error(
          "The review was closed or your wallet changed. Review the action again.",
        );
      }
      if (
        fresh.state !== review.snapshot.state ||
        fresh.kind !== review.snapshot.kind ||
        fresh.networkNodeId !== review.snapshot.networkNodeId ||
        affected(fresh) !== affected(review.snapshot)
      )
        throw new Error(
          "The assembly changed while you were reviewing it. Review the action again.",
        );
      const transaction = buildAssemblyTransaction(
        config,
        fresh,
        review.action,
        wallet.address,
      );
      const result = await wallet.signAndExecute(transaction, config);
      setActivity((items) => [
        {
          time: new Date().toLocaleTimeString(),
          title: `${labels[fresh.kind]} brought ${review.action}`,
          digest: result.digest,
        },
        ...items,
      ]);
      setNotice(`Transaction confirmed. Assembly is ${review.action}.`);
      setReview(null);
      try {
        setAssembly(await loadAssembly(config, fresh.id));
        setStale(false);
      } catch {
        setStale(true);
        setError(
          "The transaction confirmed, but refreshing the assembly failed. Refresh to read its latest state.",
        );
      }
    } catch (err) {
      setError(message(err));
      setReview(null);
      setStale(true);
      if (err instanceof TransactionSubmissionError && err.digest)
        setActivity((items) => [
          {
            time: new Date().toLocaleTimeString(),
            title: "Check transaction result before retrying",
            digest: err.digest,
            failed: true,
          },
          ...items,
        ]);
    } finally {
      lock.current = false;
      setBusy("");
    }
  }

  const isOwner =
    !!wallet &&
    !!assembly &&
    normalizeSuiAddress(wallet.address) ===
      normalizeSuiAddress(assembly.ownerAddress);
  const actionDisabled =
    !!busy || !wallet || !isOwner || stale || !canReachNetwork;
  const status = assembly?.state || "unknown";

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Assembly Control home">
          <span className="brand-mark">F</span>
          <span>
            EVE <b>FRONTIER</b>
            <small>BUILDER SCAFFOLD</small>
          </span>
        </a>
        <div className="header-actions">
          <span className="network-pill">
            <i />
            {config.network}
          </span>
          {!wallet && wallets.length > 1 && (
            <select
              aria-label="Wallet"
              value={walletId || wallets[0]?.id}
              onChange={(e) => setWalletId(e.target.value)}
              disabled={!!busy}
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
          <button
            className="wallet-button"
            disabled={!!busy || (!wallet && !wallets.length)}
            onClick={() => void toggleWallet()}
          >
            {wallet
              ? `${short(wallet.address)} · Disconnect`
              : wallets.length
                ? "Connect wallet ↗"
                : "No wallet detected"}
          </button>
        </div>
      </header>
      <main>
        <div className="page-heading">
          <div>
            <div className="eyebrow">FRONTIER OPERATIONS / 01</div>
            <h1>
              Assembly control<span>.</span>
            </h1>
            <p>
              Connect to your infrastructure. Control its operational state.
            </p>
          </div>
          <div className="live-label">
            <i className={connected ? "dot" : "dot muted"} />
            {connected ? "WALLET-SIGNED OPERATIONS" : "BROWSER DISCONNECTED"}
          </div>
        </div>
        <form className="locator" onSubmit={openAssembly}>
          <label className="id-input">
            <span>ASSEMBLY ID</span>
            <input
              aria-label="Assembly ID"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Game item ID or 0x object ID"
              spellCheck={false}
              disabled={!!busy}
              required
            />
          </label>
          <label className="tenant-input">
            <span>TENANT</span>
            <input
              aria-label="Tenant"
              value={tenant}
              onChange={(e) => setTenant(e.target.value)}
              disabled={!!busy}
              required
            />
          </label>
          <button
            className="primary"
            disabled={!!busy || !configured || !canReachNetwork}
          >
            Load assembly <span>↗</span>
          </button>
        </form>
        {error && (
          <div className="banner error" role="alert">
            <b>Attention</b>
            <span>{error}</span>
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              ×
            </button>
          </div>
        )}
        {notice && (
          <div className="banner success" role="status">
            {notice}
          </div>
        )}
        {!connected && (
          <div className="banner">
            {config.network === "localnet"
              ? "Internet is disconnected. Localnet operations remain available while your local Sui node is running."
              : "Reconnect to read current state and submit a transaction."}
          </div>
        )}
        <div className="workspace">
          <section className="assembly-card panel">
            <div className="panel-top">
              <span>SELECTED ASSEMBLY</span>
              <span className={`state ${status}`}>
                {stale
                  ? "STALE"
                  : status === "unknown"
                    ? "NOT LOADED"
                    : status.toUpperCase()}
              </span>
            </div>
            <AssemblyGraphic state={status} />
            <div className="assembly-name">
              <span className="eyebrow">
                {assembly ? labels[assembly.kind] : "SMART INFRASTRUCTURE"}
              </span>
              <h2>{assembly?.name || "Awaiting assembly"}</h2>
              <p>
                {assembly
                  ? `Item ${assembly.itemId || "—"} · ${assembly.tenant || tenant}`
                  : "Load an assembly to inspect its state."}
              </p>
            </div>
            <dl className="identity">
              <div>
                <dt>Object ID</dt>
                <dd title={assembly?.id}>{short(assembly?.id)}</dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd title={assembly?.ownerAddress}>
                  {assembly?.ownerName || short(assembly?.ownerAddress)}
                </dd>
              </div>
              <div>
                <dt>Last observed</dt>
                <dd>
                  {assembly
                    ? new Date(assembly.observedAt).toLocaleTimeString()
                    : "—"}
                </dd>
              </div>
            </dl>
            <button
              className="refresh-button"
              onClick={() => assembly && void refresh(assembly.id)}
              disabled={!assembly || !!busy || !canReachNetwork}
            >
              ↻ Refresh chain state
            </button>
          </section>
          <div className="right-column">
            <nav className="tabs" aria-label="Assembly views">
              {[
                ["overview", "Overview"],
                ["network", "Network"],
                ["activity", "Activity"],
              ].map(([key, text]) => (
                <button
                  key={key}
                  aria-current={tab === key ? "page" : undefined}
                  className={tab === key ? "active" : ""}
                  onClick={() => setTab(key)}
                >
                  {text}
                  {key === "activity" && activity.length > 0 && (
                    <small>{activity.length}</small>
                  )}
                </button>
              ))}
              <span>ASSEMBLY CONSOLE</span>
            </nav>
            {tab === "overview" && (
              <>
                <section className="panel operation-panel">
                  <div className="section-kicker">01 / STATE MANAGEMENT</div>
                  <h2>Power your assembly.</h2>
                  <p>
                    Bring systems online when they’re ready. Take them offline
                    when you need to make a change.
                  </p>
                  <div className="actions-grid">
                    <div className="action-card">
                      <span className="power-icon">⏻</span>
                      <h3>Bring online</h3>
                      <p>
                        {assembly?.kind === "network_node"
                          ? "Activate the node and begin supplying energy to its network."
                          : "Activate the assembly using its connected network node."}
                      </p>
                      <button
                        className="primary"
                        disabled={
                          !assembly || actionDisabled || status !== "offline"
                        }
                        onClick={() => void prepare("online")}
                      >
                        Bring online <span>↗</span>
                      </button>
                    </div>
                    <div className="action-card">
                      <span className="power-icon muted">⏻</span>
                      <h3>Take offline</h3>
                      <p>
                        Deactivate the assembly and release its allocated
                        energy.
                      </p>
                      <button
                        disabled={
                          !assembly || actionDisabled || status !== "online"
                        }
                        onClick={() => void prepare("offline")}
                      >
                        Take offline <span>↘</span>
                      </button>
                    </div>
                  </div>
                  <div className="control-note">
                    <span>◇</span>
                    {busy ||
                      (!assembly
                        ? "Load an assembly to enable state controls."
                        : stale
                          ? "Refresh chain state before changing this assembly."
                          : !wallet
                            ? "Connect the owner’s wallet to manage this assembly."
                            : !isOwner
                              ? "Read-only access. Connect the owner’s wallet to change state."
                              : "Every state change requires approval in your wallet.")}
                  </div>
                </section>
                <section className="panel connection-panel">
                  <div>
                    <div className="section-kicker">02 / ENERGY CONNECTION</div>
                    <h3>
                      {assembly?.kind === "network_node"
                        ? "Network source"
                        : "Connected network node"}
                    </h3>
                    <p>
                      {assembly?.kind === "network_node"
                        ? `${assembly.connectedAssemblies.length} connected assemblies`
                        : short(assembly?.networkNodeId)}
                    </p>
                  </div>
                  <span
                    className={`state ${assembly?.networkNodeState || "unknown"}`}
                  >
                    {assembly?.kind === "network_node"
                      ? "SOURCE"
                      : assembly?.networkNodeState?.toUpperCase() ||
                        "UNAVAILABLE"}
                  </span>
                </section>
              </>
            )}
            {tab === "network" && (
              <section className="panel detail-panel">
                <div className="section-kicker">NETWORK TOPOLOGY</div>
                <h2>Connected infrastructure.</h2>
                <p>
                  Taking a network node offline also takes its connected
                  assemblies offline in the same transaction.
                </p>
                {assembly?.kind === "network_node" ? (
                  <>
                    <div className="connection-count">
                      {assembly.connectedAssemblies.length}
                      <span>CONNECTED ASSEMBLIES</span>
                    </div>
                    {assembly.connectedAssemblies.length ? (
                      <ul className="connection-list">
                        {assembly.connectedAssemblies.map((a) => (
                          <li key={a.id}>
                            <div>
                              <b>{a.name || labels[a.kind]}</b>
                              <code title={a.id}>{short(a.id)}</code>
                            </div>
                            <span className={`state ${a.state}`}>
                              {a.state.toUpperCase()}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No assemblies are connected to this node.</p>
                    )}
                  </>
                ) : (
                  <div className="empty-content">
                    <span>◇</span>
                    <h3>
                      {assembly?.networkNodeId
                        ? short(assembly.networkNodeId)
                        : "No network node selected"}
                    </h3>
                    <p>
                      {assembly?.networkNodeId
                        ? "Load this network node to inspect its connected assemblies."
                        : "Load a network node to see its connections."}
                    </p>
                    {assembly?.networkNodeId && (
                      <button
                        disabled={!!busy}
                        onClick={() => {
                          setInput(assembly.networkNodeId!);
                          const params = new URLSearchParams({
                            objectId: assembly.networkNodeId!,
                            tenant,
                          });
                          window.history.replaceState(
                            null,
                            "",
                            `${window.location.pathname}?${params}`,
                          );
                          void refresh(assembly.networkNodeId!);
                        }}
                      >
                        Inspect network node ↗
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
            {tab === "activity" && (
              <section className="panel detail-panel">
                <div className="section-kicker">THIS SESSION</div>
                <h2>Transaction activity.</h2>
                <p>
                  Confirmed operations and submitted transactions appear here.
                </p>
                {activity.length ? (
                  <ul className="activity-list">
                    {activity.map((item, index) => (
                      <li key={`${item.digest}-${index}`}>
                        <span className={item.failed ? "muted" : "positive"}>
                          {item.failed ? "◇" : "✓"}
                        </span>
                        <div>
                          <b>{item.title}</b>
                          <time>{item.time}</time>
                          <code>{item.digest}</code>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-content">
                    <span>↗</span>
                    <h3>No transactions yet</h3>
                    <p>
                      Your assembly operations will appear here after signing.
                    </p>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
        <details className="configuration" open={!configured}>
          <summary>
            <span>World connection</span>
            <span>
              {configured ? `${config.network} / CONFIGURED` : "SETUP REQUIRED"}{" "}
              <b>+</b>
            </span>
          </summary>
          <div className="configuration-body">
            <p>
              Load public deployment IDs with <code>pnpm configure:local</code>,
              then rebuild and restart the host. For another world, edit{" "}
              <code>.env.local</code>.
            </p>
            <dl>
              <div>
                <dt>RPC endpoint</dt>
                <dd>{config.rpcUrl}</dd>
              </div>
              <div>
                <dt>World package</dt>
                <dd>{config.world.packageId || "Not configured"}</dd>
              </div>
              <div>
                <dt>Object registry</dt>
                <dd>{config.world.objectRegistryId || "Not configured"}</dd>
              </div>
              {FEATURE_PACKAGES.map((name) => (
                <div key={name}>
                  <dt>{featureLabels[name]}</dt>
                  <dd>
                    package {config.features[name].packageId || "not configured"}
                    <br />
                    registry {config.features[name].registryId || "not configured"}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="muted">
              Assemblies must exist in this Sui world. EveJS-only assembly
              records use a separate local state system.
            </p>
          </div>
        </details>
        <footer>
          <span>
            BUILDER SCAFFOLD <b>/</b> ASSEMBLY CONTROL
          </span>
          <span>
            SUI NETWORK <b>·</b> {config.network.toUpperCase()}
          </span>
        </footer>
      </main>
      {review && (
        <ConfirmDialog
          labelledBy="review-title"
          busy={!!busy}
          onDismiss={() => setReview(null)}
        >
          <div className="section-kicker">REVIEW OPERATION</div>
          <h2 id="review-title">
            {review.action === "online"
              ? "Bring assembly online?"
              : "Take assembly offline?"}
          </h2>
          <p>
            <b>{review.snapshot.name}</b> will change from{" "}
            {review.snapshot.state} to {review.action} on {config.network}.
          </p>
          {review.snapshot.kind === "network_node" &&
            review.action === "offline" && (
              <div className="banner">
                This also takes {review.snapshot.connectedAssemblies.length}{" "}
                connected assemblies offline.
                {review.snapshot.connectedAssemblies.length > 0 && (
                  <ul>
                    {review.snapshot.connectedAssemblies.map((a) => (
                      <li key={a.id}>
                        {a.name} ({short(a.id)})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          <p className="muted">
            Your wallet will show the transaction for approval. Network fees
            apply.
          </p>
          <div className="modal-actions">
            <button disabled={!!busy} onClick={() => setReview(null)}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={!!busy || !canReachNetwork}
              onClick={() => void execute()}
            >
              {busy ? "Confirming…" : "Continue to wallet ↗"}
            </button>
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}

export default App;
