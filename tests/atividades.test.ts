import { test } from "node:test";
import assert from "node:assert/strict";
import { chaveDia, duracaoMin, moverInicio, periodoInicial, periodoParaISO, fimPadrao, fimValido, formatarPeriodo, juntarDataHora, rotuloTipo, situacao } from "../lib/atividades";

const agora = new Date(2026, 8, 29, 14, 0); // 29/09/2026 14:00, fuso local

test("situação: feita vence qualquer prazo", () => {
  assert.equal(situacao({ dueAt: new Date(2026, 8, 1).toISOString(), doneAt: agora.toISOString() }, agora), "feita");
});

test("situação: prazo que já passou é atrasada, mesmo que seja hoje mais cedo", () => {
  assert.equal(situacao({ dueAt: new Date(2026, 8, 29, 9, 0).toISOString(), doneAt: null }, agora), "atrasada");
});

test("situação: mais tarde hoje é 'hoje'; amanhã é 'agendada'; sem prazo é 'sem-data'", () => {
  assert.equal(situacao({ dueAt: new Date(2026, 8, 29, 18, 0).toISOString(), doneAt: null }, agora), "hoje");
  assert.equal(situacao({ dueAt: new Date(2026, 8, 30, 9, 0).toISOString(), doneAt: null }, agora), "agendada");
  assert.equal(situacao({ dueAt: null, doneAt: null }, agora), "sem-data");
});

test("data e hora do formulário são lidas no fuso local", () => {
  const iso = juntarDataHora("2026-10-01", "09:30");
  assert.ok(iso);
  const d = new Date(iso!);
  assert.equal(d.getDate(), 1);
  assert.equal(d.getHours(), 9);
  assert.equal(d.getMinutes(), 30);
});

test("sem data não há prazo; hora vazia cai em 09:00", () => {
  assert.equal(juntarDataHora("", "10:00"), null);
  assert.equal(new Date(juntarDataHora("2026-10-01", "")!).getHours(), 9);
});

