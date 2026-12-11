import { verifyDeployment } from "../off-chain/src/deployment/preprod.js";

try {
  const path = process.argv[2];
  if (!path || process.argv.length !== 3)
    throw new Error("Provide one Preprod manifest path.");
  const result = await verifyDeployment(path);
  console.log(
    JSON.stringify({
      chain: result.chain,
      native: result.native.address,
      programmable: result.programmable.address,
    }),
  );
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Deployment verification failed.",
  );
  process.exitCode = 1;
}
