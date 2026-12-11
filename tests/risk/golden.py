"""Independent golden vectors for the Risk Lab.

Written separately from the TypeScript implementation, in Python's decimal
module (50 significant digits, half-even), from the formulas stated in
spec/ (MCP F15): recovery and coverage on default, lender and protector
payoffs, strategic-default and over-recovery prices, and the chart grids.
Run: python tests/risk/golden.py  (writes tests/risk/golden.json)
"""
import json
from decimal import Decimal as D, getcontext, ROUND_HALF_EVEN
from pathlib import Path

getcontext().prec = 50
getcontext().rounding = ROUND_HALF_EVEN
Q = D(1).scaleb(-12)


def q(x):
    return None if x is None else str(x.quantize(Q, rounding=ROUND_HALF_EVEN))


def point(s, ada_price=None, p=None):
    ada = D(ada_price if ada_price is not None else s["adaPrice"])
    prob = D(p if p is not None else s["defaultProbability"])
    tok = D(s["tokenPrice"])
    scale = D(10) ** s["assetDecimals"]
    val = lambda units: D(units) / scale * tok
    debt = val(s["debt"])
    principal = val(s["principal"])
    coll = D(s["collateralLovelace"]) / D(10) ** 6
    keep = 1 - D(s["haircut"])
    reserves = val(sum(int(x["remainingReserve"]) for x in s["protectors"]))
    unprot = coll * ada * keep
    prot = unprot + reserves

    def rec(r):
        return {
            "recovered": q(r),
            "shortfall": q(max(debt - r, D(0))),
            "overRecovery": q(max(r - debt, D(0))),
            "coverage": None if debt == 0 else q(r / debt),
        }

    protectors = []
    for x in s["protectors"]:
        perf = val(x["premium"]) - D(x["costs"])
        ondef = perf - val(x["remainingReserve"])
        protectors.append({
            "performing": q(perf),
            "onDefault": q(ondef),
            "expected": q((1 - prob) * perf + prob * ondef),
            "breakEvenDefaultProbability": None
            if int(x["remainingReserve"]) == 0
            else q(D(x["premium"]) / D(x["remainingReserve"])),
        })
    exp = lambda ondefault: (1 - prob) * debt + prob * ondefault - principal
    if reserves >= debt:
        over = q(D(0))
    elif coll == 0 or keep == 0:
        over = None
    else:
        over = q((debt - reserves) / (coll * keep))
    return {
        "debtValue": q(debt),
        "unprotected": rec(unprot),
        "protected": rec(prot),
        "protectors": protectors,
        "lender": {
            "performing": q(debt - principal),
            "onDefaultUnprotected": q(unprot - principal),
            "onDefaultProtected": q(prot - principal),
            "expectedUnprotected": q(exp(unprot)),
            "expectedProtected": q(exp(prot)),
        },
        "strategicDefaultPrice": None if coll == 0 else q(debt / coll),
        "overRecoveryPrice": over,
    }


def curves(s):
    top = D(s["adaPrice"]) * 2
    prices = [top * i / 20 for i in range(21)]
    probs = [D(i) / 20 for i in range(21)]
    recovery = []
    for pr in prices:
        r = point(s, ada_price=str(pr))
        recovery.append({
            "adaPrice": q(pr),
            "unprotectedCoverage": r["unprotected"]["coverage"],
            "protectedCoverage": r["protected"]["coverage"],
        })
    payoff = []
    for pb in probs:
        r = point(s, p=str(pb))
        payoff.append({
            "defaultProbability": q(pb),
            "lenderUnprotected": r["lender"]["expectedUnprotected"],
            "lenderProtected": r["lender"]["expectedProtected"],
            "protectors": q(sum((D(x["expected"]) for x in r["protectors"]), D(0))),
        })
    return recovery, payoff


def prot(reserve, premium, costs="0"):
    return {"remainingReserve": str(reserve), "premium": str(premium), "costs": costs}


BASE = {
    "principal": "100", "debt": "105", "assetDecimals": 0,
    "collateralLovelace": "10000000", "adaPrice": "1", "tokenPrice": "0.1",
    "haircut": "0.05", "defaultProbability": "0.05",
    "protectors": [prot(40, 2)],
}
SCENARIOS = {
    "baseline": BASE,
    "no-providers": {**BASE, "protectors": []},
    "three-providers-at-debt-limit": {**BASE, "protectors": [prot(35, 2), prot(35, 1, "0.01"), prot(35, 3)]},
    "zero-debt": {**BASE, "principal": "0", "debt": "0", "protectors": []},
    "zero-ada-price": {**BASE, "adaPrice": "0"},
    "high-ada-price": {**BASE, "adaPrice": "1000"},
    "full-haircut": {**BASE, "haircut": "1"},
    "no-collateral": {**BASE, "collateralLovelace": "0"},
    "certain-default": {**BASE, "defaultProbability": "1"},
    "never-default": {**BASE, "defaultProbability": "0"},
    "precision": {
        "principal": "123456789", "debt": "130000001", "assetDecimals": 6,
        "collateralLovelace": "333333333", "adaPrice": "0.333333",
        "tokenPrice": "1.000001", "haircut": "0.123456789", "defaultProbability": "0.0001",
        "protectors": [prot(1, 1, "0.000001"), prot(29999999, 777777, "0.5")],
    },
}

out = {"places": 12, "scenarios": []}
for name, s in SCENARIOS.items():
    recovery, payoff = curves(s)
    out["scenarios"].append({"name": name, "input": s, "point": point(s), "recovery": recovery, "payoff": payoff})
Path(__file__).with_name("golden.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
print(f"{len(out['scenarios'])} scenarios")
