// Simulação do custo de aquisição, no formato da planilha "Simulação de compra" da equipe.
import type { Premissas } from "./calculo.ts";

export type Simulacao = {
  compra: number; venda: number; avaliacao: number;
  /** Frações: 0,05 = 5%. */
  entrada: number; juros: number; comissao: number; itbi: number; corretagem: number; imposto: number;
  /** Meses. */
  prazo: number; meses: number;
  registro: number; advogado: number; reforma: number;
  /** IPTU e condomínio atrasados. */
  outros: number;
  iptuMes: number; condominioMes: number;
};
export type CampoSimulacao = keyof Simulacao;

/** Limites aceitos em cada campo. Servem à tela e ao servidor. */
export const LIMITES: Record<CampoSimulacao, [number, number]> = {
  compra: [1, 1e10], venda: [0, 1e10], avaliacao: [0, 1e10],
  entrada: [0, 1], juros: [0, 1], comissao: [0, 1], itbi: [0, 0.2], corretagem: [0, 0.5], imposto: [0, 1],
  prazo: [1, 480], meses: [0, 480],
  registro: [0, 1e8], advogado: [0, 1e8], reforma: [0, 1e8], outros: [0, 1e10], iptuMes: [0, 1e7], condominioMes: [0, 1e7],
};

/** Valores fixos da planilha. A taxa de juros está em branco nela: 11,49% é referência de mercado de dez/2026 e precisa ser confirmada. */
export const PLANILHA = { entrada: 0.05, juros: 0.1149, prazo: 360, meses: 12, itbi: 0.0175, registro: 4500, outrosPct: 0.1, corretagem: 0.06, imposto: 0.15 };

type Entrada = {
  fonte: string; modalidade: string | null; cidade: string; financiamento: boolean | null;
  preco: number | null; revenda: number | null; fraca: boolean; avaliacao: number | null; itbi_municipio: number | null;
};
type Analise = { dividas?: number | null; valor_final?: number | null; etapa?: string | null; ajustes?: { itbi?: number; registro?: number; comissao?: number } | null } | null;

/** Preenchimento automático e, para cada campo, de onde o número veio. */
export function preencher(o: Entrada, a: Analise, p: Premissas): { valores: Simulacao; origem: Partial<Record<CampoSimulacao, string>> } {
  const aj = a?.ajustes ?? {}, arrematado = a?.etapa === "arrematado" && !!a.valor_final;
  const semLeiloeiro = o.fonte === "caixa" && /^Venda/.test(o.modalidade ?? "");
  const daModalidade = p.comissaoModalidade[o.modalidade ?? ""];
  const compra = (arrematado ? a!.valor_final : o.preco) ?? 0, avaliacao = o.avaliacao ?? 0;
  return {
    valores: {
      compra, avaliacao, venda: o.revenda ?? avaliacao,
      entrada: o.financiamento === false ? 1 : PLANILHA.entrada, juros: PLANILHA.juros, prazo: PLANILHA.prazo, meses: PLANILHA.meses,
      comissao: aj.comissao ?? daModalidade ?? (semLeiloeiro ? 0 : p.comissao),
      itbi: aj.itbi ?? o.itbi_municipio ?? PLANILHA.itbi, registro: aj.registro ?? PLANILHA.registro,
      advogado: 0, reforma: 0, outros: a?.dividas ?? Math.round(avaliacao * PLANILHA.outrosPct * 100) / 100,
      iptuMes: 0, condominioMes: 0, corretagem: PLANILHA.corretagem, imposto: PLANILHA.imposto,
    },
    origem: {
      compra: arrematado ? "Valor da arrematação" : o.preco ? "Menor preço em aberto" : "Falta informar",
      avaliacao: o.avaliacao ? "Avaliação da fonte" : "Falta informar",
      venda: !o.revenda && !avaliacao ? "Falta informar" : o.fraca || !o.revenda ? "Igual à avaliação. Troque pelo preço de mercado" : "Preço de mercado apurado",
      entrada: o.financiamento === false ? "Este imóvel não aceita financiamento" : o.financiamento ? "Da planilha. O imóvel aceita financiamento" : "Da planilha. Confirme se aceita financiamento",
      juros: "Referência de mercado, confirme no banco", prazo: "Da planilha", meses: "Da planilha",
      comissao: aj.comissao != null ? "Ajustada na análise" : daModalidade == null && semLeiloeiro ? "Venda sem leiloeiro" : "Das premissas. Confira no edital",
      itbi: aj.itbi != null ? "Ajustado na análise" : o.itbi_municipio != null ? `Alíquota de ${o.cidade}` : `Da planilha. Confirme em ${o.cidade}`,
      registro: aj.registro != null ? "Ajustado na análise" : "Da planilha",
      advogado: "Zero, como na planilha", reforma: "Zero, como na planilha",
      outros: a?.dividas != null ? "Dívidas apuradas pela equipe" : "10% da avaliação, como na planilha",
      iptuMes: "Falta informar", condominioMes: "Falta informar", corretagem: "Da planilha", imposto: "Da planilha",
    },
  };
}

export type Sistema = "price" | "sac";
/** Parcelas pagas em n meses e o saldo que sobra. A taxa é efetiva ao ano, sem TR, seguro nem tarifa. */
export function financiar(valor: number, jurosAno: number, prazo: number, meses: number, sistema: Sistema): { pago: number; saldo: number; primeira: number } {
  const n = Math.min(Math.round(meses), prazo), i = (1 + jurosAno) ** (1 / 12) - 1;
  if (valor <= 0) return { pago: 0, saldo: 0, primeira: 0 };
  if (sistema === "sac" || i === 0) {
    const amort = valor / prazo;
    return { pago: n * amort + i * (n * valor - (amort * n * (n - 1)) / 2), saldo: valor - n * amort, primeira: amort + valor * i };
  }
  const parcela = (valor * i) / (1 - (1 + i) ** -prazo);
  return { pago: parcela * n, saldo: Math.max(0, valor * (1 + i) ** n - (parcela * ((1 + i) ** n - 1)) / i), primeira: parcela };
}

export function custoAquisicao(s: Simulacao, sistema: Sistema) {
  const entrada = s.compra * s.entrada, financiado = s.compra - entrada;
  const f = financiar(financiado, s.juros, s.prazo, s.meses, sistema);
  const comissao = s.compra * s.comissao, itbi = s.compra * s.itbi;
  const arrematacao = comissao + itbi + s.registro + s.advogado, extras = s.reforma + s.outros;
  const iptu = s.iptuMes * s.meses, condominio = s.condominioMes * s.meses;
  const posArrematacao = iptu + condominio + f.pago;
  /** Tudo o que sai do bolso até a venda. */
  const custo = entrada + arrematacao + extras + posArrematacao;
  const corretor = s.venda * s.corretagem;
  const ganho = s.venda - corretor - f.saldo - custo;
  const imposto = Math.max(0, ganho) * s.imposto;
  const vendaReal = s.venda - corretor - imposto - f.saldo, lucro = vendaReal - custo;
  return {
    desconto: s.avaliacao ? 1 - s.compra / s.avaliacao : null,
    entrada, financiado, primeira: f.primeira, comissao, itbi, arrematacao, extras, iptu, condominio, parcelas: f.pago, posArrematacao, custo,
    corretor, imposto, saldo: f.saldo, vendaReal, lucro, retorno: custo > 0 ? lucro / custo : null,
  };
}
