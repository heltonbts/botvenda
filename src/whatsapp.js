import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import qrcode from "qrcode-terminal";
import pino from "pino";
import path from "node:path";
import { EventEmitter } from "node:events";
import { rm } from "node:fs/promises";

const logger = pino({ level: process.env.LOG_LEVEL || "warn" });
const AUTH_DIR = path.join(process.cwd(), "data", "auth");

// Retorna { type: "text", text }, { type: "audio", mime, data(base64) },
// { type: "document", mime, data(base64) } (PDF) ou
// { type: "image", mime, data(base64) } (print/foto do comprovante) ou null
async function extractInbound(msg, sock) {
  const m = msg.message;
  if (!m) return null;

  // Nao usamos a legenda da imagem como texto: a imagem em si (print do
  // comprovante) e o que importa e e tratada como midia mais abaixo.
  const text =
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.videoMessage?.caption ||
    null;
  if (text) return { type: "text", text: text.trim() };

  const audio = m.audioMessage;
  if (audio) {
    const buffer = await downloadMediaMessage(
      msg,
      "buffer",
      {},
      { logger, reuploadRequest: sock.updateMediaMessage }
    );
    const mime = (audio.mimetype || "audio/ogg").split(";")[0].trim();
    return { type: "audio", mime, data: buffer.toString("base64") };
  }

  // Comprovante como print/foto: WhatsApp manda como imageMessage
  // (viewOnce quando "ver uma vez" esta ligado).
  const image =
    m.imageMessage || m.viewOnceMessage?.message?.imageMessage;
  if (image) {
    const dlMsg = m.imageMessage
      ? msg
      : { ...msg, message: { imageMessage: image } };
    const buffer = await downloadMediaMessage(
      dlMsg,
      "buffer",
      {},
      { logger, reuploadRequest: sock.updateMediaMessage }
    );
    const mime = (image.mimetype || "image/jpeg").split(";")[0].trim();
    return { type: "image", mime, data: buffer.toString("base64") };
  }

  // Comprovante como arquivo: WhatsApp manda PDF (ou imagem enviada "como
  // documento") via documentMessage / documentWithCaptionMessage.
  const docMsg =
    m.documentMessage ||
    m.documentWithCaptionMessage?.message?.documentMessage;
  if (docMsg) {
    const mime = (docMsg.mimetype || "").split(";")[0].trim();
    const isPdf = mime === "application/pdf";
    const isImage = mime.startsWith("image/");
    if (!isPdf && !isImage) {
      return {
        type: "text",
        text: "[o paciente enviou um arquivo que nao e PDF nem imagem]",
      };
    }
    const dlMsg = m.documentMessage
      ? msg
      : { ...msg, message: { documentMessage: docMsg } };
    const buffer = await downloadMediaMessage(
      dlMsg,
      "buffer",
      {},
      { logger, reuploadRequest: sock.updateMediaMessage }
    );
    return {
      type: isPdf ? "document" : "image",
      mime,
      data: buffer.toString("base64"),
    };
  }

  return null;
}

// Manager de conexao com socket UNICO. Emite eventos para a API/painel:
//   'status' -> "starting" | "waiting-qr" | "open" | "close"
//   'qr'     -> string do QR (ou null quando conecta)
// Reconexao com backoff exponencial; nunca cria sockets sobrepostos.
export const wa = new EventEmitter();

let sock = null;
let connState = "starting";
let lastQr = null;
let openedAt = null;
let reconnectTimer = null;
let reconnectDelay = 1000;
const MAX_RECONNECT_DELAY = 30000;
let manualStop = false; // true durante logoutAndReset, bloqueia auto-reconnect
let onMessageCb = null;

export function getStatus() {
  return {
    status: connState,
    qr: connState === "open" ? null : lastQr,
    since: connState === "open" ? openedAt : null,
  };
}

function setStatus(s) {
  connState = s;
  wa.emit("status", s);
}

function cleanupSock() {
  if (!sock) return;
  try {
    sock.ev.removeAllListeners();
    sock.ws?.close?.();
  } catch {
    /* socket ja morto */
  }
  sock = null;
}

function scheduleReconnect() {
  if (manualStop) return;
  clearTimeout(reconnectTimer);
  const delay = reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
  reconnectTimer = setTimeout(() => {
    connect().catch((e) => {
      console.error("Falha ao reconectar:", e);
      scheduleReconnect();
    });
  }, delay);
}

