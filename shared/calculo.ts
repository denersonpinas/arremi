// Módulo único de cálculo: a mesma fórmula roda na coleta e na tela, para os números nunca divergirem.
import type { EtapaVenda, Selo } from "./tipos.ts";

export type PremissasCenario = {
  /** Dívidas assumidas, em fração da avaliação (0,10 = 10%). */
  dividasPct: number;
  /** Desocupação e reforma, em R$. */
  obra: number;
  custoMensal: number;
  meses: number;
};

export type Premissas = {
  comissao: number;
  /** Exceções por modalidade, em fração. */
  comissaoModalidade: Record<string, number>;
  itbi: number;
  registro: number;
  corretagem: number;
  imposto: number;
  retornoMinimo: number;
  /** Selic de referência ao ano. */
  selic: number;
  raioKm: number;
  fav: PremissasCenario;
  desf: PremissasCenario;
};

/** Valores do estudo de viabilidade. Precisam de confirmação da equipe. */
export const PREMISSAS_PADRAO: Premissas = {
  comissao: 0.05,
  comissaoModalidade: {},
  itbi: 0.02,
  registro: 2500,
  corretagem: 0.06,
  imposto: 0.15,
  retornoMinimo: 0.2,
  selic: 0.1375,
  raioKm: 100,
  fav: { dividasPct: 0, obra: 5000, custoMensal: 600, meses: 6 },
  desf: { dividasPct: 0.1, obra: 15000, custoMensal: 600, meses: 9 },
};

/** Ajustes feitos num imóvel. Campo ausente = vale a premissa padrão. */
export type AjusteCenario = { dividas?: number; obra?: number; custoMensal?: number; meses?: number };
export type Ajustes = {
  comissao?: number;
  itbi?: number;
  registro?: number;
  corretagem?: number;
  imposto?: number;
  fav?: AjusteCenario;
  desf?: AjusteCenario;
};

export type Custos = {
  comissao: number;
  itbi: number;
  registro: number;
  corretagem: number;
  imposto: number;
  dividas: number;
  obra: number;
  custoMensal: number;
  meses: number;
};

export type Resultado = {
  lance: number;
  comissao: number;
  itbi: number;
  registro: number;
  dividas: number;
  obra: number;
  mensal: number;
  investido: number;
  vendaLiquida: number;
  impostoGanho: number;
  lucro: number;
  retorno: number;
  retornoAno: number;
  /** Maior preço que ainda entrega o retorno mínimo. Zero quando nenhum lance atinge a meta. */
  lanceMaximo: number;
};

export function custosDoCenario(
  p: Premissas,
  cenario: "fav" | "desf",
  o: { avaliacao: number | null; modalidade?: string | null; itbiMunicipio?: number | null; ajustes?: Ajustes | null },
): Custos {
  const c = p[cenario];
  const a = o.ajustes ?? {};
  const ac = a[cenario] ?? {};
  return {
    comissao: a.comissao ?? p.comissaoModalidade[o.modalidade ?? ""] ?? p.comissao,
    itbi: a.itbi ?? o.itbiMunicipio ?? p.itbi,
    registro: a.registro ?? p.registro,
    corretagem: a.corretagem ?? p.corretagem,
    imposto: a.imposto ?? p.imposto,
    dividas: ac.dividas ?? c.dividasPct * (o.avaliacao ?? 0),
    obra: ac.obra ?? c.obra,
    custoMensal: ac.custoMensal ?? c.custoMensal,
    meses: ac.meses ?? c.meses,
  };
}

export function simular(lance: number, revenda: number, k: Custos, retornoMinimo: number): Resultado {
  const mensal = k.custoMensal * k.meses;
  const fixos = k.registro + k.dividas + k.obra + mensal;
  const investido = lance * (1 + k.comissao + k.itbi) + fixos;
  const vendaLiquida = revenda * (1 - k.corretagem);
  const ganho = vendaLiquida - investido;
  const impostoGanho = Math.max(0, ganho) * k.imposto;
  const lucro = ganho - impostoGanho;
  const retorno = investido > 0 ? lucro / investido : 0;
  const retornoAno = k.meses > 0 && retorno > -1 ? (1 + retorno) ** (12 / k.meses) - 1 : retorno;
  // (1 - t)(V' - I) = r·I  =>  I = (1 - t)V' / (1 - t + r), com I = L(1 + c + i) + F
  const investidoMax = ((1 - k.imposto) * vendaLiquida) / (1 - k.imposto + retornoMinimo);
  const lanceMaximo = Math.max(0, (investidoMax - fixos) / (1 + k.comissao + k.itbi));
  return {
    lance,
    comissao: lance * k.comissao,
    itbi: lance * k.itbi,
    registro: k.registro,
    dividas: k.dividas,
    obra: k.obra,
    mensal,
    investido,
    vendaLiquida,
    impostoGanho,
    lucro,
    retorno,
    retornoAno,
    lanceMaximo,
  };
}

