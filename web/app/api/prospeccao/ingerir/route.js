import { NextResponse } from "next/server";
import { BOT_URL, botHeaders } from "../../../../lib/bot.js";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const r = await fetch(`${BOT_URL}/prospeccao/ingerir`, {
      method: "POST",
      headers: botHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
      cache: "no-store",
    });
    return NextResponse.json(await r.json(), { status: r.status });
  } catch (e) {
    return NextResponse.json(
      { erro: "bot inacessivel: " + String(e.message || e) },
      { status: 502 }
    );
  }
}
