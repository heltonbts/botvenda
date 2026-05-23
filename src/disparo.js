import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { allStates, getState, saveState } from "./state.js";
import { sendText, getStatus, checkWhatsApp } from "./whatsapp.js";

const MIN_MS = parseInt(process.env.DISPARO_MIN_MS || "8000", 10);
const MAX_MS = parseInt(process.env.DISPARO_MAX_MS || "20000", 10);
const DAILY_CAP = parseInt(process.env.DISPARO_DAILY_CAP || "40", 10);
const CAP_FILE = path.join(process.cwd(), "data", "disparo.json");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hoje = () => new Date().toISOString().slice(0, 10);

function statusOf(s) {
  return s.booking ? "marcou" : s.paused ? "atendimento_humano" : "nao_marcou";
}

// Para enviar precisamos de um jid de telefone real (jid pode ser @lid).
function sendableJid(s) {
  if (s.telefone && /^\d{8,15}$/.test(s.telefone)) {
    return `${s.telefone}@s.whatsapp.net`;
  }
  if (typeof s.jid === "string" && s.jid.endsWith("@s.whatsapp.net")) {
    return s.jid;
  }
  return null;
}

const onlyDigits = (s) => String(s || "").replace(/\D/g, "");

async function readCap() {
  let c = { date: hoje(), count: 0 };
  if (existsSync(CAP_FILE)) {
    try {
      const parsed = JSON.parse(await readFile(CAP_FILE, "utf8"));
      if (parsed.date === hoje()) c = parsed;
    } catch {
      /* arquivo invalido: reseta */
    }
  }
  return c;
}

async function writeCap(c) {
  await writeFile(CAP_FILE, JSON.stringify(c), "utf8").catch(() => {});
}

// Modo morno: filtra estados existentes por segmento ou telefone manual.
async function buildWarm({
  segmentos = [],
  telefones = [],
  incluirJaDisparados = false,
}) {
  if (!segmentos.length && !telefones.length) return [];
  const states = await allStates();
  const manual = new Set(telefones.map(onlyDigits).filter(Boolean));
  const out = [];
  for (const s of states) {
    const jid = sendableJid(s);
    if (!jid) continue;
    const tel = s.telefone || jid.split("@")[0];
    const st = statusOf(s);
    if (!segmentos.includes(st) && !manual.has(tel)) continue;
    // Dedup automatico: nao manda 2x pro mesmo contato no modo prospeccao.
    if (!incluirJaDisparados && s.prospeccao?.disparadoEm) continue;
    // Filtra fora quem ja sabemos que NAO tem WhatsApp (poupa tempo+cota).
    if (s.prospeccao?.temWhatsApp === false) continue;
    out.push({
      jid,
      stateJid: s.jid || jid,
      telefone: tel,
      nome:
        s.booking?.nome ||
        s.nome ||
        s.prospeccao?.responsavel ||
        s.prospeccao?.pizzaria ||
        null,
      prospeccao: s.prospeccao || null,
      temWhatsApp: s.prospeccao?.temWhatsApp,
      cold: false,
    });
  }
  return out;
}

// Modo frio: lista vinda da planilha (pizzaria/bairro/cidade/telefone).
function buildCold(contatos = []) {
  const out = [];
  for (const c of contatos || []) {
    const tel = onlyDigits(c.telefone);
    if (!/^\d{10,15}$/.test(tel)) continue; // numero invalido
    const jid = `${tel}@s.whatsapp.net`;
    out.push({
      jid,
      stateJid: jid, // sera migrado pro @lid quando o lead responder
      telefone: tel,
      nome: c.responsavel || c.pizzaria || null,
      prospeccao: {
        pizzaria: c.pizzaria || null,
        bairro: c.bairro || null,
        cidade: c.cidade || null,
        responsavel: c.responsavel || null,
      },
      cold: true,
    });
  }
  return out;
}

export async function buildRecipients({
  segmentos = [],
  telefones = [],
  contatos = [],
  incluirJaDisparados = false,
}) {
  const warm = await buildWarm({ segmentos, telefones, incluirJaDisparados });
  const cold = buildCold(contatos);
  // Dedup por jid (sendable). Mantem o primeiro ocorrencia.
  const seen = new Set();
  const out = [];
  for (const r of [...warm, ...cold]) {
    if (seen.has(r.jid)) continue;
    seen.add(r.jid);
    out.push(r);
  }
  return out;
}

export async function previewRecipients(args) {
  const r = await buildRecipients(args);
  return {
    total: r.length,
    cold: r.filter((x) => x.cold).length,
    warm: r.filter((x) => !x.cold).length,
    amostra: r.slice(0, 10).map((x) => ({
      telefone: x.telefone,
      nome: x.nome,
      pizzaria: x.prospeccao?.pizzaria || null,
      cold: x.cold,
    })),
  };
}

