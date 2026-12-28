import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ActivityType } from "@/lib/generated/prisma/client";
import { avisarMudanca } from "@/lib/eventos";
import { usuarioAtual } from "@/lib/auth/usuario";
import { responsavelValido } from "@/lib/equipe";
import { fimValido } from "@/lib/atividades";

const bodySchema = z.object({
  type: z.enum(["FOLLOW_UP", "MEETING", "CALL", "PROPOSAL", "OTHER"]),
  /** Tipo criado por você (ver /api/tipos-atividade). Com ele, o tipo gravado é OTHER. */
  kindId: z.string().min(1).optional(),
  title: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(5000).optional(),
  dueAt: z.iso.datetime().optional(),
  /** Fim do compromisso (precisa de dueAt e vir depois dele). */
  endAt: z.iso.datetime().optional(),
  doneAt: z.iso.datetime().optional(),
  /** Quem vai fazer. Sem o campo: o responsável pelo lead; nulo: quem criou. */
  assignedToId: z.string().nullable().optional(),
});

/**
 * Registra uma atividade. É daqui que saem os relatórios de follow-up e de
 * reuniões que o Claude responde — sem registro, não há métrica.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Dados inválidos", detail: parsed.error.issues },
      { status: 400 },
    );
  }

  const { type, kindId, title, notes, dueAt, endAt, doneAt } = parsed.data;
  if (endAt && !dueAt) return NextResponse.json({ error: "Para marcar o fim, escolha o início." }, { status: 400 });
  if (endAt && dueAt && !fimValido(dueAt, endAt)) {
    return NextResponse.json({ error: "O fim precisa ser depois do início." }, { status: 400 });
  }
  if (kindId && !(await prisma.activityKind.findUnique({ where: { id: kindId }, select: { id: true } }))) {
    return NextResponse.json({ error: "Esse tipo não existe mais" }, { status: 400 });
  }
  // Quem marcou recebe o lembrete por e-mail quando o lead não tem vendedor.
  // Sem sessão legível (chamada fora de uma requisição do navegador), cria sem autor.
  const autor = await usuarioAtual().catch(() => null);
  let assignedToId = await responsavelValido(parsed.data.assignedToId);
  if (assignedToId === false) return NextResponse.json({ error: "Essa pessoa não está mais no CRM." }, { status: 400 });
  if (assignedToId === undefined) {
    const deal = await prisma.deal.findUnique({ where: { id }, select: { ownerId: true } });
    assignedToId = deal?.ownerId ?? null;
  }

  const activity = await prisma.activity.create({
    data: {
      dealId: id,
      type: (kindId ? "OTHER" : type) as ActivityType,
      kindId: kindId ?? null,
      title,
      notes,
      dueAt: dueAt ? new Date(dueAt) : null,
      endAt: endAt ? new Date(endAt) : null,
      doneAt: doneAt ? new Date(doneAt) : null,
      createdById: autor?.id ?? null,
      assignedToId,
    },
  });

  // Calendário e agenda abertos em outra aba mostram a atividade nova na hora.
  avisarMudanca({ dealIds: [id], motivo: "atividade" });

  return NextResponse.json(activity, { status: 201 });
}
