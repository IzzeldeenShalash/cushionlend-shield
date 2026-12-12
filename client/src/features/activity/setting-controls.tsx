import type { LucideIcon } from "lucide-react";
import { cn } from "../../lib/cn";

/* The switch and setting row of the Notifications page's side panels. */

export function Switch({
  label,
  checked,
  onChange,
  disabled,
  testId,
  busy,
}: {
  label: string;
  checked: boolean;
  onChange?: (on: boolean) => void;
  disabled?: boolean;
  testId?: string;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "relative h-[26px] w-[46px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed",
        checked
          ? "bg-[linear-gradient(180deg,var(--tc-c4183d),var(--tc-8f0c26))] shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)]"
          : "bg-[color:var(--tc-e4d3da)] shadow-[inset_0_1px_2px_rgb(0_0_0/0.12)]",
        disabled && !checked && "opacity-70",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-[3px] size-[20px] rounded-full bg-white shadow-[0_1px_3px_color-mix(in_oklab,var(--tc-2a0d14)_35%,transparent)] transition-[left]",
          checked ? "left-[23px]" : "left-[3px]",
        )}
      />
    </button>
  );
}

export function SettingRow({
  icon: Icon,
  label,
  note,
  noteTestId,
  children,
}: {
  icon: LucideIcon;
  label: string;
  note?: string;
  noteTestId?: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex min-h-[37px] items-center gap-[14px]">
      <Icon
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-[22px] shrink-0 text-[color:var(--tc-b3123a)]"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-[19px] text-[color:var(--tc-1e0a10)]">
          {label}
        </span>
        {note ? (
          <span
            data-testid={noteTestId}
            className="block text-[12.5px] leading-[16px] text-[color:var(--tc-3a2a31)]"
          >
            {note}
          </span>
        ) : null}
      </span>
      {children}
    </li>
  );
}
