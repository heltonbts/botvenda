import { NextResponse } from "next/server";
import { createToken, COOKIE_NAME, COOKIE_MAX_AGE } from "../../../lib/auth.js";

export async function POST(req) {
  const { user, pass } = await req.json().catch(() => ({}));
  const U = process.env.ADMIN_USER;
  const P = process.env.ADMIN_PASSWORD;

  if (!U || !P) {
    return NextResponse.json(
      { erro: "ADMIN_USER/ADMIN_PASSWORD nao configurados" },
      { status: 500 }
    );
  }
  if (user !== U || pass !== P) {
    return NextResponse.json({ erro: "credenciais invalidas" }, { status: 401 });
  }

  const token = await createToken(user);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
  return res;
}
