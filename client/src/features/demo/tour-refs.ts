/**
 * The demo records the tour walks through, read from the demo dataset the
 * same way the app reads them, so the tour shows what the screens show.
 */
import type { LoanView } from "../loans/model";
import type { OfferView } from "../market/model";
import { DEMO_ADDRESS, DEMO_KEY, demoResponse } from "./dataset";
import { pickLoan, pickOffer, type TourRefs } from "./tour-steps";

function items<T>(path: string): T[] {
  const reply = demoResponse("GET", path, null);
  if (reply?.status !== 200) return [];
  const body = reply.body as { data?: { items?: T[] } };
  return body.data?.items ?? [];
}

export function demoTourRefs(): TourRefs {
  try {
    const offers = items<OfferView>("/api/v1/offers?limit=100");
    const protections: Record<string, number> = {};
    for (const o of offers)
      protections[o.ref] = items(
        `/api/v1/protection-offers?limit=100&offerRef=${encodeURIComponent(o.ref)}`,
      ).length;
    const loans = items<LoanView>(
      `/api/v1/loans?limit=100&role=borrower&state=active&address=${encodeURIComponent(DEMO_ADDRESS)}`,
    );
    return {
      offerRef: pickOffer(offers, protections, DEMO_KEY),
      loanId: pickLoan(loans),
      address: DEMO_ADDRESS,
    };
  } catch {
    // The steps that need a record fall back to a screen that needs none.
    return { address: DEMO_ADDRESS };
  }
}
