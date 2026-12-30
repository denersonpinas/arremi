import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { abrirBanco, type Db } from "../server/db.ts";
import { criarApp } from "../server/app.ts";
import { codigoTotp } from "../server/auth.ts";
import { CSV } from "./arquivos/csv.ts";

let db: Db, app: ReturnType<typeof criarApp>;
const senha = crypto.randomBytes(12).toString("hex");
type R = { s: number; b: any };
const cliente = () => {
  let cookie = "";
  return async (m: string, url: string, corpo?: unknown): Promise<R> => {
    const bruto = typeof corpo === "string";
    const r = await app.request(`/api${url}`, { method: m, headers: { cookie, "x-achei": "1", ...(corpo && !bruto ? { "content-type": "application/json" } : {}) }, body: corpo == null ? undefined : bruto ? corpo : JSON.stringify(corpo) });
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    const t = await r.text();
    return { s: r.status, b: t.startsWith("{") || t.startsWith("[") ? JSON.parse(t) : t };
  };
};
let admin: ReturnType<typeof cliente>, analista: ReturnType<typeof cliente>, leitor: ReturnType<typeof cliente>;
let ap = 0, terreno = 0;

before(async () => {
  db = await abrirBanco("memoria");
  app = criarApp(db);
  await db.q("INSERT INTO municipio (codigo,nome,uf,chave,lat,lon,dist_km,dist_estimada) VALUES (3548906,'São Carlos','SP','SAOCARLOS',-22,-47.9,0,false),(3503208,'Araraquara','SP','ARARAQUARA',-21.8,-48.2,43,false)");
  admin = cliente(); analista = cliente(); leitor = cliente();
});
after(() => db.fechar());

