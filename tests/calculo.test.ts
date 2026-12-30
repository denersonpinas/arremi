import test from "node:test";
import assert from "node:assert/strict";
import { avaliar, custosDoCenario, PREMISSAS_PADRAO as P, simular, sensibilidade } from "../shared/calculo.ts";
import type { EtapaVenda } from "../shared/tipos.ts";

const caso = { avaliacao: 164000 };
const perto = (a: number, b: number, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} deveria ser ${b}`);

test("cenário favorável do estudo (Miguel Abdelnur)", () => {
  const r = simular(98400, 164000, custosDoCenario(P, "fav", caso), 0.2);
  perto(r.investido, 116388); perto(r.vendaLiquida, 154160); perto(r.impostoGanho, 5666); perto(r.lucro, 32106);
  perto(r.retorno, 0.276, 0.0005); perto(r.retornoAno, 0.628, 0.0005); perto(r.lanceMaximo, 106258);
});
test("cenário desfavorável do estudo", () => {
  const r = simular(98400, 164000, custosDoCenario(P, "desf", caso), 0.2);
  perto(r.investido, 144588); perto(r.impostoGanho, 1436); perto(r.lucro, 8136);
  perto(r.retorno, 0.056, 0.0005); perto(r.retornoAno, 0.076, 0.0005); perto(r.lanceMaximo, 79903);
});
test("no lance máximo o retorno é exatamente a meta", () => {
  for (const cen of ["fav", "desf"] as const) {
    const k = custosDoCenario(P, cen, caso);
    perto(simular(simular(1, 164000, k, 0.2).lanceMaximo, 164000, k, 0.2).retorno, 0.2, 1e-9);
  }
});
test("prejuízo não gera imposto negativo", () => {
  const r = simular(160000, 164000, custosDoCenario(P, "desf", caso), 0.2);
  assert.equal(r.impostoGanho, 0); assert.ok(r.lucro < 0);
});
test("sensibilidade só piora o lucro", () => {
  for (const s of sensibilidade(98400, 164000, custosDoCenario(P, "fav", caso), 0.2)) assert.ok(s.efeito < 0);
});

const agora = new Date("2026-12-29T12:00:00Z");
const base = { modalidade: "Leilão SFI", avaliacao: 164000, area: 43, gravame: null, agora };
const e1: EtapaVenda = { tipo: "1", data: "2027-01-15T13:00:00Z", minimo: 164000 };
const e2: EtapaVenda = { tipo: "2", data: "2027-01-25T13:00:00Z", minimo: 98400 };
test("selos", () => {
  const s = (x: object) => avaliar({ ...base, etapas: [e1, e2], ...x }, P);
  const v = s({});
  assert.equal(v.selo, "vale"); assert.equal(v.preco, 98400); assert.equal(v.etapaPreco, "2"); assert.equal(v.proxima?.tipo, "1"); assert.equal(v.fraca, true);
  assert.equal(s({ gravame: true }).selo, "atencao");
  assert.equal(s({ etapas: [e1] }).selo, "faltam"); // só 1º leilão: falta ler o 2º
  assert.equal(s({ etapas: [{ tipo: "unica", data: null, minimo: 164000 }], modalidade: "Venda Online" }).selo, "fora");
  assert.equal(s({ etapas: [{ tipo: "unica", data: null, minimo: 108000 }], modalidade: "Venda Online" }).selo, "fora");
  assert.equal(s({ area: null }).selo, "faltam");
  assert.equal(s({ avaliacao: null }).selo, "faltam");
  assert.equal(s({ etapas: [{ ...e2, data: "2026-12-01T13:00:00Z" }] }).selo, "faltam"); // data vencida
  assert.equal(s({ precoM2: 3000 }).fraca, false);
  assert.equal(s({ precoM2: 3000 }).selo, "fora"); // mercado a R$ 129 mil derruba a margem
});
test("dívida alta dá prejuízo no desfavorável e vira atenção", () => {
  assert.equal(avaliar({ ...base, etapas: [e1, e2], ajustes: { desf: { dividas: 40000 } } }, P).selo, "atencao");
});
