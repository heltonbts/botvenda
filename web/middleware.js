import { NextResponse } from "next/server";
import { COOKIE_NAME, verifyToken } from "./lib/auth.js";

// Protege tudo, menos a tela/endpoint de login e assets do Next.
export async function middleware(req) {
  const { pathname } = req.nextUrl;
  const ok = await verifyToken(req.cookies.get(COOKIE_NAME)?.value);

  const isLogin = pathname === "/login" || pathname === "/api/login";

  if (!ok && !isLogin) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ erro: "nao autorizado" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (ok && pathname === "/login") {
    return NextResponse.redirect(new URL("/", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
