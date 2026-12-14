import { existsSync } from "node:fs";
import path from "node:path";

const CANDIDATES = ["telegram-qr.png", "telegram-qr.jpg", "telegram-qr.jpeg", "telegram-qr.webp"];

/**
 * Shows the organizer's ORIGINAL Telegram QR image, untouched (no crop, filter or redraw).
 * Place the file at public/telegram-qr.png (see README).
 */
export default function TelegramCard({ username }: { username: string }) {
  const file = CANDIDATES.find((f) => existsSync(path.join(process.cwd(), "public", f)));
  return (
    <section aria-labelledby="telegram-title" className="panel mx-auto w-full max-w-3xl px-5 py-10 text-center sm:px-10">
      <h2 id="telegram-title" className="font-display gold-text text-2xl font-bold tracking-[0.1em] sm:text-3xl">
        CONNECT WITH US ON TELEGRAM
      </h2>
      <div className="gold-line mx-auto my-5 w-40" aria-hidden="true" />
      <p className="text-xl text-ivory">Scan the QR code to visit our Telegram account.</p>

      <div className="mt-7 flex justify-center">
        {file ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/${file}`}
            alt={`Official Telegram contact QR code${username ? ` for @${username}` : ""}`}
            loading="lazy"
            decoding="async"
            className="glow-pulse h-auto w-full max-w-[340px] rounded-2xl border border-gold"
          />
        ) : (
          <div className="font-ui w-full max-w-[340px] rounded-2xl border border-dashed border-gold/70 bg-midnight/60 p-8 text-sm text-ivory/80">
            The Telegram QR code will appear here.
          </div>
        )}
      </div>

      {username && (
        <a
          className="btn-gold mt-7"
          href={`https://t.me/${encodeURIComponent(username)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          OPEN @{username} ON TELEGRAM
        </a>
      )}
    </section>
  );
}
