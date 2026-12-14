/** Decorative gold ribbons & dividers inspired by the event video. Pure SVG, no JS. */

export function CornerRibbon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 420 420"
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none absolute select-none ${className}`}
    >
      <defs>
        <linearGradient id="rb-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff3c9" />
          <stop offset="0.45" stopColor="#d8b56a" />
          <stop offset="1" stopColor="#9a7430" />
        </linearGradient>
        <linearGradient id="rb-blue" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f5ebe" />
          <stop offset="0.6" stopColor="#103b78" />
          <stop offset="1" stopColor="#08275a" />
        </linearGradient>
        <linearGradient id="rb-blue2" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2c78e0" />
          <stop offset="1" stopColor="#0b3170" />
        </linearGradient>
        <radialGradient id="rb-glow" cx="0.2" cy="0.2" r="0.8">
          <stop offset="0" stopColor="#f2d58d" stopOpacity="0.55" />
          <stop offset="1" stopColor="#f2d58d" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d="M0 0 H330 C250 30 170 70 120 150 C85 205 45 250 0 272 Z" fill="url(#rb-blue)" stroke="url(#rb-gold)" strokeWidth="3" />
      <path d="M0 0 H235 C170 28 112 66 78 122 C52 164 28 196 0 208 Z" fill="url(#rb-blue2)" stroke="url(#rb-gold)" strokeWidth="2.5" />
      <path d="M0 0 H150 C100 24 58 58 34 100 C20 124 10 140 0 148 Z" fill="url(#rb-glow)" />
      <path d="M0 300 C70 285 120 225 150 165 C185 95 260 58 370 40" fill="none" stroke="url(#rb-gold)" strokeWidth="1.2" opacity="0.8" />
      <path d="M0 320 C80 300 135 238 168 175 C205 105 280 70 395 56" fill="none" stroke="url(#rb-gold)" strokeWidth="1" opacity="0.6" />
      <path d="M0 340 C90 316 148 250 184 186 C225 115 300 84 410 72" fill="none" stroke="url(#rb-gold)" strokeWidth="0.9" opacity="0.45" />
      <path d="M0 360 C100 330 160 262 198 196 C242 124 318 98 420 90" fill="none" stroke="url(#rb-gold)" strokeWidth="0.8" opacity="0.3" />
    </svg>
  );
}

/** Thin gold rule with the small bar ornament seen at the top/bottom of the video. */
export function OrnamentDivider({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-3 ${className}`} aria-hidden="true">
      <span className="gold-line h-px w-full max-w-[220px] flex-1" />
      <svg width="46" height="20" viewBox="0 0 46 20" fill="none">
        <rect x="1" y="1" width="44" height="18" rx="2" stroke="#D8B56A" strokeWidth="1.5" />
        <path d="M12 5v10M23 4v12M34 5v10" stroke="#F2D58D" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span className="gold-line h-px w-full max-w-[220px] flex-1" />
    </div>
  );
}

export function StarGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M12 0c.6 6.2 2.6 9.4 12 12-9.4 2.6-11.4 5.8-12 12-.6-6.2-2.6-9.4-12-12C9.4 9.4 11.4 6.2 12 0z" />
    </svg>
  );
}
