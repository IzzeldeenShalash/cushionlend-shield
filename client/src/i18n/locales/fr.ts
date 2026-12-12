import type { Messages } from "../en.js";

const messages: Messages = {
  "language.label": "Langue",
  "language.curated": "Traduit",
  "language.device": "Plus de langues (sur l’appareil)",
  "language.machineBanner":
    "Traduction automatique sur votre appareil : les chiffres et les adresses ne sont pas traduits. Les réponses de l’assistant restent en anglais.",
  "language.switchToEnglish": "Passer à l’anglais",
  "language.dismiss": "Ignorer",
  "shell.skip": "Aller au contenu",
  "shell.loading": "Chargement de l’écran",
  "shell.offlineTitle": "Vous êtes hors ligne.",
  "shell.offlineBody":
    "Les données de la chaîne affichées peuvent être obsolètes, et rien ne peut être construit, signé ni soumis tant que vous n’êtes pas reconnecté.",
  "shell.unread": "non lues",
  "shell.home": "Accueil CushionLend Shield",
  "shell.expandSidebar": "Déplier la barre latérale",
  "shell.collapseSidebar": "Replier la barre latérale",
  "shell.openNav": "Ouvrir la navigation",
  "shell.closeNav": "Fermer la navigation",
  "shell.navTitle": "Navigation",
  "shell.navDescription": "Sections principales de l’application.",
  "shell.navMain": "Principal",
  "shell.protocolVersion": "Protocole v1",
  "shell.preprodNetwork": "Réseau Preprod",
  "shell.localDevnet": "Devnet local",
  "shell.searchLabel": "Rechercher des prêts, positions, transactions",
  "shell.searchPlaceholder": "Rechercher des prêts, positions, transactions...",
  "shell.networkPreprod": "Cardano Preprod",
  "shell.statusChecking": "Vérification de l’état du service",
  "shell.statusDown": "Service indisponible",
  "shell.statusMismatch": "Réseau incompatible",
  "shell.statusOnline": "Service en ligne · {provider}",
  "shell.networkSettings": "{status}, paramètres réseau",
  "shell.bellUnread": "Notifications, {count} non lues",
  "shell.bellNone": "Notifications, aucune non lue",
  "nav.section.main": "Principal",
  "nav.section.markets": "Marchés",
  "nav.section.tools": "Outils",
  "nav.section.developer": "Développeurs",
  "nav.dashboard": "Tableau de bord",
  "nav.portfolio": "Patrimoine",
  "nav.activity": "Activité",
  "nav.notifications": "Notifications",
  "nav.lend": "Prêter",
  "nav.borrow": "Emprunter",
  "nav.protection": "Protection",
  "nav.secondary": "Marché secondaire",
  "nav.risk": "Labo des risques",
  "nav.explorer": "Explorateur 3D",
  "nav.xray": "Transaction X-Ray",
  "nav.security": "Inspecteur de sécurité",
  "nav.credit": "Passeport de crédit",
  "nav.docs": "Documentation",
  "nav.contracts": "Contrats intelligents",
  "nav.status": "État du protocole",
  "nav.requests": "Demandes de prêt",
  "wallet.connect": "Connecter un portefeuille",
  "wallet.connectTitle": "Connecter un portefeuille",
  "wallet.connecting": "Connexion…",
  "wallet.connectNamed": "Connecter {name}",
  "wallet.waiting": "En attente de {name}…",
  "wallet.named": "Portefeuille {address}",
  "wallet.title": "Portefeuille",
  "wallet.close": "Fermer le panneau du portefeuille",
  "wallet.description":
    "Vos clés restent dans votre portefeuille. Cette application ne lui demande de signer qu’après vous avoir montré exactement ce qui va se passer.",
  "wallet.readOnly": "Lecture seule ici.",
  "wallet.readOnlyBody":
    "Aucun pont de portefeuille Cardano (CIP-30) n’a été trouvé dans ce navigateur. Vous pouvez tout de même parcourir les marchés, les accords, les analyses et le Labo des risques.",
  "wallet.howToSign":
    "Pour signer, utilisez un navigateur de bureau avec un portefeuille CIP-30 comme Lace ou Eternl réglé sur Preprod, puis rechargez la page. Les navigateurs mobiles n’ont généralement pas de pont de portefeuille.",
  "wallet.demo": "Essayer le compte de démonstration",
  "wallet.demoNote":
    "Données fictives pour découvrir l’application ; rien n’est signé.",
  "wallet.ready": "Portefeuille Preprod vérifié",
  "wallet.wrongNetwork": "Mauvais réseau",
  "wallet.empty": "Aucun fonds sur ce portefeuille",
  "wallet.unverified": "Réseau pas encore vérifié",
  "wallet.readyDetail":
    "Ses sorties existent sur Preprod ; les actions de dépense sont donc disponibles.",
  "wallet.emptyDetail":
    "Alimentez ce portefeuille avec des ADA de test depuis le faucet Preprod. Les dépenses restent désactivées tant qu’il ne détient pas de fonds.",
  "wallet.unverifiedDetail":
    "Le service n’a pas pu confirmer les sorties de ce portefeuille sur Preprod. Les dépenses restent désactivées tant qu’il ne le peut pas.",
  "wallet.mainnetDetail":
    "Ce portefeuille est sur le mainnet Cardano. Passez-le sur Preprod ; les dépenses restent désactivées.",
  "wallet.otherTestnetDetail":
    "Les sorties de ce portefeuille n’existent pas sur Preprod ; il est donc probablement sur un autre testnet, comme Preview. Passez-le sur Preprod ; les dépenses restent désactivées.",
  "wallet.notTestDetail":
    "L’adresse de ce portefeuille n’est pas une adresse de test. Les dépenses restent désactivées.",
  "wallet.balance": "Solde",
  "wallet.tokens": "Jetons",
  "wallet.outputs": "Sorties",
  "wallet.collateral": "Garantie",
  "wallet.collateralSet": "Définie : {count}",
  "wallet.collateralNotSet": "Non définie",
  "wallet.address": "Adresse",
  "wallet.collateralNote":
    "Aucune garantie n’est définie. Les prêts, les remboursements et les autres actions de script nécessitent environ 5 ADA de garantie ; définissez-la dans les paramètres de votre portefeuille. Les paiements simples fonctionnent toujours.",
  "wallet.disconnect": "Déconnecter",
  "wallet.loadingTools": "Chargement des outils de transaction…",
  "demo.label": "Mode démo",
  "demo.data": "Données de démo",
  "demo.note": "· fictives, lecture seule",
  "demo.tour": "Visite",
  "demo.exit": "Quitter la démo",
  "public.nav.site": "Site",
  "public.nav.overview": "Aperçu",
  "public.nav.features": "Fonctionnalités",
  "public.nav.documentation": "Documentation",
  "public.nav.security": "Sécurité",
  "public.nav.status": "État du protocole",
  "public.allFeatures": "Toutes les fonctionnalités",
  "public.footer":
    "Logiciel de testnet. Les actifs sur Preprod n’ont aucune valeur monétaire. Le registre et les validateurs décident de chaque résultat ; cette interface ne détient jamais de clés.",
  "public.leaderboard": "Classement public",
  "public.feature.lend":
    "Publiez une offre avec votre capital, votre taux, votre durée et la protection que vous exigez.",
  "public.feature.borrow":
    "Bloquez une garantie en ADA sur une offre ouverte et recevez le prêt en une seule transaction.",
  "public.feature.protection":
    "Engagez une réserve sur un prêt précis et percevez sa prime.",
  "public.feature.secondary":
    "Mettez en vente ou achetez des positions dans des accords en cours ; le validateur transfère les droits.",
  "public.feature.risk":
    "Soumettez la garantie, les taux et les défauts de paiement à des tests de résistance sur des positions réelles du protocole.",
  "public.feature.explorer":
    "Parcourez les accords, les offres et les réserves que contient l’index de la chaîne.",
  "public.feature.xrayTitle": "X-Ray",
  "public.feature.xray":
    "Voyez ce qu’une transaction déplace et quelles règles elle respecte avant de signer.",
  "public.feature.security":
    "Chaque exigence, ses tests et les attaques rejetées par le registre.",
  "public.role.borrowers": "Emprunteurs",
  "public.role.borrowersBody":
    "Bloquez une garantie en ADA et recevez un prêt en stablecoin à intérêt fixe et à durée fixe. Remboursez tout ou partie à tout moment avant l’échéance.",
  "public.role.lenders": "Prêteurs",
  "public.role.lendersBody":
    "Publiez une offre avec votre capital, votre taux, votre durée et la protection que vous exigez. Le remboursement ou la garantie vous est réglé directement sur la chaîne.",
  "public.role.protectors": "Protecteurs",
  "public.role.protectorsBody":
    "Engagez une réserve en stablecoin sur un prêt précis et percevez sa prime. En cas de défaut de paiement du prêt, votre réserve couvre le prêteur avant le règlement de la garantie.",
  "public.flow.1":
    "Le prêteur publie une offre et les protecteurs y engagent des réserves.",
  "public.flow.2":
    "L’emprunteur accepte en une seule transaction : le capital et les primes sont transférés, la garantie et les réserves sont bloquées sous le validateur.",
  "public.flow.3":
    "Le remboursement restitue la garantie et les réserves. Après l’échéance sans remboursement, le prêteur réclame les réserves et la garantie.",
  "public.risk.1":
    "Les contrats intelligents peuvent contenir des défauts malgré les tests. Il s’agit d’un logiciel de testnet non audité.",
  "public.risk.2":
    "Les défauts de paiement se règlent en nature. La valeur de la garantie en ADA peut tomber sous le montant de la dette.",
  "public.risk.3":
    "Les protecteurs peuvent perdre la réserve engagée lorsqu’un prêt protégé fait défaut.",
  "public.risk.4":
    "Les transactions sont définitives une fois confirmées. Vérifiez chaque détail avant de signer.",
  "public.check.healthy": "Sain",
  "public.check.degraded": "Dégradé",
  "public.check.down": "Hors service",
  "public.check.checking": "Vérification",
  "home.promise.account": "Portefeuille = votre compte",
  "home.promise.accountBody":
    "Accédez à des fonctionnalités personnalisées avec votre portefeuille Cardano.",
  "home.promise.secure": "Sécurisé et non dépositaire",
  "home.promise.secureBody":
    "Nous ne stockons jamais vos clés privées ni votre phrase de récupération.",
  "home.promise.instant": "Accès instantané",
  "home.promise.instantBody":
    "Commencez en quelques secondes, sans e-mail ni mot de passe.",
  "home.promise.data": "Vos données, votre contrôle",
  "home.promise.dataBody":
    "Propriété sur la chaîne ; les préférences restent dans ce navigateur.",
  "home.step.choose": "1. Choisissez un portefeuille",
  "home.step.chooseBody":
    "Sélectionnez un portefeuille Cardano (Lace, Eternl, Nami, etc.)",
  "home.step.approve": "2. Approuvez",
  "home.step.approveBody":
    "Confirmez la connexion sécurisée dans votre portefeuille",
  "home.step.access": "3. Accédez",
  "home.step.accessBody":
    "Utilisez votre tableau de bord, votre patrimoine et votre Passeport de crédit",
  "home.connectTitle": "Connectez votre portefeuille pour commencer",
  "home.connectLead":
    "Aucune inscription. Aucun mot de passe. Votre portefeuille Cardano est votre compte.",
  "home.openDashboard": "Ouvrir le tableau de bord",
  "home.supportedWallets": "Portefeuilles pris en charge :",
  "home.walletMissing":
    "{name} : non détecté, ouvrez le panneau du portefeuille",
  "home.demoEnter": "Pas de portefeuille ? Explorez le compte de démonstration",
  "home.tile.risk": "Analyse des risques et des menaces en temps réel",
  "home.tile.credit": "Identité de crédit vérifiable sur la chaîne",
  "home.tile.contractTitle": "Contrat intelligent",
  "home.tile.contract":
    "Explorez, vérifiez et auditez les contrats du protocole",
  "home.tile.docs": "Guides, API et références techniques",
  "home.eyebrow": "Web3 • Cardano • Infrastructure de risque DeFi",
  "home.lead":
    "La couche d’intelligence de risque, de sécurité et de crédit pour le prêt, l’emprunt et la protection sur la chaîne Cardano.",
  "home.explore": "Explorer les données publiques",
  "home.tour": "Faire la visite de 2 minutes",
  "home.tourNote": "· données de démo, sans portefeuille",
  "home.noRegistration1": "Aucune inscription",
  "home.noRegistration2": "requise",
  "home.builtOn": "Construit sur Cardano",
  "home.leadShort":
    "Un protocole non dépositaire de prêt, d’emprunt et de protection pour l’écosystème Cardano.",
  "home.connectWallet": "Connecter le portefeuille",
  "home.learnMore": "En savoir plus",
  "home.card.lendBody": "Prêtez des tUSDM et gagnez un intérêt fixe.",
  "home.card.borrowBody": "Obtenez des liquidités contre une garantie en ADA.",
  "home.card.protect": "Protéger",
  "home.card.protectBody":
    "Couvrez des prêts contre des primes, ou prêtez avec un coussin.",
  "home.card.credit": "Crédit",
  "home.card.creditBody":
    "Construisez votre historique de remboursement on-chain.",
  "home.check.title": "Vérifiez n’importe quelle transaction",
  "home.check.lead":
    "Collez le hash d’une transaction Preprod et lisez ce qu’elle fait en termes simples. Aucun portefeuille nécessaire.",
  "home.check.form": "Vérifier une transaction depuis la page d’accueil",
  "home.check.hash": "Hash de la transaction",
  "home.check.placeholder": "Collez un hash de transaction",
  "home.check.submit": "Vérifier",
  "home.features.badge": "Prêter • Emprunter • Protéger • Inspecter",
  "home.features.body":
    "Un seul accord Cardano relie un prêteur, un emprunteur et jusqu’à trois protecteurs. Chaque condition est appliquée par le validateur, et chaque partie peut sortir sans ce site web.",
  "home.features.link": "Voir toutes les fonctionnalités",
  "home.open": "Ouvrir",
  "home.roles": "Trois rôles, un accord",
  "home.flow": "Comment les fonds circulent",
  "home.flowNote": "Séquence illustrative, pas des données en direct.",
  "home.docs.badge": "Guides • API • Spécifications",
  "home.docs.body":
    "La spécification, les guides d’exploitation et la référence d’API au regard desquels le protocole est examiné, publiés depuis le dépôt.",
  "home.docs.link": "Centre de documentation",
  "home.docs.documents": "Documents",
  "home.docs.words": "Mots",
  "home.docs.apiPaths": "Chemins d’API",
  "home.docs.count": "{count, plural, one {# document} other {# documents}}",
  "home.docs.recent": "Récemment mis à jour",
  "home.sec.badge": "Testé • Vérifié • Non dépositaire",
  "home.sec.body":
    "Chaque exigence est testée, et chaque transaction d’attaque a été soumise au registre Preprod et rejetée. Consultez ce bilan avant de signer.",
  "home.sec.link": "Aperçu de la sécurité",
  "home.sec.requirements": "Exigences",
  "home.sec.failing": "{count} en échec",
  "home.sec.allPass": "Toutes réussies",
  "home.sec.report": "Rapport de sécurité",
  "home.sec.findings": "Constats critiques ouverts",
  "home.sec.findingsSub": "Critiques ou élevés",
  "home.sec.attacks": "Attaques contre le registre",
  "home.sec.attacksSub": "Rejetées par le registre Preprod",
  "home.sec.tests": "Tests du validateur",
  "home.sec.offChain": "+ {count} tests hors chaîne",
  "home.sec.scripts": "Scripts vérifiés",
  "home.sec.scriptsSub": "Par rapport au blueprint",
  "home.risks": "Risques du protocole",
  "home.testnetOnly":
    "Testnet uniquement. Les actifs Preprod n’ont aucune valeur monétaire, et rien ici ne constitue un conseil financier.",
  "home.status.badge": "En direct • Preprod",
  "home.status.body":
    "Vérifications en direct des services sur lesquels l’application fonctionne, de la chaîne et de son index, lues à l’instant depuis le serveur.",
  "home.status.link": "Aperçu de l’état",
  "home.status.overall": "État global",
  "home.status.operational": "Opérationnel",
  "home.status.running": "Vérifications en cours",
  "home.status.attention":
    "{count, plural, one {# vérification requiert votre attention} other {# vérifications requièrent votre attention}}",
  "home.status.healthy": "Tous les systèmes sont sains",
  "home.status.health": "Santé du système",
  "home.status.height": "Hauteur de bloc",
  "home.status.lag": "Retard de l’index",
  "home.status.blocks": "{count, plural, one {{n} bloc} other {{n} blocs}}",
  "home.status.inSync": "Synchronisé",
  "home.status.indexed": "Historique indexé",
  "home.status.commit": "Dernier commit",
  "home.status.repository": "Dépôt",
  "home.status.published": "Publié",
  "common.connectWallet": "Connectez un portefeuille",
  "common.deploymentMismatch":
    "Le serveur signale un déploiement différent de celui pour lequel cette application a été compilée. Les transactions sont désactivées.",
  "trend.none": "Pas encore de valeur antérieure",
  "trend.vs": "par rapport à {period}",
  "trend.lastWeek": "la semaine dernière",
  "trend.last30": "les 30 derniers jours",
  "dashboard.morning": "Bonjour",
  "dashboard.afternoon": "Bon après-midi",
  "dashboard.evening": "Bonsoir",
  "dashboard.lead":
    "Gérez vos emprunts, vos prêts, votre protection et vos récompenses sur CushionLend Shield.",
  "dashboard.activePositions":
    "{count, plural, one {# position active} other {# positions actives}}",
  "dashboard.activeLoans":
    "{count, plural, one {# prêt actif} other {# prêts actifs}}",
  "dashboard.activeCovers":
    "{count, plural, one {# couverture active} other {# couvertures actives}}",
  "dashboard.earningsSub": "Intérêts et primes",
  "portfolio.loadError": "Impossible de charger les positions",
  "portfolio.lead":
    "Votre vue d’ensemble complète des positions, des actifs et des performances, lue depuis l’index de la chaîne.",
  "portfolio.readOnly": "Vue en lecture seule.",
  "portfolio.toSee": "pour voir vos positions.",
  "portfolio.report": "Rapport de trésorerie",
  "portfolio.total": "Valeur totale du patrimoine",
  "portfolio.totalSub": "Capital de vos accords",
  "portfolio.lending": "Prêts",
  "portfolio.borrowing": "Emprunts",
  "portfolio.positions":
    "{count, plural, one {# position} other {# positions}}",
  "portfolio.covers":
    "{count, plural, one {# couverture} other {# couvertures}}",
  "portfolio.earnings": "Gains nets",
  "notifications.lead":
    "Restez informé de vos prêts, de vos remboursements et de votre protection, à partir des transactions confirmées dans l’index de la chaîne.",
  "notifications.all": "Toutes les notifications",
  "notifications.unread": "Non lues",
  "notifications.today": "Aujourd’hui",
  "notifications.week": "Cette semaine",
  "notifications.type": "Type de notification",
  "notifications.tab.all": "Toutes",
  "notifications.tab.loans": "Prêts",
  "notifications.tab.repayments": "Remboursements",
  "notifications.tab.reminders": "Rappels",
  "notifications.tab.watched": "Suivis",
  "notifications.tab.offers": "Offres",
  "market.lead":
    "Empruntez des {ticker} contre une garantie{explain} en ADA en acceptant une offre ouverte, avec son coût total affiché d’emblée.",
  "market.totalBorrowed": "Total emprunté",
  "market.principalIn":
    "{count, plural, one {Capital de # prêt actif} other {Capital de # prêts actifs}}",
  "market.activeBorrows": "Emprunts actifs",
  "market.due": "{amount} {ticker} dus",
  "market.avgRate": "Taux d’emprunt moyen",
  "market.fixedTerm": "Fixe sur chaque durée",
  "market.totalRepaid": "Total remboursé",
  "market.repaidInFull":
    "{count, plural, one {# prêt remboursé intégralement} other {# prêts remboursés intégralement}}",
  "borrow.title": "Emprunter contre des ADA",
  "borrow.lead":
    "Acceptez cette offre telle quelle. Ses conditions ne peuvent pas changer après votre signature ; le validateur vérifie chaque montant.",
  "borrow.receive": "Vous recevez",
  "borrow.receiveSub": "Capital, à l’acceptation",
  "borrow.repay": "Vous remboursez",
  "borrow.repaySub": "Dont {amount} d’intérêts",
  "borrow.lock": "Garantie que vous bloquez",
  "borrow.lockSub": "Restituée au remboursement",
  "borrow.term": "Durée",
  "borrow.due": "Échéance vers le {date}",
  "lend.lead":
    "Bloquez du capital{principal} en {ticker} dans une offre, percevez ses intérêts fixes{interest} et choisissez le niveau de protection{protection} qu’un emprunteur doit apporter.",
  "lend.total": "Total prêté",
  "lend.agreements":
    "{count, plural, one {# accord actif} other {# accords actifs}}",
  "lend.active": "Positions actives",
  "lend.openOffers":
    "{count, plural, one {# offre ouverte} other {# offres ouvertes}}",
  "lend.avgRate": "Taux de prêt moyen",
  "lend.avgRateSub": "Intérêts sur chaque durée",
  "lend.earned": "Intérêts perçus",
  "lend.dueOnActive": "+{amount} dus sur les prêts actifs",
  "lend.onRepaid":
    "{count, plural, one {Sur # prêt remboursé} other {Sur # prêts remboursés}}",
  "protection.lead":
    "Engagez une réserve{reserve} en tUSDM sur une offre ouverte, percevez sa prime{premium} et suivez les prêts que vous couvrez jusqu’à leur règlement.",
  "protection.committed": "Réserve engagée",
  "protection.inLoans":
    "Dans {loans, plural, one {# prêt} other {# prêts}} et {commitments, plural, one {# engagement ouvert} other {# engagements ouverts}}",
  "protection.protectedLoans": "Prêts protégés",
  "protection.pastMaturity": "{count} après l’échéance",
  "protection.commitments": "Engagements",
  "protection.waiting": "En attente d’un emprunteur",
  "protection.premiums": "Primes perçues",
  "protection.coveredNow": "Sur les prêts actuellement couverts",
  "protection.views": "Vues de la protection",
  "protection.tab.mine": "Ma protection",
  "protection.tab.market": "Marché de la couverture",
  "protection.tab.settled": "Règlements",
  "positions.lead":
    "Achetez ou vendez des positions de prêteur et des places de protecteur. Une annonce ne bloque aucun fonds ; une vente{term} est une seule transaction que l’emprunteur, le vendeur et l’acheteur signent tous.",
  "positions.volume": "Volume total mis en vente",
  "positions.active": "Annonces actives",
  "positions.traders": "Négociateurs uniques",
  "positions.tradersSub": "Portefeuilles ayant publié une annonce",
  "positions.trades": "Total des échanges",
  "positions.tradesSub": "Vendus sur la chaîne, depuis le début",
  "loan.loadError": "Impossible de charger cet accord",
  "loan.title": "Accord {id}",
  "loan.youAre.borrower": "Vous êtes l’emprunteur.",
  "loan.youAre.lender": "Vous êtes le prêteur.",
  "loan.youAre.protector": "Vous êtes le protecteur.",
  "loan.noRole": "Vous n’avez aucun rôle dans cet accord.",
  "loan.remaining": "Dette restante",
  "loan.ofPrincipal": "sur {amount} de capital",
  "loan.collateral": "Garantie bloquée",
  "loan.underValidator": "Sous le validateur",
  "loan.reserve": "Réserve restante",
  "loan.protectors":
    "{count, plural, one {# protecteur} other {# protecteurs}}",
  "loan.matures": "Échéance",
  "loan.term": "Durée {term}",
  "credit.lead":
    "Votre historique{term} vérifiable sur la chaîne pour les prêts, les emprunts et la protection sur ce protocole.",
  "credit.loading": "Chargement du passeport de crédit",
  "credit.loadError": "Impossible de charger cet historique",
  "credit.sections": "Sections du passeport",
  "check.eyebrow": "Public • Sans portefeuille • Cardano Preprod",
  "check.lead":
    "Collez un hash de transaction pour lire ce qu’elle fait en termes simples : ce qu’elle dépense, où va la valeur, quels scripts ont été exécutés et ce qu’elle frappe. Partagez ensuite la lecture avec un lien.",
  "check.form": "Vérifier une transaction",
  "check.help":
    "64 caractères hexadécimaux, ou un lien d’explorateur qui se termine par un tel hash.",
  "check.placeholder": "p. ex. {example}",
  "check.submit": "Vérifier la transaction",
  "check.invalid":
    "Ce n’est pas un hash de transaction. Saisissez le hash de 64 caractères, par exemple depuis l’historique de votre portefeuille.",
  "check.reading": "Lecture",
  "check.how": "Ce que lit la vérification",
  "check.how1":
    "Le corps même de la transaction, tel que confirmé sur Cardano Preprod.",
  "check.how2":
    "Si l’index de ce protocole l’a enregistrée et, le cas échéant, de quelle action de prêt il s’agissait.",
  "check.how3":
    "Pour toute autre transaction, uniquement ce qu’elle fait : entrées, sorties, scripts, frappes et frais. La vérification ne juge pas si elle est sûre.",
  "assistant.fromDocs": "Extrait de la documentation",
  "assistant.openFab": "Ouvrir l’Assistant Shield",
  "assistant.closeFab": "Fermer l’Assistant Shield",
  "assistant.fabTitle": "Assistant Shield (faites glisser pour déplacer)",
  "assistant.drag": "Faites-moi glisser n’importe où",
  "assistant.title": "Assistant Shield",
  "assistant.checking": "Vérification du modèle local…",
  "assistant.live": "IA locale · {model} · s’exécute sur cet ordinateur",
  "assistant.guideOff":
    "Guide de l’application (à base de règles) · IA locale désactivée",
  "assistant.guideUnavailable":
    "Guide de l’application (à base de règles) · modèle local indisponible",
  "assistant.smaller": "Réduire l’assistant",
  "assistant.expand": "Agrandir l’assistant",
  "assistant.close": "Fermer l’assistant",
  "assistant.chat": "Discussion",
  "assistant.tasks": "Tâches",
  "assistant.tasksCount": "Tâches ({count})",
  "assistant.newChat": "Nouvelle discussion",
  "assistant.tasksEmpty":
    "Les tâches que l’assistant effectue pour vous apparaissent ici : écrans ouverts, vérifications lancées, classements et données affichés.",
  "assistant.hello":
    "Bonjour ! Je suis votre agent Shield. Parlez-moi comme à une personne : je peux trouver et classer des offres, afficher vos prêts, votre patrimoine et votre profil, remplir une offre de prêt, rechercher sur la chaîne, lancer des vérifications, ouvrir n’importe quel écran et changer le style de toute l’application. Vous vérifiez et signez toujours vous-même les transactions.",
  "assistant.englishOnly":
    "Pour l’instant, l’assistant lit et répond en anglais, et les questions suggérées sont en anglais.",
  "assistant.failed": "L’assistant n’a pas pu répondre : {error}",
  "assistant.retry": "Réessayer",
  "assistant.thinking": "L’assistant réfléchit",
  "assistant.thinkingLocal": "Réflexion sur votre ordinateur…",
  "assistant.working": "Traitement…",
  "assistant.ask": "Interroger l’assistant",
  "assistant.placeholder": "Posez une question ou dites-moi quoi faire…",
  "assistant.send": "Envoyer",
  "assistant.useModel": "Utiliser le modèle d’IA local",
  "assistant.youSign": "Vous signez chaque transaction",
};

export default messages;
