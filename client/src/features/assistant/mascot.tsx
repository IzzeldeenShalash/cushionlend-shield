import { useId } from "react";
import { cn } from "../../lib/cn";

/**
 * The Shield Assistant's face: a small cloud with closed, smiling eyes. It
 * floats and blinks (both off with reduced motion); `mood` "listening" opens
 * the eyes while the panel is open, "thinking" while an answer is coming.
 */
export function Mascot({
  className,
  mood = "idle",
}: {
  className?: string;
  mood?: "idle" | "listening" | "thinking";
}) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 64 56"
      aria-hidden="true"
      className={cn("mascot", className)}
      data-mood={mood}
    >
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--tc-f0507a)" />
          <stop offset="0.55" stopColor="var(--tc-c4142f)" />
          <stop offset="1" stopColor="var(--tc-7c0a23)" />
        </linearGradient>
        <radialGradient id={`${id}s`} cx="0.35" cy="0.25" r="0.6">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path
        className="mascot-body"
        d="M18 49C9.7 49 4 43.2 4 35.8 4 29 9 23.6 15.4 23 16 14.6 22.8 8 31.2 8c6.6 0 12.2 4 14.6 9.7C53.8 18 60 24.4 60 32.8 60 41.8 53.4 49 45 49Z"
        fill={`url(#${id}f)`}
        stroke="#fff"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M18 49C9.7 49 4 43.2 4 35.8 4 29 9 23.6 15.4 23 16 14.6 22.8 8 31.2 8c6.6 0 12.2 4 14.6 9.7C53.8 18 60 24.4 60 32.8 60 41.8 53.4 49 45 49Z"
        fill={`url(#${id}s)`}
      />
      <g
        className="mascot-face"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
      >
        <g className="mascot-eyes">
          {mood === "idle" ? (
            <>
              <path d="M21.5 32.5q3.5-4 7 0" />
              <path d="M35.5 32.5q3.5-4 7 0" />
            </>
          ) : (
            <>
              <circle cx="25" cy="31" r="1.4" fill="#fff" />
              <circle cx="39" cy="31" r="1.4" fill="#fff" />
            </>
          )}
        </g>
        {mood === "thinking" ? (
          <path d="M29 39.5h6" />
        ) : (
          <path d="M27.5 38q4.5 4.5 9 0" />
        )}
      </g>
      <circle cx="19" cy="38" r="2.6" fill="var(--tc-ffb3c8)" opacity="0.7" />
      <circle cx="45" cy="38" r="2.6" fill="var(--tc-ffb3c8)" opacity="0.7" />
    </svg>
  );
}
