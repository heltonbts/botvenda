import { NextResponse } from "next/server";
import { BOT_URL, botHeaders } from "../../../lib/bot.js";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const r = await fetch(`${BOT_URL}/leads`, {
      headers: botHeaders(),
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
