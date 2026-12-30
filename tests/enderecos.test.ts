import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { casar, chaveBairro, chaveRua, numeroDaRua } from "../server/coletas/enderecos.ts";
import { urlDaMatricula } from "../shared/formato.ts";

/** Um ZIP mínimo, com um só arquivo, entregue em pedaços pequenos como numa conexão lenta. */
async function* zip(texto: string) {
  const dados = zlib.deflateRawSync(Buffer.from(texto)), nome = Buffer.from("a.csv"), cab = Buffer.alloc(30);
  cab.writeUInt32LE(0x04034b50, 0); cab.writeUInt16LE(8, 8); cab.writeUInt32LE(dados.length, 18); cab.writeUInt16LE(nome.length, 26);
  const tudo = Buffer.concat([cab, nome, dados, Buffer.from("PK\x01\x02 resto do zip")]);
  for (let i = 0; i < tudo.length; i += 11) yield tudo.subarray(i, i + 11);
}
const CAB = "DSC_LOCALIDADE;NOM_TIPO_SEGLOGR;NOM_TITULO_SEGLOGR;NOM_SEGLOGR;NUM_ENDERECO;LATITUDE;LONGITUDE;NV_GEO_COORD";

test("endereços da Caixa e do IBGE chegam à mesma chave", () => {
  assert.equal(chaveRua("AVENIDA DOUTOR HEITOR JOSE REALI, N. 1031, Apto 202"), chaveRua("AVENIDA DOUTOR HEITOR JOSE REALI"));
  assert.equal(chaveRua("R CEL. JOÃO DA SILVA, N. 1"), "JOAO SILVA");
  assert.equal(chaveRua("RUA 07, N. 3"), "7");
  assert.equal(chaveRua("RUA JOSAFA ALVES ANTIGA RUA 17, N. 348"), "JOSAFA ALVES");
  assert.equal(chaveBairro("JD REAL"), "JARDIM REAL");
  assert.equal(numeroDaRua("RUA A, N. 181, Apto 303"), 181);
  assert.equal(numeroDaRua("RUA A, N. SN, LT 1526"), null);
});
test("a posição desce de nível em vez de arriscar", async () => {
  const csv = [CAB,
    "PARQUE FEHR;RUA;;JOAO DERIGGI;181;-21.978;-47.939;1", "PARQUE FEHR;RUA;;JOAO DERIGGI;300;-21.979;-47.940;1",
    "CENTRO;RUA;;SETE;10;-22.00;-47.90;1", "DISTRITO;RUA;;SETE;10;-22.30;-47.60;1",
    "VILA NERY;RUA;;OUTRA;5;-22.01;-47.88;1", "VILA NERY;RUA;;LONGE;5;-10;-40;6"].join("\r\n");
  const p = await casar(zip(csv), [
    { id: 1, endereco: "RUA JOAO DERIGGI, N. 181, Apto 1", bairro: "PARQUE FEHR" },
    { id: 2, endereco: "RUA JOAO DERIGGI, N. 290", bairro: "PARQUE FEHR" },
    { id: 3, endereco: "RUA SETE, N. 10", bairro: "NAO EXISTE" },
    { id: 4, endereco: "RUA SETE, N. 10", bairro: "CENTRO" },
    { id: 5, endereco: "RUA SUMIDA, N. 10", bairro: "VILA NERY" },
  ]);
  assert.deepEqual(p.map((x) => x.precisao), ["endereco", "rua", "cidade", "endereco", "bairro"]);
  assert.equal(p[0].lat, -21.978); assert.equal(p[1].lat, -21.979); assert.equal(p[2].lat, null); assert.equal(p[3].lat, -22); assert.equal(p[4].lat, -22.01);
});
test("arquivo do IBGE em outro formato é recusado", async () => {
  await assert.rejects(casar(zip("A;B\r\n1;2"), [{ id: 1, endereco: "RUA A, N. 1", bairro: "B" }]), /colunas/);
  await assert.rejects(casar((async function* () { yield Buffer.from("<html>".repeat(20)); })(), []), /formato/);
});
test("link da matrícula", () => {
  assert.equal(urlDaMatricula({ fonte: "caixa", codigo: "10309325", uf: "SP" }), "https://venda-imoveis.caixa.gov.br/editais/matricula/SP/0000010309325.pdf");
  assert.equal(urlDaMatricula({ fonte: "pncp", codigo: "1", uf: "SP" }), null);
});
