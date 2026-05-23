import { startSock, sendText, sendChunked, sendPresence } from "./whatsapp.js";
import { getState, saveState, migrateSeedIfNeeded } from "./state.js";
import { handleMessage } from "./ai.js";
import { startServer } from "./server.js";

const RESUME_KEYWORD = (process.env.RESUME_KEYWORD || "#retomar").toLowerCase();
const DEBOUNCE_MS = parseInt(process.env.DEBOUNCE_MS || "2500", 10);

// Buffer por contato: agrupa mensagens em rajada (texto e/ou audio) antes de
// responder, para a conversa fluir como humano.
const buffers = new Map(); // jid -> { items: [], timer, processing }

function requiredEnv() {
  const missing = ["GEMINI_API_KEY", "GOOGLE_CALENDAR_ID"].filter(
    (k) => !process.env[k]
  );
  if (missing.length) {
    console.error(`Variaveis de ambiente faltando: ${missing.join(", ")}`);
    process.exit(1);
  }
}

// Converte os itens do buffer em parts no formato do Gemini.
function buildParts(items) {
  const parts = [];
  const log = [];
  for (const it of items) {
    if (it.type === "text") {
      parts.push({ text: it.text });
      log.push(it.text);
    } else if (it.type === "audio") {
      parts.push({ inlineData: { mimeType: it.mime, data: it.data } });
      log.push("[audio]");
    } else if (it.type === "document") {
      parts.push({ inlineData: { mimeType: it.mime, data: it.data } });
      log.push("[pdf]");
    } else if (it.type === "image") {
      parts.push({ inlineData: { mimeType: it.mime, data: it.data } });
      log.push("[imagem]");
    }
  }
  return { parts, resumo: log.join(" ") };
}

async function processBuffer(jid) {
  const buf = buffers.get(jid);
  if (!buf || buf.processing || buf.items.length === 0) return;

  buf.processing = true;
  const { parts } = buildParts(buf.items);
  buf.items = [];

  try {
    // Resposta a disparo frio: migra o seed (telefone@s.whatsapp.net)
    // pro jid real (geralmente @lid) antes de carregar o estado.
    await migrateSeedIfNeeded(jid, buf.telefone);
    const state = await getState(jid);
    if (buf.pushName) state.nome = buf.pushName;
    if (buf.telefone) state.telefone = buf.telefone;

    if (state.paused) {
      // Mesmo pausado, registra o lead/ultimo contato para o CRM.
      await saveState(jid, state);
      console.log(`[${jid}] mensagem com bot pausado (aguardando humano).`);
      return;
    }

    const telefone = state.telefone || jid.split("@")[0];
    await sendPresence(jid, "composing");
    const { replies, booked } = await handleMessage(state, parts, telefone);

    await saveState(jid, state);

    for (const reply of replies) {
      if (reply) await sendChunked(jid, reply);
    }

    if (booked) {
      console.log(
        `[${jid}] consulta agendada -> bot pausado. Evento:`,
        state.booking?.evento?.link || state.booking?.evento?.id
      );
    }
  } catch (err) {
    console.error(`[${jid}] erro ao processar:`, err);
  } finally {
    buf.processing = false;
    if (buf.items.length > 0) {
      buf.timer = setTimeout(() => processBuffer(jid), DEBOUNCE_MS);
    }
  }
}

async function onMessage(jid, item, pushName, telefone) {
  // Reativacao do bot: imediata, sem esperar o debounce (so via texto).
  if (item.type === "text" && item.text.toLowerCase() === RESUME_KEYWORD) {
    await migrateSeedIfNeeded(jid, telefone);
    const state = await getState(jid);
    state.paused = false;
    state.booking = null;
    if (pushName) state.nome = pushName;
    if (telefone) state.telefone = telefone;
    await saveState(jid, state);
    buffers.delete(jid);
    await sendText(jid, "Atendimento automatico reativado.");
    return;
  }

  let buf = buffers.get(jid);
  if (!buf) {
    buf = {
      items: [],
      timer: null,
      processing: false,
      pushName: null,
      telefone: null,
    };
    buffers.set(jid, buf);
  }

  if (pushName) buf.pushName = pushName;
  if (telefone) buf.telefone = telefone;
  buf.items.push(item);
  if (buf.timer) clearTimeout(buf.timer);
  buf.timer = setTimeout(() => processBuffer(jid), DEBOUNCE_MS);
}

requiredEnv();
startServer();
startSock(onMessage).then(() => {
  console.log("Bot iniciado. Aguardando conexao...");
});
