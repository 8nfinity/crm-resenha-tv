"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { chaveDoTipo, periodoInicial, periodoParaISO, tipoDaChave } from "@/lib/atividades";
import { SeletorDeTipo, useTiposProprios } from "@/components/tipos-atividade";
import { SeletorDePessoa, useEquipe } from "@/components/equipe";
import { PeriodoAtividade } from "@/components/periodo-atividade";

export type AtividadeEditavel = {
  id: string;
  type: string;
  kindId?: string | null;
  title: string | null;
  notes?: string | null;
  dueAt: string | null;
  /** Fim do compromisso, quando tem. */
  endAt?: string | null;
  /** Quem vai fazer hoje (a pessoa atribuída ou, sem ela, quem criou). */
  responsavel?: { id: string; nome: string } | null;
};

/**
 * Editar uma atividade já criada: tipo, título, data, hora e anotações. O
 * mesmo formulário no painel do lead e no Calendário. Remarcar faz o lembrete
 * valer de novo para o horário novo.
 */
export function EditarAtividade({
  atividade,
  onSalvo,
  onCancelar,
}: {
  atividade: AtividadeEditavel;
  onSalvo: () => void;
  onCancelar: () => void;
}) {
  const { proprios, recarregar } = useTiposProprios();
  const [tipo, setTipo] = useState(chaveDoTipo(atividade));
  const [titulo, setTitulo] = useState(atividade.title ?? "");
  const [notas, setNotas] = useState(atividade.notes ?? "");
  // Atividade sem data (registrada como feita): o formulário abre vazio, e só vira prazo se você escolher uma data.
  const [periodo, setPeriodo] = useState(() => ({
    ...periodoInicial(atividade.dueAt, atividade.endAt, { data: "", hora: "09:00" }),
  }));
  const equipe = useEquipe();
  const [responsavel, setResponsavel] = useState(atividade.responsavel?.id ?? "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const { dueAt, endAt, erro: erroPeriodo } = periodoParaISO(periodo);
    if (erroPeriodo) return setErro(erroPeriodo);
    setSalvando(true);
    setErro(null);
    const { type, kindId } = tipoDaChave(tipo);
    const res = await fetch(`/api/activities/${atividade.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type,
        kindId,
        title: titulo.trim() || null,
        notes: notas.trim() || null,
        // Sem data: a atividade fica "sem data" (vale para o que foi registrado como feito).
        dueAt: periodo.data ? dueAt : null,
        // Sem hora de fim (ou sem data), o fim some.
        endAt: periodo.data ? endAt : null,
        // Só manda se mudou: quem nunca foi atribuído continua "quem criou".
        ...(responsavel !== (atividade.responsavel?.id ?? "") ? { assignedToId: responsavel || null } : {}),
      }),
    }).catch(() => null);
    setSalvando(false);
    if (!res?.ok) return setErro("Não deu para salvar. Tente de novo.");
    onSalvo();
  }

  const campo =
    "w-full rounded-md border bg-[var(--color-surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]";

  return (
    <form onSubmit={salvar} className="flex flex-col gap-2">
      <SeletorDeTipo valor={tipo} onChange={setTipo} proprios={proprios} onMudouTipos={recarregar} />
      <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Título (opcional)" maxLength={200} className={campo} />
      <PeriodoAtividade valor={periodo} onChange={setPeriodo} campo={campo} rotulos />
      <label>
        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--color-muted)]">Responsável</span>
        <SeletorDePessoa
          valor={responsavel}
          onChange={setResponsavel}
          pessoas={equipe.pessoas}
          atual={atividade.responsavel}
          rotuloVazio="Quem criou a atividade"
          className={campo}
        />
      </label>
      <textarea
        value={notas}
        onChange={(e) => setNotas(e.target.value)}
        placeholder="Anotações (opcional)"
        rows={2}
        maxLength={5000}
        className={`${campo} resize-y`}
      />
      {erro && <p className="text-xs text-[var(--color-hot)]">{erro}</p>}
      <div className="flex gap-2">
        <button
          disabled={salvando}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[var(--color-ink)] px-3 py-2 text-sm font-semibold text-[var(--color-on-ink)] disabled:opacity-50"
        >
          {salvando && <Loader2 className="size-4 animate-spin" />}
          Salvar alterações
        </button>
        <button type="button" onClick={onCancelar} className="rounded-md border px-3 py-2 text-sm text-[var(--color-muted)] hover:text-[var(--color-text)]">
          Cancelar
        </button>
      </div>
    </form>
  );
}
