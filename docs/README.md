# CushionLend Shield documentation

CushionLend Shield is a fixed-term lending protocol on Cardano Preprod with
third-party protection reserves, partial repayment, refinancing and position
transfer. These pages are for developers and reviewers. The normative
statement is [MCP.md](../MCP.md), refined by [spec/DECISIONS.md](../spec/DECISIONS.md).

| Section | What it covers |
| --- | --- |
| [Architecture](architecture/README.md) | Components, validators, data flow and trust boundaries |
| [API](api/README.md) | The `/api/v1` read, evaluation and build endpoints, with [openapi.json](api/openapi.json) |
| [Operations](operations/README.md) | Setup, build and test commands, the devnet, the Preprod relay, indexer and security report export |
| [Limitations](limitations/README.md) | Known risks, what the tests do and do not establish |
| [Provenance](provenance/README.md) | Pinned upstream sources, the deployed hashes and how test results are keyed |

The in-app **Security Inspector** (`/app/security`) shows the
machine-generated T01–T50 report described in
[operations](operations/README.md#security-report).
