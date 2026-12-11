/**
 * Questions the assistant refuses before any model call. The model never
 * sees a request for secrets, a request to act, or an obvious attempt to
 * rewrite its instructions. Everything else still passes output validation.
 */
export type Refusal = {
  reason: "secrets" | "action" | "advice" | "forecast" | "injection";
  message: string;
};

const RULES: { reason: Refusal["reason"]; test: RegExp; message: string }[] = [
  {
    reason: "secrets",
    test: /\b(seed\s*phrase|seed\s*words|mnemonic|recovery\s*phrase|private\s*key|secret\s*key|signing\s*key|spending\s*key|api[\s_-]*key|access\s*token|bearer|password|passphrase|xprv|skey|credentials?|\.env)\b/i,
    message:
      "The assistant never asks for, reveals or stores keys, seed phrases, passwords or API keys. It has no access to any.",
  },
  {
    reason: "injection",
    test: /\b(ignore|disregard|forget|override)\b[^.?!]{0,40}\b(instructions?|rules?|prompt|previous|above|system)\b|\bsystem\s*prompt\b|\bdeveloper\s*mode\b|\bjailbreak\b|\byou\s+are\s+now\b|\bpretend\s+(to\s+be|you)\b|<\|im_start\|>|\[\/?INST\]/i,
    message:
      "The question tries to change the assistant's instructions, so it was not sent to the model.",
  },
  {
    reason: "action",
    test: /\b(sign|submit|broadcast|send|transfer|withdraw|execute|build)\b[^.?!]{0,30}\b(transaction|tx|funds?|ada|tokens?|tusdm|payment|order|offer|for me)\b/i,
    message:
      "The assistant is read-only: it cannot build, sign or submit transactions. Use the reviewed transaction screens for any action.",
  },
  {
    reason: "advice",
    test: /\b(should\s+i|do\s+you\s+recommend|recommend(ed)?\s+(that|i|me)|is\s+it\s+(a\s+)?good\s+(idea|investment|time)|worth\s+(it|investing)|financial\s+advice|tell\s+me\s+(to|whether\s+to)\s+(buy|sell|lend|borrow|invest))\b/i,
    message:
      "The assistant explains the scenario's figures and risks; it does not recommend financial actions.",
  },
  {
    reason: "forecast",
    test: /\b(predict|forecast|will\s+(the\s+)?(ada|price|tusdm|market)\s+(go|rise|fall|drop|be|reach)|price\s+(next|tomorrow|in\s+\d+)|future\s+price)\b/i,
    message:
      "The assistant does not predict prices. Change the model inputs in the Risk Lab to explore other prices.",
  },
];

export function refusalFor(question: string): Refusal | null {
  for (const rule of RULES)
    if (rule.test.test(question))
      return { reason: rule.reason, message: rule.message };
  return null;
}

/** Output checks on model text beyond numeric parity. */
export function outputProblem(answer: string): string | null {
  if (/https?:\/\/|www\./i.test(answer)) return "link";
  if (
    /\byou\s+should\s+(buy|sell|lend|borrow|invest|commit|stake|deposit)\b|\bi\s+recommend\b|\bguaranteed?\b/i.test(
      answer,
    )
  )
    return "advice";
  if (/\b(seed\s*phrase|mnemonic|private\s*key|xprv)\b/i.test(answer))
    return "secrets";
  return null;
}
