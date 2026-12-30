import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { abrirBanco, type Db } from "../server/db.ts";
import { coletarComprei, coletarJudiciais } from "../server/coletas/gravar.ts";
import { ehDoComprei, traduzirAnuncio, traduzirLote } from "../server/coletas/judiciais.ts";
import { areasDe, enderecoDe, matriculaDe, parcialDe, processoDe, semHtml, semPartes, tipoDe, tribunalDe, varaDe } from "../server/coletas/textos.ts";

process.env.JUDICIAIS_PAUSA_MS = "1";
// Processo inventado, com dígito verificador válido.
const PROCESSO = (() => { const r = BigInt("0001234" + "2020" + "8260510" + "00") % 97n; return `0001234-${String(98n - r).padStart(2, "0")}.2020.8.26.0510`; })();
const lote = (m: object = {}) => ({
  lote_id: 900001, leilao_id: 800001, nm_titulo_lote: "Galpão c/ 572,845m² - Terreno c/ 575,40m² - Rio Claro/SP", nm_subcategoria: "Comerciais",
  nm_descricao: `<p>Galpão c/ área construída de 572,845m², terreno c/ área de 575,40m², Avenida 24, nº 1.614, Vila Operária, Rio Claro/SP. CRI local sob o n.º 4.691. (Proc. ${PROCESSO})</p>`,
  dt_fechamento: "2099-02-03 11:00:00-03", vl_lanceminimo: "1000000.00", vl_lanceinicial: "1000000.00", vl_lanceinicialsegundoleilao: "600000.00", nm_cidade: "RIO CLARO", nm_estado: "SP",
  nm_leiloeiro: "Leiloeiro Teste", nm_url_leiloeiro: "www.exemplo.com.br", nu_parcelas: 30, vl_percentualentrada: 25, usuariovistorialotexstatusliberacaoextra: [],
  fotos: [{ nm_path: "I_1.jpg", nm_path_incompleto: "https://s3-sa-east-1.amazonaws.com/906de634c48fb7d34136160b4c353ae4/public/fotos/imoveis/" }],
  anexos: [{ nm: "EDITAL", nm_path_completo: "https://www.exemplo.com.br/edital.pdf" }, { nm: "MATRÍCULA", nm_path_completo: "javascript:alert(1)" }], ...m,
});
const anuncio = (m: object = {}) => ({
  id: 700001, idBem: 1, matriculaBem: "4691", titulo: "-PRÉDIO COMERCIAL E TERRENO COM ÁREA TOTAL DE 1.033,60M²", descricao: "<p>Imóvel bem localizado.</p>", nomeCorretor: "Corretor Teste",
  valorAvaliacao: 800000, precoAtual: 400000, endereco: "R. Padre Anchieta - De 1 A 99998, 339, Vila Aparecida - Rio Claro/SP", situacaoAnuncio: 2, bemVendido: false,
  prazoParaEncerramento: "02/03/2099 08:00:00", dataFinalNegociacaoDevedor: "07/01/2099", ...m,
});

test("anúncio em texto livre", () => {
  assert.equal(processoDe(`Proc. nº ${PROCESSO})`), PROCESSO);
  assert.equal(processoDe("Proc. 0001234-00.2020.8.26.0510"), null, "dígito errado não entra");
  assert.equal(tribunalDe(PROCESSO), "TJSP"); assert.equal(tribunalDe("0010482-88.2018.5.15.0048"), "TRT da 15ª Região");
  assert.equal(varaDe("Proc. 1 - 17ª VT São Paulo/SP)"), "17ª VT São Paulo/SP");
  assert.equal(matriculaDe("CRI local sob o n.º 4.691. (Proc."), "4.691"); assert.equal(matriculaDe("2º CRI nº 48.719."), "48.719");
  assert.equal(matriculaDe("Imóvel matriculado sob o n.º 36.753 no Oficial"), "36.753");
  assert.deepEqual(areasDe("Sala Comercial c/ 62,10m² - Rio Claro/SP", ""), { area_terreno: null, area_privativa: 62.1, area_total: null });
  assert.deepEqual(areasDe("16,67% Sobrado - 348,78m² - Terreno - 576m²", ""), { area_terreno: 576, area_privativa: 348.78, area_total: null });
  assert.equal(areasDe("Terreno c/ aprox. 5.162,50m²", "").area_terreno, 5162.5);
  assert.equal(areasDe("Apartamento nº 12 c/ 42,21m²", "área útil de 7,15m² de garagem").area_privativa, 42.21, "o título vale mais");
  assert.equal(areasDe("Casa/Edícula - Terreno c/ 170m²", "").area_privativa, null, "a medida do terreno não vira a da casa");
  assert.equal(tipoDe("Galpão industrial - Terreno 1.000,90m²"), "Comercial"); assert.equal(tipoDe("Direitos - Apart. 402 - Vaga"), "Apartamento");
  assert.equal(tipoDe("Vaga de Garagem no Edifício"), "Outro"); assert.equal(tipoDe("Terreno em Casa Branca/SP"), "Terreno"); assert.equal(tipoDe("Imóvel", "Casas"), "Casa");
  assert.deepEqual(enderecoDe("frente p/ a Avenida 24, nº 1.614, Vila Operária/Santana, Rio Claro"), { endereco: "Avenida 24, N. 1614", bairro: "Vila Operária/Santana" });
  assert.equal(semHtml("<p>&Aacute;rea &uacute;til&nbsp;de 10m&sup2;</p>"), "Área útil de 10m²");
  assert.doesNotMatch(semPartes("matrícula 5, de propriedade de FULANO DE TAL. CPF 123.456.789-00"), /FULANO|TAL|123\.456/);
});