let job = null;

export function getDisparoStatus() {
  if (!job) return { status: "idle" };
  return { ...job, cancel: undefined, log: job.log.slice(-50) };
}

export function cancelDisparo() {
  if (job && job.status === "running") job.cancel = true;
}

function personaliza(msg, r) {
  const primeiro = (r.nome || "").trim().split(/\s+/)[0] || "tudo bem";
  const p = r.prospeccao || {};
  return msg
    .split("{nome}").join(primeiro)
    .split("{pizzaria}").join(p.pizzaria || "")
    .split("{bairro}").join(p.bairro || "")
    .split("{cidade}").join(p.cidade || "")
    .split("{responsavel}").join(p.responsavel || primeiro);
}

export async function startDisparo({
  mensagem,
  segmentos = [],
  telefones = [],
  contatos = [],
  incluirJaDisparados = false,
}) {
  if (job && job.status === "running") {
    throw new Error("Ja existe um disparo em andamento");
  }
  if (!mensagem || !mensagem.trim()) throw new Error("Mensagem vazia");
  if (getStatus().status !== "open") {
    throw new Error("WhatsApp nao conectado");
  }

  const recipients = await buildRecipients({
    segmentos,
    telefones,
    contatos,
    incluirJaDisparados,
  });
  const cap = await readCap();
  const restanteHoje = Math.max(0, DAILY_CAP - cap.count);
  const alvo = recipients.slice(0, restanteHoje);

  job = {
    id: Date.now(),
    status: "running",
    total: alvo.length,
    solicitados: recipients.length,
    capRestante: restanteHoje,
    enviados: 0,
    falhas: 0,
    sem_whatsapp: 0,
    startedAt: Date.now(),
    finishedAt: null,
    cancel: false,
    log: [],
  };

  (async () => {
    for (const r of alvo) {
      if (job.cancel) break;

      // 1) Se nao sabemos se o numero tem WhatsApp, checa agora. Numeros
      //    sem WhatsApp sao PULADOS sem gastar cadencia nem cota diaria.
      let tem = r.temWhatsApp;
      if (tem === undefined || tem === null) {
        try {
          const m = await checkWhatsApp([r.telefone]);
          tem = !!m.get(r.telefone);
        } catch {
          tem = false;
        }
        try {
          const stt = await getState(r.stateJid);
          stt.prospeccao = { ...(stt.prospeccao || {}), temWhatsApp: tem };
          await saveState(r.stateJid, stt);
        } catch {
          /* persistir e best-effort */
        }
      }
      if (!tem) {
        job.sem_whatsapp++;
        job.log.push({
          telefone: r.telefone,
          ok: false,
          motivo: "sem_whatsapp",
        });
        continue; // sem cadencia, sem cota
      }

      const texto = personaliza(mensagem, r);
      try {
        await sendText(r.jid, texto);
        // Coerencia: a mensagem disparada entra no historico como turno
        // do bot, pra IA seguir o fio quando o lead responder. Grava no
        // ESTADO REAL da conversa (stateJid). Em disparo frio, o stateJid
        // e o proprio jid de telefone (seed) — sera migrado pro @lid pela
        // helper migrateSeedIfNeeded quando a primeira resposta chegar.
        try {
          const stt = await getState(r.stateJid);
          if (r.cold && r.prospeccao) {
            stt.prospeccao = { ...r.prospeccao };
            if (!stt.nome) stt.nome = r.nome;
          }
          // Carimba o disparo: bloqueia re-envio futuro (a menos que o
          // usuario marque "incluir ja disparados" explicitamente).
          stt.prospeccao = {
            ...(stt.prospeccao || {}),
            disparadoEm: Date.now(),
          };
          stt.contents.push({ role: "model", parts: [{ text: texto }] });
          await saveState(r.stateJid, stt);
        } catch {
          /* historico e best-effort */
        }
        job.enviados++;
        job.log.push({ telefone: r.telefone, ok: true });
        cap.count++;
        await writeCap(cap);
      } catch (e) {
        job.falhas++;
        job.log.push({
          telefone: r.telefone,
          ok: false,
          erro: String(e.message || e),
        });
      }
      if (job.cancel) break;
      await sleep(MIN_MS + Math.random() * Math.max(0, MAX_MS - MIN_MS));
    }
    job.status = job.cancel ? "cancelado" : "done";
    job.finishedAt = Date.now();
  })();

  return {
    jobId: job.id,
    total: job.total,
    solicitados: recipients.length,
    capRestante: restanteHoje,
    capDiario: DAILY_CAP,
  };
}
