// `node scripts/readme-screens.mjs`: the README screenshots in
// docs/images/screens/ and the FEATURES.md images in docs/images/features/,
// from the built client (`npm run build:app`) over the dashboard suite's
// mocked API or the demo account. Extra arguments go to Playwright, e.g.
// `--project desktop` or `-g features`.
//
// The captures are then reduced to a 256-colour palette with Pillow (Python
// from PYTHON, else `python` on the PATH) so each stays a few hundred KB;
// without Pillow they are kept as captured.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const screens = `${root}docs/images/screens`;
if (!existsSync(`${root}client/dist/app/index.html`)) {
  console.error("No client build: run `npm run build:app` first.");
  process.exit(1);
}
const captured =
  spawnSync(
    process.execPath,
    [
      `${root}node_modules/@playwright/test/cli.js`,
      "test",
      "-c",
      "../tests/e2e/screens/playwright.config.mjs",
      ...process.argv.slice(2),
    ],
    { cwd: `${root}client`, stdio: "inherit" },
  ).status ?? 1;
if (captured !== 0) process.exit(captured);

// Octree palette with Floyd-Steinberg dithering: the app's soft gradients
// keep their look at a fraction of the size of a full-colour PNG.
const OPTIMIZE = `
import glob, os, sys
from PIL import Image
for path in sorted(p for d in sys.argv[1:] for p in glob.glob(os.path.join(d, "*.png"))):
    im = Image.open(path)
    if im.mode == "P":
        continue
    im = im.convert("RGB")
    palette = im.quantize(colors=256, method=Image.Quantize.FASTOCTREE)
    im.quantize(palette=palette, dither=Image.Dither.FLOYDSTEINBERG).save(
        path, "PNG", optimize=True
    )
    print(f"{os.path.basename(path)}: {os.path.getsize(path) // 1024} KB")
`;
const python = process.env.PYTHON ?? "python";
const optimized = spawnSync(
  python,
  ["-I", "-c", OPTIMIZE, screens, `${root}docs/images/features`],
  {
    stdio: "inherit",
  },
);
if (optimized.status !== 0)
  console.warn(
    `Not optimized (${python} with Pillow is needed): the PNGs are full-colour.`,
  );
