import { referenceKey } from "../query/index.js";
import type { PreparedPlan, ResolvedInput } from "./plan.js";
import {
  addValue,
  minimumAda,
  type OutputSpec,
  sdkOutput,
  units,
} from "./value.js";

export type BalancedPlan = {
  readonly funding: readonly ResolvedInput[];
  readonly outputs: readonly OutputSpec[];
  readonly fee: bigint;
  readonly collateral: readonly ResolvedInput[];
  readonly collateralReturn?: OutputSpec;
  readonly totalCollateral?: bigint;
};

const ada = (input: ResolvedInput) => input.value.get("lovelace") ?? 0n;
const larger = (a: ResolvedInput, b: ResolvedInput) =>
  ada(a) === ada(b)
    ? referenceKey(a.ref).localeCompare(referenceKey(b.ref))
    : ada(a) > ada(b)
      ? -1
      : 1;

export function divideUp(value: bigint, divisor: bigint) {
  return (value + divisor - 1n) / divisor;
}

function collateralFor(
  plan: PreparedPlan,
  fee: bigint,
): Pick<BalancedPlan, "collateral" | "collateralReturn" | "totalCollateral"> {
  if (!plan.executions.length) return { collateral: [] };
  const { collateralPercent, maxCollateralInputs, coinsPerUtxoByte } =
    plan.parameters;
  const required = divideUp(fee * BigInt(collateralPercent), 100n);
  if (required <= 0n || required > plan.intent.maxCollateral)
    throw new RangeError("Required collateral exceeds the approved cap.");
  const sorted = [...plan.collateral].sort(larger);
  for (
    let count = 1;
    count <= Math.min(maxCollateralInputs, sorted.length);
    count++
  ) {
    const result = select(0, count, [], 0n);
    if (result) return result;
  }
  throw new RangeError("No approved collateral selection with a valid return.");

  function select(
    start: number,
    count: number,
    refs: ResolvedInput[],
    total: bigint,
  ):
    | Pick<BalancedPlan, "collateral" | "collateralReturn" | "totalCollateral">
    | undefined {
    if (!count) {
      if (total < required) return undefined;
      if (total === required)
        return { collateral: refs, totalCollateral: required };
      const collateralReturn: OutputSpec = {
        address: plan.intent.changeAddress,
        value: [{ unit: "lovelace", quantity: total - required }],
      };
      if (
        total - required <
        minimumAda(sdkOutput(collateralReturn), coinsPerUtxoByte)
      )
        return undefined;
      return { collateral: refs, collateralReturn, totalCollateral: required };
    }
    for (let index = start; index <= sorted.length - count; index++) {
      const candidate = sorted[index];
      if (!candidate) break;
      const selected = select(
        index + 1,
        count - 1,
        [...refs, candidate],
        total + ada(candidate),
      );
      if (selected) return selected;
    }
    return undefined;
  }
}

export function balancePlan(plan: PreparedPlan, fee: bigint): BalancedPlan {
  if (fee <= 0n || fee > plan.intent.maxFee)
    throw new RangeError("Fee exceeds the approved cap.");
  const available = [...plan.wallet].sort(larger);
  const funding = [...plan.forced];
  const remainder = new Map<string, bigint>();
  addValue(remainder, plan.need, -1n);
  addValue(remainder, new Map([["lovelace", fee]]), -1n);
  for (const selected of funding) {
    addValue(remainder, selected.value);
    const index = available.indexOf(selected);
    available.splice(index, 1);
  }
  for (;;) {
    const deficit = [...remainder].find(
      ([unit, quantity]) => unit !== "lovelace" && quantity < 0n,
    )?.[0];
    if (!deficit && (remainder.get("lovelace") ?? 0n) >= 0n) {
      if (!remainder.size)
        return {
          funding,
          outputs: plan.outputs,
          fee,
          ...collateralFor(plan, fee),
        };
      const change: OutputSpec = {
        address: plan.intent.changeAddress,
        value: units(remainder),
      };
      const output = sdkOutput(change);
      if (output.amount().toCbor().length / 2 > plan.parameters.maxValSize)
        throw new RangeError("Wallet change exceeds the ledger value limit.");
      if (
        output.amount().coin() >=
        minimumAda(output, plan.parameters.coinsPerUtxoByte)
      ) {
        return {
          funding,
          outputs: [...plan.outputs, change],
          fee,
          ...collateralFor(plan, fee),
        };
      }
    }
    const index = deficit
      ? available.findIndex((input) => input.value.has(deficit))
      : available.findIndex((input) => ada(input) > 0n);
    if (index < 0)
      throw new RangeError(
        "Insufficient approved funding or lawful wallet change.",
      );
    const [selected] = available.splice(index, 1);
    if (!selected) throw new Error("No matching funding input.");
    funding.push(selected);
    addValue(remainder, selected.value);
  }
}