async function connect() {
  clearTimeout(reconnectTimer);
  cleanupSock();

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({ version, auth: state, logger });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      lastQr = qr;
      setStatus("waiting-qr");
      wa.emit("qr", qr);
      console.log("\nEscaneie o QR code abaixo no WhatsApp (Aparelhos conectados):\n");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "open") {
      lastQr = null;
      openedAt = Date.now();
      reconnectDelay = 1000;
      setStatus("open");
      wa.emit("qr", null);
      console.log("Conectado ao WhatsApp.");
    } else if (connection === "close") {
      const code = new Boom(lastDisconnect?.error)?.output?.statusCode;
      setStatus("close");
      cleanupSock();
      if (manualStop) return;

      if (code === DisconnectReason.loggedOut) {
        // Sessao invalidada: as credenciais nao servem mais. Limpa e
        // reinicia o pareamento (vai gerar QR novo) em vez de morrer.
        console.log("Sessao deslogada. Limpando auth e re-pareando...");
        await rm(AUTH_DIR, { recursive: true, force: true }).catch(() => {});
      } else {
        console.log(`Conexao fechada (${code}). Reconectando...`);
      }
      scheduleReconnect();
    }
  });

  // O jid pode vir como @lid (identificador privado, sem telefone). O
  // telefone real, quando o WhatsApp manda, fica em campos alternativos.
  const resolvePhone = (msg, jid) => {
    const cand = [
      msg.key?.senderPn,
      msg.key?.remoteJidAlt,
      msg.key?.participantPn,
      msg.key?.participantAlt,
      jid,
    ];
    for (const c of cand) {
      if (typeof c === "string" && c.endsWith("@s.whatsapp.net")) {
        const num = c.split("@")[0];
        if (/^\d{8,15}$/.test(num)) return num;
      }
    }
    return null;
  };

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      const jid = msg.key.remoteJid;
      if (!jid || jid.endsWith("@g.us") || jid === "status@broadcast") continue;

      try {
        const item = await extractInbound(msg, sock);
        if (!item) continue;
        const telefone = resolvePhone(msg, jid);
        if (!telefone && jid.endsWith("@lid")) {
          console.log(
            `[${jid}] telefone nao resolvido (so LID). Campos key:`,
            JSON.stringify(msg.key)
          );
        }
        await sock.sendPresenceUpdate("composing", jid);
        if (onMessageCb) {
          await onMessageCb(jid, item, msg.pushName || null, telefone);
        }
      } catch (err) {
        console.error("Erro ao processar mensagem:", err);
      }
    }
  });
}

// onMessage: async (jid, item) => void
export async function startSock(onMessage) {
  onMessageCb = onMessage;
  manualStop = false;
  reconnectDelay = 1000;
  await connect();
}

// Trocar dispositivo: desloga, apaga a sessao e reinicia o pareamento.
export async function logoutAndReset() {
  manualStop = true;
  clearTimeout(reconnectTimer);
  try {
    await sock?.logout();
  } catch {
    /* pode ja estar desconectado */
  }
  cleanupSock();
  await rm(AUTH_DIR, { recursive: true, force: true }).catch(() => {});
  lastQr = null;
  openedAt = null;
  setStatus("starting");
  manualStop = false;
  reconnectDelay = 1000;
  await connect();
}

function requireSock() {
  if (!sock) throw new Error("WhatsApp nao conectado");
  return sock;
}

export async function sendText(jid, text) {
  await requireSock().sendMessage(jid, { text });
}

// Verifica em lote se cada telefone tem WhatsApp. Recebe array de digitos
// (ex: ["5588...", ...]) e devolve Map<telefone, boolean>. Faz em chunks
// de 30 pra nao estourar limite do WhatsApp, com pausa curta entre chunks.
export async function checkWhatsApp(phones) {
  const s = requireSock();
  const out = new Map();
  const list = (phones || [])
    .map((p) => String(p).replace(/\D/g, ""))
    .filter(Boolean);
  const uniq = [...new Set(list)];
  const CHUNK = 30;
  for (let i = 0; i < uniq.length; i += CHUNK) {
    const slice = uniq.slice(i, i + CHUNK);
    try {
      const res = await s.onWhatsApp(...slice.map((p) => `+${p}`));
      for (const r of res || []) {
        const tel = (r.jid || "").split("@")[0].replace(/\D/g, "");
        if (tel) out.set(tel, !!r.exists);
      }
    } catch (e) {
      // Em caso de erro do WhatsApp, marca o lote como desconhecido p/ nao
      // disparar pra eles ate validar depois manualmente.
      for (const p of slice) if (!out.has(p)) out.set(p, false);
      console.error("onWhatsApp falhou em um chunk:", String(e.message || e));
    }
    if (i + CHUNK < uniq.length) {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  for (const p of uniq) if (!out.has(p)) out.set(p, false);
  return out;
}

export async function sendPresence(jid, state) {
  try {
    await requireSock().sendPresenceUpdate(state, jid);
  } catch {
    /* presenca e best-effort */
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Envia a resposta "picotada": cada paragrafo vira uma mensagem separada,
// com "digitando..." e pausa proporcional ao tamanho, para soar humano.
export async function sendChunked(jid, text) {
  const parts = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const s = requireSock();
    await s.sendPresenceUpdate("composing", jid);
    await sleep(Math.min(3500, Math.max(700, part.length * 35)));
    await s.sendMessage(jid, { text: part });
    await s.sendPresenceUpdate("paused", jid);
    if (i < parts.length - 1) await sleep(400);
  }
}
