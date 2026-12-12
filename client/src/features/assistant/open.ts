/**
 * Open the Shield Assistant from anywhere in the app (the command palette,
 * "Explain my loan"), optionally with a question filled in. The question is
 * only placed in the box: the user reviews it and sends it themselves.
 */
export const OPEN_ASSISTANT_EVENT = "shield:open-assistant";

export type OpenAssistantDetail = { question?: string };

export function openAssistant(question?: string) {
  window.dispatchEvent(
    new CustomEvent<OpenAssistantDetail>(OPEN_ASSISTANT_EVENT, {
      detail: { question },
    }),
  );
}