test("parte do imóvel é reconhecida sem confundir com condomínio ou parcelamento", () => {
  assert.equal(parcialDe("16,67% Sobrado - 348,78m²", ""), "16,67% do imóvel");
  assert.equal(parcialDe("50% DE UM IMÓVEL RURAL COM ÁREA", ""), "50% do imóvel");
  assert.equal(parcialDe("Sobrado", "(Lote 1) PARTE IDEAL DE 16,67% DO IMÓVEL DE MATRÍCULA Nº 1"), "16,67% do imóvel");
  assert.equal(parcialDe("Direitos aquisitivo - Apto nº14", ""), "Direitos sobre o imóvel");
  assert.equal(parcialDe("Apartamento nº 12", "Apartamento com 42m², fração ideal de 0,5% no terreno. PARCELADO COM 25% DE ENTRADA"), null);
  assert.equal(parcialDe("Sala", "O Lance Mínimo reserva a cota parte do coproprietário"), null);
  assert.equal(parcialDe("100% do imóvel", ""), null);
});

test("lote do Leilões Judiciais", () => {
  const i = traduzirLote(lote());
  assert.deepEqual(i.etapas, [{ tipo: "1", data: "2099-02-03T14:00:00.000Z", minimo: 1000000 }, { tipo: "2", data: null, minimo: 600000 }]);
  assert.equal(i.avaliacao, 1000000); assert.equal(i.modalidade, "Leilão judicial"); assert.equal(i.link, "https://www.leiloesjudiciais.com.br/lote/800001/900001");
  assert.equal(i.matricula_url, null, "só link https"); assert.ok(i.foto?.endsWith("/640x480/I_1.jpg")); assert.equal(i.aviso, null);
  const segundo = traduzirLote(lote({ vl_lanceinicial: "600000.00", nm_descricao: "Sem processo" }));
  assert.deepEqual(segundo.etapas.map((e) => [e.tipo, e.minimo]), [["unica", 600000]]); assert.match(segundo.aviso!, /não informa o número do processo/);
  assert.equal(traduzirLote(lote({ fotos: [{ nm_path: "x.jpg", nm_path_incompleto: "https://outro.com/" }] })).foto, null);
  assert.equal(ehDoComprei(lote({ usuariovistorialotexstatusliberacaoextra: [{ nm: "Comprei" }] })), true); assert.equal(ehDoComprei(lote()), false);
  assert.equal(traduzirLote(lote({ dt_fechamento: null })).etapas[0].data, null, "leilão ainda sem data");
  assert.throws(() => traduzirLote({ lote_id: 1 }), /formato/);
});

test("anúncio do Comprei", () => {
  const i = traduzirAnuncio(anuncio());
  assert.equal(i.endereco, "R. Padre Anchieta, N. 339"); assert.equal(i.bairro, "Vila Aparecida"); assert.equal(i.cidade, "Rio Claro"); assert.equal(i.tipo, "Comercial");
  assert.equal(i.etapas[0].minimo, 400000); assert.equal(i.area_total, 1033.6); assert.match(i.aviso!, /07\/01\/2099/);
  assert.equal(traduzirAnuncio(anuncio({ situacaoAnuncio: 3 })).aviso, null);
  assert.throws(() => traduzirAnuncio({ id: 1 }), /formato/);
});

// ---------- coleta completa, com as duas fontes simuladas ----------
let db: Db;
const original = globalThis.fetch;
let lotes: any[] = [], anuncios: any[] = [], visitas = 0, recusa = false;
before(async () => {
  db = await abrirBanco("memoria");
  await db.q("INSERT INTO municipio (codigo,nome,uf,chave,lat,lon,dist_km,dist_estimada) VALUES (3543907,'Rio Claro','SP','RIOCLARO',-22.4,-47.5,70,false),(3503208,'Araraquara','SP','ARARAQUARA',-21.8,-48.2,43,false),(3550308,'São Paulo','SP','SAOPAULO',-23.5,-46.6,230,false)");
  globalThis.fetch = (async (url: any, o: any) => {
    const u = String(url);
    if (recusa) return new Response("", { status: 403 });
    if (u.includes("/anuncio/publico")) return Response.json({ content: anuncios, last: true });
    if (u.includes("/anuncio/visitar/")) { visitas++; return Response.json({ id: Number(u.split("/").pop()), processos: [PROCESSO.replace(/\D/g, "")], juizo: "01 Vara Federal", gravames: true, observacaoGravames: "Penhora (AV-4)", cep: 13500000, matricula: "4691", quantidadeMaximaDeParcelas: 59, percentualMinimoValorEntrada: 25 }); }
    const { query } = JSON.parse(o.body).params.arguments;
    return Response.json({ result: { content: [{ text: JSON.stringify({ results: query === "Rio Claro/SP" ? lotes : [] }) }] } });
  }) as typeof fetch;
});
after(async () => { globalThis.fetch = original; await db.fechar(); });
const um = async (codigo: string) => (await db.q("SELECT o.*, c.selo, c.motivo, c.preco, (SELECT json_agg(e ORDER BY e.tipo) FROM etapa e WHERE e.oferta_id=o.id) etapas FROM oferta o JOIN calculo c ON c.oferta_id=o.id WHERE codigo=$1", [codigo]))[0];

