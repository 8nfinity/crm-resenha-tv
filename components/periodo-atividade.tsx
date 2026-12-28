"use client";

import { X } from "lucide-react";
import { fimValido, juntarDataHora, moverInicio, type Periodo } from "@/lib/atividades";
import { cn } from "@/lib/utils";

function Rotulo({ mostrar, children }: { mostrar: boolean; children: string }) {
  return mostrar ? <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--color-muted)]">{children}</span> : null;
}

/**
 * Início e fim de um compromisso, como no Pipedrive:
 *   [data início] [hora início] – [hora fim] [data fim]
 * A hora do fim é opcional (vazia = só tem início). Mudar o início leva o fim
 * junto, mantendo a duração; a data do fim acompanha a do início enquanto você
 * não mexer nela. No celular, o fim desce para uma segunda linha.
 */
export function PeriodoAtividade({
  valor,
  onChange,
  campo,
  rotulos = false,
}: {
  valor: Periodo;
  onChange: (p: Periodo) => void;
  /** Classes do campo de texto do formulário onde o componente está. */
  campo: string;
  /** Mostra "Data / Hora" em cima de cada campo (formulários que usam rótulos). */
  rotulos?: boolean;
}) {
  const inicio = juntarDataHora(valor.data, valor.hora);
  const fim = valor.fimHora ? juntarDataHora(valor.fimData || valor.data, valor.fimHora) : null;
  const invalido = !!valor.fimHora && !fimValido(inicio, fim);

  const ajustarInicio = (data: string, hora: string) => onChange(moverInicio(valor, { data, hora }));

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-full gap-2 sm:basis-auto">
          <label className="min-w-0 flex-1">
            <Rotulo mostrar={rotulos}>Início</Rotulo>
            <input
              type="date"
              aria-label="Data de início"
              value={valor.data}
              onChange={(e) => ajustarInicio(e.target.value, valor.hora)}
              className={campo}
            />
          </label>
          <label className="w-28 shrink-0">
            <Rotulo mostrar={rotulos}>Hora</Rotulo>
            <input
              type="time"
              aria-label="Hora de início"
              value={valor.hora}
              onChange={(e) => ajustarInicio(valor.data, e.target.value)}
              className={campo}
            />
          </label>
        </div>

        <span className="hidden pb-2 text-[var(--color-muted)] sm:block" aria-hidden>
          –
        </span>

        <div className="flex min-w-0 flex-1 basis-full items-end gap-2 sm:basis-auto">
          <label className="w-28 shrink-0">
            <Rotulo mostrar={rotulos}>Fim</Rotulo>
            <input
              type="time"
              aria-label="Hora de fim"
              value={valor.fimHora}
              onChange={(e) => onChange({ ...valor, fimHora: e.target.value, fimData: valor.fimData || valor.data })}
              className={cn(campo, invalido && "border-[var(--color-hot)]")}
            />
          </label>
          {valor.fimHora && (
            <>
              <label className="min-w-0 flex-1">
                <Rotulo mostrar={rotulos}>Data do fim</Rotulo>
                <input
                  type="date"
                  aria-label="Data de fim"
                  value={valor.fimData}
                  onChange={(e) => onChange({ ...valor, fimData: e.target.value })}
                  className={cn(campo, invalido && "border-[var(--color-hot)]")}
                />
              </label>
              <button
                type="button"
                onClick={() => onChange({ ...valor, fimHora: "", fimData: valor.data })}
                aria-label="Tirar a hora de fim"
                title="Tirar a hora de fim"
                className="mb-1.5 grid size-7 shrink-0 place-items-center rounded-full text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
              >
                <X className="size-4" />
              </button>
            </>
          )}
        </div>
      </div>
      {invalido && <p className="mt-1 text-xs text-[var(--color-hot)]">O fim precisa ser depois do início.</p>}
    </div>
  );
}
