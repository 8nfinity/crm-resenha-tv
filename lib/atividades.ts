/**
 * Utilidades de atividades usadas pelo painel do lead e pelo calendário.
 *
 * Sem banco aqui: roda no navegador. As datas são formatadas no fuso de quem
 * está vendo — um follow-up "às 9h" é 9h no relógio de quem vai ligar.
 */

export const TIPOS_ATIVIDADE = {
  FOLLOW_UP: "Follow-up",
  MEETING: "Reunião",
  CALL: "Ligação",
  PROPOSAL: "Proposta",
  OTHER: "Outro",
} as const;

export type TipoAtividade = keyof typeof TIPOS_ATIVIDADE;

export function rotuloTipo(tipo: string): string {
  return TIPOS_ATIVIDADE[tipo as TipoAtividade] ?? tipo;
}

/** Cor de cada tipo fixo — como as "agendas" do Google: bate o olho e sabe o que é. */
export const COR_TIPO: Record<TipoAtividade, string> = {
  FOLLOW_UP: "#46c22d",
  MEETING: "#5eb8ff",
  CALL: "#a78bfa",
  PROPOSAL: "#f2d417",
  OTHER: "#94a3b8",
};

/** Tipo criado por você ("Avaliação", "Retorno"). */
export type TipoProprio = { id: string; name: string; color: string };

/**
 * Uma chave só para os tipos fixos e os seus: "FOLLOW_UP" ou "k:<id>".
 * Na atividade, o tipo próprio fica em `kindId` (com `type` = OTHER).
 */
export function chaveDoTipo(a: { type: string; kindId?: string | null }): string {
  return a.kindId ? `k:${a.kindId}` : a.type;
}

/** O que gravar para uma chave: o tipo fixo, ou OTHER + o tipo próprio. */
export function tipoDaChave(chave: string): { type: TipoAtividade; kindId: string | null } {
  if (chave.startsWith("k:")) return { type: "OTHER", kindId: chave.slice(2) };
  return { type: (chave in TIPOS_ATIVIDADE ? chave : "OTHER") as TipoAtividade, kindId: null };
}

/** Todas as opções na ordem dos botões: os fixos (menos "Outro"), os seus, e "Outro" por último. */
export function opcoesDeTipo(proprios: TipoProprio[]): { chave: string; nome: string; cor: string; proprio: boolean }[] {
  const fixos = (Object.keys(TIPOS_ATIVIDADE) as TipoAtividade[]).map((t) => ({
    chave: t as string,
    nome: TIPOS_ATIVIDADE[t] as string,
    cor: COR_TIPO[t],
    proprio: false,
  }));
  return [
    ...fixos.filter((f) => f.chave !== "OTHER"),
    ...proprios.map((p) => ({ chave: `k:${p.id}`, nome: p.name, cor: p.color, proprio: true })),
    ...fixos.filter((f) => f.chave === "OTHER"),
  ];
}

/** Nome do tipo de uma chave; tipo próprio que foi apagado volta a ser "Outro". */
export function rotuloDaChave(chave: string, proprios: TipoProprio[]): string {
  if (chave.startsWith("k:")) return proprios.find((p) => `k:${p.id}` === chave)?.name ?? TIPOS_ATIVIDADE.OTHER;
  return rotuloTipo(chave);
}

export function corDaChave(chave: string, proprios: TipoProprio[]): string {
  if (chave.startsWith("k:")) return proprios.find((p) => `k:${p.id}` === chave)?.color ?? COR_TIPO.OTHER;
  return COR_TIPO[chave as TipoAtividade] ?? COR_TIPO.OTHER;
}

/** "29/09/2026 às 14:32" */
export function dataHora(iso: string | Date): string {
  const d = new Date(iso);
  const data = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  return `${data} às ${hora(d)}`;
}

/** "qua., 01/10 às 09:00" — para compromissos, onde o dia da semana ajuda. */
export function diaSemanaHora(iso: string | Date): string {
  const d = new Date(iso);
  const dia = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  return `${dia} às ${hora(d)}`;
}

