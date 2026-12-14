/**
 * Event configuration. Everything here can be changed with environment variables
 * (see .env.example) – no code edits needed. Read on the server at request time.
 */
const DEFAULT_EVENT = "2026-12-28T17:00:00-05:00";
const DEFAULT_CENTENNIAL = "2027-05-08T00:00:00+08:00";

function validIso(v: string | undefined, fallback: string): string {
  const val = v?.trim();
  if (val && !Number.isNaN(Date.parse(val))) return val;
  return fallback;
}

function fmt(ms: number, timeZone: string) {
  const safeZone = (() => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone });
      return timeZone;
    } catch {
      return "UTC";
    }
  })();
  const date = new Intl.DateTimeFormat("en-US", { timeZone: safeZone, month: "long", day: "numeric", year: "numeric" }).format(ms);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: safeZone, hour: "numeric", minute: "2-digit" }).format(ms);
  return { date, time };
}

export function getEventConfig() {
  const eventIso = validIso(process.env.EVENT_TIMESTAMP, DEFAULT_EVENT);
  const eventMs = Date.parse(eventIso);
  // "Etc/GMT+5" is a fixed UTC-05:00 zone (no daylight saving), i.e. EST.
  const eventZone = process.env.EVENT_DISPLAY_TIMEZONE?.trim() || "Etc/GMT+5";
  const eventZoneLabel = process.env.EVENT_TIMEZONE_LABEL?.trim() || "EST (UTC-05:00)";
  const manilaZone = "Asia/Manila";

  const ev = fmt(eventMs, eventZone);
  const manila = fmt(eventMs, manilaZone);

  const centIso = validIso(process.env.CENTENNIAL_TIMESTAMP, DEFAULT_CENTENNIAL);
  const centMs = Date.parse(centIso);
  const centZone = process.env.CENTENNIAL_TIMEZONE?.trim() || "Asia/Manila";
  const cent = fmt(centMs, centZone);

  return {
    serverNow: Date.now(),
    event: {
      targetMs: eventMs,
      dateText: ev.date,
      timeText: `${ev.time} ${eventZoneLabel}`,
      manilaText: `${manila.date} – ${manila.time} (${manilaZone})`,
    },
    centennial: {
      targetMs: centMs,
      text: `${cent.date} – ${cent.time} (${centZone})`,
    },
    telegramContactUsername: (process.env.TELEGRAM_CONTACT_USERNAME || "").replace(/^@/, "").trim(),
  };
}
