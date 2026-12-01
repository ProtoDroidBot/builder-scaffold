import assert from "node:assert/strict";
import { test } from "node:test";
import { executeZkLoginTransaction, getZkLoginBalance, getZkLoginMaxEpoch } from "../zkLoginSui.js";

test("proof expiry and balance read the native gRPC response shapes", async () => {
  const stateClient = { core: { getCurrentSystemState: async () => ({ systemState: { epoch: "123" } }) } } as any;
  assert.equal(await getZkLoginMaxEpoch(stateClient), 128);
  assert.equal(await getZkLoginMaxEpoch(stateClient, 2), 125);
  const balanceClient = { getBalance: async (input: any) => {
    assert.deepEqual(input, { owner: "0x123", coinType: "0x2::sui::SUI" });
    return { balance: { balance: "18446744073709551615" } };
  } } as any;
  assert.equal(await getZkLoginBalance(balanceClient, "0x123"), "18446744073709551615");
});

test("zkLogin sends raw bytes with its composite signature and unwraps successful native execution", async () => {
  const transaction = new Uint8Array([1, 2, 3]);
  const executed = { digest: "digest", status: { success: true }, effects: {} };
  const client = { executeTransaction: async (input: any) => {
    assert.equal(input.transaction, transaction);
    assert.deepEqual(input.signatures, ["zklogin-signature"]);
    assert.deepEqual(input.include, { effects: true });
    return { $kind: "Transaction", Transaction: executed };
  } } as any;
  assert.equal(await executeZkLoginTransaction(client, transaction, "zklogin-signature"), executed);
});

test("zkLogin rejects failed, malformed, and unavailable executions without reporting completion", async () => {
  for (const result of [
    { $kind: "FailedTransaction", FailedTransaction: { status: { success: false, error: { message: "MoveAbort" } } } },
    { $kind: "Transaction", Transaction: { status: { success: false, error: { message: "Rejected" } } } },
    { $kind: "Transaction", Transaction: {} },
    {},
  ]) {
    const client = { executeTransaction: async () => result } as any;
    await assert.rejects(executeZkLoginTransaction(client, new Uint8Array([1]), "signature"), /zkLogin transaction failed/);
  }
  const error = new Error("gRPC unavailable");
  const client = { executeTransaction: async () => { throw error; } } as any;
  await assert.rejects(executeZkLoginTransaction(client, new Uint8Array([1]), "signature"), (actual) => actual === error);
});
