import WebSocket from "ws";
import { BOT_URL, BOT_TOKEN } from "../../../lib/bot.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// SSE: o servidor Next abre o WS pro bot (com o token interno) e repassa
// status/qr pro navegador. O browser nunca ve o token nem fala com o bot.
export async function GET() {
  const wsUrl =
    BOT_URL.replace(/^http/, "ws") +
    (BOT_TOKEN ? `/?token=${encodeURIComponent(BOT_TOKEN)}` : "/");

  let ws;
  let cleanup;
  const stream = new ReadableStream({
    start(controller) {
      const send = (obj) =>
        controller.enqueue(`data: ${JSON.stringify(obj)}\n\n`);

      const connect = () => {
        ws = new WebSocket(wsUrl);
        ws.on("message", (d) => {
          try {
            send(JSON.parse(d.toString()));
          } catch {
            /* ignora frame invalido */
          }
        });
        ws.on("close", () => {
          send({ type: "status", status: "offline" });
          setTimeout(connect, 3000);
        });
        ws.on("error", () => ws.close());
      };
      connect();

      const ping = setInterval(() => controller.enqueue(": ping\n\n"), 25000);
      cleanup = () => {
        clearInterval(ping);
        try {
          ws?.close();
        } catch {
          /* noop */
        }
      };
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