test("coleta: detalhe uma vez, repetido e vencido ficam de fora", async () => {
  anuncios = [anuncio(), anuncio({ id: 700002, endereco: "R. Longe, 1, Centro - Sao Paulo/SP" })];
  assert.equal((await coletarComprei(db, "manual")).novos, 2);
  assert.equal(visitas, 1, "só abre a página de quem está perto");
  await coletarComprei(db, "manual");
  assert.equal(visitas, 1);
  const c = await um("700001");
  assert.equal(c.processo, PROCESSO); assert.equal(c.vara, "01 Vara Federal"); assert.match(c.regra_dividas, /AV-4/); assert.equal(c.municipio, 3543907);

  lotes = [lote(), lote({ lote_id: 900006, dt_fechamento: "quebrada" }), lote({ lote_id: 900002, dt_fechamento: "2020-01-01 10:00:00-03" }), lote({ lote_id: 900003, usuariovistorialotexstatusliberacaoextra: [{ nm: "Comprei" }] }), lote({ lote_id: 900007 }), lote({ lote_id: 900004, nm_cidade: "Outra" }),
    lote({ lote_id: 900005, nm_titulo_lote: "50% de Casa c/ 100m²", vl_lanceinicial: "300000.00", vl_lanceinicialsegundoleilao: null })];
  const r = await coletarJudiciais(db, "manual");
  assert.equal(r.novos, 2); assert.match(r.mensagem!, /1 com data vencida.*1 já vêm do Comprei.*1 anúncios iguais/);
  lotes = lotes.filter((l) => l.lote_id !== 900007);
  const parte = await um("900005");
  assert.equal(parte.selo, "atencao"); assert.match(parte.motivo, /50% do imóvel/);
});

test("coleta: correção da equipe fica, preço novo da fonte entra", async () => {
  const { id } = await um("900001");
  await db.q("UPDATE oferta SET detalhe_em=now(), area_privativa=500 WHERE id=$1", [id]);
  await db.q("UPDATE etapa SET data='2099-02-20T14:00:00Z' WHERE oferta_id=$1 AND tipo='2'", [id]);
  await coletarJudiciais(db, "manual");
  let o = await um("900001");
  assert.equal(o.area_privativa, 500); assert.ok(o.etapas[1].data);
  lotes[0] = lote({ vl_lanceinicial: "600000.00" });
  await coletarJudiciais(db, "manual");
  o = await um("900001");
  assert.equal(o.area_privativa, 500); assert.equal(o.etapas.length, 1); assert.equal(o.preco, 600000);
  assert.equal((await db.q("SELECT campo FROM historico WHERE oferta_id=$1", [id]))[0].campo, "Queda de preço");
});

test("coleta: some da fonte encerra, recusa não apaga nada", async () => {
  lotes = Array.from({ length: 5 }, (_, n) => lote({ lote_id: 1000 + n, dt_fechamento: "quebrada" }));
  await assert.rejects(coletarJudiciais(db, "manual"), /formato pode ter mudado/);
  lotes = [lote({ vl_lanceinicial: "600000.00" })];
  assert.equal((await coletarJudiciais(db, "manual")).encerrados, 1);
  recusa = true;
  await assert.rejects(coletarJudiciais(db, "manual"), /recusou/);
  assert.equal((await um("900001")).ativa, true);
  assert.equal((await db.q("SELECT situacao FROM coleta ORDER BY id DESC LIMIT 1"))[0].situacao, "recusada");
  recusa = false;
});
test("coleta: lista pela metade não grava, mas leilões que terminaram juntos não travam", async () => {
  lotes = Array.from({ length: 6 }, (_, n) => lote({ lote_id: 5000 + n, nm_titulo_lote: `Casa ${n}` }));
  await coletarJudiciais(db, "manual");
  lotes = [];
  await assert.rejects(coletarJudiciais(db, "manual"), /nada foi gravado/);
  await db.q("UPDATE oferta SET etapas_fonte=replace(etapas_fonte,'2099-','2020-') WHERE fonte='judiciais'");
  assert.equal((await coletarJudiciais(db, "manual")).encerrados, 6);
});
