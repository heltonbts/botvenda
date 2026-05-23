import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const STATE_DIR = path.join(process.cwd(), "data", "state");

function fileFor(jid) {
  const safe = jid.replace(/[^a-zA-Z0-9._-]/g, "_");
  return path.join(STATE_DIR, `${safe}.json`);
}

function emptyState() {
  // contents = historico no formato do Gemini: [{ role, parts: [...] }]
  return {
    contents: [],
    paused: false,
    booking: null,
    jid: null,
    telefone: null, // telefone real resolvido do Baileys (jid pode ser @lid)
    nome: null, // pushName do WhatsApp (lead que ainda nao marcou)
    prospeccao: null, // metadata da pizzaria abordada (pizzaria/bairro/cidade)
    createdAt: Date.now(),
    lastMessageAt: Date.now(),
  };
}

export async function getState(jid) {
  const f = fileFor(jid);
  if (!existsSync(f)) return emptyState();
  try {
    return JSON.parse(await readFile(f, "utf8"));
  } catch {
    return emptyState();
  }
}

export async function saveState(jid, state) {
  if (!existsSync(STATE_DIR)) await mkdir(STATE_DIR, { recursive: true });
  state.jid = jid;
  const now = Date.now();
  state.lastMessageAt = now;
  if (!state.createdAt) state.createdAt = now; // backfill p/ estados antigos
  await writeFile(fileFor(jid), JSON.stringify(state, null, 2), "utf8");
}

// Disparo frio semeia o estado por `<telefone>@s.whatsapp.net`, mas o
// WhatsApp costuma entregar a resposta do lead por `<id>@lid` (privacidade).
// Antes de getState/saveState, se for um @lid sem state proprio MAS existir
// um seed pelo telefone, migra o arquivo pro jid real (@lid). Sem isso o
// bot perderia o contexto do disparo e comecaria do zero na resposta.
export async function migrateSeedIfNeeded(jid, telefone) {
  if (!telefone) return;
  const dest = fileFor(jid);
  if (existsSync(dest)) return; // ja existe state real, nada a fazer
  const seedJid = `${telefone}@s.whatsapp.net`;
  if (seedJid === jid) return; // ja somos o seed, nao migra pra si mesmo
  const seedFile = fileFor(seedJid);
  if (!existsSync(seedFile)) return; // sem seed
  try {
    const seed = JSON.parse(await readFile(seedFile, "utf8"));
    seed.jid = jid;
    if (!seed.telefone) seed.telefone = telefone;
    await mkdir(STATE_DIR, { recursive: true });
    await writeFile(dest, JSON.stringify(seed, null, 2), "utf8");
    await unlink(seedFile).catch(() => {});
  } catch {
    /* seed corrompido: ignora, comeca do zero */
  }
}

// Telefone respondeu de verdade? (user turns sem ser so functionResponse)
function respondeu(s) {
  return (s.contents || []).some(
    (c) =>
      c.role === "user" &&
      (c.parts || []).some((p) => !p.functionResponse)
  );
}

// Status canonico do lead para CRM + decisoes de disparo.
//   marcou              -> ja tem booking
//   atendimento_humano  -> pausado sem booking (humano assumiu)
//   nao_marcou          -> respondeu mas nao fechou
//   disparado           -> disparo enviado, ainda sem resposta
//   novo                -> ingerido na lista, sem disparo
export function statusOf(s) {
  if (s.booking) return "marcou";
  if (s.paused) return "atendimento_humano";
  if (respondeu(s)) return "nao_marcou";
  if (s.prospeccao?.disparadoEm) return "disparado";
  return "novo";
}

// Normaliza telefone p/ digitos (BR aceita 10-15 digitos com DDI).
export function normalizePhone(t) {
  const d = String(t || "").replace(/\D/g, "");
  return /^\d{10,15}$/.test(d) ? d : null;
}

// Acha um estado existente que case com esse telefone (procura por
// state.telefone ou pelo jid de telefone). Usado p/ disparar a partir
// do CRM sem criar lead-fantasma.
export async function findStateByPhone(telefone) {
  const tel = normalizePhone(telefone);
  if (!tel) return null;
  const all = await allStates();
  for (const s of all) {
    if (s.telefone === tel) return s;
    if (typeof s.jid === "string" && s.jid.split("@")[0] === tel) return s;
  }
  return null;
}

// Varre data/state e devolve todos os estados parseados (para o CRM).
export async function allStates() {
  if (!existsSync(STATE_DIR)) return [];
  const files = await readdir(STATE_DIR);
  const out = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    try {
      out.push(JSON.parse(await readFile(path.join(STATE_DIR, f), "utf8")));
    } catch {
      /* arquivo corrompido: ignora */
    }
  }
  return out;
}
