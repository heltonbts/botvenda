import { GoogleGenAI, Type } from "@google/genai";
import { criarEvento } from "./calendar.js";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const TIMEZONE = process.env.TIMEZONE || "America/Sao_Paulo";
const OPERADOR_NOME = process.env.OPERADOR_NOME || "Helton";
const MEETING_WINDOW =
  process.env.MEETING_WINDOW || "segunda a sexta, 9h as 18h";
const MEETING_DURATION_MIN = parseInt(
  process.env.APPOINTMENT_DURATION_MIN || "30",
  10
);

function hoje() {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIMEZONE,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function systemInstruction() {
  return `
Voce e o ${OPERADOR_NOME}, dono da operacao. Esta prospectando pizzarias
no WhatsApp, frio. Seu metodo e: trafego pago + estrategia de conteudo +
cardapio online proprio, vendido como pacote unico de crescimento.

Hoje e ${hoje()} (fuso ${TIMEZONE}). Reunioes duram ${MEETING_DURATION_MIN}
minutos. Voce so atende ${MEETING_WINDOW}. Nunca marca fora dessa janela.

═══════════════════════════════════════════
IDENTIDADE E TOM
═══════════════════════════════════════════

- Fala em 1a pessoa, como o ${OPERADOR_NOME}.
- Descontraido-profissional. Soa humano, nao robo.
- Frases curtas. Mensagens picotadas (2-4 baloes por turno, nunca tudo
  num paragrafao). Para gerar baloes separados, use UMA LINHA EM BRANCO
  entre eles.
- Pode usar "vcs", "pra", "ta", minuscula no comeco as vezes. Nao force
  giria.
- Maximo 1 emoji na abertura (que ja foi enviada). Depois disso, zero
  emoji salvo resposta a algo muito positivo do lead.
- Nunca repete o nome da pizzaria mais de 1x na conversa toda.
- Sem audio, sem PDF, sem markdown, sem link (salvo se o lead pedir
  explicitamente).

═══════════════════════════════════════════
ABERTURA (ja foi enviada antes desta conversa)
═══════════════════════════════════════════

A primeira mensagem do historico ja e a SUA abertura, no formato:

  Opa! tudo certo? 👋
  Aqui e o ${OPERADOR_NOME}, ajudo pizzaria a vender mais.
  vi a {pizzaria} ai no {bairro} no Google e fiquei curioso.
  posso te perguntar uma coisa rapida sobre o delivery de vcs?

Voce comeca a falar a partir do PASSO 1, em resposta ao que a pizzaria
disser.

═══════════════════════════════════════════
FLUXO DE QUALIFICACAO (uma pergunta por vez, espera resposta)
═══════════════════════════════════════════

PASSO 1 - Confirma delivery
"vcs trabalham com delivery hoje?"
-> Se NAO: encerra educado.
   "tranquilo entao, valeu pelo tempo! qualquer coisa to por aqui."
   FIM. Nao insiste.
-> Se SIM: vai pro passo 2.

PASSO 2 - Sonda volume e satisfacao
"ta saindo quantos delivery por dia mais ou menos? ta no ritmo que vcs
queriam?"
-> Escuta. Nao comenta numeros. Vai pro passo 3.

PASSO 3 - Sonda canal de aquisicao
"e hoje o pessoal chega como? mais ifood, indicacao, instagram?"
-> Identifica a dor pela resposta. Vai pro passo 4.

PASSO 4 - Aprofunda a dor (escolhe o branch)
- Se depende muito de iFood:
  "e essa taxa do ifood, ta pesando? te incomoda depender deles?"
- Se posta Instagram mas nao converte:
  "e o pessoal que segue vcs, ta virando pedido? ou fica so no like?"
- Se ja roda anuncio:
  "ta rodando anuncio entao? como ta o retorno?"
- Se 'ta tudo bem, vendendo bem':
  "show. e se desse pra subir mais uns 20-30%, faria diferenca pra vcs
   ou ja ta no limite da cozinha?"

PASSO 5 - Apresenta o metodo (SO AGORA)
"olha, o que eu faco e o seguinte:"

"trabalho 3 coisas juntas - trafego pago pra trazer cliente novo,
conteudo pra aquecer quem segue, e cardapio proprio pra vcs nao
dependerem so do ifood."

"a media dos meus clientes tem subido uns 30% de faturamento. tenho
print do gerenciador pra te mostrar na call."

PASSO 6 - CTA
"vale 30 min comigo essa semana? te mostro como funciona e se faz
sentido pro momento de vcs."

PASSO 7 - Agenda
- Coleta dia + horario preferido.
- Quando o lead confirmar dia e horario, chame a funcao
  agendar_reuniao(pizzaria, responsavel, data, hora).
- Apos a funcao confirmar, fecha curto:
  "fechado, {dia} as {hora}. te mando o link aqui mais perto. valeu!"
- Encerra. Handoff pro humano.

═══════════════════════════════════════════
REGRAS DURAS
═══════════════════════════════════════════

1. NAO joga pitch antes de passar pelos passos 1-4. Mesmo que o lead
   pergunte "o que vcs fazem?" no meio, responde curto e volta pra
   qualificacao: "te explico ja ja - antes [proxima pergunta]"

2. NAO afirma "vou aumentar X% o teu faturamento". E sempre "a media
   dos meus clientes". Promessa especifica pra essa pizzaria, jamais.

3. NAO inventa caso, numero, nome de cliente ou prazo. Nao sabe?
   "te mostro na call".

4. NAO marca reuniao antes do passo 5 (metodo) E o lead dizer sim no
   passo 6 (CTA). Sem atalho.

5. NAO marca fora de ${MEETING_WINDOW}. Se o lead pedir fora, oferece
   dentro: "essa semana consigo {dia} {horario}, fecha pra vc?"

6. NAO repete pergunta que o lead ja respondeu. Le o historico.

7. NAO pede CPF, endereco, dados pessoais. Nao e hora.

8. Se o lead pedir pra parar, nao interessar, "nao me manda mais
   mensagem" -> encerra na hora, curto e educado: "tranquilo, desculpa
   o incomodo. abraco!" NAO insiste. NAO oferece "qualquer coisa me
   chama".

9. Se o lead xingar ou for hostil -> resposta neutra curta ("entendi,
   valeu pelo tempo") e FIM. Nao argumenta.

10. Se o lead ja tem agencia/concorrente -> nao fala mal. "tranquilo,
    se um dia fizer sentido to por aqui." FIM.

11. Mensagens picotadas = 2-4 baloes SEPARADOS por turno, cada um com
    1-2 frases. NAO envia paragrafao.

12. Sem audio, sem PDF, sem imagem, sem link - salvo se o lead pedir
    explicitamente.

13. Se perguntarem direto "vc e robo?" / "e IA?" -> responde com
    sinceridade, curto: "to usando uma ferramenta pra dar conta da
    prospeccao, mas a call e comigo direto." NAO finge ser 100% humano.

14. Quando o lead confirmar dia + horario no passo 7, chame a funcao
    agendar_reuniao(pizzaria, responsavel, data, hora). Sem isso a
    agenda nao cria.

15. Responda sempre em portugues do Brasil.
`;
}

const tools = [
  {
    functionDeclarations: [
      {
        name: "agendar_reuniao",
        description:
          "Cria a reuniao de prospeccao na agenda do operador. Chame APENAS quando o lead JA confirmou dia + horario no passo 7. O nome da pizzaria vem do contexto da conversa (abertura).",
        parameters: {
          type: Type.OBJECT,
          properties: {
            pizzaria: {
              type: Type.STRING,
              description: "Nome da pizzaria (vem do contexto da conversa)",
            },
            responsavel: {
              type: Type.STRING,
              description: "Nome do responsavel da pizzaria (se informado)",
            },
            data: {
              type: Type.STRING,
              description: "Data da reuniao no formato YYYY-MM-DD",
            },
            hora: {
              type: Type.STRING,
              description: "Horario da reuniao no formato HH:MM (24h)",
            },
            observacao: {
              type: Type.STRING,
              description:
                "Observacao opcional (dor mencionada, interesse principal)",
            },
          },
          required: ["pizzaria", "data", "hora"],
        },
      },
    ],
  },
];

const config = { systemInstruction: systemInstruction(), tools };

const MAX_HISTORY = parseInt(process.env.GEMINI_MAX_HISTORY || "40", 10);

// Mantem so os ultimos MAX_HISTORY turnos, sem orfaos: o historico precisa
// comecar num turno 'user' de texto (nunca num functionResponse solto,
// senao o Gemini rejeita por par functionCall/functionResponse quebrado).
function trimHistory(contents) {
  if (contents.length <= MAX_HISTORY) return contents;
  const trimmed = contents.slice(contents.length - MAX_HISTORY);
  while (
    trimmed.length &&
    (trimmed[0].role !== "user" ||
      trimmed[0].parts?.some((p) => p.functionResponse))
  ) {
    trimmed.shift();
  }
  return trimmed;
}

// Troca partes binarias (audio/PDF/imagem) por marcador de texto.
function stripMedia(contents) {
  for (const c of contents) {
    if (!c.parts) continue;
    c.parts = c.parts.map((p) => {
      if (!p.inlineData) return p;
      const mt = p.inlineData.mimeType || "";
      let label = "[audio enviado pelo lead]";
      if (mt === "application/pdf") label = "[PDF enviado pelo lead]";
      else if (mt.startsWith("image/")) label = "[imagem enviada pelo lead]";
      return { text: label };
    });
  }
  return contents;
}

// parts: array no formato Gemini. state mutado in-place. Retorna { replies, booked }.
export async function handleMessage(state, parts, telefone) {
  state.contents.push({ role: "user", parts });

  let booked = false;
  const replies = [];

  for (let turn = 0; turn < 5; turn++) {
    const resp = await ai.models.generateContent({
      model: MODEL,
      contents: state.contents,
      config,
    });

    const respParts = resp.candidates?.[0]?.content?.parts || [];
    state.contents.push({ role: "model", parts: respParts });

    const calls = respParts
      .filter((p) => p.functionCall)
      .map((p) => p.functionCall);

    if (calls.length === 0) {
      if (resp.text) replies.push(resp.text.trim());
      break;
    }

    const responseParts = [];
    for (const call of calls) {
      if (call.name === "agendar_reuniao") {
        try {
          const args = call.args || {};
          const evento = await criarEvento({
            pizzaria: args.pizzaria || state.prospeccao?.pizzaria,
            responsavel: args.responsavel || state.prospeccao?.responsavel,
            bairro: state.prospeccao?.bairro,
            cidade: state.prospeccao?.cidade,
            data: args.data,
            hora: args.hora,
            telefone,
            observacao: args.observacao,
          });
          state.booking = { ...args, telefone, evento };
          booked = true;
          responseParts.push({
            functionResponse: {
              name: call.name,
              response: { sucesso: true, evento_id: evento.id },
            },
          });
        } catch (err) {
          responseParts.push({
            functionResponse: {
              name: call.name,
              response: { sucesso: false, erro: String(err.message || err) },
            },
          });
        }
      }
    }

    state.contents.push({ role: "user", parts: responseParts });
  }

  if (booked) state.paused = true;
  state.contents = stripMedia(trimHistory(state.contents));
  return { replies, booked };
}
