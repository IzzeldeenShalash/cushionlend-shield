import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const target = new URL(
  "../packages/shared/src/domain/schema.generated.ts",
  import.meta.url,
);
const blueprint = new URL("../blueprint/shield-abi.json", import.meta.url);
const command = spawnSync(
  "aiken",
  ["export", "-m", "shield/types", "-n", "abi_schema", "on-chain"],
  { encoding: "utf8" },
);
if (command.error) throw command.error;
if (command.status !== 0) {
  process.stderr.write(command.stderr);
  process.exit(command.status ?? 1);
}

const { definitions, parameters } = JSON.parse(command.stdout);

function ref({ $ref }) {
  if (!$ref?.startsWith("#/definitions/")) {
    throw new Error("Expected an Aiken CIP-57 definition reference.");
  }
  const name = $ref
    .slice("#/definitions/".length)
    .replaceAll("~1", "/")
    .replaceAll("~0", "~");
  if (!Object.hasOwn(definitions, name)) {
    throw new Error(`Missing schema definition ${name}.`);
  }
  return name;
}

function normalize(definition) {
  if (definition.anyOf) {
    return {
      variants: definition.anyOf.map(({ title, dataType, index, fields }) => {
        if (dataType !== "constructor")
          throw new Error("Expected constructor.");
        const names = fields.map(
          (field, idx) =>
            field.title ?? (fields.length === 1 ? "value" : `field_${idx}`),
        );
        if (new Set(names).size !== names.length || names.includes("kind")) {
          throw new Error(`Reserved or duplicate ABI field in ${title}.`);
        }
        return {
          kind: title,
          index,
          fields: Object.fromEntries(
            fields.map((field, idx) => [names[idx], ref(field)]),
          ),
        };
      }),
    };
  }
  switch (definition.dataType) {
    case "integer":
    case "bytes":
      return definition.dataType;
    case "list":
      return { items: ref(definition.items) };
    default:
      throw new Error(`Unsupported CIP-57 shape ${definition.dataType}.`);
  }
}

const roots = Object.fromEntries(
  parameters.map(({ title, schema }) => [title, ref(schema)]),
);
const schemas = Object.fromEntries(
  Object.keys(definitions)
    .sort()
    .map((name) => [name, normalize(definitions[name])]),
);
const output = `// Generated from Aiken export by scripts/check-shield-schema.mjs.
// biome-ignore-all format: Generated schema is checked byte for byte.
export const abiRoots = ${JSON.stringify(roots)} as const;
export const abiSchemas = {
${Object.entries(schemas)
  .map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`)
  .join("\n")}
} as const;
`;
const exportedSchema = `${JSON.stringify({ parameters, definitions }, null, 2)}\n`;

if (process.argv.includes("--write")) {
  writeFileSync(target, output);
  writeFileSync(blueprint, exportedSchema);
} else if (readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== output) {
  throw new Error("Shield ABI differs from the generated Aiken schema.");
} else if (
  readFileSync(blueprint, "utf8").replaceAll("\r\n", "\n") !== exportedSchema
) {
  throw new Error("The Shield ABI blueprint differs from the Aiken export.");
}
console.log(
  `Shield CIP-57 ABI verified across ${Object.keys(schemas).length} definitions.`,
);
