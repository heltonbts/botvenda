import { google } from "googleapis";

const TIMEZONE = process.env.TIMEZONE || "America/Sao_Paulo";
const CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID || "primary";
const DURATION_MIN = parseInt(process.env.APPOINTMENT_DURATION_MIN || "30", 10);

// Usa Service Account. GOOGLE_APPLICATION_CREDENTIALS deve apontar para o
// arquivo JSON. O calendario precisa estar compartilhado com o e-mail da
// service account (permissao "Fazer alteracoes em eventos").
function getCalendar() {
  const auth = new google.auth.GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/calendar.events"],
  });
  return google.calendar({ version: "v3", auth });
}

const pad = (n) => String(n).padStart(2, "0");

// Janela como hora-de-parede no fuso configurado, sem depender do TZ do
// container. Parseamos como UTC ('Z') so para somar a duracao sem
// interferencia de fuso; o Google interpreta as strings via campo timeZone.
function janela(data, hora) {
  const base = new Date(`${data}T${hora}:00Z`);
  if (Number.isNaN(base.getTime())) {
    throw new Error(`Data/hora invalida: ${data} ${hora}`);
  }
  const fim = new Date(base.getTime() + DURATION_MIN * 60 * 1000);
  const inicioStr = `${data}T${hora}:00`;
  const fimStr =
    `${fim.getUTCFullYear()}-${pad(fim.getUTCMonth() + 1)}-${pad(fim.getUTCDate())}` +
    `T${pad(fim.getUTCHours())}:${pad(fim.getUTCMinutes())}:00`;
  return { inicioStr, fimStr };
}

// Reuniao de prospeccao: titulo "Reuniao prospeccao - {pizzaria}".
// data: "YYYY-MM-DD", hora: "HH:MM"
export async function criarEvento({
  pizzaria,
  responsavel,
  bairro,
  cidade,
  data,
  hora,
  telefone,
  observacao,
}) {
  const { inicioStr, fimStr } = janela(data, hora);
  const pizzaLabel = pizzaria || "pizzaria";

  const calendar = getCalendar();
  const res = await calendar.events.insert({
    calendarId: CALENDAR_ID,
    requestBody: {
      summary: `Reuniao prospeccao - ${pizzaLabel}`,
      description: [
        `Pizzaria: ${pizzaLabel}`,
        responsavel ? `Responsavel: ${responsavel}` : null,
        bairro ? `Bairro: ${bairro}` : null,
        cidade ? `Cidade: ${cidade}` : null,
        telefone ? `WhatsApp: ${telefone}` : null,
        observacao ? `Observacao: ${observacao}` : null,
        "Reuniao agendada pelo bot de prospeccao.",
      ]
        .filter(Boolean)
        .join("\n"),
      start: { dateTime: inicioStr, timeZone: TIMEZONE },
      end: { dateTime: fimStr, timeZone: TIMEZONE },
    },
  });

  return { id: res.data.id, link: res.data.htmlLink, inicio: inicioStr };
}
