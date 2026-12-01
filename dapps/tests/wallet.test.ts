import assert from "node:assert/strict";
import { test } from "node:test";
import { Transaction } from "@mysten/sui/transactions";
import { toBase64 } from "@mysten/sui/utils";
import type { Wallet, WalletAccount } from "@mysten/wallet-standard";
import {
  createWalletController,
  TransactionSubmissionError,
  type WalletEnvironment,
} from "../src/wallet.ts";

const ALICE = `0x${"a".repeat(64)}`;
const BOB = `0x${"b".repeat(64)}`;
const CONFIG = { network: "devnet", rpcUrl: "http://localhost:9000" };

function transaction(sender = ALICE) {
  const tx = new Transaction();
  tx.setSender(sender);
  tx.setGasBudget(1000);
  tx.setGasPrice(1);
  tx.setGasPayment([
    {
      objectId: `0x${"1".repeat(64)}`,
      version: "1",
      digest: "11111111111111111111111111111111",
    },
  ]);
  return tx;
}

function account(address = ALICE, chain = "sui:devnet"): WalletAccount {
  return {
    address,
    publicKey: new Uint8Array(32),
    chains: [chain],
    features: ["sui:signTransaction"],
  };
}

function fixture(
  options: {
    account?: WalletAccount;
    sign?: (input: unknown) => Promise<unknown>;
    execute?: () => Promise<unknown>;
    confirm?: () => Promise<unknown>;
  } = {},
) {
  let accounts = [options.account ?? account()];
  let change: (() => void) | undefined;
  let signCalls = 0;
  let executeCalls = 0;
  let suppliedChain = "";
  const wallet = {
    version: "1.0.0",
    name: "Test wallet",
    icon: "data:image/svg+xml;base64,",
    chains: ["sui:devnet", "sui:testnet"],
    get accounts() {
      return accounts;
    },
    features: {
      "standard:connect": {
        version: "1.0.0",
        connect: async () => ({ accounts }),
      },
      "standard:events": {
        version: "1.0.0",
        on: (_event: string, callback: () => void) => {
          change = callback;
          return () => {
            change = undefined;
          };
        },
      },
      "sui:signTransaction": {
        version: "2.0.0",
        signTransaction: async (input: {
          chain: string;
          transaction: { toJSON(): Promise<string> };
        }) => {
          signCalls++;
          suppliedChain = input.chain;
          if (options.sign) return options.sign(input);
          const tx = Transaction.from(await input.transaction.toJSON());
          return {
            bytes: toBase64(await tx.build()),
            signature: "test-signature",
          };
        },
      },
    },
  } as Wallet;
  const registry = {
    get: () => [wallet],
    on: () => () => {},
  } as unknown as ReturnType<NonNullable<WalletEnvironment["registry"]>>;
  const client = {
    executeTransaction: async (input: { transaction: Uint8Array; signatures: string[]; include: unknown }) => {
      assert.ok(input.transaction instanceof Uint8Array);
      assert.equal(Transaction.from(input.transaction).getData().sender, ALICE);
      assert.deepEqual(input.signatures, ["test-signature"]);
      assert.deepEqual(input.include, { effects: true });
      executeCalls++;
      return options.execute
        ? options.execute()
        : {
            $kind: "Transaction",
            Transaction: { digest: "submitted-digest", status: { success: true, error: null } },
          };
    },
    waitForTransaction: async (input: { digest: string; include: unknown; timeout: number }) => {
      assert.deepEqual(input, { digest: "submitted-digest", include: { effects: true }, timeout: 60_000 });
      return options.confirm
        ? options.confirm()
        : {
            $kind: "Transaction",
            Transaction: { digest: "submitted-digest", status: { success: true, error: null } },
          };
    },
  } as unknown as ReturnType<NonNullable<WalletEnvironment["client"]>>;
  const environment: WalletEnvironment = {
    registry: () => registry,
    native: () => undefined,
    client: () => client,
  };
  const controller = createWalletController(environment);
  return {
    controller,
    environment,
    connect: () =>
      controller.connectWallet(controller.listWallets()[0].id, CONFIG),
    changeAccount(next: WalletAccount) {
      accounts = [next];
      change?.();
    },
    calls: () => ({ signCalls, executeCalls, suppliedChain }),
  };
}

