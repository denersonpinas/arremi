import test from "node:test";
import assert from "node:assert/strict";
import { lerCsvCaixa, lerDetalheCaixa, FormatoMudou } from "../server/coletas/caixa.ts";
import { citaImovel, linkPncp, traduzir } from "../server/coletas/pncp.ts";
import { CSV } from "./arquivos/csv.ts";
import { numero } from "../shared/formato.ts";


test("lista da Caixa", () => {
  const a = lerCsvCaixa(CSV);
  assert.equal(a.geradoEm, "2026-12-28"); assert.deepEqual(a.ufs, ["SP"]); assert.equal(a.linhas.length, 2);
  const [t, ap] = a.linhas;
  assert.equal(t.preco, 48455.79); assert.equal(t.tipo, "Terreno"); assert.equal(t.area_terreno, 230.76); assert.equal(t.area_total, null); assert.equal(t.modalidade, "Venda Direta");
  assert.equal(ap.quartos, 2); assert.equal(ap.vagas, 1); assert.equal(ap.modalidade, "Leilão SFI"); assert.match(ap.link, /hdnimovel=8555523258367$/);
});
test("formato diferente interrompe a leitura", () => {
  assert.throws(() => lerCsvCaixa(CSV.replace("Preço;Valor de avaliação", "Valor de avaliação;Preço")), FormatoMudou);
  assert.throws(() => lerCsvCaixa("<!DOCTYPE html><html>"), FormatoMudou);
  assert.throws(() => lerCsvCaixa("a;b;c\n1;2;3"), FormatoMudou);
});
test("texto da página do imóvel", () => {
  // Montado a partir dos campos descritos no estudo, não copiado de uma página real.
  const d = lerDetalheCaixa(`Valor de avaliação: R$ 164.000,00
Valor mínimo de venda 1º Leilão: R$ 164.000,00
Valor mínimo de venda 2º Leilão: R$ 98.400,00
Tipo de imóvel: Apartamento
Quartos: 2
Garagem: 1
Número do imóvel: 855552-3258367
Matrícula(s): 123.456
Área total = 88,49m2
Área privativa = 43,30m2
Leiloeiro(a): FULANO DE TAL
Data do 1º Leilão - 15/01/2027 - 10h00
Data do 2º Leilão - 25/01/2027 - 10h00
Endereço: RUA A, CEP: 13560-000, SAO CARLOS
FORMAS DE PAGAMENTO ACEITAS:
Recursos próprios.
REGRAS PARA PAGAMENTO DAS DESPESAS (caso existam):
Condomínio: Sob responsabilidade do comprador.`);
  assert.equal(d.codigo, "8555523258367"); assert.equal(d.avaliacao, 164000); assert.equal(d.area_privativa, 43.3); assert.equal(d.cep, "13560-000"); assert.equal(d.matricula, "123.456");
  assert.deepEqual(d.etapas, [{ tipo: "1", data: "2027-01-15T13:00:00.000Z", minimo: 164000 }, { tipo: "2", data: "2027-01-25T13:00:00.000Z", minimo: 98400 }]);
  assert.match(d.pagamento!, /Recursos próprios/); assert.match(d.regra_dividas!, /comprador/); assert.equal(d.gravame, null);
});
test("PNCP: separa imóvel de bem móvel", () => {
  for (const s of ["ALIENAÇÃO DE BENS IMÓVEIS", "alienação de bens móveis e imóveis", "Venda do terreno de propriedade do Município", "Alienação do domínio pleno", "Venda de área pública, limitada aos lindeiros"]) assert.ok(citaImovel(s), s);
  for (const s of ["ALIENAÇÃO DE BENS MÓVEIS INSERVÍVEIS", "Leilão de veículos", "Permissão de uso de espaço público", "CONCESSÃO DE DIREITO REAL DE USO DE IMÓVEL URBANO", "alienação de animais"]) assert.ok(!citaImovel(s), s);
  assert.equal(linkPncp("46596151000155-1-001565/2026"), "https://pncp.gov.br/app/editais/46596151000155/2026/1565");
  assert.throws(() => traduzir({}), /formato/);
});
test("números brasileiros", () => {
  assert.equal(numero("1.234,56"), 1234.56); assert.equal(numero("R$ 98.400"), 98400); assert.equal(numero("36.27"), 36.27); assert.equal(numero(""), null); assert.equal(numero("abc"), null);
});