/** Quanto o lucro muda se cada hipótese piorar. */
export function sensibilidade(lance: number, revenda: number, k: Custos, retornoMinimo: number) {
  const base = simular(lance, revenda, k, retornoMinimo).lucro;
  const d = (rev: number, kk: Custos) => simular(lance, rev, kk, retornoMinimo).lucro - base;
  return [
    { nome: "Revenda 10% menor", efeito: d(revenda * 0.9, k) },
    { nome: "Três meses a mais", efeito: d(revenda, { ...k, meses: k.meses + 3 }) },
    { nome: "Desocupação e reforma 50% mais caras", efeito: d(revenda, { ...k, obra: k.obra * 1.5 }) },
  ].sort((a, b) => a.efeito - b.efeito);
}

/** Etapas ainda por acontecer. Etapa sem data conta como aberta. */
export function etapasAbertas(etapas: EtapaVenda[], agora: Date): EtapaVenda[] {
  return etapas
    .filter((e) => !e.data || new Date(e.data) >= agora)
    .sort((a, b) => (a.data ? +new Date(a.data) : Infinity) - (b.data ? +new Date(b.data) : Infinity) || a.tipo.localeCompare(b.tipo));
}

export type EntradaAvaliacao = {
  modalidade: string | null;
  avaliacao: number | null;
  area: number | null;
  gravame: boolean | null;
  /** Preenchido quando a venda não é do imóvel inteiro. */
  parcial?: string | null;
  etapas: EtapaVenda[];
  itbiMunicipio?: number | null;
  ajustes?: Ajustes | null;
  /** Preço de mercado por m², apurado pela equipe. */
  precoM2?: number | null;
  agora: Date;
};

export type Avaliacao = {
  selo: Selo;
  motivo: string;
  /** Revenda baseada só na avaliação da fonte. */
  fraca: boolean;
  /** Preço usado na conta: o menor mínimo entre as etapas que ainda vão acontecer. */
  preco: number | null;
  etapaPreco: EtapaVenda["tipo"] | null;
  proxima: EtapaVenda | null;
  revenda: number | null;
  desconto: number | null;
  fav: Resultado | null;
  desf: Resultado | null;
};

export function avaliar(e: EntradaAvaliacao, p: Premissas): Avaliacao {
  const abertas = etapasAbertas(e.etapas, e.agora);
  const proxima = abertas[0] ?? null;
  const comPreco = abertas.filter((x) => x.minimo != null && x.minimo > 0);
  const melhor = comPreco.reduce<EtapaVenda | null>((m, x) => (!m || x.minimo! < m.minimo! ? x : m), null);
  const preco = melhor?.minimo ?? null;
  const usaMercado = !!e.precoM2 && !!e.area;
  const revenda = usaMercado ? e.precoM2! * e.area! : (e.avaliacao ?? null);
  const fraca = !usaMercado;
  const desconto = preco != null && e.avaliacao ? 1 - preco / e.avaliacao : null;

  let fav: Resultado | null = null;
  let desf: Resultado | null = null;
  if (preco != null && revenda) {
    const base = { avaliacao: e.avaliacao, modalidade: e.modalidade, itbiMunicipio: e.itbiMunicipio, ajustes: e.ajustes };
    fav = simular(preco, revenda, custosDoCenario(p, "fav", base), p.retornoMinimo);
    desf = simular(preco, revenda, custosDoCenario(p, "desf", base), p.retornoMinimo);
  }
  const r = (selo: Selo, motivo: string): Avaliacao => ({
    selo, motivo, fraca, preco, etapaPreco: melhor?.tipo ?? null, proxima, revenda, desconto, fav, desf,
  });

  if (e.etapas.length && !abertas.length) return r("faltam", "A data da venda já passou. Confira a página oficial.");
  if (preco == null) return r("faltam", "Falta o preço mínimo.");
  if (!e.avaliacao && !usaMercado) return r("faltam", "Falta a avaliação ou o preço de mercado.");
  if (!e.area) return r("faltam", "Falta a área do imóvel.");
  if (!fav || !desf) return r("faltam", "Faltam dados para o cálculo.");

  const meta = p.retornoMinimo;
  // A lista da Caixa só traz o 1º leilão; o 2º costuma ser mais barato. Sem ele, um resultado ruim não é conclusivo.
  const falta2 = e.modalidade === "Leilão SFI" && !e.etapas.some((x) => x.tipo === "2");
  if (fav.retorno < meta) {
    return falta2
      ? r("faltam", "Falta ler o 2º leilão na página da Caixa. O preço da lista é só o do 1º.")
      : r("fora", "Nem o cenário favorável atinge a meta.");
  }
  // Quem compra uma parte ou só direitos não revende como quem tem o imóvel todo: a conta não basta para recomendar.
  if (e.parcial) return r("atencao", `Atinge a meta na conta, mas a venda não é do imóvel inteiro: ${e.parcial.charAt(0).toLowerCase()}${e.parcial.slice(1)}.`);
  if (e.gravame) return r("atencao", "Atinge a meta no cenário favorável, mas existe gravame.");
  if (desf.lucro < 0) return r("atencao", "Atinge a meta no cenário favorável, mas dá prejuízo no desfavorável.");
  return r("vale", "Atinge a meta no cenário favorável e não dá prejuízo no desfavorável.");
}

export function mediana(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
