"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Loader2, Plus, UserRound, X } from "lucide-react";
import {
  ORIGENS,
  TIPOS_EMAIL,
  TIPOS_TELEFONE,
  dataDeFechamento,
  emailValido,
  lerProbabilidade,
  lerValor,
  linhasPreenchidas,
  normalizarTelefone,
  type ContatoRotulado,
} from "@/lib/cadastro-lead";
import { cn } from "@/lib/utils";
import { SeletorDePessoa, useEquipe } from "@/components/equipe";

type Coluna = { id: string; pipelineId: string; name: string; isWon: boolean; isLost: boolean };
type Funil = { id: string; name: string };

const campo =
  "w-full rounded-md border bg-[var(--color-surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]";

/**
 * Botão "+ Lead" do funil (como o "+ Negócio" do Pipedrive) e a janela de
 * cadastro, no mesmo desenho: o negócio à esquerda e a pessoa (telefones e
 * e-mails) à direita. Só o título e a organização são obrigatórios.
 */
export function NovoLead({
  funis,
  funilAtualId,
  colunas,
  contas,
}: {
  funis: Funil[];
  /** Funil aberto na tela: é onde o lead entra, salvo se o usuário trocar. */
  funilAtualId: string;
  /** Colunas de TODOS os funis. */
  colunas: Coluna[];
  /** Números de WhatsApp do CRM; com mais de um, dá para escolher. */
  contas: { id: string; nome: string }[];
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button
        onClick={() => setAberto(true)}
        className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-ink)] px-3 py-1.5 text-sm font-semibold text-[var(--color-on-ink)] hover:bg-[var(--color-ink-2)]"
      >
        <Plus className="size-4" strokeWidth={2.5} /> Lead
      </button>
      {aberto && <Formulario funis={funis} funilAtualId={funilAtualId} colunas={colunas} contas={contas} onFechar={() => setAberto(false)} />}
    </>
  );
}

