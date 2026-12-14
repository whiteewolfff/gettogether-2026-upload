// Tiny fake Telegram Bot API for local testing of the delivery queue.
// Usage: node scripts/mock-telegram.mjs   (listens on :8081)
// Then run the app with TELEGRAM_API_BASE_URL=http://127.0.0.1:8081 TELEGRAM_BOT_TOKEN=123456:TEST TELEGRAM_CHAT_ID=1
import http from "node:http";

let id = 100;
const failFirst = process.env.FAIL_FIRST ? Number(process.env.FAIL_FIRST) : 0;
let calls = 0;

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const method = req.url.split("/").pop();
    calls++;
    const ct = req.headers["content-type"] || "";
    console.log(`[mock] ${method} bytes=${body.length} ${ct.startsWith("multipart") ? "multipart" : ct}`);
    const text = body.toString("latin1");
    const caption = /name="caption"\r\n\r\n([\s\S]*?)\r\n--/.exec(text)?.[1];
    if (caption) console.log("[mock] caption:\n" + caption.split("\n").map((l) => "   " + l).join("\n"));
    res.setHeader("Content-Type", "application/json");
    if (calls <= failFirst) {
      res.statusCode = 429;
      return res.end(JSON.stringify({ ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 2 } }));
    }
    if (method === "sendMediaGroup") {
      const n = (text.match(/name="f\d+"/g) || []).length;
      return res.end(JSON.stringify({ ok: true, result: Array.from({ length: n }, () => ({ message_id: ++id })) }));
    }
    res.end(JSON.stringify({ ok: true, result: { message_id: ++id } }));
  })
  .listen(8081, () => console.log("mock telegram on :8081"));
