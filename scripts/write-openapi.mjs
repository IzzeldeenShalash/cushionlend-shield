// Writes the generated OpenAPI document to docs/api/openapi.json. The API
// test fails when the committed file differs from what the server serves.
// Usage: npm run build -w server && npm run openapi -w server
import { mkdirSync, writeFileSync } from "node:fs";
import { openApiDocument } from "../server/dist/api/openapi.js";

const dir = new URL("../docs/api/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(
  new URL("openapi.json", dir),
  `${JSON.stringify(openApiDocument(), null, 2)}\n`,
);
console.log("docs/api/openapi.json written");
