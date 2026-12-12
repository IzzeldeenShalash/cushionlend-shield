/**
 * The English source catalog: every user-facing string extracted so far.
 * Other languages translate these keys (locales/*.ts). Rules for
 * translators: keep {variables} and the plural shape exactly; never
 * translate asset tickers (ADA, tUSDM), addresses, hashes or the names
 * CushionLend Shield, Transaction X-Ray, Cardano, Preprod, Aiken, CIP-30;
 * money and risk wording must stay precise and must not add promises.
 */
export const en = {
  // Language picker and on-device translation
  "language.label": "Language",
  "language.curated": "Translated",
  "language.device": "More languages (on-device)",
  "language.machineBanner":
    "Machine-translated on your device — figures and addresses are not translated. Assistant answers stay in English.",
  "language.switchToEnglish": "Switch to English",
  "language.dismiss": "Dismiss",

  // App shell
  "shell.skip": "Skip to content",
  "shell.loading": "Loading screen",
  "shell.offlineTitle": "You are offline.",
  "shell.offlineBody":
    "Chain data on screen may be out of date, and nothing can be built, signed or submitted until you reconnect.",
  "shell.unread": "unread",
  "shell.home": "CushionLend Shield home",
  "shell.expandSidebar": "Expand sidebar",
  "shell.collapseSidebar": "Collapse sidebar",
  "shell.openNav": "Open navigation",
  "shell.closeNav": "Close navigation",
  "shell.navTitle": "Navigation",
  "shell.navDescription": "Main sections of the application.",
  "shell.navMain": "Main",
  "shell.protocolVersion": "Protocol v1",
  "shell.preprodNetwork": "Preprod Network",
  "shell.localDevnet": "Local devnet",
  "shell.searchLabel": "Search loans, positions, transactions",
  "shell.searchPlaceholder": "Search loans, positions, transactions...",
  "shell.networkPreprod": "Cardano Preprod",
  "shell.statusChecking": "Checking service status",
  "shell.statusDown": "Service unavailable",
  "shell.statusMismatch": "Network mismatch",
  "shell.statusOnline": "Service online · {provider}",
  "shell.networkSettings": "{status}, network settings",
  "shell.bellUnread": "Notifications, {count} unread",
  "shell.bellNone": "Notifications, none unread",

  // Sidebar sections and items
  "nav.section.main": "Main",
  "nav.section.markets": "Markets",
  "nav.section.tools": "Tools",
  "nav.section.developer": "Developer",
  "nav.dashboard": "Dashboard",
  "nav.portfolio": "Portfolio",
  "nav.activity": "Activity",
  "nav.notifications": "Notifications",
  "nav.lend": "Lend",
  "nav.borrow": "Borrow",
  "nav.protection": "Protection",
  "nav.secondary": "Secondary Market",
  "nav.risk": "Risk Lab",
  "nav.explorer": "3D Explorer",
  "nav.xray": "Transaction X-Ray",
  "nav.security": "Security Inspector",
  "nav.credit": "Credit Passport",
  "nav.docs": "Documentation",
  "nav.contracts": "Smart Contracts",
  "nav.status": "Protocol Status",
  "nav.requests": "Loan Requests",

  // Wallet button and panel
  "wallet.connect": "Connect wallet",
  "wallet.connectTitle": "Connect Wallet",
  "wallet.connecting": "Connecting…",
  "wallet.connectNamed": "Connect {name}",
  "wallet.waiting": "Waiting for {name}…",
  "wallet.named": "Wallet {address}",
  "wallet.title": "Wallet",
  "wallet.close": "Close wallet panel",
  "wallet.description":
    "Your keys stay in your wallet. This app asks it to sign only after showing you exactly what will happen.",
  "wallet.readOnly": "Read-only here.",
  "wallet.readOnlyBody":
    "No Cardano wallet bridge (CIP-30) was found in this browser. You can still browse markets, agreements, analytics and the Risk Lab.",
  "wallet.howToSign":
    "To sign, use a desktop browser with a CIP-30 wallet such as Lace or Eternl set to Preprod, then reload. Mobile browsers usually have no wallet bridge.",
  "wallet.demo": "Try the demo account",
  "wallet.demoNote": "Made-up data to look around; nothing is signed.",
  "wallet.ready": "Preprod wallet verified",
  "wallet.wrongNetwork": "Wrong network",
  "wallet.empty": "No funds on this wallet",
  "wallet.unverified": "Network not yet verified",
  "wallet.readyDetail":
    "Its outputs exist on Preprod, so spending actions are available.",
  "wallet.emptyDetail":
    "Fund this wallet with test ADA from the Preprod faucet. Spending stays off until it holds funds.",
  "wallet.unverifiedDetail":
    "The service could not confirm this wallet's outputs on Preprod. Spending stays off until it can.",
  "wallet.mainnetDetail":
    "This wallet is on Cardano mainnet. Switch it to Preprod; spending stays off.",
  "wallet.otherTestnetDetail":
    "This wallet's outputs do not exist on Preprod, so it is likely on another testnet such as Preview. Switch it to Preprod; spending stays off.",
  "wallet.notTestDetail":
    "This wallet's address is not a test address. Spending stays off.",
  "wallet.balance": "Balance",
  "wallet.tokens": "Tokens",
  "wallet.outputs": "Outputs",
  "wallet.collateral": "Collateral",
  "wallet.collateralSet": "{count} set",
  "wallet.collateralNotSet": "Not set",
  "wallet.address": "Address",
  "wallet.collateralNote":
    "No collateral is set. Loan, repayment and other script actions need about 5 ADA of collateral; set it in your wallet's settings. Plain payments still work.",
  "wallet.disconnect": "Disconnect",
  "wallet.loadingTools": "Loading transaction tools…",

  // Demo mode banner
  "demo.label": "Demo mode",
  "demo.data": "Demo data",
  "demo.note": "· made up, read-only",
  "demo.tour": "Tour",
  "demo.exit": "Exit demo",

  // Public pages' frame
  "public.nav.site": "Site",
  "public.nav.overview": "Overview",
  "public.nav.features": "Features",
  "public.nav.documentation": "Documentation",
  "public.nav.security": "Security",
  "public.nav.status": "Protocol Status",
  "public.allFeatures": "All features",
  "public.footer":
    "Testnet software. Assets on Preprod have no monetary value. The ledger and validators decide every outcome; this interface never holds keys.",
  "public.leaderboard": "Public leaderboard",
  "public.feature.lend":
    "Post an offer with your principal, rate, term and the protection you require.",
  "public.feature.borrow":
    "Lock ADA collateral against an open offer and receive the loan in one transaction.",
  "public.feature.protection":
    "Commit a reserve to a specific loan and earn its premium.",
  "public.feature.secondary":
    "List or buy positions in live agreements; the validator moves the rights.",
  "public.feature.risk":
    "Stress collateral, rates and defaults against real protocol positions.",
  "public.feature.explorer":
    "Walk the agreements, offers and reserves the chain index holds.",
  "public.feature.xrayTitle": "X-Ray",
  "public.feature.xray":
    "See what a transaction moves and which rules it meets before you sign.",
  "public.feature.security":
    "Every requirement, its tests and the attacks the ledger rejected.",
  "public.role.borrowers": "Borrowers",
  "public.role.borrowersBody":
    "Lock ADA collateral and receive a stablecoin loan with fixed interest and a fixed term. Repay in full or in part at any time before maturity.",
  "public.role.lenders": "Lenders",
  "public.role.lendersBody":
    "Post an offer with your principal, rate, term and the protection you require. Repayment or the collateral settles directly to you on chain.",
  "public.role.protectors": "Protectors",
  "public.role.protectorsBody":
    "Commit a stablecoin reserve to a specific loan and earn its premium. If the loan defaults, your reserve covers the lender before the collateral settles.",
  "public.flow.1":
    "The lender posts an offer and protectors commit reserves to it.",
  "public.flow.2":
    "The borrower accepts in one transaction: principal and premiums move, collateral and reserves lock under the validator.",
  "public.flow.3":
    "Repayment returns collateral and reserves. After maturity without repayment, the lender claims reserves and collateral.",
  "public.risk.1":
    "Smart contracts can contain defects despite testing. This is unaudited testnet software.",
  "public.risk.2":
    "Defaults settle in kind. The value of ADA collateral can fall below the debt.",
  "public.risk.3":
    "Protectors can lose their committed reserve when a protected loan defaults.",
  "public.risk.4":
    "Transactions are final once confirmed. Check every detail before you sign.",
  "public.check.healthy": "Healthy",
  "public.check.degraded": "Degraded",
  "public.check.down": "Down",
  "public.check.checking": "Checking",

  // Home page
  "home.promise.account": "Wallet = Your Account",
  "home.promise.accountBody":
    "Access personalized features with your Cardano wallet.",
  "home.promise.secure": "Secure & Non-Custodial",
  "home.promise.secureBody":
    "We never store your private keys or recovery phrase.",
  "home.promise.instant": "Instant Access",
  "home.promise.instantBody": "Get started in seconds, no email or password.",
  "home.promise.data": "Your Data, Your Control",
  "home.promise.dataBody":
    "On-chain ownership; preferences stay in this browser.",
  "home.step.choose": "1. Choose Wallet",
  "home.step.chooseBody": "Select a Cardano wallet (Lace, Eternl, Nami, etc.)",
  "home.step.approve": "2. Approve",
  "home.step.approveBody": "Confirm the secure connection in your wallet",
  "home.step.access": "3. Access",
  "home.step.accessBody": "Use your dashboard, portfolio, and Credit Passport",
  "home.connectTitle": "Connect Wallet to Get Started",
  "home.connectLead":
    "No registration. No password. Your Cardano wallet is your account.",
  "home.openDashboard": "Open Dashboard",
  "home.supportedWallets": "Supported wallets:",
  "home.walletMissing": "{name}: not detected, open the wallet panel",
  "home.demoEnter": "No wallet? Explore the demo account",
  "home.tile.risk": "Real-time risk & threat analysis",
  "home.tile.credit": "Verifiable on-chain credit identity",
  "home.tile.contractTitle": "Smart Contract",
  "home.tile.contract": "Explore, verify & audit protocol contracts",
  "home.tile.docs": "Guides, APIs & technical references",
  "home.eyebrow": "Web3 • Cardano • DeFi Risk Infrastructure",
  "home.lead":
    "The risk, security, and credit intelligence layer for on-chain lending, borrowing, and protection on Cardano.",
  "home.explore": "Explore Public Data",
  "home.tour": "Take the 2-minute tour",
  "home.tourNote": "· demo data, no wallet",
  "home.noRegistration1": "No Registration",
  "home.noRegistration2": "Required",
  "home.builtOn": "Built on Cardano",
  "home.leadShort":
    "A non-custodial lending, borrowing, and protection protocol for the Cardano ecosystem.",
  "home.connectWallet": "Connect Wallet",
  "home.learnMore": "Learn More",
  "home.card.lendBody": "Lend tUSDM and earn fixed interest.",
  "home.card.borrowBody": "Access liquidity against ADA collateral.",
  "home.card.protect": "Protect",
  "home.card.protectBody": "Cover loans for premiums, or lend with a cushion.",
  "home.card.credit": "Credit",
  "home.card.creditBody": "Build your on-chain repayment record.",
  "home.check.title": "Check any transaction",
  "home.check.lead":
    "Paste a Preprod transaction hash and read what it does in plain words. No wallet needed.",
  "home.check.form": "Check a transaction from the home page",
  "home.check.hash": "Transaction hash",
  "home.check.placeholder": "Paste a transaction hash",
  "home.check.submit": "Check",
  "home.features.badge": "Lend • Borrow • Protect • Inspect",
  "home.features.body":
    "One Cardano agreement links a lender, a borrower and up to three protectors. Every term is enforced by the validator, and every party can exit without this website.",
  "home.features.link": "See All Features",
  "home.open": "Open",
  "home.roles": "Three roles, one agreement",
  "home.flow": "How funds move",
  "home.flowNote": "Illustrative sequence, not live data.",
  "home.docs.badge": "Guides • APIs • Specifications",
  "home.docs.body":
    "The specification, operating guides and API reference the protocol is reviewed against, published from the repository.",
  "home.docs.link": "Documentation Hub",
  "home.docs.documents": "Documents",
  "home.docs.words": "Words",
  "home.docs.apiPaths": "API Paths",
  "home.docs.count": "{count, plural, one {# document} other {# documents}}",
  "home.docs.recent": "Recently Updated",
  "home.sec.badge": "Tested • Verified • Non-Custodial",
  "home.sec.body":
    "Every requirement is tested, and every attack transaction was submitted to the Preprod ledger and rejected. Read the record before you sign.",
  "home.sec.link": "Security Overview",
  "home.sec.requirements": "Requirements",
  "home.sec.failing": "{count} failing",
  "home.sec.allPass": "All pass",
  "home.sec.report": "Security report",
  "home.sec.findings": "Open Critical Findings",
  "home.sec.findingsSub": "Critical or high",
  "home.sec.attacks": "Ledger Attack Run",
  "home.sec.attacksSub": "Rejected by the Preprod ledger",
  "home.sec.tests": "Validator Tests",
  "home.sec.offChain": "+ {count} off-chain tests",
  "home.sec.scripts": "Scripts Verified",
  "home.sec.scriptsSub": "Against the blueprint",
  "home.risks": "Protocol risks",
  "home.testnetOnly":
    "Testnet only. Preprod assets have no monetary value, and nothing here is financial advice.",
  "home.status.badge": "Live • Preprod",
  "home.status.body":
    "Live checks of the services the app runs on, the chain and its index, read now from the server.",
  "home.status.link": "Status Overview",
  "home.status.overall": "Overall Status",
  "home.status.operational": "Operational",
  "home.status.running": "Running checks",
  "home.status.attention":
    "{count, plural, one {# check needs attention} other {# checks need attention}}",
  "home.status.healthy": "All Systems Healthy",
  "home.status.health": "System Health",
  "home.status.height": "Block Height",
  "home.status.lag": "Index Lag",
  "home.status.blocks": "{count, plural, one {{n} block} other {{n} blocks}}",
  "home.status.inSync": "In sync",
  "home.status.indexed": "Indexed history",
  "home.status.commit": "Latest Commit",
  "home.status.repository": "Repository",
  "home.status.published": "Published",

  // Shared screen pieces
  "common.connectWallet": "Connect a wallet",
  "common.deploymentMismatch":
    "The server reports a different deployment than this app was built for. Transactions are disabled.",
  "trend.none": "No earlier figure yet",
  "trend.vs": "vs. {period}",
  "trend.lastWeek": "last week",
  "trend.last30": "last 30 days",

  // Dashboard
  "dashboard.morning": "Good morning",
  "dashboard.afternoon": "Good afternoon",
  "dashboard.evening": "Good evening",
  "dashboard.lead":
    "Manage your loans, lending, protection and rewards on CushionLend Shield.",
  "dashboard.activePositions":
    "{count, plural, one {# active position} other {# active positions}}",
  "dashboard.activeLoans":
    "{count, plural, one {# active loan} other {# active loans}}",
  "dashboard.activeCovers":
    "{count, plural, one {# active cover} other {# active covers}}",
  "dashboard.earningsSub": "Interest and premiums",

  // Portfolio
  "portfolio.loadError": "Positions could not be loaded",
  "portfolio.lead":
    "Your complete overview of positions, assets and performance, read from the chain index.",
  "portfolio.readOnly": "Read-only view.",
  "portfolio.toSee": "to see your positions.",
  "portfolio.report": "Treasury report",
  "portfolio.total": "Total Portfolio Value",
  "portfolio.totalSub": "Principal of your agreements",
  "portfolio.lending": "Lending",
  "portfolio.borrowing": "Borrowing",
  "portfolio.positions":
    "{count, plural, one {# position} other {# positions}}",
  "portfolio.covers": "{count, plural, one {# cover} other {# covers}}",
  "portfolio.earnings": "Net Earnings",

  // Notifications
  "notifications.lead":
    "Stay updated on your loans, repayments and protection, from confirmed transactions on the chain index.",
  "notifications.all": "All Notifications",
  "notifications.unread": "Unread",
  "notifications.today": "Today",
  "notifications.week": "This Week",
  "notifications.type": "Notification type",
  "notifications.tab.all": "All",
  "notifications.tab.loans": "Loans",
  "notifications.tab.repayments": "Repayments",
  "notifications.tab.reminders": "Reminders",
  "notifications.tab.watched": "Watched",
  "notifications.tab.offers": "Offers",

  // Borrow: the market
  "market.lead":
    "Borrow {ticker} against ADA collateral{explain} by accepting an open offer, with its full cost shown up front.",
  "market.totalBorrowed": "Total Borrowed",
  "market.principalIn":
    "{count, plural, one {Principal in # active loan} other {Principal in # active loans}}",
  "market.activeBorrows": "Active Borrows",
  "market.due": "{amount} {ticker} due",
  "market.avgRate": "Avg. Borrow Rate",
  "market.fixedTerm": "Fixed over each term",
  "market.totalRepaid": "Total Repaid",
  "market.repaidInFull":
    "{count, plural, one {# loan repaid in full} other {# loans repaid in full}}",

  // Borrow: one offer
  "borrow.title": "Borrow against ADA",
  "borrow.lead":
    "Accept this offer as it stands. Its terms cannot change after you sign; the validator checks every amount.",
  "borrow.receive": "You Receive",
  "borrow.receiveSub": "Principal, on acceptance",
  "borrow.repay": "You Repay",
  "borrow.repaySub": "Includes {amount} interest",
  "borrow.lock": "Collateral You Lock",
  "borrow.lockSub": "Returned on repayment",
  "borrow.term": "Term",
  "borrow.due": "Due about {date}",

  // Lend
  "lend.lead":
    "Lock {ticker} principal{principal} in an offer, earn its fixed interest{interest}, and choose how much protection{protection} a borrower brings.",
  "lend.total": "Total Lent",
  "lend.agreements":
    "{count, plural, one {# active agreement} other {# active agreements}}",
  "lend.active": "Active Positions",
  "lend.openOffers":
    "{count, plural, one {# open offer} other {# open offers}}",
  "lend.avgRate": "Avg. Lending Rate",
  "lend.avgRateSub": "Interest over each term",
  "lend.earned": "Interest Earned",
  "lend.dueOnActive": "+{amount} due on active",
  "lend.onRepaid":
    "{count, plural, one {On # repaid loan} other {On # repaid loans}}",

  // Protection
  "protection.lead":
    "Commit a tUSDM reserve{reserve} to an open offer, earn its premium{premium}, and follow the loans you cover until they settle.",
  "protection.committed": "Reserve Committed",
  "protection.inLoans":
    "In {loans, plural, one {# loan} other {# loans}} and {commitments, plural, one {# open commitment} other {# open commitments}}",
  "protection.protectedLoans": "Protected Loans",
  "protection.pastMaturity": "{count} past maturity",
  "protection.commitments": "Commitments",
  "protection.waiting": "Waiting for a borrower",
  "protection.premiums": "Premiums Earned",
  "protection.coveredNow": "On loans covered now",
  "protection.views": "Protection views",
  "protection.tab.mine": "My Protection",
  "protection.tab.market": "Coverage Marketplace",
  "protection.tab.settled": "Settlements",

  // Secondary market
  "positions.lead":
    "Buy or sell lender positions and protector slots. A listing holds no funds; a sale{term} is one transaction the borrower, seller and buyer all sign.",
  "positions.volume": "Total Listed Volume",
  "positions.active": "Active Listings",
  "positions.traders": "Unique Traders",
  "positions.tradersSub": "Wallets that have listed",
  "positions.trades": "Total Trades",
  "positions.tradesSub": "Sold on chain, all time",

  // One agreement
  "loan.loadError": "This agreement could not be loaded",
  "loan.title": "Agreement {id}",
  "loan.youAre.borrower": "You are the borrower.",
  "loan.youAre.lender": "You are the lender.",
  "loan.youAre.protector": "You are the protector.",
  "loan.noRole": "You hold no role in this agreement.",
  "loan.remaining": "Remaining Debt",
  "loan.ofPrincipal": "of {amount} principal",
  "loan.collateral": "Collateral Locked",
  "loan.underValidator": "Under the validator",
  "loan.reserve": "Reserve Remaining",
  "loan.protectors": "{count, plural, one {# protector} other {# protectors}}",
  "loan.matures": "Matures",
  "loan.term": "Term {term}",

  // Credit passport
  "credit.lead":
    "Your verifiable, on-chain record{term} across lending, borrowing and protection on this protocol.",
  "credit.loading": "Loading the credit passport",
  "credit.loadError": "This history could not be loaded",
  "credit.sections": "Passport sections",

  // Check any transaction
  "check.eyebrow": "Public • No wallet needed • Cardano Preprod",
  "check.lead":
    "Paste a transaction hash to read what it does in plain words: what it spends, where the value goes, which scripts ran and what it mints. Then share the reading with a link.",
  "check.form": "Check a transaction",
  "check.help":
    "64 hexadecimal characters, or an explorer link that ends in one.",
  "check.placeholder": "e.g. {example}",
  "check.submit": "Check transaction",
  "check.invalid":
    "That is not a transaction hash. Enter the 64-character hash, for example from your wallet's history.",
  "check.reading": "Reading",
  "check.how": "What the check reads",
  "check.how1": "The transaction's own body, as confirmed on Cardano Preprod.",
  "check.how2":
    "Whether this protocol's index recorded it, and if so, which loan action it was.",
  "check.how3":
    "For any other transaction, only what it does: inputs, outputs, scripts, mints and fee. The check does not judge whether it is safe.",

  // Assistant dock (answers themselves stay English)
  "assistant.fromDocs": "From the documentation",
  "assistant.openFab": "Open Shield Assistant",
  "assistant.closeFab": "Close Shield Assistant",
  "assistant.fabTitle": "Shield Assistant (drag to move)",
  "assistant.drag": "Drag me anywhere",
  "assistant.title": "Shield Assistant",
  "assistant.checking": "Checking the local model…",
  "assistant.live": "Local AI · {model} · runs on this computer",
  "assistant.guideOff": "App guide (rule-based) · local AI turned off",
  "assistant.guideUnavailable":
    "App guide (rule-based) · local model unavailable",
  "assistant.smaller": "Make the assistant smaller",
  "assistant.expand": "Expand the assistant",
  "assistant.close": "Close assistant",
  "assistant.chat": "Chat",
  "assistant.tasks": "Tasks",
  "assistant.tasksCount": "Tasks ({count})",
  "assistant.newChat": "New chat",
  "assistant.tasksEmpty":
    "Tasks the assistant carries out for you appear here: screens it opened, checks it ran, rankings and data it showed.",
  "assistant.hello":
    "Hi! I'm your Shield agent. Talk to me like a person: I can find and rank offers, show your loans, portfolio and profile, fill in a lending offer, search the chain, run checks, open any screen and restyle the whole app. You always review and sign transactions yourself.",
  "assistant.englishOnly":
    "For now the assistant reads and answers in English, and the suggested questions are in English.",
  "assistant.failed": "The assistant could not answer: {error}",
  "assistant.retry": "Try again",
  "assistant.thinking": "The assistant is thinking",
  "assistant.thinkingLocal": "Thinking on your computer…",
  "assistant.working": "Working…",
  "assistant.ask": "Ask the assistant",
  "assistant.placeholder": "Ask anything or tell me what to do…",
  "assistant.send": "Send",
  "assistant.useModel": "Use the local AI model",
  "assistant.youSign": "You sign every transaction",
} as const;

export type MessageKey = keyof typeof en;
/** A full translation: every key of the English source, nothing more. */
export type Messages = { readonly [K in MessageKey]: string };
