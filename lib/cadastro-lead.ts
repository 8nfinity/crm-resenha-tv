/**
 * Cadastro manual de lead (botão "Novo lead" do funil). Puro — testado em
 * tests/cadastro-lead.test.ts.
 */

/** Origens oferecidas no formulário; "Outro" deixa escrever. */
export const ORIGENS = ["Instagram", "Indicação", "Site", "Evento", "WhatsApp", "Ligação", "Facebook", "Google"] as const;

/**
 * O telefone digitado, no formato do WhatsApp: só dígitos, com o 55 do
 * Brasil quando a pessoa não pôs. Aceita "(51) 98540-9366", "51985409366",
 * "+55 51 98540-9366". Número de outro país precisa vir com o "+".
 * Inválido → null.
 */
export function normalizarTelefone(digitado: string): string | null {
  const texto = digitado.trim();
  const digitos = texto.replace(/\D/g, "");
  if (texto.startsWith("+")) return digitos.length >= 10 && digitos.length <= 15 ? digitos : null;
  // Brasil: DDD + 8 ou 9 dígitos, com ou sem o 55 na frente.
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith("55")) return digitos;
  return null;
}

/** E-mail com cara de e-mail (o resto quem confere é quem manda o e-mail). */
export function emailValido(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
}

/** "R$ 2.500,50", "2500,50", "2.500" → 2500.5. Vazio → null; inválido → NaN. */
export function lerValor(digitado: string): number | null {
  const t = digitado.replace(/[R$\s]/g, "");
  if (!t) return null;
  // Formato brasileiro: ponto separa milhar, vírgula separa centavos.
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/\.(?=\d{3}(\D|$))/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
}

/** Tipos de telefone e de e-mail oferecidos no cadastro (como no Pipedrive). */
export const TIPOS_TELEFONE = ["Celular", "Comercial", "Casa", "Outro"] as const;
export const TIPOS_EMAIL = ["Comercial", "Casa", "Outro"] as const;

/** Telefone ou e-mail com o seu tipo, como fica guardado no lead. */
export type ContatoRotulado = { valor: string; tipo: string };

/**
 * Lead sem telefone: o contato precisa de um identificador único mesmo assim.
 * Este nunca coincide com um JID do WhatsApp, então a conversa não cai nele
 * por engano; o telefone dá lugar a um JID de verdade quando houver.
 */
export function jidManual(id: string): string {
  return `manual:${id}@crm.manual`;
}

export function ehJidManual(waJid: string): boolean {
  return waJid.startsWith("manual:");
}

/** "70" → 70; vazio → null; fora de 0–100 ou não inteiro → NaN. */
export function lerProbabilidade(digitado: string): number | null {
  const t = digitado.replace(/[%\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : Number.NaN;
}

/**
 * "2026-12-31" → meio-dia UTC desse dia. Meio-dia para o dia não escorregar
 * quando a data for mostrada em outro fuso. Inválido → null.
 */
export function dataDeFechamento(texto: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const d = new Date(`${texto}T12:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Só as linhas preenchidas, sem espaços nas pontas. */
export function linhasPreenchidas(linhas: ContatoRotulado[]): ContatoRotulado[] {
  return linhas.map((l) => ({ valor: l.valor.trim(), tipo: l.tipo })).filter((l) => l.valor);
}
