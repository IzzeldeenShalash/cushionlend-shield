/// <reference lib="dom" />
import type { Page } from "@playwright/test";

/**
 * Waits for the app's finite motion to finish: a screen fading up, its
 * panels' cascade, a pop-up opening. Accessibility checks read colours, and
 * text halfway through a fade would read as low contrast. Endless
 * decoration (floating art, live dots) is ignored.
 */
export async function settled(page: Page) {
  await page
    .waitForFunction(
      () =>
        document
          .getAnimations()
          .every(
            (a) =>
              a.playState !== "running" ||
              a.effect?.getComputedTiming().iterations ===
                Number.POSITIVE_INFINITY,
          ) &&
        Array.from(document.querySelectorAll(".route-enter")).every(
          (e) => Number(getComputedStyle(e).opacity) === 1,
        ),
      undefined,
      { timeout: 5_000 },
    )
    .catch(() => {});
}