/** "09:00" */
export function hora(iso: string | Date): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** Chave do dia no fuso local: "2026-09-29". Serve para agrupar no calendário. */
export function chaveDia(iso: string | Date): string {
  const d = new Date(iso);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dia}`;
}

export type SituacaoAtividade = "feita" | "atrasada" | "hoje" | "agendada" | "sem-data";

export function situacao(
  a: { dueAt: string | null; doneAt: string | null },
  agora = new Date(),
): SituacaoAtividade {
  if (a.doneAt) return "feita";
  if (!a.dueAt) return "sem-data";
  const prazo = new Date(a.dueAt);
  if (prazo < agora) return "atrasada";
  if (chaveDia(prazo) === chaveDia(agora)) return "hoje";
  return "agendada";
}

/**
 * O ícone de atividades no card do lead, como no Pipedrive:
 *   atrasada  vermelho — tem atividade em aberto com o prazo vencido
 *   hoje      verde    — a próxima é hoje (e nada atrasado)
 *   futura    cinza    — a próxima é num outro dia (ou não tem data)
 *   nenhuma   amarelo  — nada marcado para este lead
 *
 * `proxima` é a de prazo mais antigo: se alguma está atrasada, é ela.
 */
export type SinalAtividades = "atrasada" | "hoje" | "futura" | "nenhuma";

export function sinalDoLead(
  proxima: { dueAt: string | null } | null,
  agora = new Date(),
): SinalAtividades {
  if (!proxima) return "nenhuma";
  const s = situacao({ dueAt: proxima.dueAt, doneAt: null }, agora);
  if (s === "atrasada") return "atrasada";
  if (s === "hoje") return "hoje";
  return "futura";
}

/** Valor inicial do campo de data: amanhã, 09:00 — o follow-up mais comum. */
export function sugestaoDePrazo(): { data: string; hora: string } {
  const amanha = new Date();
  amanha.setDate(amanha.getDate() + 1);
  return { data: chaveDia(amanha), hora: "09:00" };
}

/**
 * Junta os campos de data e hora do formulário num instante ISO.
 * `new Date("2026-10-01T09:00")` é interpretado no fuso LOCAL — exatamente o
 * que quem digitou quis dizer.
 */
export function juntarDataHora(data: string, horaStr: string): string | null {
  if (!data) return null;
  const d = new Date(`${data}T${horaStr || "09:00"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Duração padrão de um compromisso novo, em minutos. */
export const DURACAO_PADRAO_MIN = 30;

/** Hora de fim sugerida: o início + 30 min ("09:00" → "09:30"). Em ISO. */
export function fimPadrao(inicioISO: string, minutos = DURACAO_PADRAO_MIN): string {
  return new Date(new Date(inicioISO).getTime() + minutos * 60_000).toISOString();
}

/** O fim vale? Sem fim sempre vale; com fim, precisa ser depois do início. */
export function fimValido(inicioISO: string | null, fimISO: string | null): boolean {
  if (!fimISO) return true;
  if (!inicioISO) return false;
  return new Date(fimISO).getTime() > new Date(inicioISO).getTime();
}

/**
 * O período do compromisso para leitura:
 *   "qui., 24/12 às 14:00"               (só início)
 *   "qui., 24/12 às 14:00 – 15:30"       (mesmo dia)
 *   "qui., 24/12 às 14:00 – sex., 25/12 às 10:00"  (termina em outro dia)
 */
export function formatarPeriodo(inicioISO: string | Date, fimISO?: string | Date | null): string {
  const inicio = diaSemanaHora(inicioISO);
  if (!fimISO) return inicio;
  const fim = new Date(fimISO);
  if (fim.getTime() <= new Date(inicioISO).getTime()) return inicio;
  return chaveDia(inicioISO) === chaveDia(fim) ? `${inicio} – ${hora(fim)}` : `${inicio} – ${diaSemanaHora(fim)}`;
}

/** Os quatro campos do formulário de período: data e hora do início, hora e data do fim. */
export type Periodo = { data: string; hora: string; fimHora: string; fimData: string };

/** "14:30" no fuso local, no formato do <input type="time">. */
function horaInput(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Período do formulário a partir de uma atividade; sem início, usa o padrão dado. */
export function periodoInicial(
  inicioISO: string | null | undefined,
  fimISO: string | null | undefined,
  padrao: { data: string; hora: string },
): Periodo {
  if (!inicioISO) return { data: padrao.data, hora: padrao.hora, fimHora: "", fimData: padrao.data };
  const ini = new Date(inicioISO);
  const fim = fimISO ? new Date(fimISO) : null;
  return {
    data: chaveDia(ini),
    hora: horaInput(ini),
    fimHora: fim ? horaInput(fim) : "",
    fimData: fim ? chaveDia(fim) : chaveDia(ini),
  };
}

/**
 * Do formulário para o que a API recebe. Sem hora de fim, não há fim. Fim que
 * não vem depois do início devolve o erro em português, para a tela mostrar.
 */
export function periodoParaISO(p: Periodo): { dueAt: string | null; endAt: string | null; erro: string | null } {
  const dueAt = juntarDataHora(p.data, p.hora);
  if (!p.fimHora) return { dueAt, endAt: null, erro: null };
  const endAt = dueAt ? juntarDataHora(p.fimData || p.data, p.fimHora) : null;
  if (dueAt && endAt && !fimValido(dueAt, endAt)) return { dueAt, endAt: null, erro: "O fim precisa ser depois do início." };
  return { dueAt, endAt, erro: null };
}

/**
 * Mudou o início: o fim anda junto, mantendo a duração (30 min se o fim atual
 * não faz sentido). Sem hora de fim, a data do fim só acompanha a do início.
 */
export function moverInicio(atual: Periodo, novo: { data: string; hora: string }): Periodo {
  if (!atual.fimHora) return { ...atual, ...novo, fimData: novo.data };
  const antes = juntarDataHora(atual.data, atual.hora);
  const fimAntes = juntarDataHora(atual.fimData || atual.data, atual.fimHora);
  const depois = juntarDataHora(novo.data, novo.hora);
  if (!depois) return { ...atual, ...novo };
  const minutos = antes && fimAntes ? duracaoMin(antes, fimAntes) ?? DURACAO_PADRAO_MIN : DURACAO_PADRAO_MIN;
  const fim = new Date(fimPadrao(depois, minutos));
  return { ...novo, fimHora: horaInput(fim), fimData: chaveDia(fim) };
}

/** Duração em minutos entre início e fim; nula sem fim (ou fim inválido). */
export function duracaoMin(inicioISO: string | Date | null, fimISO: string | Date | null | undefined): number | null {
  if (!inicioISO || !fimISO) return null;
  const min = (new Date(fimISO).getTime() - new Date(inicioISO).getTime()) / 60_000;
  return min > 0 ? min : null;
}

/**
 * Número de cada follow-up do lead: 1º, 2º, 3º…
 *
 * A ordem é a do momento do follow-up — o prazo; sem prazo, quando foi feito;
 * sem nenhum dos dois, quando foi criado. Assim um follow-up agendado para
 * antes de outro já marcado entra na frente dele, como na vida real.
 * Recebe as atividades de UM lead; as que não são follow-up ficam de fora.
 */
export function numerarFollowUps(
  atividades: {
    id: string;
    type: string;
    dueAt: string | Date | null;
    doneAt: string | Date | null;
    createdAt: string | Date;
  }[],
): Map<string, number> {
  const momento = (a: (typeof atividades)[number]) => new Date(a.dueAt ?? a.doneAt ?? a.createdAt).getTime();
  const ordenados = atividades
    .filter((a) => a.type === "FOLLOW_UP")
    .sort((a, b) => momento(a) - momento(b) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return new Map(ordenados.map((a, i) => [a.id, i + 1]));
}

/** "3º follow-up" */
export function ordinalFollowUp(n: number): string {
  return `${n}º follow-up`;
}

/**
 * Tipo da atividade, com o número quando é follow-up: "2º follow-up", "Reunião".
 * `nomeProprio`: o nome do tipo criado por você, quando a atividade tem um.
 */
export function rotuloTipoNumerado(tipo: string, numero?: number | null, nomeProprio?: string | null): string {
  if (nomeProprio) return nomeProprio;
  return tipo === "FOLLOW_UP" && numero ? ordinalFollowUp(numero) : rotuloTipo(tipo);
}

/** Nome da atividade para listas: o título, ou o tipo numerado. */
export function nomeDaAtividade(a: {
  title: string | null;
  type: string;
  numero?: number | null;
  tipoNome?: string | null;
}): string {
  return a.title?.trim() || rotuloTipoNumerado(a.type, a.numero, a.tipoNome);
}
