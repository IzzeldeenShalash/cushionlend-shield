import { type AbiRoot, decodeAbi, encodeAbi } from "@cushionlend/shared";
import { blake2b, HexBlob } from "@meshsdk/core-cst";

export type { AbiRoot, OutputRef } from "@cushionlend/shared";
// Generated CIP-57 definitions and this adapter share one ABI data order.
export { agreementId, encodeOutputRef, termsHash } from "@cushionlend/shared";

export function datumCodec(value: AbiRoot<"datum">): string {
  return encodeAbi("datum", value);
}

export function spendCodec(value: AbiRoot<"spend">): string {
  return encodeAbi("spend", value);
}

export function mintCodec(value: AbiRoot<"mint">): string {
  return encodeAbi("mint", value);
}

export function tagCodec(tag: AbiRoot<"tag">): string {
  return encodeAbi("tag", tag);
}

export function tagHash(tag: AbiRoot<"tag">): string {
  return blake2b.hash(HexBlob(tagCodec(tag)), 32);
}

export function taggedOutputTag(bytes: string): AbiRoot<"tag"> {
  return decodeAbi("tag", bytes);
}

export { decodeAbi };
