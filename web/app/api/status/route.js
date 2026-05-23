import { NextResponse } from "next/server";
import { BOT_URL, botHeaders } from "../../../lib/bot.js";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const r = await fetch(`${BOT_URL}/status`, {
      headers: botHeaders(),
      cache: "no-store",
    });
    return NextResponse.json(await r.json(), { status: r.status });
  } catch {
    return NextResponse.json({ status: "offline", qr: null }, { status: 200 });
  }
}
