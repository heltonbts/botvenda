"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [erro, setErro] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErro("");
    setLoading(true);
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, pass }),
    });
    setLoading(false);
    if (res.ok) {
      router.replace("/");
      router.refresh();
    } else {
      setErro("Usuario ou senha invalidos.");
    }
  }

  return (
    <div
      style={{
        display: "flex",
        minHeight: "100vh",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <form
        onSubmit={submit}
        style={{
          background: "#1e293b",
          padding: 32,
          borderRadius: 12,
          width: 320,
          boxShadow: "0 10px 30px rgba(0,0,0,.4)",
        }}
      >
        <h1 style={{ margin: "0 0 4px", fontSize: 20 }}>UniDoc</h1>
        <p style={{ margin: "0 0 24px", color: "#94a3b8", fontSize: 13 }}>
          Painel do bot — acesso restrito
        </p>
        <input
          placeholder="Usuario"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          autoFocus
          style={inputStyle}
        />
        <input
          placeholder="Senha"
          type="password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          style={inputStyle}
        />
        {erro && (
          <p style={{ color: "#f87171", fontSize: 13, margin: "0 0 12px" }}>
            {erro}
          </p>
        )}
        <button type="submit" disabled={loading} style={btnStyle}>
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </div>
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  marginBottom: 12,
  borderRadius: 8,
  border: "1px solid #334155",
  background: "#0f172a",
  color: "#e2e8f0",
  fontSize: 14,
};

const btnStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 8,
  border: "none",
  background: "#22c55e",
  color: "#04220f",
  fontWeight: 600,
  fontSize: 14,
  cursor: "pointer",
};