test("chave do dia agrupa pelo dia local", () => {
  assert.equal(chaveDia(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("rótulo do tipo em português", () => {
  assert.equal(rotuloTipo("FOLLOW_UP"), "Follow-up");
  assert.equal(rotuloTipo("DESCONHECIDO"), "DESCONHECIDO");
});

test("follow-ups numerados pela ordem em que acontecem: 1º, 2º, 3º…", async () => {
  const { numerarFollowUps, nomeDaAtividade, ordinalFollowUp } = await import("../lib/atividades");
  const n = numerarFollowUps([
    { id: "c", type: "FOLLOW_UP", dueAt: "2026-10-20T12:00:00Z", doneAt: null, createdAt: "2026-10-01T10:00:00Z" },
    { id: "r", type: "MEETING", dueAt: "2026-10-05T12:00:00Z", doneAt: null, createdAt: "2026-10-01T10:00:00Z" },
    // Feito agora, sem prazo: conta pela hora em que foi feito.
    { id: "a", type: "FOLLOW_UP", dueAt: null, doneAt: "2026-10-02T12:00:00Z", createdAt: "2026-10-02T12:00:00Z" },
    // Marcado depois, mas para ANTES do "c": entra na frente dele.
    { id: "b", type: "FOLLOW_UP", dueAt: "2026-10-10T12:00:00Z", doneAt: null, createdAt: "2026-10-03T10:00:00Z" },
  ]);
  assert.deepEqual(Object.fromEntries(n), { a: 1, b: 2, c: 3 });
  assert.equal(n.has("r"), false, "reunião não é follow-up");
  assert.equal(ordinalFollowUp(5), "5º follow-up");
  assert.equal(nomeDaAtividade({ title: null, type: "FOLLOW_UP", numero: 2 }), "2º follow-up");
  assert.equal(nomeDaAtividade({ title: "Mandar proposta", type: "FOLLOW_UP", numero: 2 }), "Mandar proposta");
});

test("tipos próprios: chave única, ordem dos botões e o que gravar", async () => {
  const { opcoesDeTipo, tipoDaChave, chaveDoTipo, rotuloDaChave, corDaChave, rotuloTipoNumerado } = await import("../lib/atividades");
  const proprios = [{ id: "a1", name: "Avaliação", color: "#f97316" }];
  // Fixos, depois os seus, e "Outro" por último.
  assert.deepEqual(
    opcoesDeTipo(proprios).map((o) => o.nome),
    ["Follow-up", "Reunião", "Ligação", "Proposta", "Avaliação", "Outro"],
  );
  assert.deepEqual(tipoDaChave("k:a1"), { type: "OTHER", kindId: "a1" }, "tipo seu grava OTHER + o id");
  assert.deepEqual(tipoDaChave("MEETING"), { type: "MEETING", kindId: null });
  assert.equal(chaveDoTipo({ type: "OTHER", kindId: "a1" }), "k:a1");
  assert.equal(chaveDoTipo({ type: "CALL", kindId: null }), "CALL");
  assert.equal(rotuloDaChave("k:a1", proprios), "Avaliação");
  assert.equal(rotuloDaChave("k:apagado", proprios), "Outro", "tipo apagado volta a ser Outro");
  assert.equal(corDaChave("k:a1", proprios), "#f97316");
  assert.equal(rotuloTipoNumerado("OTHER", null, "Avaliação"), "Avaliação");
  assert.equal(rotuloTipoNumerado("FOLLOW_UP", 2), "2º follow-up");
});

test("fim padrão é o início + 30 minutos", () => {
  const ini = new Date(2026, 11, 24, 14, 0).toISOString();
  const fim = new Date(fimPadrao(ini));
  assert.equal(fim.getHours(), 14);
  assert.equal(fim.getMinutes(), 30);
});

test("fim só vale se vier depois do início (sem fim, vale)", () => {
  const ini = new Date(2026, 11, 24, 14, 0).toISOString();
  assert.equal(fimValido(ini, null), true);
  assert.equal(fimValido(ini, new Date(2026, 11, 24, 15, 0).toISOString()), true);
  assert.equal(fimValido(ini, ini), false);
  assert.equal(fimValido(ini, new Date(2026, 11, 24, 13, 0).toISOString()), false);
  assert.equal(fimValido(null, ini), false);
});

test("período: só início, mesmo dia e outro dia", () => {
  const ini = new Date(2026, 11, 24, 14, 0);
  assert.match(formatarPeriodo(ini), /14:00$/);
  assert.match(formatarPeriodo(ini, new Date(2026, 11, 24, 15, 30)), /14:00 – 15:30$/);
  const outro = formatarPeriodo(ini, new Date(2026, 11, 25, 10, 0));
  assert.match(outro, /14:00 – .*25\/12.* 10:00$/);
  // Fim inválido (antes do início) é ignorado.
  assert.match(formatarPeriodo(ini, new Date(2026, 11, 24, 13, 0)), /14:00$/);
});

test("duração em minutos", () => {
  const ini = new Date(2026, 11, 24, 14, 0);
  assert.equal(duracaoMin(ini, new Date(2026, 11, 24, 15, 30)), 90);
  assert.equal(duracaoMin(ini, null), null);
  assert.equal(duracaoMin(ini, ini), null);
});

test("período do formulário: sem hora de fim não há fim; fim antes do início dá erro", () => {
  const p = periodoInicial(null, null, { data: "2026-12-24", hora: "09:00" });
  assert.equal(periodoParaISO(p).endAt, null);
  assert.equal(periodoParaISO(p).erro, null);
  const r = periodoParaISO({ ...p, fimHora: "08:00" });
  assert.equal(r.endAt, null);
  assert.match(r.erro ?? "", /fim precisa ser depois/);
  const ok = periodoParaISO({ ...p, fimHora: "10:30" });
  assert.equal(duracaoMin(ok.dueAt, ok.endAt), 90);
});

test("mover o início leva o fim junto, mantendo a duração", () => {
  const p = { data: "2026-12-24", hora: "14:00", fimHora: "15:30", fimData: "2026-12-24" };
  const m = moverInicio(p, { data: "2026-12-26", hora: "10:00" });
  assert.deepEqual(m, { data: "2026-12-26", hora: "10:00", fimHora: "11:30", fimData: "2026-12-26" });
  // Sem fim: a data do fim só acompanha.
  const s = moverInicio({ data: "2026-12-24", hora: "14:00", fimHora: "", fimData: "2026-12-24" }, { data: "2026-12-25", hora: "14:00" });
  assert.equal(s.fimHora, "");
  assert.equal(s.fimData, "2026-12-25");
});
