"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

const STATUS = {
  novo: { txt: "Novo", color: "#60a5fa" },
  disparado: { txt: "Disparado", color: "#a78bfa" },
  nao_marcou: { txt: "Respondeu", color: "#f87171" },
  marcou: { txt: "Marcou", color: "#22c55e" },
  atendimento_humano: { txt: "Atend. humano", color: "#eab308" },
};

export default function DisparoPage() {
  const [mensagem, setMensagem] = useState("");
  const [leads, setLeads] = useState([]);
  const [sel, setSel] = useState(() => new Set());
  const [filtro, setFiltro] = useState("novo");
  const [busca, setBusca] = useState("");
  const [extras, setExtras] = useState("");
  const [incluirJaDisparados, setIncluirJaDisparados] = useState(false);
  const [erro, setErro] = useState("");
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const poll = useRef(null);

  async function carregarLeads() {
    const r = await fetch("/api/leads");
    const j = await r.json();
    if (r.ok) setLeads(j.leads || []);
  }

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return leads.filter((l) => {
      if (filtro !== "todos" && l.status !== filtro) return false;
      if (!q) return true;
      return (
        (l.pizzaria || "").toLowerCase().includes(q) ||
        (l.bairro || "").toLowerCase().includes(q) ||
        (l.nome || "").toLowerCase().includes(q) ||
        (l.telefone || "").includes(q)
      );
    });
  }, [leads, filtro, busca]);

  function toggle(tel) {
    setSel((s) => {
      const n = new Set(s);
      n.has(tel) ? n.delete(tel) : n.add(tel);
      return n;
    });
  }

  function marcarVisiveis(marcar) {
    setSel((s) => {
      const n = new Set(s);
      for (const l of visiveis) {
        if (!l.telefone) continue;
        marcar ? n.add(l.telefone) : n.delete(l.telefone);
      }
      return n;
    });
  }

  function telefonesFinais() {
    const ex = extras
      .split(/[\n,;]/)
      .map((t) => t.replace(/\D/g, ""))
      .filter(Boolean);
    return [...new Set([...sel, ...ex])];
  }

  async function disparar() {
    const telefones = telefonesFinais();
    if (telefones.length === 0) return setErro("Nenhum destinatário selecionado.");
    if (!mensagem.trim()) return setErro("Escreva a mensagem.");
    if (
      !confirm(
        `Disparar para ${telefones.length} contato(s)? Envio em massa aumenta o risco de ban do número.`
      )
    )
      return;
    setBusy(true);
    setErro("");
    const r = await fetch("/api/disparo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mensagem,
        segmentos: [],
        telefones,
        incluirJaDisparados,
      }),
    });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) return setErro(j.erro || "falha");
    startPoll();
  }

  function startPoll() {
    if (poll.current) clearInterval(poll.current);
    const tick = async () => {
      const r = await fetch("/api/disparo/status");
      const j = await r.json();
      setJob(j);
      if (j.status !== "running" && poll.current) {
        clearInterval(poll.current);
        poll.current = null;
      }
    };
    tick();
    poll.current = setInterval(tick, 2000);
  }

  async function cancelar() {
    await fetch("/api/disparo/cancelar", { method: "POST" });
  }

  useEffect(() => {
    carregarLeads();
    startPoll();
    return () => poll.current && clearInterval(poll.current);
  }, []);

  const rodando = job?.status === "running";
  const totalSel = telefonesFinais().length;

  return (
    <div style={{ maxWidth: 820, margin: "0 auto", padding: "40px 20px" }}>
      <div style={head}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Disparo de mensagens</h1>
        <Link href="/" style={{ color: "#94a3b8", fontSize: 13 }}>
          ← Painel
        </Link>
      </div>

      <div style={{ ...card, borderLeft: "3px solid #eab308" }}>
        <strong style={{ fontSize: 13 }}>⚠️ Risco de ban</strong>
        <p style={{ color: "#cbd5e1", fontSize: 13, margin: "6px 0 0" }}>
          Envio em massa por WhatsApp não-oficial pode banir o número. Cadência
          conservadora (8–20s, teto diário). Use <code>{"{nome}"}</code> pra
          personalizar. Teste com 1–2 contatos antes. Quem já <em>marcou</em>{" "}
          está com o bot pausado: a resposta dele vai pra atendimento humano.
        </p>
      </div>

      <div style={card}>
        <label style={lbl}>Mensagem (use {"{nome}"} para o primeiro nome)</label>
        <textarea
          value={mensagem}
          onChange={(e) => setMensagem(e.target.value)}
          rows={4}
          placeholder="Oi {nome}! Tudo bem? ..."
          style={ta}
        />
      </div>

      <div style={card}>
        <div style={{ ...head, marginBottom: 12 }}>
          <strong style={{ fontSize: 15 }}>
            Destinatários — selecione na lista{" "}
            <span style={{ color: "#22c55e" }}>({totalSel})</span>
          </strong>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => marcarVisiveis(true)} style={btnGhost}>
              Marcar visíveis
            </button>
            <button onClick={() => marcarVisiveis(false)} style={btnGhost}>
              Desmarcar
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
          <select
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            style={inp}
          >
            <option value="novo">Novos (a disparar)</option>
            <option value="disparado">Disparados (sem resposta)</option>
            <option value="nao_marcou">Responderam</option>
            <option value="marcou">Marcaram reunião</option>
            <option value="atendimento_humano">Atend. humano</option>
            <option value="todos">Todos</option>
          </select>
          <input
            placeholder="Buscar pizzaria, bairro, nome ou telefone"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            style={{ ...inp, flex: 1, minWidth: 180 }}
          />
        </div>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            color: "#cbd5e1",
            fontSize: 13,
            margin: "0 0 12px",
          }}
        >
          <input
            type="checkbox"
            checked={incluirJaDisparados}
            onChange={(e) => setIncluirJaDisparados(e.target.checked)}
          />
          Incluir contatos que já receberam disparo (re-envio)
        </label>

        <div style={{ maxHeight: 320, overflowY: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <tbody>
              {visiveis.map((l, i) => {
                const s = STATUS[l.status] || STATUS.novo;
                const semTel = !l.telefone;
                return (
                  <tr
                    key={i}
                    style={{
                      borderTop: "1px solid #334155",
                      opacity: semTel ? 0.45 : 1,
                    }}
                  >
                    <td style={{ ...td, width: 34 }}>
                      <input
                        type="checkbox"
                        disabled={semTel}
                        checked={l.telefone ? sel.has(l.telefone) : false}
                        onChange={() => toggle(l.telefone)}
                      />
                    </td>
                    <td style={td}>
                      <div>{l.pizzaria || l.nome || "—"}</div>
                      {l.bairro && (
                        <div style={{ color: "#64748b", fontSize: 11 }}>
                          {l.bairro}
                        </div>
                      )}
                    </td>
                    <td style={td}>
                      {l.telefone || (
                        <span style={{ color: "#64748b" }}>sem telefone</span>
                      )}
                    </td>
                    <td style={td}>
                      <span style={{ color: s.color, fontSize: 12 }}>
                        {s.txt}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {visiveis.length === 0 && (
                <tr>
                  <td style={{ ...td, color: "#94a3b8" }} colSpan={4}>
                    Nenhum lead.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <label style={lbl}>Telefones extras (opcional, um por linha)</label>
        <textarea
          value={extras}
          onChange={(e) => setExtras(e.target.value)}
          rows={2}
          placeholder="558899999999"
          style={ta}
        />

        {erro && (
          <p style={{ color: "#f87171", fontSize: 13, marginTop: 8 }}>
            {erro}
          </p>
        )}

        <button
          onClick={disparar}
          style={{ ...btnPrimary, marginTop: 12 }}
          disabled={busy || rodando || totalSel === 0}
        >
          {busy
            ? "Iniciando..."
            : rodando
              ? "Disparo em andamento..."
              : `Disparar para ${totalSel}`}
        </button>
      </div>

      {job && job.status !== "idle" && (
        <div style={card}>
          <div style={head}>
            <strong style={{ fontSize: 15 }}>
              Disparo: {statusLabel(job.status)}
            </strong>
            {rodando && (
              <button onClick={cancelar} style={btnDanger}>
                Cancelar
              </button>
            )}
          </div>
          <p style={{ color: "#cbd5e1", fontSize: 14, margin: "10px 0 0" }}>
            Enviados <b style={{ color: "#22c55e" }}>{job.enviados ?? 0}</b> ·
            Sem WhatsApp{" "}
            <b style={{ color: "#94a3b8" }}>{job.sem_whatsapp ?? 0}</b> · Falhas{" "}
            <b style={{ color: "#f87171" }}>{job.falhas ?? 0}</b> · Total{" "}
            <b>{job.total ?? 0}</b>
            {typeof job.capRestante === "number" && (
              <> · Cota restante hoje {job.capRestante}</>
            )}
          </p>
          {job.solicitados > job.total && (
            <p style={{ color: "#eab308", fontSize: 12, marginTop: 6 }}>
              {job.solicitados} solicitados, mas só {job.total} couberam na cota
              diária.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function statusLabel(s) {
  return (
    { running: "em andamento", done: "concluído", cancelado: "cancelado" }[s] ||
    s
  );
}

const head = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
};
const card = {
  background: "#1e293b",
  borderRadius: 12,
  padding: 18,
  marginBottom: 16,
};
const lbl = {
  display: "block",
  fontSize: 13,
  color: "#94a3b8",
  margin: "14px 0 6px",
};
const ta = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: 8,
  border: "1px solid #334155",
  background: "#0f172a",
  color: "#e2e8f0",
  fontSize: 14,
  fontFamily: "inherit",
};
const inp = {
  padding: "8px 12px",
  borderRadius: 8,
  border: "1px solid #334155",
  background: "#0f172a",
  color: "#e2e8f0",
  fontSize: 14,
};
const td = { padding: "8px 10px", textAlign: "left" };
const btnPrimary = {
  background: "#22c55e",
  color: "#04220f",
  border: "none",
  borderRadius: 8,
  padding: "11px 18px",
  fontWeight: 600,
  cursor: "pointer",
  fontSize: 14,
};
const btnGhost = {
  background: "transparent",
  color: "#e2e8f0",
  border: "1px solid #334155",
  borderRadius: 8,
  padding: "6px 10px",
  cursor: "pointer",
  fontSize: 12,
};
const btnDanger = {
  background: "#ef4444",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  padding: "6px 12px",
  cursor: "pointer",
  fontSize: 13,
};
