import { createServer } from "node:http";
import express from "express";
import { WebSocketServer } from "ws";
import { wa, getStatus, logoutAndReset, checkWhatsApp } from "./whatsapp.js";
import {
  allStates,
  statusOf,
  normalizePhone,
  getState,
  saveState,
} from "./state.js";
import {
  startDisparo,
  previewRecipients,
  getDisparoStatus,
  cancelDisparo,
} from "./disparo.js";

function leadFrom(s) {
  const b = s.booking;
  const p = s.prospeccao || null;
  return {
    telefone: s.telefone || null,
    nome: b?.pizzaria || b?.nome || p?.responsavel || s.nome || p?.pizzaria || null,
    pizzaria: b?.pizzaria || p?.pizzaria || null,
    bairro: p?.bairro || null,
    cidade: p?.cidade || null,
    status: statusOf(s),
    disparadoEm: p?.disparadoEm || null,
    createdAt: s.createdAt || null,
    lastMessageAt: s.lastMessageAt || null,
    agendamento: b
      ? {
          pizzaria: b.pizzaria || p?.pizzaria || null,
          responsavel: b.responsavel || null,
          data: b.data || null,
          hora: b.hora || null,
          link: b.evento?.link || null,
        }
      : null,
  };
}

const PORT = parseInt(process.env.INTERNAL_API_PORT || "8080", 10);
const TOKEN = process.env.INTERNAL_API_TOKEN || "";

// Auth por token compartilhado. A API NUNCA e publicada na internet:
// so o Next.js (BFF), na rede interna do Docker, fala com ela.
function checkToken(req) {
  if (!TOKEN) return true; // sem token configurado: libera (dev)
  const h = req.headers["x-internal-token"];
  return h === TOKEN;
}