test("primeiro acesso cria um só administrador", async () => {
  assert.equal((await cliente()("GET", "/painel")).s, 401);
  assert.equal((await admin("POST", "/primeiro-acesso", { nome: "A", email: "a@x.com", senha: "curta" })).s, 422);
  assert.equal((await admin("POST", "/primeiro-acesso", { nome: "A", email: "a@x.com", senha })).s, 200);
  assert.equal((await cliente()("POST", "/primeiro-acesso", { nome: "B", email: "b@x.com", senha })).s, 403);
});
test("convites e perfis", async () => {
  for (const [c, perfil] of [[analista, "analista"], [leitor, "leitor"]] as const) {
    const r = await admin("POST", "/equipe", { nome: perfil, email: `${perfil}@x.com`, perfil });
    const token = r.b.link.split("#")[1];
    assert.equal((await c("POST", "/convite", { token, senha })).s, 200);
    assert.equal((await cliente()("POST", "/convite", { token, senha })).s, 403, "convite vale uma vez");
  }
  assert.equal((await analista("GET", "/equipe")).s, 403);
  assert.equal((await leitor("PUT", "/premissas", {})).s, 403);
});
test("pedido sem a marca da ferramenta é recusado", async () => {
  assert.equal((await app.request("/api/sair", { method: "POST" })).status, 403);
});
test("envio da lista: prévia não grava, gravação sim", async () => {
  assert.equal((await analista("POST", "/fontes/caixa/previa", CSV)).s, 403);
  const p = await admin("POST", "/fontes/caixa/previa", CSV);
  assert.equal(p.b.novos, 2); assert.equal(p.b.semMunicipio, 0);
  assert.equal((await admin("GET", "/ofertas")).b.total, 0);
  assert.equal((await admin("POST", "/fontes/caixa/gravar", CSV)).b.novos, 2);
  const l = (await leitor("GET", "/ofertas?raio=100")).b;
  assert.equal(l.total, 2);
  ap = l.itens.find((o: any) => o.tipo === "Apartamento").id; terreno = l.itens.find((o: any) => o.tipo === "Terreno").id;
  assert.equal(l.itens.find((o: any) => o.id === ap).selo, "faltam");
});
test("filtros e busca", async () => {
  const n = async (q: string) => (await admin("GET", `/ofertas?${q}`)).b.total;
  assert.equal(await n("tipo=Terreno"), 1); assert.equal(await n("preco_max=50.000"), 1); assert.equal(await n("q=abdelnur"), 1); assert.equal(await n("q=são carlos"), 2);
  assert.equal(await n("q=100%25"), 0); assert.equal(await n("falta=segundo"), 1); assert.equal(await n("origem=3503208&raio=10"), 0); assert.equal(await n("origem=3503208&raio=80"), 2);
  assert.equal(await n("q=' OR 1=1 --"), 0);
  const s = (await admin("GET", "/ofertas?tipo=Terreno&preco_min=1000000")).b.sugestao;
  assert.equal(s.chave, "preco_min"); assert.equal(s.total, 1);
  const mapa = (await admin("GET", "/ofertas/mapa")).b;
  assert.equal(mapa.total, 2); assert.equal(mapa.itens.length, 2);
  assert.equal(mapa.itens[0].precisao, "cidade"); assert.equal(mapa.itens[0].lat, -22);
  await db.q("UPDATE oferta SET lat=-22.01, lon=-47.91, precisao='rua' WHERE id=$1", [ap]);
  const noMapa = (await admin("GET", "/ofertas/mapa?tipo=Apartamento")).b.itens[0];
  assert.equal(noMapa.precisao, "rua"); assert.equal(noMapa.lat, -22.01);
  assert.match((await leitor("GET", "/ofertas/csv")).b, /editais\/matricula\/SP\/8555523258367\.pdf/);
  assert.match((await leitor("GET", "/ofertas/csv")).b, /Antenor|ANTENOR/);
});
test("2º leilão lido na ficha muda o selo e sobrevive a nova lista", async () => {
  const etapas = [{ tipo: "1", data: "2099-01-15T13:00:00Z", minimo: 164000 }, { tipo: "2", data: "2099-01-25T13:00:00Z", minimo: 98400 }];
  assert.equal((await leitor("PUT", `/ofertas/${ap}/detalhe`, { etapas })).s, 403);
  assert.equal((await analista("PUT", `/ofertas/${ap}/detalhe`, { etapas, area_privativa: 43.3 })).s, 200);
  let o = (await admin("GET", `/ofertas/${ap}`)).b;
  assert.equal(o.oferta.selo, "vale"); assert.equal(Math.round(o.oferta.lance_fav), 106258); assert.equal(Math.round(o.oferta.lance_desf), 79903);
  assert.equal(o.oferta.area_total, null); // a pessoa conferiu e deixou em branco
  await admin("POST", "/fontes/caixa/gravar", CSV);
  o = (await admin("GET", `/ofertas/${ap}`)).b;
  assert.equal(o.etapas.length, 2); assert.equal(o.etapas[1].minimo, 98400);
});
test("texto de outro imóvel é recusado", async () => {
  assert.equal((await analista("POST", `/ofertas/${ap}/detalhe/ler`, { texto: "Número do imóvel: 111111-1111111\nValor de avaliação: R$ 1.000,00" })).s, 422);
});
test("mudança de preço vira histórico; imóvel que some é encerrado", async () => {
  const r = await admin("POST", "/fontes/caixa/gravar", CSV.replace("48.455,79", "40.000,00"));
  assert.equal(r.b.alterados, 1);
  const o = (await admin("GET", `/ofertas/${terreno}`)).b;
  assert.equal(o.oferta.preco, 40000); assert.equal(o.historico[0].campo, "Queda de preço");
  assert.equal((await admin("GET", "/ofertas?queda=1")).b.total, 1);
  const so1 = CSV.split("\n").filter((l) => !l.includes("8444435153464")).join("\n");
  assert.equal((await admin("POST", "/fontes/caixa/gravar", so1)).b.encerrados, 1);
  assert.equal((await admin("GET", `/ofertas/${terreno}`)).b.oferta.ativa, false);
  await admin("POST", "/fontes/caixa/gravar", CSV);
  assert.equal((await admin("GET", `/ofertas/${terreno}`)).b.oferta.ativa, true);
});
test("queda de volume acima de 30% bloqueia a gravação", async () => {
  const linha = CSV.split("\n")[3];
  const cab = CSV.split("\n").slice(0, 3).join("\n");
  const muitos = cab.replace("28/12", "29/12") + "\n" + Array.from({ length: 30 }, (_, i) => linha.replace("8444435153464", String(9000000000000 + i)).replace(";SP ;", ";RJ ;")).join("\n");
  assert.equal((await admin("POST", "/fontes/caixa/gravar", muitos)).s, 200);
  const poucos = muitos.split("\n").slice(0, 13).join("\n");
  assert.match((await admin("POST", "/fontes/caixa/previa", poucos)).b.bloqueio, /30%/);
  assert.equal((await admin("POST", "/fontes/caixa/gravar", poucos)).s, 422);
  assert.equal((await admin("GET", "/ofertas?uf=RJ")).b.total, 30);
});
test("funil exige apuração e aprovação do administrador", async () => {
  const mover = (c: typeof admin, b: object) => c("POST", `/ofertas/${ap}/mover`, b);
  assert.equal((await mover(leitor, { etapa: "triagem" })).s, 403);
  assert.equal((await mover(analista, { etapa: "triagem" })).s, 200);
  assert.equal((await mover(analista, { etapa: "analise" })).s, 422);
  const eq = (await analista("GET", `/ofertas/${ap}`)).b.equipe;
  assert.equal((await analista("PATCH", `/ofertas/${ap}/analise`, { responsavel_id: eq.find((e: any) => e.nome === "analista").id })).s, 200);
  assert.equal((await mover(analista, { etapa: "analise" })).s, 200);
  assert.equal((await mover(analista, { etapa: "aprovado", lance_aprovado: 1 })).s, 403);
  assert.match((await mover(admin, { etapa: "aprovado", lance_aprovado: 100000 })).b.erro, /edital.*comparáveis/);
  await analista("PATCH", `/ofertas/${ap}/analise`, { edital_lido: true, matricula_lida: true, dividas: 0, ocupacao: "desocupado" });
  for (const n of [1, 2, 3]) await analista("POST", `/ofertas/${ap}/comparaveis`, { endereco: `Rua ${n}`, area: 43, preco: 160000 });
  assert.equal((await mover(admin, { etapa: "aprovado", lance_aprovado: 100000 })).s, 200);
  assert.equal((await analista("PATCH", `/ofertas/${ap}/analise`, { preco_m2: 9000 })).s, 403);
  // A simulação de custo não mexe nos números aprovados: continua livre, com limites e só com campos conhecidos.
  assert.equal((await analista("PATCH", `/ofertas/${ap}/analise`, { simulacao: { itbi: 0.02, registro: 3000, invasor: 1 } })).s, 200);
  assert.deepEqual((await analista("GET", `/ofertas/${ap}`)).b.analise.simulacao, { itbi: 0.02, registro: 3000 });
  assert.equal((await analista("PATCH", `/ofertas/${ap}/analise`, { simulacao: { itbi: 5 } })).s, 422);
  assert.equal((await mover(admin, { etapa: "lance", lance_valor: 100001, lance_data: "2099-01-25" })).s, 422);
  assert.equal((await mover(admin, { etapa: "lance", lance_valor: 99000, lance_data: "2099-01-25" })).s, 200);
});
test("mudar premissas não altera análise aprovada", async () => {
  const antes = (await admin("GET", `/ofertas/${ap}`)).b.oferta.lance_fav;
  const p = (await admin("GET", "/premissas")).b.atual;
  const nova = { ...p, retornoMinimo: 0.5 };
  assert.ok((await admin("POST", "/premissas/previa", nova)).b.mudam >= 1);
  assert.equal((await admin("PUT", "/premissas", nova)).s, 200);
  assert.equal((await admin("GET", `/ofertas/${ap}`)).b.oferta.lance_fav, antes);
});
test("duas etapas", async () => {
  const { segredo } = (await leitor("POST", "/conta/2fa/iniciar", {})).b;
  const cod = () => codigoTotp(segredo, Math.floor(Date.now() / 30000));
  assert.equal((await leitor("POST", "/conta/2fa/confirmar", { codigo: cod() })).s, 200);
  const c = cliente();
  assert.equal((await c("POST", "/entrar", { email: "leitor@x.com", senha: "errada-errada" })).s, 401);
  assert.equal((await c("POST", "/entrar", { email: "leitor@x.com", senha })).b.falta2fa, true);
  assert.equal((await c("GET", "/painel")).s, 401);
  assert.equal((await c("POST", "/entrar/codigo", { codigo: cod() })).s, 200);
  assert.equal((await c("GET", "/painel")).s, 200);
});
test("telas de leitura respondem", async () => {
  for (const u of ["/painel", "/funil", "/fontes", "/premissas", "/situacao", "/filtros", "/municipios?q=sao"]) assert.equal((await leitor("GET", u)).s, 200, u);
});
