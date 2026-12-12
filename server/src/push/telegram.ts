/**
 * The Telegram Bot API calls the weekly digest needs: the bot's own name,
 * new messages (by short polling, since the server binds to loopback and
 * takes no webhook) and sending a message. The token sits in the request
 * path, so no URL, response or error detail is ever logged or rethrown.
 */
export type TelegramUpdate = {
  updateId: number;
  chatId: string;
  privateChat: boolean;
  text: string;
};

export class TelegramError extends Error {
  constructor() {
    super("The Telegram request failed.");
  }
}

export class TelegramClient {
  readonly #token: string;
  constructor(
    token: string,
    readonly baseUrl = "https://api.telegram.org",
    readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.#token = token;
  }

  async #call(method: string, body: unknown): Promise<unknown> {
    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}/bot${this.#token}/${method}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(15_000),
        },
      );
      const reply = (await response.json().catch(() => null)) as {
        ok?: boolean;
        result?: unknown;
      } | null;
      if (!response.ok || reply?.ok !== true) throw new TelegramError();
      return reply.result;
    } catch {
      throw new TelegramError();
    }
  }

  /** The bot's username, for the t.me link shown in the app. */
  async username(): Promise<string | null> {
    const me = (await this.#call("getMe", {})) as { username?: unknown };
    return typeof me?.username === "string" &&
      /^[A-Za-z0-9_]{5,64}$/.test(me.username)
      ? me.username
      : null;
  }

  /** Text messages after `offset`, oldest first. */
  async updates(offset: number | null): Promise<TelegramUpdate[]> {
    const result = await this.#call("getUpdates", {
      ...(offset === null ? {} : { offset }),
      timeout: 0,
      limit: 100,
      allowed_updates: ["message"],
    });
    if (!Array.isArray(result)) return [];
    return result.flatMap((u) => {
      const update = u as {
        update_id?: unknown;
        message?: { chat?: { id?: unknown; type?: unknown }; text?: unknown };
      };
      if (!Number.isSafeInteger(update.update_id)) return [];
      const chat = update.message?.chat;
      const id = chat?.id;
      return [
        {
          updateId: update.update_id as number,
          chatId:
            typeof id === "number" && Number.isSafeInteger(id)
              ? String(id)
              : "",
          privateChat: chat?.type === "private",
          text:
            typeof update.message?.text === "string"
              ? update.message.text.slice(0, 200)
              : "",
        },
      ];
    });
  }

  async send(chatId: string, text: string): Promise<void> {
    await this.#call("sendMessage", {
      chat_id: chatId,
      text: text.slice(0, 4000),
      link_preview_options: { is_disabled: true },
    });
  }
}