export function startServer() {
  const app = express();
  app.use(express.json());

  app.use((req, res, next) => {
    if (!checkToken(req)) return res.status(401).json({ erro: "nao autorizado" });
    next();
  });

  app.get("/status", (_req, res) => {
    res.json(getStatus());
  });

  app.get("/leads", async (_req, res) => {
    try {
      const leads = (await allStates())
        .map(leadFrom)
        .sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
      const by = (k) => leads.filter((l) => l.status === k).length;
      const resumo = {
        total: leads.length,
        novo: by("novo"),
        disparado: by("disparado"),
        nao_marcou: by("nao_marcou"),
        marcou: by("marcou"),
        atendimento_humano: by("atendimento_humano"),
      };
      res.json({ resumo, leads });
    } catch (err) {
      res.status(500).json({ erro: String(err.message || err) });
    }
  });

  // Verifica como uma lista de telefones se classifica no CRM atual:
  // quantos sao novos (nao estao), ja existem (em qualquer status), ja
  // foram disparados, ja marcaram, ja responderam. Ajuda a UI a mostrar
  // o que VAI ser ingerido vs ignorado.
  app.post("/prospeccao/checar", async (req, res) => {
    try {
      const list = req.body?.telefones || [];
      const states = await allStates();
      const byTel = new Map();
      for (const s of states) {
        const t = s.telefone || (s.jid ? s.jid.split("@")[0] : null);
        if (t) byTel.set(t, s);
      }
      const out = {
        total: 0,
        invalidos: 0,
        novos: 0,
        ja_no_crm: 0,
        ja_disparados: 0,
        ja_responderam: 0,
        ja_marcaram: 0,
      };
      for (const raw of list) {
        const tel = normalizePhone(raw);
        if (!tel) {
          out.invalidos++;
          continue;
        }
        out.total++;
        const s = byTel.get(tel);
        if (!s) {
          out.novos++;
          continue;
        }
        out.ja_no_crm++;
        const st = statusOf(s);
        if (st === "marcou") out.ja_marcaram++;
        else if (st === "nao_marcou") out.ja_responderam++;
        else if (st === "disparado") out.ja_disparados++;
      }
      res.json(out);
    } catch (err) {
      res.status(500).json({ erro: String(err.message || err) });
    }
  });

  // Reverifica WhatsApp dos leads do CRM e LIBERA pra novo disparo quem
  // foi carimbado como disparado mas nao tem WhatsApp (mensagens que nao
  // chegaram). Resultado:
  //  - temWhatsApp passa a ser conhecido (true/false) em todo lead.
  //  - quem tem disparadoEm + nao_tem_whatsapp -> disparadoEm limpo, volta
  //    a ser "novo" (mas com temWhatsApp=false, fica fora do disparo).
  app.post("/prospeccao/verificar", async (_req, res) => {
    try {
      const states = await allStates();
      const alvo = states.filter(
        (s) =>
          s.telefone &&
          (s.prospeccao?.temWhatsApp === undefined ||
            s.prospeccao?.temWhatsApp === null ||
            (s.prospeccao?.temWhatsApp !== true && s.prospeccao?.disparadoEm))
      );
      const phones = alvo.map((s) => s.telefone);
      const out = {
        verificados: alvo.length,
        com_whatsapp: 0,
        sem_whatsapp: 0,
        disparos_limpos: 0,
      };
      if (alvo.length === 0) return res.json(out);
      const waMap = await checkWhatsApp(phones);
      for (const s of alvo) {
        const tem = !!waMap.get(s.telefone);
        const prosp = { ...(s.prospeccao || {}), temWhatsApp: tem };
        if (!tem && prosp.disparadoEm) {
          prosp.disparadoEm = null; // mensagem nunca chegou, desbloqueia
          out.disparos_limpos++;
        }
        s.prospeccao = prosp;
        await saveState(s.jid, s);
        if (tem) out.com_whatsapp++;
        else out.sem_whatsapp++;
      }
      res.json(out);
    } catch (err) {
      res.status(500).json({ erro: String(err.message || err) });
    }
  });

  // Ingerir lista da planilha: cria seed state SEM enviar mensagem.
  // Telefones que ja estao no CRM (qualquer status) sao PULADOS — nunca
  // sobrescreve conversa existente. Retorna o resumo da operacao.
  app.post("/prospeccao/ingerir", async (req, res) => {
    try {
      const contatos = req.body?.contatos || [];
      const states = await allStates();
      const existentesByTel = new Set();
      for (const s of states) {
        const t = s.telefone || (s.jid ? s.jid.split("@")[0] : null);
        if (t) existentesByTel.add(t);
      }
      const out = {
        ingeridos: 0,
        existentes: 0,
        invalidos: 0,
        com_whatsapp: 0,
        sem_whatsapp: 0,
      };
      const vistos = new Set();
      const novos = []; // [{tel, c}] dos que vamos ingerir
      for (const c of contatos) {
        const tel = normalizePhone(c.telefone);
        if (!tel) {
          out.invalidos++;
          continue;
        }
        if (vistos.has(tel)) continue;
        vistos.add(tel);
        if (existentesByTel.has(tel)) {
          out.existentes++;
          continue;
        }
        novos.push({ tel, c });
      }

      // Verifica WhatsApp em lote ANTES de criar os states. Se o WhatsApp
      // estiver offline (sem socket), grava todos como temWhatsApp=null
      // (desconhecido) e segue — disparo vai checar na hora.
      let waMap = null;
      try {
        waMap = await checkWhatsApp(novos.map((n) => n.tel));
      } catch {
        waMap = null;
      }

      for (const { tel, c } of novos) {
        const tem = waMap ? !!waMap.get(tel) : null;
        const jid = `${tel}@s.whatsapp.net`;
        const stt = await getState(jid);
        stt.telefone = tel;
        stt.nome = c.responsavel || c.pizzaria || null;
        stt.prospeccao = {
          pizzaria: c.pizzaria || null,
          bairro: c.bairro || null,
          cidade: c.cidade || null,
          responsavel: c.responsavel || null,
          temWhatsApp: tem,
          disparadoEm: null,
        };
        await saveState(jid, stt);
        out.ingeridos++;
        if (tem === true) out.com_whatsapp++;
        else if (tem === false) out.sem_whatsapp++;
      }
      res.json(out);
    } catch (err) {
      res.status(500).json({ erro: String(err.message || err) });
    }
  });

  app.post("/disparo", async (req, res) => {
    const {
      mensagem,
      segmentos,
      telefones,
      contatos,
      incluirJaDisparados,
      dryRun,
    } = req.body || {};
    try {
      if (dryRun) {
        return res.json(
          await previewRecipients({
            segmentos,
            telefones,
            contatos,
            incluirJaDisparados,
          })
        );
      }
      res.json(
        await startDisparo({
          mensagem,
          segmentos,
          telefones,
          contatos,
          incluirJaDisparados,
        })
      );
    } catch (err) {
      res.status(409).json({ erro: String(err.message || err) });
    }
  });

  app.get("/disparo/status", (_req, res) => {
    res.json(getDisparoStatus());
  });

  app.post("/disparo/cancelar", (_req, res) => {
    cancelDisparo();
    res.json({ ok: true });
  });

  app.post("/trocar-dispositivo", async (_req, res) => {
    try {
      await logoutAndReset();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ erro: String(err.message || err) });
    }
  });

  const server = createServer(app);

  // WebSocket: empurra status/qr em tempo real. Token vem na query
  // (?token=) porque o navegador nao envia headers no handshake do WS;
  // mas quem conecta aqui e o servidor Next, nao o browser.
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, "http://localhost");
    if (TOKEN && url.searchParams.get("token") !== TOKEN) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws));
  });

  wss.on("connection", (ws) => {
    // Estado atual assim que conecta.
    const s = getStatus();
    ws.send(JSON.stringify({ type: "status", status: s.status, since: s.since }));
    if (s.qr) ws.send(JSON.stringify({ type: "qr", qr: s.qr }));

    const onStatus = (status) => {
      const cur = getStatus();
      ws.send(JSON.stringify({ type: "status", status, since: cur.since }));
    };
    const onQr = (qr) => ws.send(JSON.stringify({ type: "qr", qr }));

    wa.on("status", onStatus);
    wa.on("qr", onQr);

    ws.on("close", () => {
      wa.off("status", onStatus);
      wa.off("qr", onQr);
    });
  });

  server.listen(PORT, () => {
    console.log(`API interna ouvindo na porta ${PORT}`);
  });

  return server;
}
