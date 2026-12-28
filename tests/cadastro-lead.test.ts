import { test } from "node:test";
import assert from "node:assert/strict";
import { dataDeFechamento, ehJidManual, emailValido, jidManual, lerProbabilidade, lerValor, linhasPreenchidas, normalizarTelefone } from "../lib/cadastro-lead";

test("cadastro: telefone brasileiro em qualquer formato vira 55 + DDD + número", () => {
  assert.equal(normalizarTelefone("(51) 98540-9366"), "5551985409366");
  assert.equal(normalizarTelefone("51985409366"), "5551985409366");
  assert.equal(normalizarTelefone("+55 51 98540-9366"), "5551985409366");
  assert.equal(normalizarTelefone("5551985409366"), "5551985409366");
  // Fixo (8 dígitos) também vale.
  assert.equal(normalizarTelefone("(51) 3333-4444"), "555133334444");
});

test("cadastro: número de fora precisa do +, e lixo é recusado", () => {
  assert.equal(normalizarTelefone("+1 415 555 0100"), "14155550100");
  assert.equal(normalizarTelefone("98540-9366"), null); // sem DDD
  assert.equal(normalizarTelefone("abc"), null);
  assert.equal(normalizarTelefone(""), null);
});

test("cadastro: e-mail", () => {
  assert.equal(emailValido("ana@loja.com.br"), true);
  assert.equal(emailValido(" ana@loja.com "), true);
  assert.equal(emailValido("ana@loja"), false);
  assert.equal(emailValido("ana loja@x.com"), false);
});

test("cadastro: valor em reais, no jeito brasileiro de escrever", () => {
  assert.equal(lerValor(""), null);
  assert.equal(lerValor("R$ 2.500,50"), 2500.5);
  assert.equal(lerValor("2500,5"), 2500.5);
  assert.equal(lerValor("2.500"), 2500);
  assert.equal(lerValor("1500"), 1500);
  assert.ok(Number.isNaN(lerValor("dez reais") as number));
});

test("cadastro: probabilidade de 0 a 100", () => {
  assert.equal(lerProbabilidade(""), null);
  assert.equal(lerProbabilidade("70"), 70);
  assert.equal(lerProbabilidade(" 70 % "), 70);
  assert.equal(lerProbabilidade("0"), 0);
  assert.ok(Number.isNaN(lerProbabilidade("101") as number));
  assert.ok(Number.isNaN(lerProbabilidade("7,5") as number));
});

test("cadastro: data de fechamento esperada e linhas preenchidas", () => {
  assert.equal(dataDeFechamento("2026-12-31")?.toISOString(), "2026-12-31T12:00:00.000Z");
  assert.equal(dataDeFechamento("31/12/2026"), null);
  assert.equal(dataDeFechamento(""), null);
  assert.deepEqual(
    linhasPreenchidas([
      { valor: " 51 98540-9366 ", tipo: "Celular" },
      { valor: "  ", tipo: "Casa" },
    ]),
    [{ valor: "51 98540-9366", tipo: "Celular" }],
  );
});

test("cadastro: lead sem telefone usa um identificador próprio", () => {
  assert.equal(ehJidManual(jidManual("abc")), true);
  assert.equal(ehJidManual("5551985409366@s.whatsapp.net"), false);
});
