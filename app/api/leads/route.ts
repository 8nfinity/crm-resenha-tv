import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { upsertContact } from "@/lib/ingest";
import { createDealForContact, moveDealToStage, recalculateScore } from "@/lib/deals";
import { avisarMudanca } from "@/lib/eventos";
import { usuarioAtual } from "@/lib/auth/usuario";
import { dataDeFechamento, emailValido, jidManual, linhasPreenchidas, normalizarTelefone } from "@/lib/cadastro-lead";
import { responsavelValido } from "@/lib/equipe";

export const runtime = "nodejs";

const linha = z.object({ valor: z.string().trim().max(160), tipo: z.string().trim().max(30).default("Outro") });

const schema = z.object({
  /** Título do negócio (obrigatório). */
  titulo: z.string().trim().min(1).max(160),
  /** Organização (obrigatória). */
  organizacao: z.string().trim().min(1).max(120),
  /** Pessoa de contato. */
  pessoa: z.string().trim().max(120).optional().default(""),
  telefones: z.array(linha).max(10).optional().default([]),
  emails: z.array(linha).max(10).optional().default([]),
  valor: z.number().min(0).max(1_000_000_000).nullable().optional(),
  /** Chance de fechar, de 0 a 100. */
  probabilidade: z.number().int().min(0).max(100).nullable().optional(),
  /** Data de fechamento esperada, "AAAA-MM-DD". */
  fechamentoEsperado: z.string().trim().optional().default(""),
  /** Canal de origem. */
  origem: z.string().trim().max(60).optional().default(""),
  observacao: z.string().trim().max(5000).optional().default(""),
  /** Coluna onde o lead entra (define o funil). */
  stageId: z.string().min(1),
  /** Número de WhatsApp do CRM a que o contato pertence; sem ele, o primeiro. */
  accountId: z.string().min(1).optional(),
  /** Pessoa do time responsável pelo lead. Vazio: ninguém. */
  ownerId: z.string().nullable().optional(),
});

/**
 * Cadastra um lead à mão (botão "Novo lead" do funil).
 *
 * Só o título e a organização são obrigatórios. Com telefone, o contato fica
 * ligado a um número de WhatsApp do CRM, como os que chegam sozinhos: quando a
 * pessoa mandar mensagem, a conversa cai neste mesmo card. Telefone que já é
 * lead não vira outro card — a resposta aponta o existente. Sem telefone, o
 * lead nasce com um contato próprio, sem WhatsApp.
 */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Preencha o título, a organização e a coluna." }, { status: 400 });
  const d = parsed.data;

  const telefonesDigitados = linhasPreenchidas(d.telefones);
  const telefones = [];
  for (const t of telefonesDigitados) {
    const normal = normalizarTelefone(t.valor);
    if (!normal) {
      return NextResponse.json({ error: `Telefone inválido: ${t.valor}. Use DDD + número, ex.: (51) 98540-9366. De outro país, com +.` }, { status: 400 });
    }
    telefones.push({ normal, tipo: t.tipo });
  }
  const emails = linhasPreenchidas(d.emails);
  const ruim = emails.find((e) => !emailValido(e.valor));
  if (ruim) return NextResponse.json({ error: `E-mail inválido: ${ruim.valor}.` }, { status: 400 });
  let fechamento: Date | null = null;
  if (d.fechamentoEsperado) {
    fechamento = dataDeFechamento(d.fechamentoEsperado);
    if (!fechamento) return NextResponse.json({ error: "Data de fechamento inválida." }, { status: 400 });
  }

  const [coluna, conta, usuario, ownerId] = await Promise.all([
    prisma.stage.findUnique({ where: { id: d.stageId }, select: { id: true } }),
    d.accountId
      ? prisma.whatsAppAccount.findUnique({ where: { id: d.accountId }, select: { id: true } })
      : prisma.whatsAppAccount.findFirst({ orderBy: [{ status: "desc" }, { createdAt: "asc" }], select: { id: true } }),
    usuarioAtual(),
    responsavelValido(d.ownerId),
  ]);
  if (ownerId === false) return NextResponse.json({ error: "Essa pessoa não está mais no CRM." }, { status: 400 });
  if (!coluna) return NextResponse.json({ error: "Coluna não encontrada." }, { status: 400 });
  if (!conta) return NextResponse.json({ error: "Conecte um número de WhatsApp antes de cadastrar leads." }, { status: 400 });

  // O primeiro telefone é o do WhatsApp; os outros ficam só como registro.
  const principal = telefones[0]?.normal ?? null;
  let contato;
  if (principal) {
    contato = await upsertContact({ accountId: conta.id, waJid: `${principal}@s.whatsapp.net` });
    if (contato.ignoredAt) {
      return NextResponse.json(
        { error: "Esse contato está na lista de ignorados (Configurações → Etiquetas). Tire de lá antes de cadastrar." },
        { status: 409 },
      );
    }
  } else {
    contato = await prisma.contact.create({
      data: { accountId: conta.id, waJid: jidManual(randomUUID()), isGroup: false },
    });
  }

  const existente = await prisma.deal.findUnique({ where: { contactId: contato.id }, select: { id: true, archivedAt: true } });
  if (existente && !existente.archivedAt) {
    return NextResponse.json({ error: "Esse telefone já é um lead no CRM.", dealId: existente.id }, { status: 409 });
  }

  await prisma.contact.update({
    where: { id: contato.id },
    data: {
      savedName: d.pessoa || d.organizacao,
      empresa: d.organizacao,
      ...(emails[0] ? { email: emails[0].valor } : {}),
    },
  });

  // Arquivado volta para o funil, na coluna escolhida; senão, lead novo nela.
  let dealId: string;
  if (existente) {
    await prisma.deal.update({ where: { id: existente.id }, data: { archivedAt: null } });
    await moveDealToStage(existente.id, coluna.id);
    dealId = existente.id;
  } else {
    dealId = (await createDealForContact(contato.id, coluna.id)).id;
  }

  await prisma.deal.update({
    where: { id: dealId },
    data: {
      title: d.titulo,
      ...(d.valor !== undefined && d.valor !== null ? { value: d.valor } : {}),
      ...(d.probabilidade !== undefined && d.probabilidade !== null ? { probability: d.probabilidade } : {}),
      ...(fechamento ? { expectedCloseAt: fechamento } : {}),
      ...(telefonesDigitados.length ? { telefones: telefonesDigitados } : {}),
      ...(emails.length ? { emails } : {}),
      ...(d.origem ? { origem: d.origem } : {}),
      ...(ownerId !== undefined ? { ownerId } : {}),
    },
  });
  await prisma.note.create({
    data: {
      dealId,
      body: [
        `Lead cadastrado à mão${usuario ? ` por ${usuario.name}` : ""}${existente ? " (estava arquivado e voltou ao funil)" : ""}.`,
        d.observacao,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  });

  await recalculateScore(dealId);
  avisarMudanca({ dealIds: [dealId], motivo: "funil" });
  return NextResponse.json({ dealId }, { status: 201 });
}
