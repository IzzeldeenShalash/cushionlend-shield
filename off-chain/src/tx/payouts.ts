import { type AbiRoot, type AbiValue, encodeAbi } from "@cushionlend/shared";
import { type OutputSpec, outputsWithMinAda, type Units } from "./value.js";

export type TaggedPayout = {
  readonly tag: AbiRoot<"tag">;
  readonly output: OutputSpec;
};

export function taggedPayout(
  tag: AbiRoot<"tag">,
  address: string,
  value: Units,
  cap: bigint,
): TaggedPayout {
  return {
    tag,
    output: {
      address,
      value,
      maxTopUp: cap,
      datum: { kind: "inline", cbor: encodeAbi("tag", tag) },
    },
  };
}

export function fundPayouts(
  payouts: readonly TaggedPayout[],
  {
    coinsPerUtxoByte,
    maxValSize,
  }: { readonly coinsPerUtxoByte: bigint; readonly maxValSize: number },
  maxPayoutTopUp: bigint,
) {
  const funding: AbiValue<"shield/types/OutputFunding">[] = [];
  const ada = ({ value }: OutputSpec) =>
    value.find(({ unit }) => unit === "lovelace")?.quantity ?? 0n;
  let total = 0n;
  const outputs = payouts.map(({ tag, output }) => {
    const topUp =
      ada(outputsWithMinAda(output, coinsPerUtxoByte, maxValSize)) -
      ada(output);
    total += topUp;
    if (topUp > 0n)
      funding.push({ kind: "OutputFunding", tag, lovelace: topUp });
    return { ...output, maxTopUp: topUp };
  });
  if (total > maxPayoutTopUp)
    throw new RangeError(
      "The sum of payout top-ups exceeds the approved limit.",
    );
  return { funding, outputs, topUps: outputs.map(({ maxTopUp }) => maxTopUp) };
}
