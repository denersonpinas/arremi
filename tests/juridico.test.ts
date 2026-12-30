// Pessoas, empresas e números inventados. Os CPFs só têm dígito verificador válido.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { abrirBanco, type Db } from "../server/db.ts";
import { criarApp } from "../server/app.ts";
import { interpretar } from "../server/juridico/matricula.ts";
import { agrupar } from "../server/juridico/djen.ts";
import { semMargem } from "../server/juridico/ler.ts";
import { documentoValido, processoValido, tribunalAtende } from "../shared/juridico.ts";
import { CSV } from "./arquivos/csv.ts";

const TEXTO = `CNM 123456.2.0054321-10
IMÓVEL: Apartamento nº 1. CONTRIBUINTE nº 111.222.0001-1 (maior área).
PROPRIETÁRIA: CONSTRUTORA EXEMPLO LTDA, inscrita no CNPJ nº 11.222.333/0001-81.
REGISTRO ANTERIOR: R.31 de 09 de agosto de 2010.
Av.1/54.321 em 10 de janeiro de 2020.
HIPOTECA: a proprietária DEU EM HIPOTECA o imóvel à CAIXA ECONÔMICA FEDERAL.
Av.2/54.321 em 11 de março de 2020.
CANCELAMENTO: fica cancelada a hipoteca mencionada na averbação número 01.
R.3/54.321 em 11 de março de 2020.
VENDA E COMPRA: vendeu o imóvel a FULANO DE TAL EXEMPLO, RG nº 1.234, CPF nº 529.982.247-25, solteiro.
R.4/54.321 em 11 de março de 2020.
FULANO DE TAL EXEMPLO alienou fiduciariamente o imóvel à CAIXA ECONÔMICA FEDERAL, CNPJ nº 00.360.305/0001-04, dívida no valor de R$100.000,00.
Av.5/54.321 em 02 de maio de 2024.
PENHORA: nos autos nº 1000001-73.2023.6.26.0010, movida pelo CONDOMÍNIO EXEMPLO, para garantia da dívida no valor de R$5.465,01.
Av.6/54.321 em 03 de junho de 2025.
O imóvel está cadastrado sob o CONTRIBUINTE nº 111.222.0099-9.
Av.7/54.321 em 04 de agosto de 2026.
Fica consolidada a propriedade do imóvel em nome da credora fiduciária CAIXA ECONÔMICA FEDERAL, pois FULANO DE TAL EXEMPLO não pagou.
CERTIFICO que esta é cópia fiel. Sem penhoras além das acima.`;
const pag = (texto: string) => [{ texto, confianca: 90 }];
const PROC = (() => { for (let d = 0; d < 97; d++) { const p = `1000001${String(d).padStart(2, "0")}20238260010`; if (processoValido(p)) return p; } return ""; })();
const LIDO = TEXTO.replace("1000001-73", `1000001-${PROC.slice(7, 9)}`);