test("browser signing uses the configured chain and confirms successful effects", async () => {
  const f = fixture();
  const session = await f.connect();
  try {
    assert.deepEqual(await session.signAndExecute(transaction(), CONFIG), {
      digest: "submitted-digest",
    });
    assert.deepEqual(f.calls(), {
      signCalls: 1,
      executeCalls: 1,
      suppliedChain: "sui:devnet",
    });
  } finally {
    await session.disconnect();
  }
});

test("a wallet connected only to another network cannot supply the signing account", async () => {
  const f = fixture({ account: account(ALICE, "sui:testnet") });
  await assert.rejects(
    f.connect(),
    /No signing account is available for sui:devnet/,
  );
  assert.equal(f.calls().signCalls, 0);
});

test("an account change invalidates the session before signing", async () => {
  const f = fixture();
  const session = await f.connect();
  let reason = "";
  session.subscribe((next) => {
    reason = next;
  });
  f.changeAccount(account(BOB));
  await assert.rejects(
    session.signAndExecute(transaction(), CONFIG),
    /account or network changed/,
  );
  assert.match(reason, /Reconnect/);
  assert.equal(f.calls().signCalls, 0);
});

test("changing RPC configuration requires reconnecting before signing", async () => {
  const f = fixture();
  const session = await f.connect();
  try {
    await assert.rejects(
      session.signAndExecute(transaction(), {
        ...CONFIG,
        rpcUrl: "http://localhost:9001",
      }),
      /configuration changed/,
    );
    assert.equal(f.calls().signCalls, 0);
  } finally {
    await session.disconnect();
  }
});

test("a signed transaction from another account is never submitted", async () => {
  const f = fixture({
    sign: async () => ({
      bytes: toBase64(await transaction(BOB).build()),
      signature: "test-signature",
    }),
  });
  const session = await f.connect();
  try {
    await assert.rejects(
      session.signAndExecute(transaction(), CONFIG),
      /different wallet account/,
    );
    assert.equal(f.calls().executeCalls, 0);
  } finally {
    await session.disconnect();
  }
});

test("account changes while a wallet approval is open prevent submission", async () => {
  const f = fixture({
    sign: async () => {
      f.changeAccount(account(BOB));
      return {
        bytes: toBase64(await transaction().build()),
        signature: "test-signature",
      };
    },
  });
  const session = await f.connect();
  await assert.rejects(
    session.signAndExecute(transaction(), CONFIG),
    /account or network changed/,
  );
  assert.equal(f.calls().executeCalls, 0);
});

test("a Move failure preserves its digest and never reports success", async () => {
  const f = fixture({
    execute: async () => ({
      $kind: "FailedTransaction",
      FailedTransaction: { digest: "failed-digest", status: { success: false, error: { message: "EWrongOwner" } } },
    }),
  });
  const session = await f.connect();
  try {
    await assert.rejects(
      session.signAndExecute(transaction(), CONFIG),
      (error) => {
        assert.ok(error instanceof TransactionSubmissionError);
        assert.equal(error.digest, "failed-digest");
        assert.match(error.message, /EWrongOwner/);
        return true;
      },
    );
  } finally {
    await session.disconnect();
  }
});

test("confirmation timeouts preserve the submitted digest and do not retry", async () => {
  const f = fixture({
    confirm: async () => {
      throw new Error("RPC timeout");
    },
  });
  const session = await f.connect();
  try {
    await assert.rejects(
      session.signAndExecute(transaction(), CONFIG),
      (error) => {
        assert.ok(error instanceof TransactionSubmissionError);
        assert.equal(error.digest, "submitted-digest");
        assert.match(error.message, /confirmation is unavailable/);
        return true;
      },
    );
    assert.equal(f.calls().executeCalls, 1);
  } finally {
    await session.disconnect();
  }
});

