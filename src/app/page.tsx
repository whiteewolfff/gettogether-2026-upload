import { getEventConfig } from "@/config/event";
import { getSettings } from "@/lib/settings";
import Countdown from "@/components/Countdown";
import Uploader from "@/components/Uploader";
import TelegramCard from "@/components/TelegramCard";
import { CornerRibbon, OrnamentDivider, StarGlyph } from "@/components/Ornaments";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const cfg = getEventConfig();
  const s = getSettings();

  return (
    <>
      <div className="stars" aria-hidden="true" />
      <div className="stars-twinkle" aria-hidden="true" />

      <div className="relative z-10 overflow-hidden">
        {/* Ribbons */}
        <CornerRibbon className="left-0 top-0 w-[200px] sm:w-[340px] lg:w-[420px]" />
        <CornerRibbon className="right-0 top-0 w-[110px] -scale-x-100 opacity-70 sm:w-[210px]" />
        <CornerRibbon className="bottom-0 right-0 w-[200px] rotate-180 sm:w-[340px] lg:w-[420px]" />
        <CornerRibbon className="bottom-0 left-0 w-[110px] -scale-x-100 rotate-180 opacity-70 sm:w-[210px]" />

        <main className="relative mx-auto flex max-w-6xl flex-col gap-14 px-4 pb-32 pt-24 sm:gap-20 sm:px-8 sm:pt-28">
          {/* A. HERO */}
          <header className="text-center">
            <OrnamentDivider className="mx-auto mb-7 max-w-md" />
            <p className="font-display gold-text text-xs font-bold uppercase leading-relaxed tracking-[0.22em] sm:text-base">
              Christian Family Organizations
              <br />
              Ecclesiastical District of Tarlac City, Tarlac
            </p>

            <h1 className="mt-8" aria-label="GET TOGETHER 2026">
              <span className="sr-only-gt">GET TOGETHER 2026</span>
              <span aria-hidden="true" className="relative inline-block">
                <span className="font-script title-text block text-[clamp(4.2rem,19vw,10rem)] leading-[0.95] sm:leading-none">
                  Get Together
                </span>
                <span className="font-display gold-text absolute -top-1 right-0 text-[clamp(1.1rem,4.6vw,2.4rem)] font-bold tracking-wider sm:-right-4 sm:top-2">
                  2026
                </span>
              </span>
            </h1>

            <p className="font-display gold-text mx-auto mt-7 max-w-3xl text-balance text-lg font-bold leading-snug tracking-[0.1em] sm:text-3xl">
              99 YEARS OF LEGACY: THE PRELUDE TO A CENTURY
            </p>
            <p className="font-display mt-4 text-base font-semibold tracking-[0.35em] text-ivory sm:text-xl">
              LOKAL NG MALIWALO
            </p>

            <div className="mx-auto mt-6 flex max-w-xs items-center justify-center gap-3 text-gold-bright" aria-hidden="true">
              <span className="gold-line h-px flex-1" />
              <StarGlyph className="h-4 w-4" />
              <span className="gold-line h-px flex-1" />
            </div>
            <p className="mt-4 text-xl font-semibold text-ivory sm:text-2xl">
              {cfg.event.dateText} · Bayanihan Institute Covered Court
            </p>

            <p className="mx-auto mt-8 max-w-2xl text-balance text-xl leading-relaxed text-ivory sm:text-2xl">
              Welcome, kapatid! Let&apos;s preserve our wonderful memories together. Upload your favorite photos and videos
              from our Year-End Get Together.
            </p>
            <a href="#upload" className="btn-gold mt-8">
              UPLOAD NOW ↓
            </a>
          </header>

          {/* B + C. UPLOAD */}
          <section id="upload" aria-labelledby="upload-title" className="scroll-mt-6">
            <Uploader
              maxFileBytes={s.maxFileBytes}
              maxFiles={s.maxFilesPerSubmission}
              telegramMaxMB={Math.round(s.telegramMaxUploadBytes / 1024 / 1024)}
              turnstileSiteKey={process.env.TURNSTILE_SITE_KEY?.trim() || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || ""}
            />
            <p className="font-display gold-text mx-auto mt-9 max-w-3xl text-balance text-center text-xl font-bold leading-relaxed tracking-wide sm:text-3xl">
              Camera ready na kapatid! Share your Year-End Get Together moments with us up until 6:00 PM!
            </p>
          </section>

          <OrnamentDivider className="mx-auto max-w-xl" />

          {/* COUNTDOWNS */}
          <div className="flex flex-col gap-10 sm:gap-14">
            <Countdown
              id="event-countdown"
              title="COUNTDOWN TO OUR YEAR-END GET TOGETHER"
              targetMs={cfg.event.targetMs}
              serverNow={cfg.serverNow}
              details={[`${cfg.event.dateText} · ${cfg.event.timeText}`, cfg.event.manilaText]}
              zeroTitle="THE GET TOGETHER 2026 HAS BEGUN!"
              zeroText="Salamat sa pagdalo, kapatid! Enjoy the celebration."
            />
            <Countdown
              id="centennial-countdown"
              title="LOKAL NG MALIWALO – ROAD TO CENTENNIAL"
              targetMs={cfg.centennial.targetMs}
              serverNow={cfg.serverNow}
              details={[cfg.centennial.text]}
              zeroTitle="THE ROAD TO CENTENNIAL HAS ARRIVED!"
              variant="gold"
            />
          </div>

          {/* TELEGRAM */}
          <TelegramCard username={cfg.telegramContactUsername} />

          <footer className="text-center">
            <OrnamentDivider className="mx-auto mb-6 max-w-md" />
            <p className="font-display gold-text text-sm font-bold tracking-[0.2em] sm:text-base">
              GET TOGETHER 2026 · LOKAL NG MALIWALO
            </p>
            <p className="font-ui mt-2 text-xs text-ivory/70">99 Years of Legacy: The Prelude to a Century</p>
          </footer>
        </main>
      </div>
    </>
  );
}
