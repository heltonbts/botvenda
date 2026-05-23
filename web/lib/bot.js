// Acesso a API interna do bot (rede interna do Docker). O token NUNCA
// chega ao navegador: so o servidor Next usa.
export const BOT_URL = process.env.BOT_API_URL || "http://localhost:8080";
export const BOT_TOKEN = process.env.INTERNAL_API_TOKEN || "";

export function botHeaders(extra = {}) {
  return {
    ...extra,
    ...(BOT_TOKEN ? { "X-Internal-Token": BOT_TOKEN } : {}),
  };
}
