"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

const STATUS = {
  novo: { txt: "Novo", color: "#60a5fa" },
  disparado: { txt: "Disparado", color: "#a78bfa" },
  nao_marcou: { txt: "Respondeu", color: "#f87171" },
  marcou: { txt: "Marcou reunião", color: "#22c55e" },
  atendimento_humano: { txt: "Atend. humano", color: "#eab308" },
};

function fmtDateTime(ms) {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function LeadsPage() {
  const [data, setData] = useState(null);
  const [erro, setErro] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [busca, setBusca] = useState("");
  const [verif, setVerif] = useState(null);
  const [verificando, setVerificando] = useState(false);

  async function carregar() {
    setErro("");
    try {
      const r = await fetch("/api/leads");
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro || "falha");
      setData(j);
    } catch (e) {
      setErro(String(e.message || e));
    }
  }

  async function verificarWhatsApp() {
    if (
      !confirm(
        "Reverifica WhatsApp de todos os leads pendentes e libera quem foi 'disparado' sem ter WhatsApp (mensagem nunca chegou). Pode levar alguns minutos. Continuar?"
      )
    )
      return;
    setVerificando(true);
    setVerif(null);
    setErro("");
    try {
      const r = await fetch("/api/prospeccao/verificar", { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro || "falha");
      setVerif(j);
      await carregar();
    } catch (e) {
      setErro(String(e.message || e));
    }
    setVerificando(false);
  }

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 15000);
    return () => clearInterval(t);
  }, []);

  const leads = useMemo(() => {
    if (!data?.leads) return [];
    const q = busca.trim().toLowerCase();
    return data.leads.filter((l) => {
      if (filtro !== "todos" && l.status !== filtro) return false;
      if (!q) return true;
      return (
        (l.pizzaria || "").toLowerCase().includes(q) ||
        (l.bairro || "").toLowerCase().includes(q) ||
        (l.nome || "").toLowerCase().includes(q) ||
        (l.telefone || "").includes(q)
      );
    });
  }, [data, filtro, busca]);

  const r = data?.resumo;

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "40px 20px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 24,
        }}
      >
        <h1 style={{ fontSize: 22, margin: 0 }}>CRM — Leads</h1>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <button
            onClick={verificarWhatsApp}
            disabled={verificando}
            style={{
              background: "transparent",
              color: "#a7f3d0",
              border: "1px solid #334155",
              borderRadius: 8,
              padding: "6px 12px",
              fontSize: 13,
              cursor: verificando ? "wait" : "pointer",
            }}
          >
            {verificando ? "Verificando..." : "Verificar WhatsApp"}
          </button>
          <Link href="/" style={{ color: "#94a3b8", fontSize: 13 }}>
            ← Painel
          </Link>
        </div>
      </div>

      {verif && (
        <div style={{ ...card, color: "#cbd5e1", fontSize: 13 }}>
          Verificação concluída: <b>{verif.verificados}</b> checados ·{" "}
          <b style={{ color: "#22c55e" }}>{verif.com_whatsapp}</b> com WhatsApp ·{" "}
          <b style={{ color: "#94a3b8" }}>{verif.sem_whatsapp}</b> sem WhatsApp ·{" "}
          <b style={{ color: "#60a5fa" }}>{verif.disparos_limpos}</b> liberados
          (mensagem nunca chegou)
        </div>
      )}

      {erro && (
        <div style={{ ...card, color: "#f87171" }}>Erro ao carregar: {erro}</div>
      )}

      {r && (
        <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
          <Resumo n={r.total} t="Total" c="#e2e8f0" />
          <Resumo n={r.novo} t="Novos" c="#60a5fa" />
          <Resumo n={r.disparado} t="Disparados" c="#a78bfa" />
          <Resumo n={r.nao_marcou} t="Responderam" c="#f87171" />
          <Resumo n={r.marcou} t="Marcaram" c="#22c55e" />
          <Resumo n={r.atendimento_humano} t="Atend. humano" c="#eab308" />
        </div>
      )}

      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
        <select
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          style={input}
        >
          <option value="todos">Todos os status</option>
          <option value="novo">Novos (a disparar)</option>
          <option value="disparado">Disparados (sem resposta)</option>
          <option value="nao_marcou">Responderam</option>
          <option value="marcou">Marcaram reunião</option>
          <option value="atendimento_humano">Atendimento humano</option>
        </select>
        <input
          placeholder="Buscar por pizzaria, bairro, nome ou telefone"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          style={{ ...input, flex: 1, minWidth: 200 }}
        />
      </div>

      <div style={{ ...card, padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "#94a3b8" }}>
              {["Pizzaria", "Bairro", "Telefone", "Status", "Disparado em", "Reunião", "Últ. contato"].map(
                (h) => (
                  <th key={h} style={th}>
                    {h}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {leads.map((l, i) => {
              const s = STATUS[l.status] || STATUS.novo;
              const a = l.agendamento;
              return (
                <tr key={i} style={{ borderTop: "1px solid #334155" }}>
                  <td style={td}>{l.pizzaria || l.nome || "—"}</td>
                  <td style={td}>{l.bairro || "—"}</td>
                  <td style={td}>{l.telefone || "—"}</td>
                  <td style={td}>
                    <span
                      style={{
                        color: s.color,
                        border: `1px solid ${s.color}`,
                        borderRadius: 999,
                        padding: "2px 8px",
                        fontSize: 12,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {s.txt}
                    </span>
                  </td>
                  <td style={td}>{fmtDateTime(l.disparadoEm)}</td>
                  <td style={td}>
                    {a ? `${a.data || "?"} ${a.hora || ""}` : "—"}
                  </td>
                  <td style={td}>{fmtDateTime(l.lastMessageAt)}</td>
                </tr>
              );
            })}
            {leads.length === 0 && (
              <tr>
                <td style={{ ...td, color: "#94a3b8" }} colSpan={7}>
                  Nenhum lead encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Resumo({ n, t, c }) {
  return (
    <div style={{ ...card, flex: 1, minWidth: 120, marginBottom: 0 }}>
      <div style={{ fontSize: 24, fontWeight: 700, color: c }}>{n ?? "—"}</div>
      <div style={{ fontSize: 12, color: "#94a3b8" }}>{t}</div>
    </div>
  );
}

const card = {
  background: "#1e293b",
  borderRadius: 12,
  padding: 16,
  marginBottom: 16,
};
const input = {
  padding: "8px 12px",
  borderRadius: 8,
  border: "1px solid #334155",
  background: "#0f172a",
  color: "#e2e8f0",
  fontSize: 14,
};
const th = { padding: "12px 14px", fontWeight: 600 };
const td = { padding: "10px 14px" };
