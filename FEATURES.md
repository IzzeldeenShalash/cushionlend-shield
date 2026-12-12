# Features

CushionLend Shield's core protocol does one thing: fixed-term loans in tUSDM against ADA collateral, with up to three protectors who lock reserves behind a loan before it starts. On top of that core we built 46 product features for borrowers, lenders, protectors and the people who evaluate them, and we translated the interface into 20 languages. Everything runs on the Cardano Preprod testnet with test assets that have no value. Every feature has unit tests and browser tests at desktop and phone widths, and you can try almost all of them in the demo account. The exceptions are noted under "Try it".

None of these features changes the on-chain validators. They read the same chain index, build the same transactions and ask the same wallet for a signature as the core app.

## Summary

| # | Feature | Area | Who it helps | Where |
| ---: | :--- | :--- | :--- | :--- |
| 1 | [Shareable credit passport card and link](#share-passport) | Credit and reputation | Borrower | `/app/credit/:address` |
| 2 | [Bond screen on the secondary market](#bond-screen) | Lending and the market | Lender, protector | `/app/positions` |
| 3 | [Protection basket](#protection-basket) | Protection | Protector | `/app/protection` |
| 4 | [Loan coach in the Shield Assistant](#loan-coach) | AI assistant and help | Borrower | Assistant, any app screen |
| 5 | [Public transaction checker](#tx-checker) | Trust and transparency | Everyone | `/check` |
| 6 | [Maturity reminders](#maturity-reminders) | Borrowing | Borrower | `/app/loans/:id` |
| 7 | [Treasury Desk report](#treasury-desk) | Portfolio and accounting | Lender, protector | `/app/report` |
| 8 | [Accounting CSV export](#accounting-csv) | Portfolio and accounting | Everyone | `/app/portfolio`, `/app/activity`, `/app/report` |
| 9 | [Offer watch](#offer-watch) | Borrowing | Borrower | `/app/market` |
| 10 | [Repeat an offer](#repeat-offer) | Lending and the market | Lender | `/app/market`, `/app/market/new` |
| 11 | [Extend your loan](#extend-loan) | Borrowing | Borrower | `/app/loans/:id` |
| 12 | [Collateral health alerts](#collateral-health) | Borrowing | Borrower, lender | `/app/loans/:id` |
| 13 | [Embeddable credit badge (SVG)](#credit-badge) | Credit and reputation | Borrower | `/api/v1/credit/:address/badge.svg` |
| 14 | [Earn-with-protection calculator](#calculator) | Sharing, alerts and growth | Lender | `/` |
| 15 | [Guided demo tour](#demo-tour) | AI assistant and help | Everyone | `/` and the demo banner |
| 16 | [Invite link and banner](#invite-link) | Sharing, alerts and growth | Everyone | `/app/credit/:address`, `/` |
| 17 | [Offer ladder](#offer-ladder) | Lending and the market | Lender | `/app/market/new` |
| 18 | [Rate curve](#rate-curve) | Borrowing | Borrower | `/app/market` |
| 19 | [Repayment planner](#repayment-plan) | Borrowing | Borrower | `/app/loans/:id` |
| 20 | [Presenter screen](#presenter) | Sharing, alerts and growth | Everyone | `/app/present` |
| 21 | [Monthly flows chart](#monthly-flows) | Portfolio and accounting | Everyone | `/app/portfolio` |
| 22 | [Shareable Risk Lab scenarios](#risk-scenarios) | Sharing, alerts and growth | Lender, protector | `/app/risk` |
| 23 | [Glossary tips](#glossary) | AI assistant and help | Everyone | Agreement, market, Lend, Protection, Risk Lab and other screens |
| 24 | [Get started checklist](#get-started) | AI assistant and help | Everyone | `/app` |
| 25 | [Reserve returned alerts for protectors](#reserve-returned) | Protection | Protector | `/app/notifications` |
| 26 | [Public leaderboard (opt-in, signed)](#leaderboard) | Credit and reputation | Borrower, protector | `/leaderboard` |
| 27 | [Proof of reserves](#reserves) | Trust and transparency | Everyone | `/reserves` |
| 28 | [QR codes on share links](#qr-codes) | Sharing, alerts and growth | Everyone | Share passport dialog, `/check` |
| 29 | [Voice questions to the assistant](#voice) | AI assistant and help | Everyone | Assistant, any app screen |
| 30 | [Explain my loan](#explain-loan) | AI assistant and help | Borrower, lender | `/app/loans/:id` |
| 31 | [Command palette (Ctrl+K)](#command-palette) | AI assistant and help | Everyone | Any app screen |
| 32 | [Year summary (printable, CSV)](#year-summary) | Portfolio and accounting | Everyone | `/app/portfolio` |
| 33 | [Business model simulator](#business-simulator) | Sharing, alerts and growth | Everyone | `/business` |
| 34 | [Use-case stories](#stories) | Sharing, alerts and growth | Everyone | `/stories` |
| 35 | [Address labels](#address-labels) | Portfolio and accounting | Everyone | `/app/settings` and wherever an address shows |
| 36 | [Protector exposure](#exposure) | Protection | Protector | `/app/protection` |
| 37 | [Milestones](#milestones) | Credit and reputation | Everyone | `/app/credit/:address` |
| 38 | [Service status page](#status) | Trust and transparency | Everyone | `/status` |
| 39 | ["Data as of block N" badge](#data-as-of-block) | Trust and transparency | Everyone | App header, public footer |
| 40 | [Agreement timeline](#timeline) | Portfolio and accounting | Everyone | `/app/loans/:id` |
| 41 | [Printable receipt](#receipt) | Portfolio and accounting | Everyone | `/app/loans/:id` |
| 42 | [Loan request board](#request-board) | Lending and the market | Borrower, lender | `/app/requests` |
| 43 | [Borrower check](#borrower-check) | Lending and the market | Lender | `/app/requests`, `/app/market/new` |
| 44 | [Request alerts](#request-alerts) | Lending and the market | Lender | `/app/requests` |
| 45 | [Phone push notifications](#push) | Sharing, alerts and growth | Everyone | `/app/notifications` |
| 46 | [Weekly digest (push and Telegram)](#digest) | Sharing, alerts and growth | Everyone | `/app/notifications`, `/app/digest` |
| + | [Interface in 20 languages](#languages) | Languages | Everyone | Language menu on every screen |

---

## Borrowing

<a id="maturity-reminders"></a>
### 6. Maturity reminders

*A calendar file and a countdown so a borrower does not miss the repayment deadline.*

**What it is.** An active agreement's page offers "Add to calendar". It downloads one calendar event at maturity with the amount due and a link to the repay page. In the last seven days before maturity, a banner counts down to the deadline.

**How it works**
- The browser builds an iCalendar file (RFC 5545). It has one event at maturity in UTC and alerts 7 days, 1 day and 1 hour before.
- The countdown uses ledger time, not the device clock, and reads, for example, "Due in 3 days 4 hours — repay to keep your collateral".
- The borrower sees a repay link. Everyone else sees a neutral line.
- Nothing is sent or stored by the server. The file belongs to the user.
- Code: `client/src/features/loans/reminders.ts`, `client/src/features/loans/maturity-reminder.tsx`.

**Why it matters.** At maturity the lender may claim the collateral, and there is no grace period on chain. A reminder in the borrower's own calendar is the simplest way to avoid losing collateral by forgetting a date.

**Try it.** Open any active agreement at `/app/loans/:id`. In the demo account, open an active loan from the Portfolio.

<a id="offer-watch"></a>
![Offer watch](docs/images/features/offer-watch.png)

### 9. Offer watch

*Save what you would borrow at, and get told when a matching offer appears.*

**What it is.** A borrower saves one or more watches on the Borrow page: the smallest amount, the highest interest for the term, the longest term and, optionally, a minimum protection. When a new open offer matches, the in-app inbox raises a notification.

**How it works**
- An offer matches when it is open and unexpired, in the watched asset, not the viewer's own, public or private to the viewer, and meets every limit.
- The rate test compares interest ÷ principal as an exact fraction with no rounding.
- Each offer notifies at most once. After it matches, its reference is remembered and never raises a second alert.
- Watches and the seen list are kept in this browser only.
- Code: `client/src/features/market/offer-watch.ts`, `client/src/features/market/offer-watch-panel.tsx`, `client/src/features/market/offer-watch-context.tsx`.

**Why it matters.** Lenders post offers and borrowers accept them, so a borrower whose terms are not on the market today has to keep checking. A watch does the checking and keeps the borrower's criteria private.

**Try it.** `/app/market`, panel "Offer Watch". In the demo account, save a watch against the demo offers.

<a id="extend-loan"></a>
![Extend your loan](docs/images/features/extend-loan.png)

### 11. Extend your loan

*Find the offer that buys a borrower more time for the least extra cost.*

**What it is.** On a borrower's own active agreement, an "Extend your loan" card shows the best open offer for refinancing into a later maturity. It states the new date, the cash paid out now, the collateral change and the honest cost.

**How it works**
- An offer qualifies only if the refinance flow would accept it: native lane, open, same settlement asset, principal P at least the remaining debt D, not the borrower's own, open to this borrower, not about to expire, protection limits that can be met, and the agreement not inside the signing window before maturity.
- Among those, it picks the lowest extra cost per extra day of time. Ties go to the longer term, then less collateral, then the offer reference.
- The card compares the total if the loan is kept (D) with the net total if extended: D + I + premiums. It states plainly that refinancing never lowers what the borrower pays in total.
- "Review refinance" opens the refinance screen with that offer chosen. The card and the screen share one set of rules.
- Code: `client/src/features/loans/extend.ts`, `client/src/features/loans/extend-card.tsx`.

**Why it matters.** A borrower near maturity who cannot repay in full risks losing collateral. The card turns a search across the market into one clear option, and it shows the real cost instead of presenting refinancing as a saving.

**Try it.** `/app/loans/:id` on an active loan you borrowed. The card appears only when an open offer qualifies. In the demo account, open an active borrowed loan.

<a id="collateral-health"></a>
### 12. Collateral health alerts

*A break-even ADA price and a coverage label, with an optional price alert.*

**What it is.** The agreement page shows the ADA price below which a default claim would be worth less than the remaining debt. It labels the cushion at the user's own reference price and can raise an in-app alert at a price the user saves.

**How it works**
- Break-even in tUSDM per ADA is D ÷ C for the borrower, and max(0, D − R) ÷ C for the lender, where R is the protectors' reserves.
- Coverage at reference price p is (C × p + R) ÷ D. Under 100% reads "Below break-even", under 125% "Thin cushion", otherwise "Healthy", each with an icon and a label.
- The reference price is the user's assumption. It starts at the Risk Lab's default because the protocol has no price feed and no price-triggered liquidation.
- A saved alert price raises a notification of kind "alert" in this browser. Nothing is sent anywhere.
- Code: `client/src/features/loans/health.ts`, `client/src/features/loans/health-panel.tsx`.

**Why it matters.** Without liquidation, borrowers and lenders still want to know how much cushion a loan has. This gives them one clear number and a warning they set themselves, without adding an oracle to the protocol.

**Try it.** `/app/loans/:id`, panel "Collateral health". In the demo account, open any active loan and change the reference price.

<a id="rate-curve"></a>
![Rate curve](docs/images/features/rate-curve.png)

### 18. Rate curve

*Every open offer on one chart: term against the interest it charges.*

**What it is.** The Borrow page plots the loaded open offers by term against their rate for the term. A dashed line marks the best rate in each term range, so a borrower sees at a glance what a week, a month or a quarter costs.

**How it works**
- Rate = interest ÷ principal in whole basis points, rounded down. It is the rate for the term, not annualized.
- Terms fall into four ranges (up to 7 days, 8 to 30, 31 to 90, over 90). The best rate in a range is the lowest, then the larger principal, then the shorter term.
- An offer private to another borrower is drawn but never counted as the best rate. The wallet's own offers are left out.
- Dot size shows principal. The fill shows protection (filled required, ringed allowed, hollow none), so nothing depends on color alone. A Table view lists the same offers.
- Each dot links to the offer's borrow page.
- Code: `client/src/features/market/rate-curve.ts`, `client/src/features/market/rate-curve-chart.tsx`.

**Why it matters.** A list of offers hides the shape of the market. The curve shows whether a longer term is worth its price, which is the first question a borrower asks.

**Try it.** `/app/market`, above the offer list. In the demo account, open Borrow.

<a id="repayment-plan"></a>
![Repayment planner](docs/images/features/repayment-plan.png)

### 19. Repayment planner

*Split the remaining debt into 2 to 6 payments before maturity.*

**What it is.** A borrower chooses a number of payments and gets a schedule that follows the protocol's repayment rules, with the collateral left after each payment and a calendar file of the dates.

**How it works**
- Every payment but the last is a partial repayment strictly below the debt then outstanding. The last pays the rest through the full-repayment branch, because a partial payment can never close an agreement.
- The last payment is due a lead time before maturity: a tenth of the time left, between 10 minutes and one day. Payments are at least 10 minutes apart.
- Collateral after each payment uses the validator's own formula, ceil(C0 × D′ ÷ D0).
- All amounts use exact integer (BigInt) maths. Each row links to the repay screen, where each payment is reviewed and signed on its own.
- Code: `client/src/features/loans/repayment-plan.ts`, `client/src/features/loans/repayment-planner.tsx`.

**Why it matters.** Paying in parts releases collateral as the debt falls, but the rules are strict about timing. A plan built on those rules lets a borrower budget without guessing.

**Try it.** `/app/loans/:id` on a loan you borrowed, panel "Plan repayments". In the demo account, open an active borrowed loan.

---

## Lending and the market

<a id="bond-screen"></a>
![Bond screen on the secondary market](docs/images/features/bond-screen.png)

### 2. Bond screen on the secondary market

*Listed positions priced like bonds: what you pay, what you get if repaid, and what you get at default.*

**What it is.** The secondary market lists lender positions and protector slots for sale. Each listing now shows the payoff if the loan is repaid, the return and a simple annualized return against the asking price, the time to maturity, and what the buyer receives if the borrower defaults.

**How it works**
- A lender position pays the remaining debt D on repayment. At default it receives the remaining collateral and every protector's remaining reserve, in kind.
- A protector slot gets its remaining reserve back on repayment and loses it at default. The premium stays with the original protector.
- Annualized return = gain ÷ price × 365 days ÷ time left, in basis points, rounded down. It is marked "if repaid, not guaranteed".
- Listings sort by highest annualized return by default, and also by return, price, expiry or newest. They filter by term range.
- All figures are exact integers from the agreement's indexed fields.
- Code: `client/src/features/positions/yield.ts`, `client/src/features/positions/positions-page.tsx`.

**Why it matters.** A buyer of a position is buying a short fixed-income instrument. Showing it the way bond desks do makes prices comparable and makes the default case explicit, which builds a real secondary market.

**Try it.** `/app/positions`. In the demo account, open the Secondary Market.

<a id="repeat-offer"></a>
### 10. Repeat an offer

*Post the same lending offer again in one click.*

**What it is.** A lender's own offers that expired, were taken or were cancelled can be opened again in the create-offer form with the same terms.

**How it works**
- Terms are copied as they were: asset, principal, interest, term, collateral, protection limits, premium cap, locked ADA and any borrower restriction.
- The expiry is not copied. The form carries the original lifetime in hours, and the new expiry is set from chain time when the transaction is built.
- Collateral and locked ADA round up to whole ADA, so a repeated offer never asks for less than the original.
- The index lists only open offers, so this browser remembers the wallet's own offers it has seen open in order to offer the closed ones.
- Code: `client/src/features/market/repeat-offer.ts`, `client/src/features/market/own-offers.tsx`.

**Why it matters.** Lenders who like a set of terms tend to lend on them again. Removing the retyping keeps capital working and reduces input mistakes.

**Try it.** `/app/market`, "Your open offers", then "Repeat this offer", which opens `/app/market/new` prefilled. In the demo account, the form prefills but the demo wallet does not sign.

<a id="offer-ladder"></a>
![Offer ladder](docs/images/features/offer-ladder.png)

### 17. Offer ladder

*Split one lending total across several offers with staggered terms.*

**What it is.** A lender enters a total, a target rate and a layout of terms (for example 7, 30 and 90 days). The planner splits the total into 2 to 6 rungs, each one an ordinary offer.

**How it works**
- The rate can be set per term or as a simple 365-day rate scaled to each rung's term. Each rung can also have its own rate.
- Principal and collateral are split evenly, toward shorter terms or toward longer terms, using the largest-remainder method, so the rungs sum exactly to the total.
- Every rung stays inside the offer form's bounds (principal, interest, 2 to 1,000,000 ADA collateral, up to 365 days).
- Exact BigInt maths throughout. Each rung opens in the offer form for its own review and signature. Nothing is posted in bulk.
- Code: `client/src/features/market/ladder.ts`, `client/src/features/market/offer-ladder.tsx`.

**Why it matters.** Treasuries ladder maturities so that cash comes back on a schedule and rate risk is spread. The ladder brings that practice to fixed-term lending on Cardano.

**Try it.** `/app/market/new`, panel "Plan a ladder". In the demo account, the rungs open in the form, and signing is refused.

<a id="request-board"></a>
![Loan request board](docs/images/features/request-board.png)

### 42. Loan request board

*Borrowers say what they need, and lenders answer with a private offer.*

**What it is.** A borrower posts a nonbinding, off-chain request such as "1,000 tUSDM for 30 days, up to 4% for the term". A lender who wants to answer clicks "Make a private offer", and the create-offer form opens prefilled and restricted to that borrower.

**How it works**
- A request has an amount (1 to 10¹² tUSDM), a term (1 to 365 days), the most interest for the term, the most ADA collateral and whether protection is wanted. It stays open for 1 to 30 days and then expires by itself. A wallet can have at most three open at a time.
- Posting and cancelling need a CIP-30 `signData` (CIP-8) signature by the address's payment key over a readable sentence with the exact terms and a one-time code. The code is single-use, expires after five minutes and is bound to the address, the action and the terms.
- The server checks the signature and stores only its digest. Writes are rate limited. Reads are public, with filters and paging.
- The prefilled offer sets interest at the borrower's maximum (floored), collateral at the borrower's maximum, and the offer private to the borrower's payment key. It is reviewed and signed like any offer.
- Code: `server/src/services/requests.ts`, `server/src/api/requests.ts`, `client/src/features/requests/`.

**Why it matters.** In this protocol lenders post and borrowers accept, so demand was invisible. The board shows lenders where demand is without moving any funds and without binding anyone.

**Try it.** `/app/requests`, under Markets. In the demo account, made-up requests are listed, and posting does not sign.

<a id="borrower-check"></a>
### 43. Borrower check

*A borrower's record next to their request, before a lender makes an offer.*

**What it is.** Each request card, and the create-offer form whenever a private borrower is set, shows that borrower's credit passport in brief: grade, loans repaid and defaulted, active loans and a link to the full passport.

**How it works**
- The figures come from the same chain-index read as the credit passport page.
- It is labeled as a record of past loans on this protocol, not a credit rating.
- When the offer form opens from a request link that carries the borrower's address, the form names where the prefilled offer came from.
- Code: `client/src/features/requests/borrower-check.tsx`.

**Why it matters.** A lender deciding whether to make a private offer wants to know who is asking. The check puts the on-chain record in front of them at the moment of decision.

**Try it.** `/app/requests`, any request card, or `/app/market/new` with a private borrower. In the demo account, the demo borrowers have records.

<a id="request-alerts"></a>
### 44. Request alerts

*Lenders save criteria and get told when a matching loan request is posted.*

**What it is.** A lender saves alerts with an amount range, a longest term and a least rate for the term. A new request that matches raises one in-app notification of kind "request".

**How it works**
- A request matches when it is open, not the viewer's own, inside the amount range and term, and the borrower's maximum rate is at least the alert's minimum.
- The rate test compares the fractions exactly, with BigInt and no rounding.
- Each request notifies at most once.
- Alerts are kept in this browser.
- Code: `client/src/features/requests/request-alerts.ts`, `client/src/features/requests/request-alerts-panel.tsx`.

**Why it matters.** It is the lender's side of the offer watch. Lenders hear about demand that fits their capital without checking the board.

**Try it.** `/app/requests`, panel "Request Alerts". In the demo account, save an alert against the demo requests.

---

## Protection

<a id="protection-basket"></a>
![Protection basket](docs/images/features/protection-basket.png)

### 3. Protection basket

*Spread a protector's budget across several loans in one plan.*

**What it is.** A protector enters a total reserve budget and an optional most per loan. The panel suggests a few commitments on different borrowers, terms and lenders, each with its reserve and the premium it would earn.

**How it works**
- Only open lender offers that accept protection are considered. The protector's own offers, offers already committed to, offers private to the protector, and offers about to expire are left out, each with a reason.
- Each reserve is at least the offer's minimum, at most its open room and the per-loan cap. The premium asked is the offer's disclosed rate, floor(reserve × maxPremium ÷ maxProtection).
- Picks favor a borrower not yet covered, then a term not yet covered, then a lender not yet used. The budget is then spread evenly within each offer's limits and never exceeded.
- The suggestion is deterministic: the same inputs give the same basket in any order. Each line opens the protection form prefilled, to be reviewed and signed on its own.
- Code: `client/src/features/protection/basket.ts`, `client/src/features/protection/basket-panel.tsx`.

**Why it matters.** Underwriting one loan is concentrated risk. A basket lets a new protector diversify from the first day, which is what makes protection a sensible yield product.

**Try it.** `/app/protection`, panel "Protect a basket". In the demo account, open Protection and enter a budget.

<a id="reserve-returned"></a>
### 25. Reserve returned alerts for protectors

*Tell a protector when a repayment gives their reserve back.*

**What it is.** When an agreement the wallet protects is repaid, the inbox shows "Your reserve of N tUSDM on loan … was returned: the borrower repaid." A partial repayment that releases part of the reserve gets its own message.

**How it works**
- On a partial payment, the release is Rᵢ − floor(R0ᵢ × D′ ÷ D0), the protocol's own rule. A zero release says nothing.
- N comes from the index only. It must agree with the reserve payouts the validator tagged in that transaction. Otherwise a full repayment alert names no amount and a partial one is not raised.
- One alert per transaction and agreement. Each links to the protection market so the reserve can be committed again.
- Closed agreements are followed through the credit history, since positions list only active ones.
- Code: `client/src/features/activity/reserve-returned.ts`.

**Why it matters.** Idle reserve earns nothing. Telling the protector the moment it is free, with an exact amount, keeps protection capital in use.

**Try it.** `/app/notifications`, after a loan you protect is repaid. The alert links to `/app/protection`.

<a id="exposure"></a>
![Protector exposure](docs/images/features/exposure.png)

### 36. Protector exposure

*How much reserve is at risk, on whom, and when it comes back.*

**What it is.** A panel on the protection page groups the protector's reserves on active loans by borrower and by time to maturity, with concentration warnings and the worst case if the largest borrower defaults.

**How it works**
- Maturity windows: past maturity, within 7 days, 8 to 30 days, and longer.
- A borrower holding more than 40% of the reserves at risk is flagged. Reserves on loans past maturity are flagged too.
- The worst case shows the reserve lost, the premiums kept and the net result, since premiums are paid upfront and stay with the protector.
- Exact BigInt maths. Loans in another asset are counted, not summed.
- Code: `client/src/features/protection/exposure.ts`, `client/src/features/protection/exposure-panel.tsx`.

**Why it matters.** A protector needs to know their real downside before committing more. This is the risk view an underwriter expects.

**Try it.** `/app/protection`, panel "Your Exposure". In the demo account, open Protection.

---

## Credit and reputation

<a id="share-passport"></a>
![Shareable credit passport card and link](docs/images/features/share-passport.png)

### 1. Shareable credit passport card and link

*Turn an on-chain repayment record into an image and a public link.*

**What it is.** The credit passport page has a "Share passport" dialog. It draws a card with the grade, a headline such as "8 loans repaid, 0 defaults" and the counts by role, and gives a link to the public passport page.

**How it works**
- Every figure comes from the passport record that the chain index returns. The grade is the same reading as the page's.
- The card is drawn on a canvas at 1200 × 630, the size social sites preview, and downloads as a PNG.
- "Copy link" copies `/app/credit/<address>`. The system share sheet is offered where the browser supports it.
- The share text says "An on-chain record, not a credit rating."
- Code: `client/src/features/credit/share-card.ts`, `client/src/features/credit/share-passport.tsx`.

**Why it matters.** A good repayment record is worth something only if others can see it. Sharing it is how a borrower takes their reputation to the next lender, and how the protocol spreads.

**Try it.** `/app/credit/:address`, "Share passport". In the demo account, open the demo wallet's passport.

<a id="credit-badge"></a>
### 13. Embeddable credit badge (SVG)

*A small badge with a wallet's grade that anyone can embed on a site or README.*

**What it is.** `GET /api/v1/credit/{address}/badge.svg` returns an image such as "CushionLend · Grade A+ · 8/8 repaid", or a neutral "No record". The Share passport dialog previews it and gives HTML and Markdown snippets that link to the passport page.

**How it works**
- The badge reads the same index record as the credit passport. The grade rule is copied to the server because components share no source, and tests on both sides pin them to the same table.
- Every text is escaped. The response is `image/svg+xml`, cached for five minutes, and allowed cross-origin so other sites can show it.
- An invalid or script address is refused with 400. Without the index, the answer is a neutral, uncached 503 badge.
- Code: `server/src/api/badge.ts`, `client/src/features/credit/badge.ts`, `client/src/features/credit/share-extras.tsx`.

**Why it matters.** Builders, DAOs and freelancers already put badges on their pages. A live badge carries the record wherever the borrower is known, and every view points back to the protocol.

**Try it.** `/app/credit/:address`, "Share passport", "Embed badge". In the demo account, the badge preview is drawn in the browser.

<a id="leaderboard"></a>
![Public leaderboard](docs/images/features/leaderboard.png)

### 26. Public leaderboard (opt-in, signed)

*Top borrowers by record and top protectors by premiums, for wallets that chose to appear.*

**What it is.** A public page lists top borrowers by repayment record (grade, then loans repaid) and top protectors by tUSDM premiums earned, then loans protected. Only wallets that opted in appear.

**How it works**
- The server ranks from indexed agreements and their close tags.
- Joining needs a CIP-30 `signData` (CIP-8) signature by the address's payment key over "Show my CushionLend record on the public leaderboard: <nonce>". Leaving needs the same over a removal sentence and deletes the record.
- The nonce is single-use, bound to the address and the action, and expires after five minutes. Only the signature's digest, the address and the payment key hash are stored.
- Writes are rate limited like listing writes.
- Code: `server/src/services/leaderboard.ts`, `client/src/routes/home/leaderboard-page.tsx`.

**Why it matters.** Reputation is a reason to come back, and protectors with a record are easier to trust. Opt-in with a wallet signature means nobody is listed without proving they own the address.

**Try it.** `/leaderboard`. In the demo account, made-up entries are shown and labeled as demo data, and nothing is signed.

<a id="milestones"></a>
### 37. Milestones

*Mark the moments in a wallet's own record and share them.*

**What it is.** When the connected wallet reaches a milestone, its passport page shows a card with a branded image to download and the passport link to share.

**How it works**
- Milestones: the 1st, 3rd, 5th, 10th, 25th, 50th and 100th loan repaid; the first loan protected; total reserves committed passing 1,000 and 10,000 tUSDM; and the first lending offer funded.
- On load they come from the indexed history alone. The reserve totals need each agreement's detail, so those are read only when the user asks, sharing the CSV export's cache.
- Nothing is estimated or invented.
- Code: `client/src/features/credit/milestones.ts`, `client/src/features/credit/milestone-card.tsx`.

**Why it matters.** Small wins keep people using a product. Tying them to real on-chain events makes each one something the user can show.

**Try it.** `/app/credit/:address` for your own connected wallet. The card shows only when the record has a milestone.

---

## Portfolio and accounting

<a id="treasury-desk"></a>
![Treasury Desk report](docs/images/features/treasury-desk.png)

### 7. Treasury Desk report

*A print-ready statement of a wallet's positions for DAOs and treasuries.*

**What it is.** A one-page report with a summary of what the wallet has lent, borrowed and protected, every active position, a stress test and the recovery at default. The browser's print dialog saves it as a PDF.

**How it works**
- Totals are read from the wallet's live agreements in the chain index, in the native lane's settlement asset. Other assets are listed but not added in.
- The summary includes positions maturing in the next 30 days.
- The stress test and recovery tables run the Risk Lab's own model at its default assumptions, and say "A scenario, not a forecast".
- A print stylesheet prints only the report.
- Code: `client/src/features/report/report-page.tsx`, `client/src/features/report/summary.ts`, `client/src/features/report/report.css`.

**Why it matters.** Treasuries have to report to their members. This is the document a treasurer brings to a governance call, and it is the base of the Treasury Desk offering in the business model.

**Try it.** `/app/report`, linked from the Portfolio and the Risk Lab. In the demo account, the report fills with the demo positions.

<a id="accounting-csv"></a>
### 8. Accounting CSV export

*One row per on-chain event, ready for a spreadsheet or an accountant.*

**What it is.** "Download CSV" exports every event the chain records for the wallet in each role: originations, interest earned, premiums received and paid, partial and full repayments, default claims, position sales and refinances.

**How it works**
- Columns: `date_utc`, `loan_id`, `role`, `event`, `asset`, `amount`, `tx_hash`, as RFC 4180 CSV.
- Amounts are signed from the wallet's side (positive in, negative out) and written as exact decimals.
- An event whose amount the index does not state keeps a blank amount. An event the index does not record is left out. Nothing is estimated.
- Code: `client/src/features/report/accounting.ts`, `client/src/features/report/export-button.tsx`.

**Why it matters.** Lending creates income that people must account for. A clean export with transaction hashes saves hours and makes every line verifiable.

**Try it.** `/app/portfolio`, `/app/activity` or `/app/report`, "Download CSV". In the demo account, the export reads the demo history.

<a id="monthly-flows"></a>
![Monthly flows chart](docs/images/features/monthly-flows.png)

### 21. Monthly flows chart

*Income and principal flows month by month.*

**What it is.** The Portfolio has a chart of the wallet's flows by UTC month in two views. Income shows interest earned, premiums received and premiums paid. Principal shows repayments, reserves released and claims.

**How it works**
- It reads the same accounting rows as the CSV and groups them by month and kind.
- The two views are never added together, because a lender's repayment already includes the interest the income view shows.
- Sums are exact BigInt amounts, one asset at a time. Rows without a stated amount are counted but never summed.
- The chart loads only when the user asks ("Show monthly chart"), since it reads every agreement's detail.
- Code: `client/src/features/portfolio/monthly-flows.ts`, `client/src/features/portfolio/flows-chart.tsx`.

**Why it matters.** A list of transactions does not show a trend. The chart answers the first question an investor asks of any yield product: what did it earn, and when.

**Try it.** `/app/portfolio`, "Show monthly chart". In the demo account, open the Portfolio.

<a id="year-summary"></a>
![Year summary](docs/images/features/year-summary.png)

### 32. Year summary (printable, CSV)

*One calendar year of income and principal flows, on one printable page.*

**What it is.** The Portfolio's Year Summary panel summarizes one UTC calendar year per asset: income, principal flows kept apart from income, and loans started and closed by role. It prints as a PDF and exports that year's CSV.

**How it works**
- Income is interest earned, premiums received, premiums paid and net income. Principal flows are repayments received and made, reserves released and claims received and paid, never added to income.
- It reads the same accounting rows as the CSV and the monthly chart, only when asked.
- The year defaults to the newest year with events, and the list always includes the current year.
- "Print or save as PDF" prints only the summary. "CSV of <year>" exports that year's rows in the same CSV format.
- Code: `client/src/features/portfolio/year-summary.ts`, `client/src/features/portfolio/year-summary-panel.tsx`.

**Why it matters.** Year end is when people need numbers. A summary that separates income from returned principal is what a tax preparer or a DAO treasurer asks for.

**Try it.** `/app/portfolio`, panel "Year Summary". In the demo account, open the Portfolio.

<a id="address-labels"></a>
### 35. Address labels

*Name the counterparties you deal with, such as "Ali – lender".*

**What it is.** A user can give any address or payment key hash a short label. The label then shows wherever that party appears: on agreements, secondary listings, the passport page, notifications and the exposure panel.

**How it works**
- Labels are kept in this browser, per wallet and network.
- A label is one line of plain text of at most 40 characters, with no markup, control characters or direction overrides. Labels are only ever rendered as text.
- Settings lists every label and can export them to a JSON file and import them on another device.
- Code: `client/src/features/labels/labels.ts`, `client/src/features/labels/address-label.tsx`, `client/src/features/labels/labels-panel.tsx`.

**Why it matters.** Addresses are long and look alike. Naming repeat counterparties makes a portfolio readable and helps people notice an address they do not know.

**Try it.** Click the label control next to any address, or open `/app/settings`, "Address Labels". In the demo account, label a demo lender.

<a id="timeline"></a>
![Agreement timeline](docs/images/features/timeline.png)

### 40. Agreement timeline

*Every step of an agreement's life, with amounts and links.*

**What it is.** An agreement's page shows a vertical timeline of its indexed transitions: origination, each protector's commitment, partial repayments, position sales, then repayment, claim or refinance.

**How it works**
- Each step shows its UTC time, block and version, with links to the Transaction X-Ray and Cardanoscan.
- Amounts come from the validator's settlement tags in that transaction. A partial repayment without tags reads the indexed debt and collateral changes.
- Origination shows the principal, interest and collateral locked. An unclassified step is shown as such, with no amount.
- Code: `client/src/features/loans/timeline.ts`, `client/src/features/loans/loan-timeline.tsx`.

**Why it matters.** People trust what they can trace. The timeline shows the whole history of one loan on one screen, each step linked to the chain.

**Try it.** `/app/loans/:id`, section "Timeline". In the demo account, open any demo loan.

<a id="receipt"></a>
### 41. Printable receipt

*A clean record of one agreement to keep or send.*

**What it is.** "Download receipt" opens a print-ready receipt of the agreement and the browser's print dialog, which saves it as a PDF.

**How it works**
- The receipt lists the terms, the parties' keys, the current state, the totals and every step with its full transaction hash.
- A print stylesheet prints only the receipt, as the Treasury report does.
- In demo mode the receipt is marked as demo data.
- Code: `client/src/features/loans/loan-timeline.tsx`, `client/src/features/loans/receipt.css`.

**Why it matters.** A business that borrows or lends needs paperwork. A receipt with full hashes is something an accountant can file and anyone can check on chain.

**Try it.** `/app/loans/:id`, "Download receipt". In the demo account, the receipt is labeled as demo data.

---

## AI assistant and help

<a id="loan-coach"></a>
![Loan coach](docs/images/features/loan-coach.png)

### 4. Loan coach in the Shield Assistant

*Ask to borrow an amount and see the three cheapest offers side by side.*

**What it is.** When someone tells the Shield Assistant they want to borrow an amount, it shows the cheapest open offers that lend at least that much in a comparison table: what you receive, the interest, the total to repay, the rate for the term, the term, when it would mature and the collateral.

**How it works**
- The local model only recognizes the request. It names a "rank cheapest" action with an amount, and the server checks that action against a closed list.
- Every figure is exact integer maths on the live offers' own fields. Nothing in the table comes from the model.
- The table marks the cheapest rate, comparing fractions exactly. Fewer than three matches are stated plainly, and none points to the market.
- Each choice opens the borrow screen, where the user reviews the transaction and signs in their wallet. The coach never signs.
- Code: `client/src/features/assistant/coach.ts`, `client/src/features/assistant/coach-task.tsx`.

**Why it matters.** "I need 500 tUSDM" is how people think, not "filter by principal and sort by rate". The coach answers in their words while keeping every number verifiable.

**Try it.** Open "Ask Shield AI" on any app screen and type "I want to borrow 500 tUSDM". In the demo account, the comparison uses the demo offers.

<a id="demo-tour"></a>
![Guided demo tour](docs/images/features/demo-tour.png)

### 15. Guided demo tour

*Two minutes, eight steps, from the market to the credit passport.*

**What it is.** "Take the 2-minute tour" walks a visitor through the demo account: the lending market, one offer's full cost, borrowing with protection, reviewing before you sign, protectors and premiums, repaying, all positions, and the credit passport.

**How it works**
- Each step opens its screen and highlights the element it explains. Next, Back and Esc work from the keyboard.
- Outside demo mode, starting the tour switches the tab into the demo account first and resumes after the reload.
- The tour's place is kept for the browser tab only.
- It navigates and highlights. It never builds, signs or submits.
- Code: `client/src/features/demo/tour-steps.ts`, `client/src/features/demo/demo-tour.tsx`, `client/src/features/demo/tour-session.ts`.

**Why it matters.** A judge or a new user has little time. The tour shows the whole product story in order without a wallet or test funds.

**Try it.** `/`, "Take the 2-minute tour", or the tour button on the demo banner.

<a id="glossary"></a>
![Glossary tips](docs/images/features/glossary.png)

### 23. Glossary tips

*Small "Explain this" tips on protocol terms, each linked to the spec.*

**What it is.** Terms such as collateral, reserve, premium, maturity, default, partial repayment, refinance, position sale, break-even and credit passport carry a small tip. It opens a plain definition and a link to the exact section of the specification it comes from.

**How it works**
- 15 terms, each restating the specification in one or two sentences.
- The link opens the Docs page at the right document and heading (`/docs?doc=<id>#<heading>`).
- The tips are on the agreement page, the market, Lend, Protection, the secondary market, the Risk Lab, the credit passport and the signing review.
- Pure data, with no model involved.
- Code: `client/src/features/glossary/glossary.ts`, `client/src/components/term.tsx`.

**Why it matters.** Lending with protection adds words most people have not met. Defining them where they appear, from the spec itself, removes confusion without sending people away.

**Try it.** `/app/loans/:id` or `/app/market` and select the small info icon next to a term. In the demo account, every screen above has tips.

<a id="get-started"></a>
![Get started checklist](docs/images/features/get-started.png)

### 24. Get started checklist

*Six first steps for a new wallet, checked off from real state.*

**What it is.** The dashboard shows a checklist for new users: install a Cardano wallet, get test ADA, get test tUSDM, connect your wallet, explore the demo, and make a first loan or offer.

**How it works**
- Each step is ticked from state the app already reads: whether a CIP-30 wallet is found, its network, at least 10 test ADA, any tUSDM, whether demo mode was opened in this browser, and any agreement or open offer in the chain index.
- The card hides once every step is done, once dismissed, and for a wallet that already holds an agreement. Collapse and dismiss are kept per wallet in this browser.
- Code: `client/src/features/onboarding/checklist.ts`, `client/src/features/onboarding/get-started.tsx`.

**Why it matters.** A testnet DeFi app asks new users for several things before the first loan. A checklist built from real state shows them exactly what is missing.

**Try it.** `/app` with a new or empty wallet. The checklist is hidden in demo mode, because the demo account already has history.

<a id="voice"></a>
### 29. Voice questions to the assistant

*Speak a question instead of typing it.*

**What it is.** A microphone button in the Shield Assistant fills the question box from speech. The user reviews, edits and sends it.

**How it works**
- It uses the browser's Web Speech API (SpeechRecognition, or webkitSpeechRecognition in Chromium and Safari).
- The recognition language follows the page's language, then the browser's.
- Speech only fills the box. Nothing is sent or done until the user sends it.
- Recognition belongs to the browser. In some browsers the audio goes to the browser maker's speech service. This app's server never receives it.
- Code: `client/src/features/assistant/voice.ts`, `client/src/features/assistant/use-voice.ts`.

**Why it matters.** On a phone, speaking a question is faster than typing it. It also helps people who find typing hard.

**Try it.** Open "Ask Shield AI" and press the microphone, in a browser that supports speech recognition. Works the same in the demo account.

<a id="explain-loan"></a>
![Explain my loan](docs/images/features/explain-loan.png)

### 30. Explain my loan

*One agreement in plain words, with exact figures.*

**What it is.** An agreement's page explains, in short sections, what happened, what is owed and by when, paying part of it, refinancing, the protectors' role, and what the viewer can do now.

**How it works**
- Built only from the agreement's own on-chain fields, with exact BigInt maths.
- It states the protocol's rules as they apply to this loan: deadlines before maturity, the partial payment range, collateral left after paying part, and what the lender's claim takes at default.
- No model writes any part of it, so it works with the local AI off.
- "Ask the assistant" opens the assistant with a question about the rules filled in. The figures stay the agreement's own.
- Code: `client/src/features/loans/explain.ts`, `client/src/features/loans/explain-card.tsx`.

**Why it matters.** A loan's terms are clear on chain but hard to read. A plain account of this loan, with no AI guesswork, helps borrowers and lenders understand their obligations.

**Try it.** `/app/loans/:id`, panel "In plain words". In the demo account, open any loan.

<a id="command-palette"></a>
![Command palette](docs/images/features/command-palette.png)

### 31. Command palette (Ctrl+K)

*Jump to any screen, agreement or action from the keyboard.*

**What it is.** Ctrl+K (Cmd+K on a Mac) or the header's "Jump to" button opens a search box that reaches every screen and common action.

**How it works**
- A pasted offer or commitment reference (`<tx hash>#<index>`) opens its borrow screen. A 64-hex ID opens that agreement or checks it as a transaction on `/check`. Explorer links work too.
- Otherwise it fuzzy-matches screen and action names, with word starts and runs of letters ranking higher.
- Free text can search the protocol explorer or open the assistant with the text as the question. Nothing is sent until the user sends it.
- Full keyboard use. Focus returns to where it was when the palette closes.
- Code: `client/src/features/palette/palette.ts`, `client/src/features/palette/command-palette.tsx`.

**Why it matters.** The app has many screens. Power users and treasurers move faster with a keyboard, and a pasted hash goes straight to the right place.

**Try it.** Press Ctrl+K on any app screen. Works the same in the demo account.

---

## Trust and transparency

<a id="tx-checker"></a>
![Public transaction checker](docs/images/features/tx-checker.png)

### 5. Public transaction checker

*Paste any Preprod transaction hash and read what it does, in plain sentences.*

**What it is.** A public page that needs no wallet. It takes a transaction hash or an explorer link and states what the transaction did: inputs, outputs, scripts run, mints and burns, withdrawals, certificates, governance items, required signers, metadata and the fee.

**How it works**
- It reads the transaction's own body through the X-Ray's reading (`GET /api/v1/tx/:hash`) and the index's events.
- Outputs at this deployment's vault are marked. A diagram shows inputs, the transaction and outputs.
- A transaction the index knows is named as the protocol action it was, with links to the full X-Ray and its agreement.
- Any other transaction is only described. The page never calls a transaction safe and shows no risk score for it.
- "Copy share link" gives `/check?tx=<hash>`.
- Code: `client/src/features/check/reading.ts`, `client/src/routes/home/check-page.tsx`.

**Why it matters.** People are asked to trust transactions they cannot read. A free, public reader lets anyone check what a transaction actually did, and it is a simple way to introduce the product.

**Try it.** `/check`, linked from Home. Paste a hash from `deployments/preprod.lifecycle.native.json`.

<a id="reserves"></a>
![Proof of reserves](docs/images/features/reserves.png)

### 27. Proof of reserves

*Every output the protocol's scripts hold, with exact totals.*

**What it is.** A public page that lists the open lending offers, open protection commitments and active agreements the protocol's scripts hold, each with its exact value and links to the chain.

**How it works**
- Each output shows its value as the indexer read it from the creating transaction, the block and UTC time, and links to Cardanoscan, the X-Ray and, for an agreement, its page.
- Totals are exact BigInt sums per asset and per kind. Collateral and protector reserves are also shown as the datums record them.
- The vault address, script hash, token policy and settlement asset come from the deployment manifest.
- Nothing is priced or estimated. The page names the block the figures are as of, warns when the index is stale, and shows no figure without the index.
- Server: `GET /api/v1/reserves?kind=&cursor=&limit=`. Code: `server/src/services/reserves.ts`, `client/src/routes/home/reserves-page.tsx`.

**Why it matters.** After the failures of custodial lenders, users ask to see the money. Here every unit is on chain and the page shows exactly where.

**Try it.** `/reserves`. In the demo account, it answers from the demo dataset, labeled as demo data.

<a id="status"></a>
![Service status page](docs/images/features/status.png)

### 38. Service status page

*Is the service up, and how fresh is the data?*

**What it is.** A public, read-only page with the health of the API, the chain provider and tip, the index lag and its reason, the network and deployment, the deployed scripts that match the blueprint, the newest protocol transaction, and the build's latest commit.

**How it works**
- Each line is read live from the API (`/health`, `/api/v1/network` and related endpoints).
- The script count is the same check as Smart Contracts and Protocol Status.
- The newest confirmed protocol transaction links to the X-Ray and the chain explorer.
- Code: `client/src/routes/home/status-page.tsx`.

**Why it matters.** A lending service must say when it is behind. An honest status page lets users decide whether to act now or wait, and it gives integrators one place to check.

**Try it.** `/status`, or select the "Data as of block" badge.

<a id="data-as-of-block"></a>
### 39. "Data as of block N" badge

*Every screen says how fresh its data is.*

**What it is.** A badge in the app header (an icon on phones) and in the public pages' footer reads "Data as of block N · 40 s ago" and links to `/status`.

**How it works**
- `GET /api/v1/network`, which the app already polls, also names the indexed block: height, slot, hash, when the indexer last advanced and its newest protocol transition.
- The badge turns amber, with a warning icon and words, when the server calls the index stale, when it is more than 10 blocks behind the tip, or when the indexed block is more than 10 minutes old.
- Code: `client/src/features/status/lag.ts`, `client/src/features/status/index-badge.tsx`.

**Why it matters.** Figures from an index can lag the chain. Saying so on every screen is part of never showing a number without its source.

**Try it.** Look at the header of any app screen or the footer of `/check`, `/reserves` or `/status`.

---

## Sharing, alerts and growth

<a id="calculator"></a>
![Earn-with-protection calculator](docs/images/features/calculator.png)

### 14. Earn-with-protection calculator

*What a lender earns if repaid, and gets back at default, before connecting a wallet.*

**What it is.** A calculator on the home page for visitors. From an amount to lend, the interest for the term, the term, an optional total protection reserve, the collateral and an assumed ADA price, it shows the interest earned and the worst case at default.

**How it works**
- Interest I = floor(P × rate). A simple 365-day rate is shown for comparison.
- At default the lender receives the collateral and the reserves in kind, valued at the entered price, against D0 = P + I. A reserve above D0 counts only up to D0, since the protocol accepts no larger total reserve.
- Exact integer maths in micro-tUSDM.
- The page says it is an illustration on Preprod, that the price is the visitor's assumption (the protocol has no price oracle), and that it is not financial advice.
- Code: `client/src/features/earn/calculator.ts`, `client/src/features/earn/earn-calculator.tsx`.

**Why it matters.** The value of protection is clearest as a number: "you recover 950, not 700". The calculator shows that number before the visitor commits anything.

**Try it.** `/`, section "Earn with protection".

<a id="invite-link"></a>
### 16. Invite link and banner

*Invite a friend with a link that can carry your grade.*

**What it is.** The Share passport dialog offers "Invite a friend": a link to the home page with a short message. The friend's home page shows a welcome banner and, when the inviter's record is good, names their grade.

**How it works**
- The link is `/?invite=<code>`, where the code is an 8-character FNV-1a digest of the address. The code cannot be reversed.
- The banner names grade A or A+ only when the link also carries the address (`&from=`, on by default) and the code matches. It then reads the public record. Otherwise it shows a neutral welcome.
- The code, never the address, is kept in local storage for a day.
- There are no rewards or referral payouts.
- Code: `client/src/features/credit/invite.ts`, `client/src/features/credit/invite-banner.tsx`.

**Why it matters.** Most people try a lending app because someone they know uses it. A link that carries a real record is a more credible invitation than a bonus.

**Try it.** `/app/credit/:address`, "Share passport", "Invite a friend", then open the link in another tab. In the demo account, the invite link is generated for the demo wallet.

<a id="presenter"></a>
![Presenter screen](docs/images/features/presenter.png)

### 20. Presenter screen

*The protocol's live totals in large type for a projector.*

**What it is.** A full-screen view of loans opened, value lent and protected, repaid against defaulted, active agreements and their debt, collateral locked, open commitments and offers, recent transactions and the newest confirmations.

**How it works**
- Every figure is read from `GET /api/v1/analytics` and refreshes every 30 seconds. A figure the answer lacks gets no tile.
- Value protected is the protectors' reserves on active loans. The index counts commitments, not distinct protectors, and the screen says so.
- "Full screen" uses the browser's Fullscreen API. Esc leaves full screen, then the screen.
- The footer reads "Preprod testnet · live from confirmed chain events", or says the data is made up in demo mode.
- Code: `client/src/features/analytics/presenter.ts`, `client/src/features/analytics/presenter-page.tsx`.

**Why it matters.** At a demo day or a DAO call, live numbers from the chain say more than slides. This screen is built to be put on a projector.

**Try it.** `/app/present`, opened from Analytics. In the demo account, it shows the demo totals with a demo label.

<a id="risk-scenarios"></a>
### 22. Shareable Risk Lab scenarios

*Send a stress test as a link that reopens with the same results.*

**What it is.** "Share this scenario" in the Risk Lab puts every input and the custom price shocks into the page address and offers the link to copy.

**How it works**
- The link carries each input exactly as typed, plus the stress test's custom shocks.
- Opening a link applies the Lab's own input checks. A value that fails falls back to the example's and is named in a note. Numbers are never silently clamped.
- The protector count is limited to 0 to 3, and the stress test keeps its last two custom shocks, as it does when they are typed.
- Code: `client/src/features/risk/scenario-link.ts`, `client/src/features/risk/share-scenario.tsx`.

**Why it matters.** Risk decisions in a DAO are made in a group. A link that reproduces the exact scenario lets everyone discuss the same numbers.

**Try it.** `/app/risk`, change an input, then "Share this scenario". Works the same in the demo account.

<a id="qr-codes"></a>
### 28. QR codes on share links

*Scan a passport, invite or transaction link from a phone.*

**What it is.** The passport link, the invite link and the transaction checker's share link each show a QR code, which can be downloaded as PNG or SVG.

**How it works**
- A small built-in QR encoder (ISO/IEC 18004): byte mode, error correction level M, versions 1 to 10, with the standard mask selection.
- No third-party package and no network call. The code is drawn in the browser.
- Code: `client/src/features/share/qr.ts`, `client/src/features/share/qr-code.tsx`.

**Why it matters.** Lending is often discussed in person, at meetups and at demo days. A QR code moves a record or a transaction from a screen to a phone in one scan.

**Try it.** The Share passport dialog on `/app/credit/:address`, or `/check` after checking a transaction. In the demo account, the passport and invite QR codes are shown.

<a id="business-simulator"></a>
![Business model simulator](docs/images/features/business-simulator.png)

### 33. Business model simulator

*Model twelve months of revenue from the opt-in V2 fee plan and the Treasury Desk.*

**What it is.** A public page that states plainly that the V1 contracts charge no protocol fee, then projects revenue from the README's opt-in V2 plan (15 to 30 bps on principal, 15 to 25 bps on matched reserves) and Treasury Desk subscriptions.

**How it works**
- For each month, volume grows from a starting value. Interest, protected volume, premiums, reserves and revenue by stream follow fixed formulas from that volume.
- A share of interest or of premiums can be turned on only to compare. Neither is planned.
- Inputs are clamped to fixed bounds, and the clamped value is shown. Each monthly figure is rounded to whole cents, and the yearly totals are sums of the months.
- The defaults reproduce the README's base case: USD 282,960 a year. A chart and a table show revenue by stream.
- Every projection reads "Hypothetical illustration — not a forecast; the protocol charges no fee today."
- Code: `client/src/features/business/projection.ts`, `client/src/routes/home/business-page.tsx`.

**Why it matters.** Investors ask how the protocol makes money. The simulator lets them test our assumptions with their own numbers instead of taking one slide on trust.

**Try it.** `/business`, linked from the footer "Business model".

<a id="stories"></a>
![Use-case stories](docs/images/features/stories.png)

### 34. Use-case stories

*Three illustrative people, each step linked to a real Preprod transaction.*

**What it is.** A public page that walks three made-up people through the protocol: a freelancer bridging an invoice, a shop financing stock with a protected loan, and a DAO treasury that recovers collateral and reserve after a default.

**How it works**
- Each person is labeled "Illustrative person". The people and amounts are made up.
- Each step links a real, confirmed Preprod test transaction of the same kind from the native lifecycle run in `deployments/preprod.lifecycle.native.json`, opened in `/check`.
- The page says these are test transactions of that kind, not the people's loans.
- A unit test pins every hash to its recorded entry.
- Code: `client/src/features/business/stories.ts`, `client/src/routes/home/stories-page.tsx`.

**Why it matters.** Mechanics make sense through people. Each story ties a real need to a transaction anyone can check on chain.

**Try it.** `/stories`, linked from the footer "Use-case stories".

<a id="push"></a>
### 45. Phone push notifications

*Repayments, claims, returned reserves and maturity reminders on your phone.*

**What it is.** A user can turn on Web Push for a wallet on a device. The server then sends the same events the in-app inbox shows, even when the app is closed.

**How it works**
- Off unless the server has VAPID keys and the index. Otherwise the Notifications page says "Not configured on this server".
- On the user's click only, the browser asks permission and subscribes. The wallet signs "Send CushionLend alerts for this wallet to this device: <nonce>" (CIP-8, single-use nonce, five minutes). A matching signed message removes it.
- The server reads the indexer's new transitions every 30 seconds and pushes full and partial repayments, claims after maturity, returned reserves and reminders 24 hours and 1 hour before maturity. Each message is recorded once per wallet before it is sent.
- VAPID (RFC 8292) and payload encryption (RFC 8291) use Node's own crypto, with no third-party package, and are tested against the RFC test vector. Endpoints must be known browser push services.
- Code: `server/src/push/`, `server/src/services/push.ts`, `client/src/features/push/`.

**Why it matters.** A deadline missed by a day costs a borrower their collateral. A phone alert reaches people where they are, and proving wallet ownership means nobody can subscribe to someone else's events.

**Try it.** `/app/notifications`, "Phone notifications", on a server with push configured. Not available in the demo account, because the demo wallet does not sign.

<a id="digest"></a>
![Weekly digest](docs/images/features/digest.png)

### 46. Weekly digest (push and Telegram)

*One message a week: what is due, what happened, and where protection is wanted.*

**What it is.** A weekly summary for a wallet: loans due in the next seven days, repayments and claims in the last seven days, and open offers that take protection. It arrives as one push notification that opens `/app/digest`, and as a Telegram message where the server has a bot.

**How it works**
- Joining needs a wallet signature over "Send me the weekly CushionLend digest: <nonce>".
- It goes out once per ISO week from Monday 08:00 UTC. The week is marked before sending, so nobody gets it twice.
- Telegram is optional (`TELEGRAM_BOT_TOKEN`). The user links a chat with a one-time code, valid for ten minutes and after a signed request, sent to the bot. `/stop` unlinks. The server polls the bot and never logs the token.
- Offer watches stay in the browser, so the digest does not count matching offers.
- Code: `server/src/push/digest.ts`, `server/src/push/telegram.ts`, `client/src/features/push/digest-page.tsx`.

**Why it matters.** Most users will not open a lending app every day. A weekly summary brings them back at the right moment, in the channel they already use.

**Try it.** `/app/notifications`, "Weekly digest", on a server with push configured, then `/app/digest`. Not available in the demo account.

---

## Languages

<a id="languages"></a>
![Interface in 20 languages](docs/images/features/languages.png)

### Interface in 20 languages

*English plus 19 reviewed translations, and on-device translation for any other language.*

**What it is.** The app shell, home page and main screens are available in English, Arabic, Spanish, French, German, Portuguese (Brazil), Chinese (Simplified), Japanese, Korean, Hindi, Indonesian, Turkish, Russian, Italian, Vietnamese, Thai, Persian, Urdu, Swahili and Hebrew. Arabic, Persian, Urdu and Hebrew are laid out right to left.

**How it works**
- A language menu on every screen. The choice is kept in this browser and follows the browser's preference by default.
- Messages use a small, dependency-free subset of ICU with plurals from `Intl.PluralRules`. Values are inserted as plain text, never as HTML.
- The page's `<html lang dir>` follows the language, so right-to-left languages mirror the layout.
- Any other language the browser supports is translated on the device with the browser's built-in Translator API. Text never leaves the device. A banner says it is machine-translated, that figures and addresses are not translated, and that assistant answers stay in English.
- Amounts, tickers (ADA, tUSDM), addresses, hashes and product names are never translated.
- Code: `client/src/i18n/` (`languages.ts`, `core.ts`, `machine.ts`, `context.tsx`, `locales/`).

**Why it matters.** Most of Cardano's users do not speak English as a first language. Reading the terms of a loan in your own language, with the numbers unchanged, is basic to trusting it.

**Try it.** The language menu in the header of any app screen or on Home. Works the same in the demo account.

---

## How these are tested

- **Unit tests.** Each feature's logic sits in a pure module (money in exact BigInt maths, no browser and no clock) with its own test file in `client/test/*.test.mjs`. Server features (credit badge, leaderboard, proof of reserves, loan requests, push and digest) have API tests in `server/test/*.test.mjs` and `tests/api/*.test.mjs`. The server tests cover signature checks, nonces, rate limits and the RFC 8291 test vector.
- **Browser tests.** Playwright specs in `tests/e2e/dashboard/` run every feature in a desktop and a phone project (Desktop Chrome and Pixel 7) against recorded API data, and run an axe accessibility check (WCAG 2.1 A and AA) on the screens they open. The loan coach is tested in `tests/e2e/assistant/loan-coach.spec.ts`, including at phone width. Run the dashboard suite with `just test-ui dashboard`.
- **Continuous integration.** GitHub Actions runs on every push to `main` and on every pull request. It runs the build, lint, every unit and API test above, and the mocked browser suites for the core screens and the assistant, which include the loan coach spec.
- **No contract changes.** None of these features touches the Aiken validators or the Preprod deployment. They read the chain index, build the same transactions as the core app, and leave every signature to the user's wallet.
