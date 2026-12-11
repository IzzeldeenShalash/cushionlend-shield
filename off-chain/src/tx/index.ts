import {
  assemble,
  type Budget,
  type BudgetMap,
  expectedRedeemers,
  expectedSigners,
  signedSize,
} from "./assemble.js";
import { balancePlan, divideUp } from "./balance.js";
import { inspectTx, type TxInspection, verifyUnsigned } from "./inspect.js";
import {
  ensureCurrent,
  type LedgerReader,
  type PreparedPlan,
  preparePlan,
  type TransactionPlan,
} from "./plan.js";

export type {
  ChainIdentity,
  LedgerReader,
  MintPolicy,
  PlutusWitness,
  ProtectedSpend,
  ScriptWithdrawal,
  TransactionPlan,
} from "./plan.js";
export type { OutputSpec, Units } from "./value.js";
export type { TxInspection };
export { inspectTx };

type Fraction = { numerator: bigint; denominator: bigint };

function price(value: string | undefined): Fraction {
  const match = /^(\d{1,18})(?:\.(\d{1,18}))?(?:e([+-]?\d{1,2}))?$/i.exec(
    value ?? "",
  );
  if (!match) throw new TypeError("Missing or invalid live fee price.");
  const fraction = match[2] ?? "";
  const scale = fraction.length - Number(match[3] ?? "0");
  if (Math.abs(scale) > 20)
    throw new RangeError("Fee price precision outside ledger envelope.");
  const digits = BigInt((match[1] ?? "") + fraction);
  return scale >= 0
    ? { numerator: digits, denominator: 10n ** BigInt(scale) }
    : { numerator: digits * 10n ** BigInt(-scale), denominator: 1n };
}

function referenceFee(size: number, base: Fraction): bigint {
  let fee = 0n;
  let factor = base.numerator;
  let divisor = base.denominator;
  for (let offset = 0; offset < size; offset += 25_600) {
    const bytes = BigInt(Math.min(size - offset, 25_600));
    fee += divideUp(bytes * factor, divisor);
    factor *= 6n;
    divisor *= 5n;
  }
  return fee;
}

function minimumFee(
  plan: PreparedPlan,
  size: number,
  budgets: BudgetMap,
): bigint {
  const parameters = plan.parameters;
  if (size > parameters.maxTxSize)
    throw new RangeError(
      "Signed-size estimate exceeds the ledger transaction limit.",
    );
  let fee = parameters.minFeeA * BigInt(size) + parameters.minFeeB;
  if (budgets.size) {
    let mem = 0n;
    let steps = 0n;
    for (const budget of budgets.values()) {
      mem += budget.mem;
      steps += budget.steps;
    }
    if (mem > parameters.maxTxExMem || steps > parameters.maxTxExSteps)
      throw new RangeError("Evaluation exceeds the ledger execution budget.");
    const m = price(parameters.priceMem);
    const s = price(parameters.priceStep);
    fee += divideUp(
      mem * m.numerator * s.denominator + steps * s.numerator * m.denominator,
      m.denominator * s.denominator,
    );
  }
  if (plan.referenceBytes)
    fee += referenceFee(
      plan.referenceBytes,
      price(parameters.referenceFeePerByte),
    );
  return fee;
}

function sameBudget(a: BudgetMap, b: BudgetMap): boolean {
  return (
    a.size === b.size &&
    [...a].every(
      ([key, value]) =>
        b.get(key)?.mem === value.mem && b.get(key)?.steps === value.steps,
    )
  );
}

export type BuiltTransaction = {
  readonly unsignedCbor: string;
  readonly inspection: TxInspection;
  readonly requiredWitnesses: readonly string[];
  readonly evaluation: readonly (Budget & { readonly purpose: string })[];
  readonly expectedSignedSize: number;
  readonly outputFunding: readonly bigint[];
  verify(cbor: string): TxInspection;
};

export async function buildTransaction(
  intent: TransactionPlan,
  provider: LedgerReader,
): Promise<BuiltTransaction> {
  const plan = await preparePlan(intent, provider);
  let fee = plan.parameters.minFeeB > 0n ? plan.parameters.minFeeB : 1n;
  let budgets: BudgetMap = new Map();
  for (let attempt = 0; attempt < 12; attempt++) {
    const balanced = balancePlan(plan, fee);
    const transaction = assemble(plan, balanced, budgets);
    const unsignedCbor = transaction.toCbor();
    const requiredWitnesses = expectedSigners(plan, balanced);
    const expectedSignedSize = signedSize(
      transaction,
      requiredWitnesses.length,
    );
    const nextFee = minimumFee(plan, expectedSignedSize, budgets);
    if (nextFee > fee) {
      fee = nextFee;
      continue;
    }
    const expected = new Set(
      expectedRedeemers(plan, balanced).map(({ key }) => key),
    );
    const evaluated = new Map<string, Budget>();
    for (const { tag, index, budget } of await provider.evaluateTx(
      unsignedCbor,
    )) {
      const key = `${tag}:${index}`;
      if (
        !expected.delete(key) ||
        !Number.isSafeInteger(budget.mem) ||
        !Number.isSafeInteger(budget.steps) ||
        budget.mem <= 0 ||
        budget.steps <= 0
      )
        throw new Error("Unexpected evaluation result.");
      evaluated.set(key, {
        mem: BigInt(budget.mem),
        steps: BigInt(budget.steps),
      });
    }
    if (expected.size)
      throw new Error("Evaluation did not cover all planned script purposes.");
    if (!sameBudget(budgets, evaluated)) {
      budgets = evaluated;
      continue;
    }
    const inspection = verifyUnsigned(unsignedCbor, plan, balanced, evaluated);
    ensureCurrent(plan.intent, await provider.getTip());
    return {
      unsignedCbor,
      inspection,
      requiredWitnesses,
      expectedSignedSize,
      evaluation: [...evaluated].map(([purpose, budget]) => ({
        purpose,
        ...budget,
      })),
      outputFunding: plan.outputs.map(
        ({ value }, index) =>
          (value.find(({ unit }) => unit === "lovelace")?.quantity ?? 0n) -
          (plan.intent.outputs[index]?.value.find(
            ({ unit }) => unit === "lovelace",
          )?.quantity ?? 0n),
      ),
      verify(cbor: string) {
        const received = verifyUnsigned(cbor, plan, balanced, evaluated);
        if (received.bodyHash !== inspection.bodyHash)
          throw new Error("The exact evaluated transaction body changed.");
        return received;
      },
    };
  }
  throw new Error(
    "Fee and evaluation did not stabilize within the build limit.",
  );
}
