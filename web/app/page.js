"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";

const LABEL = {
  open: { txt: "Conectado", color: "#22c55e" },
  "waiting-qr": { txt: "Aguardando leitura do QR", color: "#eab308" },
  starting: { txt: "Iniciando...", color: "#eab308" },
  close: { txt: "Desconectado", color: "#f87171" },
  offline: { txt: "Bot offline", color: "#f87171" },
};

export default function Dashboard() {
  const router = useRouter();
  const [status, setStatus] = useState("starting");
  const [since, setSince] = useState(null);
  const [qrImg, setQrImg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === "status") {
        setStatus(msg.status);
        setSince(msg.since || null);
        if (msg.status === "open") setQrImg(null);
      } else if (msg.type === "qr") {
        if (msg.qr) {
          QRCode.toDataURL(msg.qr, { width: 280, margin: 1 }).then(setQrImg);
        } else {
          setQrImg(null);
        }
      }
    };
    es.onerror = () => setStatus((s) => (s === "open" ? s : "offline"));
    return () => es.close();
  }, []);

  async function trocarDispositivo() {
    if (
      !confirm(
        "Isso desconecta o WhatsApp atual e gera um novo QR para parear outro aparelho. Continuar?"
      )
    )
      return;
    setBusy(true);
    await fetch("/api/trocar-dispositivo", { method: "POST" }).catch(() => {});
    setBusy(false);
  }

  async function sair() {
    await fetch("/api/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const l = LABEL[status] || LABEL.close;

  return (
    <div style={{ maxWidth: 520, margin: "0 auto", padding: "48px 20px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 32,
        }}
      >
        <h1 style={{ fontSize: 22, margin: 0 }}>Bot Prospecção — Painel</h1>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <Link href="/prospeccao" style={{ color: "#94a3b8", fontSize: 13 }}>
            Abastecer
          </Link>
          <Link href="/leads" style={{ color: "#94a3b8", fontSize: 13 }}>
            CRM
          </Link>
          <Link href="/disparo" style={{ color: "#94a3b8", fontSize: 13 }}>
            Disparo
          </Link>
          <button onClick={sair} style={ghostBtn}>
            Sair
          </button>
        </div>
      </div>

      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: l.color,
              boxShadow: `0 0 10px ${l.color}`,
            }}
          />
          <strong style={{ fontSize: 18 }}>{l.txt}</strong>
        </div>
        {status === "open" && since && (
          <p style={{ color: "#94a3b8", fontSize: 13, margin: "8px 0 0" }}>
            Online desde {new Date(since).toLocaleString("pt-BR")}
          </p>
        )}
      </div>

      {qrImg && status !== "open" && (
        <div style={{ ...card, textAlign: "center" }}>
          <p style={{ marginTop: 0, color: "#94a3b8", fontSize: 14 }}>
            No celular: WhatsApp → Aparelhos conectados → Conectar um aparelho
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrImg}
            alt="QR code"
            style={{ borderRadius: 8, background: "#fff", padding: 8 }}
          />
        </div>
      )}

      <div style={card}>
        <strong style={{ fontSize: 15 }}>Trocar dispositivo</strong>
        <p style={{ color: "#94a3b8", fontSize: 13, margin: "6px 0 14px" }}>
          Desconecta o WhatsApp atual e gera um novo QR para parear outro
          aparelho.
        </p>
        <button onClick={trocarDispositivo} disabled={busy} style={dangerBtn}>
          {busy ? "Processando..." : "Trocar dispositivo"}
        </button>
      </div>
    </div>
  );
}

const card = {
  background: "#1e293b",
  borderRadius: 12,
  padding: 20,
  marginBottom: 16,
};

const ghostBtn = {
  background: "transparent",
  color: "#94a3b8",
  border: "1px solid #334155",
  borderRadius: 8,
  padding: "6px 12px",
  cursor: "pointer",
  fontSize: 13,
};

const dangerBtn = {
  background: "#ef4444",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  padding: "10px 16px",
  fontWeight: 600,
  cursor: "pointer",
  fontSize: 14,
};