function Formulario({
  funis,
  funilAtualId,
  colunas,
  contas,
  onFechar,
}: {
  funis: Funil[];
  funilAtualId: string;
  colunas: Coluna[];
  contas: { id: string; nome: string }[];
  onFechar: () => void;
}) {
  const router = useRouter();
  const [pessoa, setPessoa] = useState("");
  const [organizacao, setOrganizacao] = useState("");
  const [titulo, setTitulo] = useState("");
  const [valor, setValor] = useState("");
  const [funilId, setFunilId] = useState(funilAtualId);
  // Etapas em andamento do funil escolhido (Ganho/Perdido não são etapa de entrada).
  const etapas = useMemo(() => {
    const doFunil = colunas.filter((c) => c.pipelineId === funilId);
    const abertas = doFunil.filter((c) => !c.isWon && !c.isLost);
    return abertas.length ? abertas : doFunil;
  }, [colunas, funilId]);
  const [stageId, setStageId] = useState(etapas[0]?.id ?? "");
  const [probabilidade, setProbabilidade] = useState("");
  const [fechamento, setFechamento] = useState("");
  const [origem, setOrigem] = useState("");
  const [outraOrigem, setOutraOrigem] = useState("");
  const [accountId, setAccountId] = useState(contas[0]?.id ?? "");
  const [observacao, setObservacao] = useState("");
  const [telefones, setTelefones] = useState<ContatoRotulado[]>([{ valor: "", tipo: TIPOS_TELEFONE[0] }]);
  const [emails, setEmails] = useState<ContatoRotulado[]>([{ valor: "", tipo: TIPOS_EMAIL[0] }]);
  const equipe = useEquipe();
  // Começa com quem está cadastrando; dá para trocar ou deixar sem ninguém.
  const [responsavel, setResponsavel] = useState<string | null>(null);
  const ownerId = responsavel ?? equipe.eu ?? "";
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [existente, setExistente] = useState<string | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onFechar]);

  function trocarFunil(id: string) {
    setFunilId(id);
    const primeira = colunas.filter((c) => c.pipelineId === id && !c.isWon && !c.isLost)[0] ?? colunas.find((c) => c.pipelineId === id);
    setStageId(primeira?.id ?? "");
  }

  // Avisos enquanto digita, antes de mandar ao servidor.
  const valorNum = lerValor(valor);
  const valorOk = valorNum === null || !Number.isNaN(valorNum);
  const probNum = lerProbabilidade(probabilidade);
  const probOk = probNum === null || !Number.isNaN(probNum);
  const fechamentoOk = !fechamento || dataDeFechamento(fechamento) !== null;
  const fonesOk = telefones.map((t) => !t.valor.trim() || normalizarTelefone(t.valor) !== null);
  const emailsOk = emails.map((e) => !e.valor.trim() || emailValido(e.valor));
  const tudoOk = valorOk && probOk && fechamentoOk && fonesOk.every(Boolean) && emailsOk.every(Boolean);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!titulo.trim() || !organizacao.trim()) return setErro("Título e organização são obrigatórios.");
    if (!stageId) return setErro("Este funil não tem etapas. Crie uma coluna antes.");
    if (!tudoOk) return setErro("Confira os campos marcados em vermelho.");
    setSalvando(true);
    setErro(null);
    setExistente(null);
    const res = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        titulo,
        organizacao,
        pessoa,
        telefones: linhasPreenchidas(telefones),
        emails: linhasPreenchidas(emails),
        valor: valorNum,
        probabilidade: probNum,
        fechamentoEsperado: fechamento,
        origem: origem === "Outro" ? outraOrigem : origem,
        observacao,
        stageId,
        ownerId: ownerId || null,
        ...(accountId ? { accountId } : {}),
      }),
    }).catch(() => null);
    setSalvando(false);
    const corpo = await res?.json().catch(() => null);
    if (!res?.ok) {
      setErro(corpo?.error ?? "Não deu para cadastrar. Tente de novo.");
      if (corpo?.dealId) setExistente(corpo.dealId);
      return;
    }
    onFechar();
    // Abre o lead novo (o funil já recebe o card pelo "Ao vivo").
    router.push(`/funil?lead=${encodeURIComponent(corpo.dealId)}`);
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-0 sm:p-4" onClick={onFechar}>
      <form
        onSubmit={salvar}
        onClick={(e) => e.stopPropagation()}
        className="glass-forte flex h-full w-full flex-col overflow-hidden sm:h-auto sm:max-h-[92vh] sm:max-w-3xl sm:rounded-lg"
      >
        <div className="flex items-center justify-between border-b px-5 py-3">
          <h2 className="text-base font-bold">Adicionar negócio</h2>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded-md p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-surface-2)]">
            <X className="size-4" />
          </button>
        </div>

        <div className="scroll-thin grid flex-1 gap-x-8 gap-y-5 overflow-y-auto px-5 py-4 md:grid-cols-2">
          {/* Esquerda: o negócio. */}
          <div className="space-y-3">
            <Campo rotulo="Pessoa de contato">
              <Icone icone={UserRound}>
                <input value={pessoa} onChange={(e) => setPessoa(e.target.value)} maxLength={120} placeholder="Nome da pessoa" className={cn(campo, "pl-9")} />
              </Icone>
            </Campo>
            <Campo rotulo="Organização *">
              <Icone icone={Building2}>
                <input
                  autoFocus
                  value={organizacao}
                  onChange={(e) => setOrganizacao(e.target.value)}
                  maxLength={120}
                  placeholder="Nome da empresa ou negócio"
                  className={cn(campo, "pl-9")}
                />
              </Icone>
            </Campo>
            <Campo rotulo="Título *">
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={160} placeholder="Ex.: Pacote de patrocínio 2027" className={campo} />
            </Campo>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Campo rotulo="Valor" erro={!valorOk ? "Valor inválido." : undefined}>
                <input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="Ex.: 2.500,00" className={cn(campo, !valorOk && "border-[var(--color-hot)]")} />
              </Campo>
              <Campo rotulo="Moeda">
                <select disabled className={cn(campo, "w-40 opacity-80")} aria-label="Moeda">
                  <option>Real brasileiro</option>
                </select>
              </Campo>
            </div>
            <Campo rotulo="Funil">
              <select value={funilId} onChange={(e) => trocarFunil(e.target.value)} className={campo}>
                {funis.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </Campo>
            <div className="text-xs text-[var(--color-muted)]">
              <span className="mb-1 block font-semibold">Etapa do funil</span>
              <BarraDeEtapas etapas={etapas} escolhida={stageId} onEscolher={setStageId} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Probabilidade" erro={!probOk ? "De 0 a 100." : undefined}>
                <div className="relative">
                  <input
                    value={probabilidade}
                    onChange={(e) => setProbabilidade(e.target.value)}
                    inputMode="numeric"
                    placeholder="0"
                    className={cn(campo, "pr-8", !probOk && "border-[var(--color-hot)]")}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[var(--color-muted)]">%</span>
                </div>
              </Campo>
              <Campo rotulo="Data de fechamento esperada" erro={!fechamentoOk ? "Data inválida." : undefined}>
                <input type="date" value={fechamento} onChange={(e) => setFechamento(e.target.value)} className={cn(campo, !fechamentoOk && "border-[var(--color-hot)]")} />
              </Campo>
            </div>
            <Campo rotulo="Proprietário">
              <SeletorDePessoa valor={ownerId} onChange={setResponsavel} pessoas={equipe.pessoas} rotuloVazio="Sem proprietário" className={campo} />
            </Campo>
            <Campo rotulo="Canal de origem">
              <select value={origem} onChange={(e) => setOrigem(e.target.value)} className={campo}>
                <option value="">Não informado</option>
                {ORIGENS.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
                <option value="Outro">Outro…</option>
              </select>
              {origem === "Outro" && (
                <input value={outraOrigem} onChange={(e) => setOutraOrigem(e.target.value)} maxLength={60} placeholder="De onde veio?" className={cn(campo, "mt-2")} />
              )}
            </Campo>
            {contas.length > 1 && (
              <Campo rotulo="Número de WhatsApp">
                <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={campo}>
                  {contas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </Campo>
            )}
            <Campo rotulo="Observação">
              <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3} maxLength={5000} placeholder="O que ele quer, como chegou até vocês…" className={cn(campo, "resize-y")} />
            </Campo>
          </div>

          {/* Direita: a pessoa. */}
          <div className="space-y-4 md:border-l md:pl-8">
            <p className="flex items-center gap-3 text-[11px] font-extrabold uppercase tracking-wide text-[var(--color-muted)]">
              Pessoa
              <span className="h-px flex-1 bg-[var(--color-border)]" />
            </p>
            <Lista
              rotulo="Telefone"
              adicionar="Adicionar telefone"
              linhas={telefones}
              onChange={setTelefones}
              tipos={TIPOS_TELEFONE}
              novoTipo={TIPOS_TELEFONE[1]}
              ok={fonesOk}
              placeholder="(51) 98540-9366"
              inputMode="tel"
              erro="DDD + número. De outro país, com +."
              dica="O primeiro telefone liga o lead ao WhatsApp: as conversas dele caem neste card."
            />
            <Lista
              rotulo="E-mail"
              adicionar="Adicionar e-mail"
              linhas={emails}
              onChange={setEmails}
              tipos={TIPOS_EMAIL}
              novoTipo={TIPOS_EMAIL[0]}
              ok={emailsOk}
              placeholder="nome@empresa.com"
              inputMode="email"
              erro="E-mail inválido."
            />
          </div>
        </div>

        {erro && (
          <p className="mx-5 mb-2 rounded-md border border-[var(--color-hot)]/60 bg-[color-mix(in_srgb,var(--color-hot)_10%,transparent)] px-3 py-2 text-xs">
            {erro}
            {existente && (
              <button
                type="button"
                onClick={() => {
                  onFechar();
                  router.push(`/funil?lead=${encodeURIComponent(existente)}`);
                }}
                className="ml-2 font-semibold text-[var(--color-accent)] hover:underline"
              >
                Abrir o lead
              </button>
            )}
          </p>
        )}

        <div className="flex items-center gap-2 border-t px-5 py-3">
          <p className="hidden text-xs text-[var(--color-muted)] sm:block">Só título e organização são obrigatórios.</p>
          <button type="button" onClick={onFechar} className="ml-auto rounded-md border px-4 py-2 text-sm text-[var(--color-muted)] hover:text-[var(--color-text)]">
            Cancelar
          </button>
          <button
            disabled={salvando}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-ink)] px-6 py-2 text-sm font-semibold text-[var(--color-on-ink)] disabled:opacity-50"
          >
            {salvando && <Loader2 className="size-4 animate-spin" />}
            Salvar
          </button>
        </div>
      </form>
    </div>
  );
}

