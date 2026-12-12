import { type Vapid, vapidKey } from "./webpush.js";

/**
 * Phone push (Web Push with VAPID) and the optional Telegram digest. Both
 * are off unless their variables are set; a partial or malformed setting
 * stops the server at start rather than running half-configured.
 */
export type PushConfig = Vapid;
export type TelegramConfig = { token: string };

export function readPushConfig(
  env: Readonly<NodeJS.ProcessEnv>,
): PushConfig | null {
  const publicKey = env.PUSH_VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.PUSH_VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.PUSH_SUBJECT?.trim() ?? "";
  if (!publicKey && !privateKey && !subject) return null;
  if (!publicKey || !privateKey || !subject)
    throw new Error(
      "PUSH_VAPID_PUBLIC_KEY, PUSH_VAPID_PRIVATE_KEY and PUSH_SUBJECT must be set together.",
    );
  const contact = URL.parse(subject);
  if (
    !contact ||
    !["mailto:", "https:"].includes(contact.protocol) ||
    contact.username ||
    contact.password ||
    subject.length > 200
  )
    throw new Error("PUSH_SUBJECT must be a mailto: or https: URL.");
  const vapid = { publicKey, privateKey, subject };
  // Throws when the keys are malformed or are not one pair.
  vapidKey(vapid);
  return vapid;
}

export function readTelegramConfig(
  env: Readonly<NodeJS.ProcessEnv>,
): TelegramConfig | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!token) return null;
  // The message never repeats the value.
  if (!/^\d{3,20}:[A-Za-z0-9_-]{30,80}$/.test(token))
    throw new Error("TELEGRAM_BOT_TOKEN must be a Telegram bot token.");
  return { token };
}
