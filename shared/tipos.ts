export type Perfil = "admin" | "analista" | "leitor";
export const PERFIS: Record<Perfil, string> = { admin: "Administrador", analista: "Analista", leitor: "Leitor" };

export type Selo = "vale" | "atencao" | "fora" | "faltam";
export const SELOS: Record<Selo, { nome: string; icone: string }> = {
  vale: { nome: "Vale analisar", icone: "✓" },
  atencao: { nome: "Atenção", icone: "!" },
  fora: { nome: "Fora da meta", icone: "–" },
  faltam: { nome: "Faltam dados", icone: "?" },
};

export type EtapaFunil = "triagem" | "analise" | "aprovado" | "lance" | "arrematado" | "perdido" | "descartado";
export const FUNIL: Record<EtapaFunil, string> = {
  triagem: "Triagem",
  analise: "Em análise",
  aprovado: "Aprovado",
  lance: "Lance feito",
  arrematado: "Arrematado",
  perdido: "Perdido",
  descartado: "Descartado",
};

export const MOTIVOS_DESCARTE = [
  "Margem insuficiente",
  "Ocupado",
  "Dívidas altas",
  "Gravame ou problema na matrícula",
  "Localização",
  "Estado do imóvel",
  "Não é imóvel",
  "Outro",
] as const;

export const MODALIDADES = [
  "Leilão SFI",
  "Licitação Aberta",
  "Venda Online",
  "Venda Direta",
  "Leilão público",
  "Leilão judicial",
  "Venda direta judicial",
  "Leilão extrajudicial",
] as const;

export const TIPOS = ["Apartamento", "Casa", "Terreno", "Comercial", "Outro"] as const;

export type TipoEtapa = "1" | "2" | "unica";
export type EtapaVenda = { tipo: TipoEtapa; data: string | null; minimo: number | null };

export type Ocupacao = "desocupado" | "ocupado";
