import { CalendarClock, CircleCheck, Send, Smartphone } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import { SettingRow, Switch } from "../activity/setting-controls";
import { isDemo } from "../demo/demo-mode";
import { useWallet } from "../wallet/wallet-context";
import {
  disablePhone,
  enablePhone,
  permission,
  pushSupported,
  setDigest,
  telegramCode,
  useDigestStatus,
  usePushConfig,
  usePushDevice,
} from "./push-api";
import { digestRowView, phoneView, telegramLink } from "./push-model";

type Notice = { tone: "ok" | "error"; text: string } | null;

const message = (error: unknown) =>
  ((error as { message?: string }).message ?? "The request failed.").slice(
    0,
    200,
  );

/**
 * The "Phone notifications" and "Weekly digest" rows of the Notifications
 * page's preferences, with the Telegram link when the server has a bot.
 * Permission is asked only when the user switches phone notifications on.
 */
export function PhoneSettings() {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const demo = isDemo();
  const config = usePushConfig();
  const [perm, setPerm] = useState(permission);
  const pushOn = config.data?.push.enabled === true && !demo;
  const device = usePushDevice(pushOn, perm);
  const digestOn = config.data?.digest.enabled === true && !demo;
  const status = useDigestStatus(address, digestOn);
  const [busy, setBusy] = useState<"phone" | "digest" | "telegram" | null>(
    null,
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [code, setCode] = useState<{
    code: string;
    expiresAt: string;
    bot: string | null;
  } | null>(null);

  const cfg = config.isPending
    ? ("loading" as const)
    : config.data
      ? config.data
      : ("error" as const);
  const phone = phoneView({
    config: cfg,
    supported: pushSupported(),
    permission: perm,
    wallet: address,
    device:
      perm !== "granted" || !pushOn
        ? null
        : device.isPending
          ? "loading"
          : (device.data ?? null),
    demo,
  });
  const digest = digestRowView({
    config: cfg,
    wallet: address,
    status: status.isPending ? "loading" : status.data ? status.data : "error",
    demo,
  });

  const run = async (
    what: "phone" | "digest" | "telegram",
    action: () => Promise<string | null>,
  ) => {
    setBusy(what);
    setNotice(null);
    try {
      const text = await action();
      if (text) setNotice({ tone: "ok", text });
    } catch (error) {
      setNotice({ tone: "error", text: message(error) });
    } finally {
      setPerm(permission());
      setBusy(null);
    }
  };

  // Called straight from the click, so the browser may show its prompt.
  const togglePhone = (on: boolean) => {
    if (wallet.status !== "connected" || !config.data?.push.publicKey) return;
    const { api, snapshot } = wallet;
    const key = config.data.push.publicKey;
    void run("phone", async () => {
      if (on) {
        await enablePhone(api, snapshot, key);
        // Permission is granted now: the device query (keyed by it) reads.
        setPerm(permission());
        await device.refetch();
        return "Phone notifications are on for this device. Nothing moved on chain.";
      }
      await disablePhone(api, snapshot);
      await device.refetch();
      return "Phone notifications are off for this device.";
    });
  };

  const toggleDigest = (on: boolean) => {
    if (wallet.status !== "connected") return;
    const { api, snapshot } = wallet;
    void run("digest", async () => {
      await setDigest(api, snapshot, on);
      await status.refetch();
      if (!on) setCode(null);
      return on
        ? "Weekly digest on: sent once a week, from Monday 08:00 UTC."
        : "Weekly digest off. Any linked Telegram chat was unlinked.";
    });
  };

  const linkTelegram = () => {
    if (wallet.status !== "connected") return;
    const { api, snapshot } = wallet;
    void run("telegram", async () => {
      setCode(await telegramCode(api, snapshot));
      return null;
    });
  };

  const weekly = status.data?.weekly === true && digestOn;
  const telegramOn = config.data?.telegram.enabled === true;
  const link = code ? telegramLink(code.bot, code.code) : null;

  return (
    <>
      <SettingRow
        icon={Smartphone}
        label="Phone Notifications"
        note={phone.note}
        noteTestId="phone-note"
      >
        <Switch
          label="Phone notifications"
          checked={phone.checked}
          disabled={phone.disabled || busy !== null}
          busy={busy === "phone"}
          onChange={togglePhone}
          testId="phone-toggle"
        />
      </SettingRow>
      <SettingRow
        icon={CalendarClock}
        label="Weekly Digest"
        note={digest.note}
        noteTestId="digest-note"
      >
        <Switch
          label="Weekly digest"
          checked={digest.checked}
          disabled={digest.disabled || busy !== null}
          busy={busy === "digest"}
          onChange={toggleDigest}
          testId="digest-toggle"
        />
      </SettingRow>
      <li className="flex flex-col gap-[6px] pt-[4px] pl-[36px]">
        {weekly && telegramOn ? (
          status.data?.telegram ? (
            <p
              data-testid="telegram-linked"
              className="flex items-center gap-[6px] text-[13.5px] text-[color:var(--tc-2a1218)]"
            >
              <Send aria-hidden="true" className="size-[16px]" />
              Telegram linked. Send /stop in the chat to unlink.
            </p>
          ) : code ? (
            <div
              data-testid="telegram-code"
              className="dash-tile rounded-[12px] px-[12px] py-[8px] text-[13.5px] leading-[19px] text-[color:var(--tc-1e0a10)]"
            >
              Send this one-time code to{" "}
              {code.bot ? `@${code.bot}` : "the app's Telegram bot"} within 10
              minutes:{" "}
              <span className="figures font-bold tracking-[0.08em]">
                {code.code}
              </span>
              {link ? (
                <>
                  {" "}
                  <a
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2"
                  >
                    Open Telegram
                  </a>
                </>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={linkTelegram}
              disabled={busy !== null}
              data-testid="telegram-link"
              className="inline-flex h-[34px] items-center gap-[7px] self-start rounded-[10px] border-[1.5px] border-[color:var(--tc-c8102e)] bg-white/70 px-[12px] text-[14px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Send aria-hidden="true" className="size-[16px]" />
              {busy === "telegram"
                ? "Waiting for your wallet…"
                : "Also send it on Telegram"}
            </button>
          )
        ) : null}
        {address && digestOn ? (
          <Link
            to="/app/digest"
            data-testid="digest-link"
            className="self-start text-[13.5px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2 hover:text-[color:var(--tc-7a0c22)]"
          >
            Open this week's digest
          </Link>
        ) : null}
        <p
          role="status"
          data-testid="push-notice"
          className={cn(
            "min-h-[18px] text-[13px] leading-[18px] font-medium",
            notice?.tone === "error"
              ? "text-[color:var(--tc-c4142f)]"
              : "text-[#17702f]",
          )}
        >
          {notice?.tone === "ok" ? (
            <CircleCheck
              aria-hidden="true"
              className="mr-[5px] inline size-[15px]"
            />
          ) : null}
          {busy === "phone" || busy === "digest"
            ? "Waiting for your wallet…"
            : (notice?.text ?? "")}
        </p>
      </li>
    </>
  );
}
