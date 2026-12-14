"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/* Types & helpers                                                     */
/* ------------------------------------------------------------------ */
type Status =
  | "ready"
  | "uploading"
  | "upload_failed"
  | "processing"
  | "queued"
  | "sending"
  | "sent"
  | "failed"
  | "duplicate"
  | "rejected";

type Item = {
  key: string;
  file: File;
  kind: "photo" | "video";
  status: Status;
  progress: number; // 0..100 (upload)
  id?: string;
  error?: string;
};

type Props = {
  maxFileBytes: number;
  maxFiles: number;
  telegramMaxMB: number;
  turnstileSiteKey: string;
};

const PHOTO_EXT = ["jpg", "jpeg", "png", "heic", "heif", "webp", "gif"];
const VIDEO_EXT = ["mp4", "mov", "m4v", "3gp", "3g2", "webm", "mkv", "avi"];

function extOf(name: string) {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const STATUS_LABEL: Record<Status, string> = {
  ready: "Ready to send",
  uploading: "Uploading",
  upload_failed: "Failed – Retry Available",
  processing: "Processing",
  queued: "Queued for Telegram",
  sending: "Sending to Telegram",
  sent: "Successfully Sent",
  failed: "Failed – Retry Available",
  duplicate: "Already received",
  rejected: "Can't be uploaded",
};

const STATUS_STYLE: Record<Status, string> = {
  ready: "border-gold/60 text-ivory",
  uploading: "border-sky-300/80 text-sky-200",
  upload_failed: "border-red-300/80 text-red-200",
  processing: "border-sky-300/80 text-sky-200",
  queued: "border-gold-bright/80 text-gold-bright",
  sending: "border-gold-bright/80 text-gold-bright",
  sent: "border-emerald-300/80 text-emerald-200",
  failed: "border-red-300/80 text-red-200",
  duplicate: "border-emerald-300/60 text-emerald-200",
  rejected: "border-red-300/80 text-red-200",
};

type ApiErr = { status: number; body: Record<string, unknown> };

function putChunk(fileId: string, offset: number, blob: Blob, onProgress: (loaded: number) => void) {
  return new Promise<{ received: number }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `/api/uploads/${fileId}?offset=${offset}`);
    xhr.timeout = 5 * 60_000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as { received: number });
      else reject({ status: xhr.status, body } satisfies ApiErr);
    };
    xhr.onerror = () => reject({ status: 0, body: {} } satisfies ApiErr);
    xhr.ontimeout = () => reject({ status: 0, body: {} } satisfies ApiErr);
    xhr.send(blob);
  });
}

async function postJson(url: string, payload?: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, body };
}

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
  }
}

