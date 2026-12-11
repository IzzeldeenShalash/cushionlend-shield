import {
  AgreementVault,
  type MultiProtectedAcceptance,
  type ProtectedAcceptance,
  type RefinancedAgreement,
  type UnprotectedAcceptance,
} from "./accept.js";
import type { LedgerReader } from "./index.js";
import type { OfferWalletPlan } from "./offers.js";

export type RefinanceRequest = {
  readonly old: RefinancedAgreement;
  readonly fresh:
    | UnprotectedAcceptance
    | ProtectedAcceptance
    | MultiProtectedAcceptance;
};

export class RefinanceVault extends AgreementVault {
  buildRefinance(
    provider: LedgerReader,
    wallet: OfferWalletPlan,
    request: RefinanceRequest,
  ) {
    return this.buildOrigination(provider, wallet, request.fresh, request.old);
  }
}