test("documentos e processos: o dígito verificador barra leitura errada", () => {
  assert.ok(documentoValido("52998224725")); assert.ok(!documentoValido("52998224726")); assert.ok(!documentoValido("11111111111")); assert.ok(documentoValido("11222333000181"));
  assert.ok(tribunalAtende("TJSP", "SP") && tribunalAtende("TRT15", "SP") && tribunalAtende("TRF3", "SP") && !tribunalAtende("TJBA", "SP") && !tribunalAtende("TRT5", "SP") && !tribunalAtende("STJ", "SP"));
  assert.ok(processoValido(PROC)); assert.ok(!processoValido(PROC.replace(/.$/, "1")));
});
test("matrícula: ônus, baixas, pessoas, inscrição e processo", () => {
  const l = interpretar(pag(LIDO)), ato = (n: number) => l.atos.find((a) => a.numero === n)!;
  assert.deepEqual(l.atos.map((a) => a.numero), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(ato(1).onus, "hipoteca"); assert.equal(ato(1).situacao, "baixado");
  assert.equal(ato(3).onus, null); assert.equal(ato(4).onus, "fiduciaria"); assert.equal(ato(4).situacao, "baixado"); assert.equal(ato(4).valor, 100000);
  assert.equal(ato(5).onus, "penhora"); assert.equal(ato(5).situacao, "vigente"); assert.equal(ato(5).valor, 5465.01); assert.equal(ato(5).data, "2024-05-02");
  assert.ok(l.consolidada); assert.equal(l.matricula, "54.321"); assert.equal(l.inscricao, "111.222.0099-9"); assert.equal(l.inscricaoParcial, false);
  assert.deepEqual(l.pessoas.filter((p) => p.devedor).map((p) => p.nome), ["FULANO DE TAL EXEMPLO"]);
  assert.ok(!l.pessoas.some((p) => p.documento.startsWith("00360305")));
  assert.deepEqual(l.processos, [PROC], "o 6 lido no lugar do 8 é corrigido pelo verificador");
  assert.deepEqual(l.falhas, []);
});
test("matrícula: cancelamento de outra coisa não encerra o ônus, e folha ilegível não vira 'sem ônus'", () => {
  const l = interpretar(pag(LIDO.replace("fica cancelada a hipoteca mencionada na averbação número 01", "fica cancelado o regime de afetação. Ver a averbação número 01")));
  assert.equal(l.atos[0].situacao, "vigente");
  const duvida = interpretar(pag(LIDO.replace("na averbação número 01", "acima")));
  assert.equal(duvida.atos[0].situacao, "conferir");
  assert.match(interpretar(pag("folha ilegível")).falhas[0], /Nenhum registro/);
  assert.match(interpretar(pag(LIDO.replace(/Av\.5[\s\S]*?Av\.6/, "Av.6"))).falhas.join(), /pulou do ato 4 para o 6/);
});
test("margem: letras soltas fora da largura do texto saem", () => {
  const p = (text: string, x0: number, x1: number) => ({ text, confidence: 90, bbox: { x0, x1, y0: 0, y1: 20 } });
  const linhas = Array.from({ length: 20 }, () => [p("é", 20, 30), p("PALAVRA", 200, 300), p("COMPRIDA", 1400, 1500), p("S", 1600, 1610)]);
  assert.equal(semMargem(linhas, 1654).split("\n")[0], "PALAVRA COMPRIDA");
});
const item = (n: string, nome: string, texto = "", x = {}) => ({ ativo: true, numero_processo: n, siglaTribunal: "TJSP", nomeOrgao: "1ª Vara", nomeClasse: "EXECUÇÃO", data_disponibilizacao: "2026-01-02", link: "https://x.jus.br/1", texto, destinatarios: [{ nome, polo: "P" }], ...x });
test("diário: agrupa por processo e só aceita o nome inteiro", () => {
  const r = agrupar([item("1", "Fulano de Tal Exemplo"), item("1", "FULANO DE TAL EXEMPLO", "Caixa Econômica Federal"), item("2", "FULANO DE TAL EXEMPLO JUNIOR"), item("3", "FULANO DE TAL EXEMPLO", "", { link: "javascript:alert(1)" })], 4, "FULANO DE TAL EXEMPLO", "São Carlos");
  assert.deepEqual(r.processos.map((p) => p.numero), ["1", "3"]); assert.equal(r.processos[0].publicacoes, 2); assert.ok(r.processos[0].citaCaixa); assert.equal(r.processos[1].link, null);
});

let db: Db, app: ReturnType<typeof criarApp>, cookie = "", id = 0, djenFora = false;
const chamadas: string[] = [];
const api = async (m: string, url: string, corpo?: BodyInit | object) => {
  const bruto = corpo instanceof Uint8Array;
  const r = await app.request(`/api${url}`, { method: m, headers: { cookie, "x-achei": "1", ...(corpo && !bruto ? { "content-type": "application/json" } : {}) }, body: corpo == null ? undefined : bruto ? (corpo as any) : JSON.stringify(corpo) });
  const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  return { s: r.status, b: (await r.json()) as any };
};
const terminar = async () => { for (let i = 0; i < 200; i++) { const j = (await api("GET", `/ofertas/${id}/juridico`)).b; if (j.matricula?.situacao !== "lendo") return j; await new Promise((r) => setTimeout(r, 20)); } throw new Error("não terminou"); };
before(async () => {
  db = await abrirBanco("memoria");
  app = criarApp(db, undefined, {
    baixar: async (u) => { chamadas.push(u); return new Uint8Array(); }, ler: async () => pag(LIDO),
    buscar: async (tipo, termo) => { chamadas.push(`${tipo}:${termo}`); if (djenFora) throw new Error("fetch failed"); return { publicacoes: 0, lidas: 0, processos: [] }; },
  });
  await db.q("INSERT INTO municipio (codigo,nome,uf,chave,lat,lon,dist_km,dist_estimada) VALUES (3548906,'São Carlos','SP','SAOCARLOS',-22,-47.9,0,false)");
  await api("POST", "/primeiro-acesso", { nome: "A", email: "a@x.com", senha: crypto.randomBytes(12).toString("hex") });
  const r = await app.request("/api/fontes/caixa/gravar", { method: "POST", headers: { cookie, "x-achei": "1" }, body: CSV }); assert.equal(r.status, 200);
  id = (await db.q<any>("SELECT id FROM oferta WHERE fonte='caixa' LIMIT 1"))[0].id;
});
after(() => db.fechar());
test("pesquisa completa pela API", async () => {
  assert.equal((await api("GET", `/ofertas/${id}/juridico`)).b.matricula, null);
  assert.equal((await api("POST", `/ofertas/${id}/juridico/pesquisar`)).s, 200);
  const j = await terminar();
  assert.equal(j.matricula.situacao, "ok"); assert.match(chamadas[0], /editais\/matricula\/SP\//);
  assert.deepEqual(chamadas.slice(1), ["nome:FULANO DE TAL EXEMPLO", `processo:${PROC}`]);
  assert.equal(j.consultas.length, 2); assert.equal(j.leitura.atos.length, 7);
  assert.equal((await api("POST", `/ofertas/${id}/juridico/pesquisar`, new TextEncoder().encode("não é pdf"))).s, 422);
});
test("consulta que falha fica como erro, não como nada encontrado", async () => {
  djenFora = true;
  await api("POST", `/ofertas/${id}/juridico/pesquisar`);
  const j = await terminar();
  assert.ok(j.consultas.every((c: any) => c.situacao === "erro" && c.resultado === null && c.mensagem));
});
test("verificações da equipe", async () => {
  const url = `/ofertas/${id}/juridico/verificacoes`;
  assert.equal((await api("PUT", `${url}/iptu`, { situacao: "debito", valor: 1200.5, nota: "3 parcelas" })).s, 200);
  assert.equal((await api("PUT", `${url}/tjsp`, { situacao: "limpo", valor: 50 })).s, 200);
  assert.equal((await api("PUT", `${url}/constructor`, { situacao: "limpo" })).s, 404); assert.equal((await api("PUT", `${url}/iptu`, { situacao: "x" })).s, 422); assert.equal((await api("PUT", `${url}/iptu`, { situacao: "debito", valor: -1 })).s, 422);
  const v = (await api("GET", `/ofertas/${id}/juridico`)).b.verificacoes;
  assert.equal(v.find((x: any) => x.item === "iptu").valor, 1200.5); assert.equal(v.find((x: any) => x.item === "tjsp").valor, null);
  await api("PUT", `${url}/iptu`, { situacao: null });
  assert.equal((await api("GET", `/ofertas/${id}/juridico`)).b.verificacoes.length, 1);
});
