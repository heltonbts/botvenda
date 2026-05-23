"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";

const SINONIMOS = {
  pizzaria: ["nome", "pizzaria", "estabelecimento", "name"],
  bairro: ["bairro", "neighborhood"],
  cidade: ["cidade", "city"],
  telefone: ["telefone", "whatsapp", "phone", "celular", "fone"],
  nota: ["nota", "rating", "avaliacao", "estrelas"],
  avaliacoes: [
    "avaliacoes",
    "navaliacoes",
    "nrodeavaliacoes",
    "qtdeavaliacoes",
    "reviews",
    "totalreviews",
  ],
  responsavel: ["responsavel", "dono", "contato", "owner"],
};

function norm(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function mapearColunas(headers) {
  const map = {};
  for (const h of headers) {
    const n = norm(h);
    for (const [campo, alts] of Object.entries(SINONIMOS)) {
      if (alts.some((a) => norm(a) === n) && !map[campo]) {
        map[campo] = h;
      }
    }
  }
  return map;
}

const onlyDigits = (s) => String(s || "").replace(/\D/g, "");
const toNum = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export default function ProspeccaoPage() {
  const [rows, setRows] = useState([]);
  const [colMap, setColMap] = useState({});
  const [arquivo, setArquivo] = useState("");
  const [minNota, setMinNota] = useState(3.8);
  const [minAval, setMinAval] = useState(50);
  const [resumoCrm, setResumoCrm] = useState(null);
  const [ingestResult, setIngestResult] = useState(null);
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState(false);

  async function onFile(e) {
    setErro("");
    setResumoCrm(null);
    setIngestResult(null);
    const file = e.target.files?.[0];
    if (!file) return;
    setArquivo(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json(ws, { defval: null, raw: false });
      const headers = data.length > 0 ? Object.keys(data[0]) : [];
      const map = mapearColunas(headers);
      if (!map.telefone || !map.pizzaria) {
        setErro(
          `Não encontrei coluna de telefone/pizzaria. Cabeçalhos lidos: ${headers.join(
            ", "
          )}`
        );
        setRows([]);
        return;
      }
      setColMap(map);
      setRows(data);
    } catch (e) {
      setErro("Falha ao ler arquivo: " + String(e.message || e));
    }
  }

  // Aplica filtros + dedup por telefone normalizado.
  const contatosFiltrados = useMemo(() => {
    if (rows.length === 0 || !colMap.telefone) return [];
    const out = [];
    const seen = new Set();
    for (const r of rows) {
      const tel = onlyDigits(r[colMap.telefone]);
      if (!/^\d{10,15}$/.test(tel)) continue;
      const nota = colMap.nota ? toNum(r[colMap.nota]) : null;
      const aval = colMap.avaliacoes ? toNum(r[colMap.avaliacoes]) : null;
      if (minNota > 0 && (nota === null || nota < minNota)) continue;
      if (minAval > 0 && (aval === null || aval < minAval)) continue;
      if (seen.has(tel)) continue;
      seen.add(tel);
      out.push({
        telefone: tel,
        pizzaria: colMap.pizzaria ? r[colMap.pizzaria] : null,
        bairro: colMap.bairro ? r[colMap.bairro] : null,
        cidade: colMap.cidade ? r[colMap.cidade] : null,
        responsavel: colMap.responsavel ? r[colMap.responsavel] : null,
        nota,
        avaliacoes: aval,
      });
    }
    return out;
  }, [rows, colMap, minNota, minAval]);

  // Auto-checar contra o CRM com debounce quando muda o conjunto.
  useEffect(() => {
    if (contatosFiltrados.length === 0) {
      setResumoCrm(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/prospeccao/checar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            telefones: contatosFiltrados.map((c) => c.telefone),
          }),
        });
        if (r.ok) setResumoCrm(await r.json());
      } catch {
        /* opcional */
      }
    }, 350);
    return () => clearTimeout(t);
  }, [contatosFiltrados]);

  async function ingerir() {
    if (contatosFiltrados.length === 0) return setErro("Lista vazia.");
    setBusy(true);
    setErro("");
    try {
      const r = await fetch("/api/prospeccao/ingerir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contatos: contatosFiltrados }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro || "falha");
      setIngestResult(j);
      // Recarrega o checar (vai mostrar zero novos depois de ingerir).
      const r2 = await fetch("/api/prospeccao/checar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telefones: contatosFiltrados.map((c) => c.telefone),
        }),
      });
      if (r2.ok) setResumoCrm(await r2.json());
    } catch (e) {
      setErro(String(e.message || e));
    }
    setBusy(false);
  }

  const amostra = contatosFiltrados.slice(0, 12);

  return (
    <div style={{ maxWidth: 880, margin: "0 auto", padding: "40px 20px" }}>
      <div style={head}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Abastecer CRM (planilha)</h1>
        <Link href="/" style={{ color: "#94a3b8", fontSize: 13 }}>
          ← Painel
        </Link>
      </div>

      <div style={{ ...card, borderLeft: "3px solid #22c55e" }}>
        <strong style={{ fontSize: 13 }}>Fluxo</strong>
        <p style={{ color: "#cbd5e1", fontSize: 13, margin: "6px 0 0" }}>
          Esta tela só <b>abastece o CRM</b> com as pizzarias da planilha.
          Disparar é em <Link href="/disparo" style={{ color: "#a7f3d0" }}>Disparo</Link> (lá você
          marca quem vai receber). Quem já está no CRM é <b>pulado</b> —
          nunca duplica nem dispara duas vezes pra mesma pizzaria.
        </p>
      </div>

      <div style={card}>
        <label style={lbl}>Planilha (.xlsx ou .csv) do Google Meu Negócio</label>
        <input
          type="file"
          accept=".xlsx,.csv"
          onChange={onFile}
          style={{ color: "#e2e8f0", fontSize: 13 }}
        />
        {arquivo && (
          <p style={{ color: "#94a3b8", fontSize: 13, marginTop: 10 }}>
            Lido: <b>{arquivo}</b> · {rows.length} linha(s)
          </p>
        )}
        {Object.keys(colMap).length > 0 && (
          <p style={{ color: "#cbd5e1", fontSize: 12, marginTop: 6 }}>
            Mapeamento: {Object.entries(colMap).map(([k, v]) => `${k}=${v}`).join(" · ")}
          </p>
        )}
      </div>

      {rows.length > 0 && (
        <div style={card}>
          <strong style={{ fontSize: 15 }}>Filtros de qualidade</strong>
          <div style={{ display: "flex", gap: 16, marginTop: 12, flexWrap: "wrap" }}>
            <label style={{ flex: 1, minWidth: 200 }}>
              <span style={lblIn}>
                Nota mínima: <b>{minNota.toFixed(1)}</b>
              </span>
              <input
                type="range"
                min="0"
                max="5"
                step="0.1"
                value={minNota}
                onChange={(e) => setMinNota(parseFloat(e.target.value))}
                style={{ width: "100%" }}
              />
            </label>
            <label style={{ flex: 1, minWidth: 200 }}>
              <span style={lblIn}>
                Mín. avaliações: <b>{minAval}</b>
              </span>
              <input
                type="number"
                min="0"
                value={minAval}
                onChange={(e) => setMinAval(parseInt(e.target.value || "0", 10))}
                style={inp}
              />
            </label>
          </div>
          <p style={{ color: "#cbd5e1", fontSize: 14, marginTop: 12 }}>
            Após filtros + dedup:{" "}
            <b style={{ color: "#22c55e" }}>{contatosFiltrados.length}</b>{" "}
            pizzaria(s) <span style={{ color: "#94a3b8" }}>de {rows.length} brutas</span>
          </p>

          {resumoCrm && (
            <div
              style={{
                display: "flex",
                gap: 14,
                marginTop: 12,
                flexWrap: "wrap",
                fontSize: 13,
              }}
            >
              <Pill cor="#22c55e" n={resumoCrm.novos} t="serão ingeridas" />
              <Pill cor="#94a3b8" n={resumoCrm.ja_no_crm} t="já no CRM (puladas)" />
              <Pill cor="#eab308" n={resumoCrm.ja_disparados} t="já disparadas" />
              <Pill cor="#a78bfa" n={resumoCrm.ja_responderam} t="já responderam" />
              <Pill cor="#34d399" n={resumoCrm.ja_marcaram} t="já marcaram" />
              {resumoCrm.invalidos > 0 && (
                <Pill cor="#f87171" n={resumoCrm.invalidos} t="telefones inválidos" />
              )}
            </div>
          )}

          {amostra.length > 0 && (
            <div style={{ maxHeight: 240, overflowY: "auto", marginTop: 12 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ color: "#94a3b8", textAlign: "left" }}>
                    <th style={th}>Pizzaria</th>
                    <th style={th}>Bairro</th>
                    <th style={th}>Telefone</th>
                    <th style={th}>Nota</th>
                    <th style={th}>Avaliações</th>
                  </tr>
                </thead>
                <tbody>
                  {amostra.map((c, i) => (
                    <tr key={i} style={{ borderTop: "1px solid #334155" }}>
                      <td style={td}>{c.pizzaria || "—"}</td>
                      <td style={td}>{c.bairro || "—"}</td>
                      <td style={td}>{c.telefone}</td>
                      <td style={td}>{c.nota ?? "—"}</td>
                      <td style={td}>{c.avaliacoes ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {contatosFiltrados.length > amostra.length && (
                <p style={{ color: "#64748b", fontSize: 11, marginTop: 6 }}>
                  ... e mais {contatosFiltrados.length - amostra.length}.
                </p>
              )}
            </div>
          )}

          {erro && (
            <p style={{ color: "#f87171", fontSize: 13, marginTop: 10 }}>
              Erro: {erro}
            </p>
          )}

          <div style={{ display: "flex", gap: 10, marginTop: 12, alignItems: "center" }}>
            <button
              onClick={ingerir}
              style={btnPrimary}
              disabled={busy || contatosFiltrados.length === 0 || (resumoCrm && resumoCrm.novos === 0)}
            >
              {busy
                ? "Ingerindo..."
                : `Ingerir ${resumoCrm?.novos ?? contatosFiltrados.length} no CRM`}
            </button>
            {ingestResult && (
              <Link href="/disparo" style={{ color: "#a7f3d0", fontSize: 13 }}>
                Ir disparar →
              </Link>
            )}
          </div>

          {ingestResult && (
            <div style={{ marginTop: 10, fontSize: 13 }}>
              <p style={{ color: "#22c55e", margin: 0 }}>
                ✓ <b>{ingestResult.ingeridos}</b> ingerido(s) ·{" "}
                {ingestResult.existentes} já estavam ·{" "}
                {ingestResult.invalidos} inválidos
              </p>
              {(ingestResult.com_whatsapp != null ||
                ingestResult.sem_whatsapp != null) && (
                <p style={{ color: "#cbd5e1", margin: "6px 0 0" }}>
                  Verificação WhatsApp:{" "}
                  <b style={{ color: "#22c55e" }}>
                    {ingestResult.com_whatsapp ?? 0}
                  </b>{" "}
                  com WhatsApp ·{" "}
                  <b style={{ color: "#94a3b8" }}>
                    {ingestResult.sem_whatsapp ?? 0}
                  </b>{" "}
                  sem WhatsApp (serão automaticamente puladas no disparo)
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Pill({ cor, n, t }) {
  return (
    <div
      style={{
        background: "#0f172a",
        border: `1px solid ${cor}33`,
        borderRadius: 999,
        padding: "4px 12px",
        display: "flex",
        gap: 6,
        alignItems: "center",
      }}
    >
      <b style={{ color: cor }}>{n ?? 0}</b>
      <span style={{ color: "#94a3b8" }}>{t}</span>
    </div>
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
  margin: "0 0 8px",
};
const lblIn = {
  display: "block",
  fontSize: 12,
  color: "#94a3b8",
  marginBottom: 6,
};
const inp = {
  width: "100%",
  boxSizing: "border-box",
  padding: "8px 12px",
  borderRadius: 8,
  border: "1px solid #334155",
  background: "#0f172a",
  color: "#e2e8f0",
  fontSize: 14,
};
const th = { padding: "6px 8px", fontWeight: 600 };
const td = { padding: "6px 8px" };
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