/** A barra de etapas do funil: cada segmento é uma etapa; vale clicar em qualquer uma. */
function BarraDeEtapas({ etapas, escolhida, onEscolher }: { etapas: Coluna[]; escolhida: string; onEscolher: (id: string) => void }) {
  const indice = Math.max(0, etapas.findIndex((e) => e.id === escolhida));
  if (etapas.length === 0) return <p className="text-xs text-[var(--color-hot)]">Este funil não tem etapas.</p>;
  return (
    <div>
      <div className="flex gap-1" role="radiogroup" aria-label="Etapa do funil">
        {etapas.map((e, i) => (
          <button
            key={e.id}
            type="button"
            role="radio"
            aria-checked={e.id === escolhida}
            title={e.name}
            onClick={() => onEscolher(e.id)}
            className={cn(
              "h-4 flex-1 rounded-[3px] transition-colors [clip-path:polygon(0_0,calc(100%-6px)_0,100%_50%,calc(100%-6px)_100%,0_100%,6px_50%)] first:[clip-path:polygon(0_0,calc(100%-6px)_0,100%_50%,calc(100%-6px)_100%,0_100%)]",
              i <= indice ? "bg-[var(--color-accent)]" : "bg-[var(--color-surface-2)] hover:bg-[var(--color-border)]",
            )}
          />
        ))}
      </div>
      <p className="mt-1.5 text-xs font-semibold text-[var(--color-text)]">{etapas[indice]?.name}</p>
    </div>
  );
}

