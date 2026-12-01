import type { SuiGrpcClient } from "@mysten/sui/grpc";

export async function getZkLoginMaxEpoch(
  client: { core: Pick<SuiGrpcClient["core"], "getCurrentSystemState"> },
  epochDuration = 5,
): Promise<number> {
  const { systemState } = await client.core.getCurrentSystemState();
  return Number(systemState.epoch) + epochDuration;
}

export async function getZkLoginBalance(
  client: Pick<SuiGrpcClient, "getBalance">,
  owner: string,
): Promise<string> {
  const { balance } = await client.getBalance({ owner, coinType: "0x2::sui::SUI" });
  return balance.balance;
}

export async function executeZkLoginTransaction(
  client: Pick<SuiGrpcClient, "executeTransaction">,
  transaction: Uint8Array,
  signature: string,
) {
  const result = await client.executeTransaction({
    transaction,
    signatures: [signature],
    include: { effects: true },
  });
  const executed = result?.$kind === "Transaction" ? result.Transaction
    : result?.$kind === "FailedTransaction" ? result.FailedTransaction : undefined;
  if (result?.$kind !== "Transaction" || executed?.status?.success !== true) {
    throw new Error(`zkLogin transaction failed: ${executed?.status?.error?.message ?? "missing execution status"}`);
  }
  return executed;
}