/* ------------------------------------------------------------------ */
/* File card                                                           */
/* ------------------------------------------------------------------ */
const FileCard = memo(function FileCard({
  item,
  rich,
  locked,
  onRemove,
  onRetry,
}: {
  item: Item;
  rich: boolean;
  locked: boolean;
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (item.status === "rejected") return;
    const u = URL.createObjectURL(item.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [item.file, item.status === "rejected"]); // eslint-disable-line react-hooks/exhaustive-deps

  const canRemove = !locked && (item.status === "ready" || item.status === "rejected");
  const canRetry = item.status === "upload_failed" || item.status === "failed";
  const showBar = item.status === "uploading";
  const label =
    item.status === "uploading" ? `Uploading ${Math.round(item.progress)}%` : STATUS_LABEL[item.status];

  return (
    <li className="flex gap-3 rounded-xl border border-gold/30 bg-midnight/70 p-2.5 sm:gap-4 sm:p-3">
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-gold/40 bg-royal/60 sm:h-24 sm:w-24">
        {item.kind === "photo" && url && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            className="h-full w-full object-cover"
          />
        ) : item.kind === "video" && url && rich ? (
          <video
            src={`${url}#t=0.1`}
            preload="metadata"
            muted
            playsInline
            tabIndex={-1}
            aria-hidden="true"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-gold-bright" aria-hidden="true">
            {item.kind === "photo" ? "🖼️" : "🎬"}
          </div>
        )}
        {item.kind === "video" && (
          <span
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center bg-midnight/30 text-2xl text-white drop-shadow"
          >
            ▶
          </span>
        )}
      </div>

      <div className="font-ui min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ivory" title={item.file.name}>
          {item.file.name}
        </p>
        <p className="text-xs text-ivory/75">
          {item.kind === "photo" ? "Photo" : "Video"} · {fmtBytes(item.file.size)}
        </p>
        <span
          className={`mt-1.5 inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[item.status]}`}
        >
          {label}
        </span>
        {showBar && (
          <div
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-royal"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(item.progress)}
            aria-label={`Uploading ${item.file.name}`}
          >
            <div className="h-full bg-gold-bright transition-[width]" style={{ width: `${item.progress}%` }} />
          </div>
        )}
        {item.error && (item.status === "failed" || item.status === "upload_failed" || item.status === "rejected") && (
          <p className="mt-1.5 text-xs text-red-200">{item.error}</p>
        )}
        {(canRemove || canRetry) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {canRetry && (
              <button type="button" className="btn-ghost" onClick={() => onRetry(item.key)}>
                ↻ Retry
              </button>
            )}
            {canRemove && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => onRemove(item.key)}
                aria-label={`Remove ${item.file.name}`}
              >
                ✕ Remove
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
});

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */
export default function Uploader({ maxFileBytes, maxFiles, telegramMaxMB, turnstileSiteKey }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [phase, setPhase] = useState<"select" | "sending">("select");
  const [name, setName] = useState("");
  const [caption, setCaption] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [drag, setDrag] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [shortId, setShortId] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState("");
  const [telegramReady, setTelegramReady] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const chunkRef = useRef(4 * 1024 * 1024);
  const captchaBox = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);

  const patch = useCallback((key: string, p: Partial<Item>) => {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...p } : i)));
  }, []);

  /* ---------- CAPTCHA (Cloudflare Turnstile, optional) ---------- */
  useEffect(() => {
    if (!turnstileSiteKey) return;
    let cancelled = false;
    const render = () => {
      if (cancelled || !captchaBox.current || !window.turnstile || widgetId.current) return;
      widgetId.current = window.turnstile.render(captchaBox.current, {
        sitekey: turnstileSiteKey,
        theme: "dark",
        callback: (t: string) => setCaptchaToken(t),
        "expired-callback": () => setCaptchaToken(""),
        "error-callback": () => setCaptchaToken(""),
      });
    };
    if (window.turnstile) render();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.defer = true;
      s.onload = render;
      document.head.appendChild(s);
    }
    return () => {
      cancelled = true;
    };
  }, [turnstileSiteKey]);

  const resetCaptcha = useCallback(() => {
    setCaptchaToken("");
    if (turnstileSiteKey && window.turnstile) window.turnstile.reset(widgetId.current);
  }, [turnstileSiteKey]);

  /* ---------- Adding / removing files ---------- */
  const addFiles = useCallback(
    (list: FileList | File[] | null) => {
      if (!list || phase !== "select") return;
      const incoming = Array.from(list);
      setError(null);
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.key));
        const next = [...prev];
        let skipped = 0;
        for (const file of incoming) {
          const key = `${file.name}|${file.size}|${file.lastModified}`;
          if (seen.has(key)) {
            skipped++;
            continue;
          }
          seen.add(key);
          const ext = extOf(file.name);
          const kind: "photo" | "video" = VIDEO_EXT.includes(ext) || file.type.startsWith("video/") ? "video" : "photo";
          let status: Status = "ready";
          let err: string | undefined;
          if (!PHOTO_EXT.includes(ext) && !VIDEO_EXT.includes(ext)) {
            status = "rejected";
            err = `".${ext || "?"}" files are not supported. Please choose a photo or video.`;
          } else if (file.size === 0) {
            status = "rejected";
            err = "This file looks empty.";
          } else if (file.size > maxFileBytes) {
            status = "rejected";
            err = `This file is larger than the ${fmtBytes(maxFileBytes)} limit.`;
          }
          next.push({ key, file, kind, status, progress: 0, error: err });
        }
        if (skipped) setTimeout(() => setNotice(`${skipped} file(s) were already in your list and were skipped.`), 0);
        else setTimeout(() => setNotice(null), 0);
        return next;
      });
    },
    [phase, maxFileBytes],
  );

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((i) => i.key !== key));
  }, []);

  /* ---------- Upload one file (chunked, resumable) ---------- */
  const uploadFile = useCallback(
    async (key: string, fileId: string, file: File) => {
      patch(key, { status: "uploading", error: undefined });
      try {
        let offset = 0;
        // Ask the server how much it already has (resume after failure/reload).
        for (let a = 0; a < 4; a++) {
          try {
            const r = await fetch(`/api/uploads/${fileId}`);
            if (r.ok) {
              const st = (await r.json()) as { status: string; received: number };
              if (st.status !== "uploading") {
                offset = file.size;
              } else offset = st.received;
              break;
            }
            if (r.status === 404) throw new Error("This upload expired. Please remove and add the file again.");
          } catch (e) {
            if (e instanceof Error && e.message.startsWith("This upload")) throw e;
          }
          await sleep(800 * 2 ** a);
        }

        const chunk = chunkRef.current;
        let lastPct = -1;
        while (offset < file.size) {
          const end = Math.min(offset + chunk, file.size);
          const blob = file.slice(offset, end);
          let attempt = 0;
          for (;;) {
            try {
              const r = await putChunk(fileId, offset, blob, (loaded) => {
                const pct = Math.floor(((offset + loaded) / file.size) * 100);
                if (pct !== lastPct) {
                  lastPct = pct;
                  patch(key, { progress: Math.min(99, pct) });
                }
              });
              offset = r.received;
              break;
            } catch (e) {
              const err = e as ApiErr;
              if (err.status === 409) {
                if (typeof err.body.received === "number") {
                  offset = err.body.received as number;
                } else {
                  offset = file.size; // server already moved on – verify via "complete"
                }
                break;
              }
              if (err.status === 404 || err.status === 403) throw new Error("The server rejected this upload.");
              attempt++;
              if (attempt >= 5) throw new Error("Connection problem. Tap Retry to continue where you left off.");
              await sleep(Math.min(1000 * 2 ** attempt, 15_000));
            }
          }
        }

        patch(key, { progress: 100, status: "processing" });
        let done = false;
        for (let a = 0; a < 4 && !done; a++) {
          try {
            const r = await postJson(`/api/uploads/${fileId}/complete`);
            if (r.ok) {
              const st = String(r.body.status);
              if (st === "rejected") patch(key, { status: "rejected", error: String(r.body.error ?? "Not a valid photo or video.") });
              else if (st === "duplicate") patch(key, { status: "duplicate" });
              else if (st === "failed") patch(key, { status: "failed", error: String(r.body.error ?? "") });
              else patch(key, { status: st as Status });
              done = true;
            } else if (r.status === 409) {
              // not all bytes there yet – resume
              throw new Error("Upload incomplete. Tap Retry to continue.");
            } else if (r.status !== 429 && r.status < 500) {
              throw new Error(String(r.body.error ?? "Could not finish this upload."));
            }
          } catch (e) {
            if (e instanceof Error && (e.message.startsWith("Upload incomplete") || e.message.startsWith("Could not"))) throw e;
          }
          if (!done) await sleep(1000 * 2 ** a);
        }
        if (!done) throw new Error("Connection problem. Tap Retry to continue.");
      } catch (e) {
        patch(key, { status: "upload_failed", error: e instanceof Error ? e.message : "Upload failed." });
      }
    },
    [patch],
  );

  /* ---------- Submit ---------- */
  const submit = useCallback(async () => {
    if (submittingRef.current) return; // guard against double taps / duplicate submissions
    const ready = items.filter((i) => i.status === "ready");
    if (ready.length === 0) return;
    if (turnstileSiteKey && !captchaToken) {
      setError("Please complete the human check below first.");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    setPhase("sending");
    try {
      const { ok, body } = await postJson("/api/submissions", {
        name,
        caption,
        website: honeypot,
        turnstileToken: captchaToken,
        files: ready.map((i) => ({ name: i.file.name, size: i.file.size, type: i.file.type })),
      });
      if (!ok) {
        setError(String(body.error ?? "We couldn't start the upload. Please try again."));
        setPhase("select");
        resetCaptcha();
        return;
      }
      const sid = String(body.submissionId);
      setSubmissionId(sid);
      setShortId(String(body.shortId ?? ""));
      chunkRef.current = Number(body.chunkSize) || chunkRef.current;
      resetCaptcha(); // tokens are single-use
      const jobs: { key: string; id: string; file: File }[] = [];
      const entries = body.files as { index: number; id?: string; error?: string }[];
      for (const e of entries) {
        const it = ready[e.index];
        if (!it) continue;
        if (e.id) {
          jobs.push({ key: it.key, id: e.id, file: it.file });
          patch(it.key, { id: e.id, status: "uploading", progress: 0 });
        } else patch(it.key, { status: "rejected", error: e.error ?? "Not accepted." });
      }
      // Upload up to 3 files in parallel.
      let next = 0;
      const worker = async () => {
        while (next < jobs.length) {
          const j = jobs[next++];
          await uploadFile(j.key, j.id, j.file);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    } catch {
      setError("We couldn't reach the server. Please check your connection and try again.");
      setPhase("select");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [items, name, caption, honeypot, captchaToken, turnstileSiteKey, patch, uploadFile, resetCaptcha]);

  /* ---------- Retry ---------- */
  const retryItem = useCallback(
    async (key: string) => {
      const it = items.find((i) => i.key === key);
      if (!it || !it.id) return;
      if (it.status === "upload_failed") {
        await uploadFile(it.key, it.id, it.file);
      } else if (it.status === "failed") {
        patch(key, { status: "queued", error: undefined });
        const r = await postJson(`/api/files/${it.id}/retry`);
        if (!r.ok) patch(key, { status: "failed", error: "Could not retry right now. Please try again." });
      }
    },
    [items, patch, uploadFile],
  );

  const retryAll = useCallback(async () => {
    const failed = items.filter((i) => i.status === "upload_failed" || i.status === "failed");
    let next = 0;
    const worker = async () => {
      while (next < failed.length) {
        const f = failed[next++];
        await retryItem(f.key);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }, [items, retryItem]);

  /* ---------- Poll live delivery status ---------- */
  const needsPolling = items.some((i) => i.status === "processing" || i.status === "queued" || i.status === "sending");
  useEffect(() => {
    if (!submissionId || !needsPolling) return;
    let stop = false;
    let delay = 2500;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await fetch(`/api/submissions/${submissionId}`, { cache: "no-store" });
        if (r.ok) {
          const data = (await r.json()) as {
            telegramConfigured: boolean;
            files: { id: string; status: string; error: string | null }[];
          };
          setTelegramReady(data.telegramConfigured);
          const byId = new Map(data.files.map((f) => [f.id, f]));
          setItems((prev) =>
            prev.map((i) => {
              if (!i.id) return i;
              if (!["processing", "queued", "sending"].includes(i.status)) return i;
              const s = byId.get(i.id);
              if (!s || s.status === "uploading" || s.status === i.status) return i;
              const st = s.status === "abandoned" ? "failed" : (s.status as Status);
              return { ...i, status: st, error: s.error ?? undefined };
            }),
          );
        }
      } catch {
        /* network blip: try again */
      }
      delay = Math.min(delay + 500, 8000);
      if (!stop) timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, 1500);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [submissionId, needsPolling]);

  /* ---------- Warn before leaving mid-upload ---------- */
  const uploading = items.some((i) => i.status === "uploading");
  useEffect(() => {
    if (!uploading) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploading]);

  /* ---------- Derived state ---------- */
  const summary = useMemo(() => {
    const total = items.length;
    const by = (s: Status) => items.filter((i) => i.status === s).length;
    const sent = by("sent");
    const dup = by("duplicate");
    const rejected = by("rejected");
    const failed = by("failed") + by("upload_failed");
    const waiting = by("processing") + by("queued") + by("sending");
    const ready = by("ready");
    const uploadingN = by("uploading");
    const eligible = items.filter((i) => i.status !== "rejected");
    const totalBytes = eligible.reduce((a, i) => a + i.file.size, 0);
    const doneBytes = eligible.reduce((a, i) => {
      if (i.status === "ready") return a;
      if (i.status === "uploading" || i.status === "upload_failed") return a + (i.file.size * i.progress) / 100;
      return a + i.file.size;
    }, 0);
    const uploadPct = totalBytes ? Math.round((doneBytes / totalBytes) * 100) : 0;
    const selectedBytes = items.filter((i) => i.status === "ready").reduce((a, i) => a + i.file.size, 0);
    return { total, sent, dup, rejected, failed, waiting, ready, uploadingN, uploadPct, selectedBytes };
  }, [items]);

  const afterSubmit = phase === "sending";
  const allDelivered =
    afterSubmit && summary.total > 0 && summary.waiting + summary.failed + summary.uploadingN + summary.ready === 0 && summary.sent + summary.dup > 0;
  const accepted = afterSubmit && !allDelivered && summary.uploadingN === 0 && summary.failed === 0 && summary.ready === 0 && summary.waiting > 0;
  const busy = summary.uploadingN > 0 || submitting;

  const reset = () => {
    setItems([]);
    setPhase("select");
    setSubmissionId(null);
    setShortId(null);
    setError(null);
    setNotice(null);
    setCaption("");
    resetCaptcha();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDrag(false);
    addFiles(e.dataTransfer.files);
  };

  const canSend = phase === "select" && summary.ready > 0 && !(turnstileSiteKey && !captchaToken);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="panel px-4 py-8 sm:px-10 sm:py-12">
        <h2 id="upload-title" className="font-display gold-text text-center text-2xl font-bold tracking-[0.1em] sm:text-4xl">
          UPLOAD YOUR MEMORIES
        </h2>
        <div className="gold-line mx-auto my-5 w-40" aria-hidden="true" />

        {/* Drop zone */}
        {phase === "select" && (
          <div
            className="dropzone px-4 py-9 text-center sm:py-12"
            data-drag={drag}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
          >
            <svg
              className="mx-auto h-16 w-16 text-gold-bright sm:h-20 sm:w-20"
              viewBox="0 0 64 64"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20 44h-1a11 11 0 0 1-1.6-21.9A15 15 0 0 1 46.4 20 12 12 0 0 1 45 44h-1" />
              <path d="M32 54V28M23 36l9-9 9 9" />
            </svg>
            <p className="mt-4 text-xl text-ivory sm:text-2xl">Drag and drop your photos or videos here</p>
            <p className="font-ui mt-1 text-sm text-ivory/70">or</p>
            <button type="button" className="btn-gold mt-3 w-full max-w-sm text-base sm:text-lg" onClick={() => inputRef.current?.click()}>
              Choose Photos &amp; Videos
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              tabIndex={-1}
              accept="image/*,video/*,.heic,.heif,.mov,.mp4,.m4v,.mkv,.3gp,.avi,.webm"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
              aria-label="Choose photos and videos to upload"
            />
            <p className="font-ui mx-auto mt-5 max-w-xl text-xs leading-relaxed text-ivory/75 sm:text-sm">
              Photos: JPG, PNG, HEIC, WEBP · Videos: MP4, MOV and more. Up to {fmtBytes(maxFileBytes)} per file, and as many
              files as you like (up to {maxFiles} per batch). Videos or photos larger than {telegramMaxMB} MB are kept
              safely and sent to the organizers as a private, expiring download link.
            </p>
          </div>
        )}

        {notice && (
          <p className="font-ui mt-3 text-center text-sm text-gold-bright" role="status">
            {notice}
          </p>
        )}

        {/* Name & caption */}
        <div className="mt-7 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="uname" className="font-ui mb-1.5 block text-sm font-semibold text-gold-bright">
              Your Name (Optional)
            </label>
            <input
              id="uname"
              className="field"
              maxLength={80}
              autoComplete="name"
              value={name}
              disabled={phase !== "select"}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kapatid Juan"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ucap" className="font-ui mb-1.5 block text-sm font-semibold text-gold-bright">
              Add a short caption to your memories (Optional)
            </label>
            <textarea
              id="ucap"
              className="field min-h-24 resize-y"
              maxLength={500}
              value={caption}
              disabled={phase !== "select"}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Tell us about these moments…"
            />
          </div>
          {/* Honeypot – hidden from people, tempting for bots */}
          <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}>
            <label>
              Website
              <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
            </label>
          </div>
        </div>

        {/* Selected files */}
        {items.length > 0 && (
          <div className="mt-8">
            <div className="font-ui mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-gold-bright" aria-live="polite">
                {summary.total} {summary.total === 1 ? "file" : "files"} selected
                {summary.ready > 0 && <span className="font-normal text-ivory/80"> · {fmtBytes(summary.selectedBytes)} to send</span>}
              </h3>
              {phase === "select" && (
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost" onClick={() => inputRef.current?.click()}>
                    + Add more
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setItems([])}>
                    Clear all
                  </button>
                </div>
              )}
            </div>
            <ul className="grid gap-3 md:grid-cols-2" aria-label="Selected files">
              {items.map((it, idx) => (
                <FileCard key={it.key} item={it} rich={idx < 30} locked={afterSubmit} onRemove={removeItem} onRetry={retryItem} />
              ))}
            </ul>
          </div>
        )}

        {/* Overall progress */}
        {afterSubmit && summary.total > 0 && (
          <div className="font-ui mt-6" aria-live="polite">
            <div className="mb-1.5 flex justify-between text-sm text-ivory">
              <span>Upload progress</span>
              <span>{summary.uploadPct}%</span>
            </div>
            <div
              className="h-3 w-full overflow-hidden rounded-full border border-gold/40 bg-royal"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={summary.uploadPct}
              aria-label="Overall upload progress"
            >
              <div className="h-full bg-gradient-to-r from-gold to-gold-bright transition-[width]" style={{ width: `${summary.uploadPct}%` }} />
            </div>
            <p className="mt-2 text-sm text-ivory/85">
              Delivered to Telegram: {summary.sent + summary.dup} of {summary.total - summary.rejected}
              {shortId ? ` · Reference: ${shortId}` : ""}
            </p>
          </div>
        )}

        {/* Messages */}
        {error && (
          <p role="alert" className="font-ui mt-5 rounded-xl border border-red-300/70 bg-red-950/40 p-3 text-sm text-red-100">
            {error}
          </p>
        )}

        {accepted && (
          <div role="status" className="fade-in font-ui mt-6 rounded-xl border border-gold-bright/70 bg-royal/40 p-4 text-sm text-ivory">
            <p className="font-bold text-gold-bright">✔ Safely received — waiting in the Telegram delivery queue</p>
            <p className="mt-1">
              Your files are stored securely and will be delivered to the organizers automatically. You can close this page
              — delivery continues in the background.
              {!telegramReady && " (The organizers' Telegram connection is still being set up; your files are safe and will be sent as soon as it is ready.)"}
            </p>
          </div>
        )}

        {afterSubmit && summary.failed > 0 && summary.uploadingN === 0 && (
          <div role="alert" className="font-ui mt-6 rounded-xl border border-red-300/70 bg-red-950/40 p-4 text-sm text-red-100">
            <p className="font-bold">Some files need another try.</p>
            <p className="mt-1">Files already sent will not be uploaded again.</p>
            <button type="button" className="btn-ghost mt-3" onClick={retryAll}>
              ↻ Retry failed files
            </button>
          </div>
        )}

        {allDelivered && (
          <div role="status" className="fade-in glow-pulse mt-7 rounded-2xl border border-gold-bright/80 bg-midnight/70 px-5 py-8 text-center">
            <svg className="mx-auto h-20 w-20" viewBox="0 0 56 56" fill="none" aria-hidden="true">
              <circle className="check-circle" cx="28" cy="28" r="26" stroke="#F2D58D" strokeWidth="2.5" />
              <path className="check-mark" d="M16 29l8 8 16-18" stroke="#F2D58D" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="font-display gold-text mt-4 text-lg font-bold leading-relaxed tracking-wide sm:text-2xl">
              Thank you, kapatid! Your memories have been successfully received. Salamat sa pagbabahagi ng inyong masasayang
              sandali!
            </p>
          </div>
        )}

        {/* Send / reset */}
        <div className="mt-8 text-center">
          {phase === "select" ? (
            <>
              <button type="button" className="btn-gold w-full max-w-md text-base sm:text-lg" disabled={!canSend} onClick={submit}>
                {summary.ready > 0 ? `SEND ${summary.ready} ${summary.ready === 1 ? "FILE" : "FILES"} TO TELEGRAM` : "SELECT FILES TO SEND"}
              </button>
              {turnstileSiteKey && <div ref={captchaBox} className="mt-4 flex justify-center" />}
              <p className="font-ui mx-auto mt-4 max-w-xl text-xs leading-relaxed text-ivory/75">
                By sending, you agree that your submitted photos and videos, and your optional name and caption, will be
                forwarded to the event organizers through Telegram. Your uploads are private and are not shown publicly.
              </p>
            </>
          ) : (
            !busy && (
              <button type="button" className="btn-ghost text-base" onClick={reset}>
                ＋ Share more memories
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