/** Telefones ou e-mails: uma linha por item, com o tipo, e o "+ Adicionar". */
function Lista({
  rotulo,
  adicionar,
  linhas,
  onChange,
  tipos,
  novoTipo,
  ok,
  placeholder,
  inputMode,
  erro,
  dica,
}: {
  rotulo: string;
  adicionar: string;
  linhas: ContatoRotulado[];
  onChange: (l: ContatoRotulado[]) => void;
  tipos: readonly string[];
  novoTipo: string;
  ok: boolean[];
  placeholder: string;
  inputMode: "tel" | "email";
  erro: string;
  dica?: string;
}) {
  const muda = (i: number, parte: Partial<ContatoRotulado>) => onChange(linhas.map((l, j) => (j === i ? { ...l, ...parte } : l)));
  return (
    <div>
      <span className="mb-1 block text-xs font-semibold text-[var(--color-muted)]">{rotulo}</span>
      <div className="space-y-2">
        {linhas.map((l, i) => (
          <div key={i}>
            <div className="flex items-center gap-2">
              <input
                value={l.valor}
                onChange={(e) => muda(i, { valor: e.target.value })}
                inputMode={inputMode}
                placeholder={placeholder}
                aria-label={rotulo}
                className={cn(campo, "min-w-0 flex-1", !ok[i] && "border-[var(--color-hot)]")}
              />
              <select value={l.tipo} onChange={(e) => muda(i, { tipo: e.target.value })} aria-label={`Tipo de ${rotulo.toLowerCase()}`} className={cn(campo, "w-32 shrink-0")}>
                {tipos.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              {linhas.length > 1 && (
                <button type="button" onClick={() => onChange(linhas.filter((_, j) => j !== i))} aria-label={`Remover ${rotulo.toLowerCase()}`} className="rounded-md p-1.5 text-[var(--color-muted)] hover:text-[var(--color-hot)]">
                  <X className="size-4" />
                </button>
              )}
            </div>
            {!ok[i] && <p className="mt-1 text-xs text-[var(--color-hot)]">{erro}</p>}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => onChange([...linhas, { valor: "", tipo: novoTipo }])} className="mt-2 text-xs font-semibold text-[var(--color-accent)] hover:underline">
        + {adicionar}
      </button>
      {dica && <p className="mt-1 text-[11px] text-[var(--color-muted)]">{dica}</p>}
    </div>
  );
}

function Icone({ icone: Icon, children }: { icone: typeof UserRound; children: React.ReactNode }) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--color-muted)]" />
      {children}
    </div>
  );
}

function Campo({ rotulo, erro, children }: { rotulo: string; erro?: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-[var(--color-muted)]">
      <span className="mb-1 block font-semibold">{rotulo}</span>
      {children}
      {erro && <span className="mt-1 block text-[var(--color-hot)]">{erro}</span>}
    </label>
  );
}