test("a lost submission response retains the locally calculated transaction digest", async () => {
  const f = fixture({
    execute: async () => {
      throw new Error("Connection reset after sending");
    },
  });
  const session = await f.connect();
  try {
    const expectedDigest = await transaction().getDigest();
    await assert.rejects(
      session.signAndExecute(transaction(), CONFIG),
      (error) => {
        assert.ok(error instanceof TransactionSubmissionError);
        assert.equal(error.digest, expectedDigest);
        assert.match(error.message, /Check the digest before trying again/);
        return true;
      },
    );
    assert.equal(f.calls().executeCalls, 1);
  } finally {
    await session.disconnect();
  }
});

test("native bridge connects with suiAddress and signs JSON through the proven JSON-RPC contract", async () => {
  const f = fixture();
  const methods: string[] = [];
  const controller = createWalletController({
    ...f.environment,
    native: () => ({
      WALLET_API_CHAIN: "sui:devnet",
      async callWallet(request) {
        methods.push(request.method);
        assert.equal(request.jsonrpc, "2.0");
        assert.equal(typeof request.id, "number");
        if (request.method === "connect")
          return {
            result: {
              accounts: [{ suiAddress: ALICE, chains: ["sui:devnet"] }],
            },
          };
        assert.equal(request.method, "signTransaction");
        assert.equal(typeof request.params.transaction, "string");
        const tx = Transaction.from(request.params.transaction as string);
        assert.equal(tx.getData().sender, ALICE);
        return {
          result: {
            bytes: toBase64(await tx.build()),
            signature: "test-signature",
          },
        };
      },
    }),
  });
  const session = await controller.connectWallet("eve-frontier-native", CONFIG);
  try {
    assert.equal(session.address, ALICE);
    assert.deepEqual(await session.signAndExecute(transaction(), CONFIG), {
      digest: "submitted-digest",
    });
    assert.equal(
      methods.filter((method) => method === "signTransaction").length,
      1,
    );
    assert.equal(f.calls().executeCalls, 1);
  } finally {
    await session.disconnect();
  }
});

test("native mismatched chain is rejected before invoking the signer", async () => {
  const f = fixture();
  let called = false;
  const controller = createWalletController({
    ...f.environment,
    native: () => ({
      WALLET_API_CHAIN: "sui:testnet",
      async callWallet() {
        called = true;
        return {};
      },
    }),
  });
  await assert.rejects(
    controller.connectWallet("eve-frontier-native", CONFIG),
    /configured for sui:devnet/,
  );
  assert.equal(called, false);
});

test("native JSON-RPC errors surface their message without submitting", async () => {
  const f = fixture();
  const controller = createWalletController({
    ...f.environment,
    native: () => ({
      async callWallet() {
        return { error: { code: -32603, message: "signer not ready" } };
      },
    }),
  });
  await assert.rejects(
    controller.connectWallet("eve-frontier-native", CONFIG),
    /signer not ready/,
  );
  assert.equal(f.calls().executeCalls, 0);
});

test("native confirmation failures and missing status cannot report wallet success", async () => {
  for (const result of [
    { $kind: "FailedTransaction", FailedTransaction: { digest: "submitted-digest", status: { success: false, error: { message: "EConfirmationAbort" } } } },
    { $kind: "Transaction", Transaction: { digest: "submitted-digest" } },
  ]) {
    const f = fixture({ confirm: async () => result });
    const session = await f.connect();
    try {
      await assert.rejects(session.signAndExecute(transaction(), CONFIG), error => {
        assert.ok(error instanceof TransactionSubmissionError);
        assert.equal(error.digest, "submitted-digest");
        assert.match(error.message, /EConfirmationAbort|status is unavailable/);
        return true;
      });
      assert.equal(f.calls().executeCalls, 1);
    } finally { await session.disconnect(); }
  }
});
