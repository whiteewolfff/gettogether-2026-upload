"use client";

import { useEffect, useState } from "react";
import { StarGlyph } from "./Ornaments";

type Props = {
  id: string;
  title: string;
  /** Absolute target instant (UTC ms) – independent of the visitor's timezone. */
  targetMs: number;
  /** Server clock at render time, used to correct a wrong device clock. */
  serverNow: number;
  details: string[];
  zeroTitle: string;
  zeroText?: string;
  variant?: "royal" | "gold";
};

export default function Countdown({ id, title, targetMs, serverNow, details, zeroTitle, zeroText, variant = "royal" }: Props) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const offset = serverNow - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [serverNow]);

  const diff = now === null ? null : Math.max(0, targetMs - now);
  const arrived = diff === 0;
  const pad = (n: number) => String(n).padStart(2, "0");
  const parts =
    diff === null
      ? null
      : {
          DAYS: String(Math.floor(diff / 86_400_000)).padStart(2, "0"),
          HOURS: pad(Math.floor(diff / 3_600_000) % 24),
          MINUTES: pad(Math.floor(diff / 60_000) % 60),
          SECONDS: pad(Math.floor(diff / 1000) % 60),
        };

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={`panel mx-auto w-full max-w-4xl px-4 py-9 text-center sm:px-10 sm:py-12 ${variant === "gold" ? "cd-gold" : ""}`}
    >
      {variant === "gold" && (
        <div className="mb-3 flex items-center justify-center gap-2 text-gold-bright" aria-hidden="true">
          <StarGlyph className="h-3 w-3" />
          <StarGlyph className="h-5 w-5" />
          <StarGlyph className="h-3 w-3" />
        </div>
      )}
      <h2
        id={`${id}-title`}
        className={`font-display gold-text mx-auto max-w-2xl text-balance text-xl font-bold leading-snug tracking-[0.08em] sm:text-3xl ${variant === "gold" ? "md:text-4xl" : ""}`}
      >
        {title}
      </h2>
      <div className="gold-line mx-auto my-5 w-40" aria-hidden="true" />

      {arrived ? (
        <div className="fade-in py-6" role="status">
          <p className="font-display gold-text text-2xl font-bold tracking-[0.06em] sm:text-4xl">{zeroTitle}</p>
          {zeroText && <p className="mt-3 text-xl text-ivory">{zeroText}</p>}
        </div>
      ) : (
        <div
          role="timer"
          aria-label={
            parts
              ? `${parts.DAYS} days, ${parts.HOURS} hours, ${parts.MINUTES} minutes and ${parts.SECONDS} seconds remaining`
              : "Loading countdown"
          }
          className="mx-auto grid max-w-2xl grid-cols-4 gap-2 sm:gap-5"
        >
          {(["DAYS", "HOURS", "MINUTES", "SECONDS"] as const).map((label) => (
            <div key={label} className="cd-card px-1 py-4 sm:py-6">
              <div
                className="font-display gold-text text-[clamp(1.6rem,8vw,3.4rem)] font-bold leading-none tabular-nums"
                aria-hidden="true"
              >
                {parts ? parts[label] : "--"}
              </div>
              <div className="font-ui mt-2 text-[0.6rem] font-semibold tracking-[0.14em] text-ivory/90 sm:text-xs sm:tracking-[0.22em]">
                {label}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6 space-y-1 text-lg text-ivory sm:text-xl">
        {details.map((d) => (
          <p key={d}>{d}</p>
        ))}
      </div>
    </section>
  );
}
