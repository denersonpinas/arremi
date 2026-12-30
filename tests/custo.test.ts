import test from "node:test";
import assert from "node:assert/strict";
import { PREMISSAS_PADRAO as P } from "../shared/calculo.ts";
import { custoAquisicao, financiar, preencher, type Simulacao } from "../shared/custo.ts";

const perto = (a: number, b: number, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} deveria ser ${b}`);
const oferta = { fonte: "caixa", modalidade: "Venda Online", cidade: "São Carlos", financiamento: true, preco: 119069, revenda: 197000, fraca: true, avaliacao: 197000, itbi_municipio: null };

test("reproduz os números da planilha da equipe", () => {
  const { valores } = preencher(oferta, null, P), r = custoAquisicao(valores, "sac");
  perto(r.desconto!, 0.3956, 0.0001); perto(r.entrada, 5953.45); perto(r.financiado, 113115.55); perto(r.itbi, 2083.7075);
  assert.equal(valores.registro, 4500); assert.equal(valores.outros, 19700); assert.equal(r.comissao, 0);
});
/** Paga mês a mês, para conferir as fórmulas fechadas. */
function naMao(valor: number, ano: number, prazo: number, meses: number, sac: boolean) {
  const i = (1 + ano) ** (1 / 12) - 1, fixa = (valor * i) / (1 - (1 + i) ** -prazo);
  let saldo = valor, pago = 0;
  for (let k = 0; k < Math.min(meses, prazo); k++) { const juros = saldo * i, am = sac ? valor / prazo : fixa - juros; saldo -= am; pago += am + juros; }
  return { pago, saldo };
}
test("Price e SAC batem com a conta mês a mês", () => {
  for (const [meses, prazo] of [[12, 360], [1, 360], [0, 360], [60, 48]]) for (const s of ["sac", "price"] as const) {
    const a = financiar(113115.55, 0.1149, prazo, meses, s), b = naMao(113115.55, 0.1149, prazo, meses, s === "sac");
    perto(a.pago, b.pago); perto(a.saldo, b.saldo);
  }
  perto(financiar(1200, 0, 12, 6, "price").saldo, 600);
});
test("à vista: custo, imposto e lucro fecham", () => {
  const s: Simulacao = { ...preencher({ ...oferta, financiamento: false }, null, P).valores, condominioMes: 300 };
  const r = custoAquisicao(s, "price");
  assert.equal(r.financiado, 0); assert.equal(r.saldo, 0);
  perto(r.custo, 119069 + 2083.7075 + 4500 + 19700 + 3600);
  const ganho = 197000 * 0.94 - r.custo;
  perto(r.imposto, ganho * 0.15); perto(r.lucro, ganho * 0.85);
  assert.equal(custoAquisicao({ ...s, venda: 100000 }, "price").imposto, 0);
});
test("preenchimento usa o que a equipe já apurou", () => {
  const { valores: v } = preencher({ ...oferta, modalidade: "Leilão SFI", itbi_municipio: 0.02 }, { dividas: 0, etapa: "arrematado", valor_final: 125000 }, P);
  assert.equal(v.outros, 0); assert.equal(v.compra, 125000); assert.equal(v.itbi, 0.02); assert.equal(v.comissao, 0.05);
});
