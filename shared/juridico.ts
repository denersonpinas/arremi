// O que a tela e o servidor compartilham sobre a pesquisa jurídica.
export type TipoOnus = "penhora" | "arresto" | "indisponibilidade" | "acao" | "hipoteca" | "fiduciaria" | "usufruto" | "servidao" | "clausula";
export const ONUS: Record<TipoOnus, string> = {
  penhora: "Penhora", arresto: "Arresto ou sequestro", indisponibilidade: "Indisponibilidade de bens", acao: "Ação averbada", hipoteca: "Hipoteca",
  fiduciaria: "Alienação fiduciária", usufruto: "Usufruto", servidao: "Servidão", clausula: "Cláusula restritiva",
};
/** vigente: não achamos baixa. baixado: um ato posterior cancela. conferir: há cancelamento na matrícula, mas a leitura não liga um ao outro com certeza. */
export type SituacaoOnus = "vigente" | "baixado" | "conferir";
export type Ato = { sigla: string; numero: number; data: string | null; titulo: string; texto: string; pagina: number; valor: number | null; onus: TipoOnus | null; situacao: SituacaoOnus | null; porque: string | null };
export type Pessoa = { nome: string; documento: string; devedor: boolean };
export type LeituraMatricula = {
  matricula: string | null; inscricao: string | null; inscricaoParcial: boolean; certidao: string | null; atos: Ato[]; pessoas: Pessoa[]; processos: string[]; consolidada: boolean; falhas: string[];
};

export const VERIFICACOES = {
  iptu: { nome: "IPTU e taxas da prefeitura", valor: true, como: "Consulte no site da prefeitura com a inscrição do imóvel. Cada cidade tem o seu sistema, quase sempre com captcha ou senha." },
  condominio: { nome: "Condomínio", valor: true, como: "Não existe consulta pública. Peça o demonstrativo ao síndico ou à administradora." },
  consumo: { nome: "Água, luz e gás", valor: true, como: "Peça às concessionárias. Em geral exigem o número da ligação ou do cliente." },
  tjsp: { nome: "Processos no TJSP", valor: false, como: "Pesquise por nome e por CPF. Procure execução, cobrança de condomínio e ação sobre o leilão.", link: "https://esaj.tjsp.jus.br/cpopg/open.do", soUf: "SP" },
  trabalhista: { nome: "Débitos trabalhistas (CNDT)", valor: false, como: "Certidão gratuita do TST por CPF ou CNPJ. Pede captcha.", link: "https://www.tst.jus.br/certidao1" },
  protesto: { nome: "Protestos em cartório", valor: false, como: "Consulta gratuita por CPF ou CNPJ. Pede captcha ou cadastro.", link: "https://www.pesquisaprotesto.com.br/" },
  uniao: { nome: "Dívida ativa da União", valor: false, como: "Consulta pública da PGFN, a Dívida Aberta, por nome ou CPF.", link: "https://www.dividaaberta.pgfn.gov.br/consultar-devedores" },
  certidao: { nome: "Certidão atualizada da matrícula", valor: false, como: "O PDF da Caixa pode estar velho. A certidão nova é paga e sai pelo portal dos cartórios.", link: "https://ridigital.org.br/" },
} as const satisfies Record<string, { nome: string; valor: boolean; como: string; link?: string; soUf?: string }>;
export type ItemVerificacao = keyof typeof VERIFICACOES;
export const SITUACOES_VERIFICACAO = { limpo: "Consultado, nada encontrado", debito: "Consultado, há débito ou registro", na: "Não se aplica" } as const;

/** Confere os dígitos do CPF ou CNPJ. Serve de filtro contra número lido errado na imagem. */
export function documentoValido(d: string): boolean {
  const n = [...d].map(Number);
  if (new Set(n).size === 1) return false;
  const dig = (pesos: number[]) => { const r = pesos.reduce((s, p, i) => s + p * n[i], 0) % 11; return r < 2 ? 0 : 11 - r; };
  if (d.length === 11) return dig([10, 9, 8, 7, 6, 5, 4, 3, 2]) === n[9] && dig([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === n[10];
  if (d.length === 14) return dig([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === n[12] && dig([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === n[13];
  return false;
}
export const formatarDocumento = (d: string) => (d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d\d)/, "$1.$2.$3-$4") : d.replace(/(\d\d)(\d{3})(\d{3})(\d{4})(\d\d)/, "$1.$2.$3/$4-$5"));
/** Número único do CNJ: 20 dígitos com verificador módulo 97. */
export function processoValido(p: string): boolean {
  if (!/^\d{20}$/.test(p)) return false;
  return BigInt(p.slice(0, 7) + p.slice(9) + p.slice(7, 9)) % 97n === 1n;
}
export const formatarProcesso = (p: string) => p.replace(/(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})/, "$1-$2.$3.$4.$5.$6");

const TRT: Record<string, string> = { 1: "RJ", 2: "SP", 3: "MG", 4: "RS", 5: "BA", 6: "PE", 7: "CE", 8: "PA AP", 9: "PR", 10: "DF TO", 11: "AM RR", 12: "SC", 13: "PB", 14: "RO AC", 15: "SP", 16: "MA", 17: "ES", 18: "GO", 19: "AL", 20: "SE", 21: "RN", 22: "PI", 23: "MT", 24: "MS" };
const TRF: Record<string, string> = { 1: "AC AM AP BA DF GO MA MT PA PI RO RR TO", 2: "RJ ES", 3: "SP MS", 4: "RS SC PR", 5: "AL CE PB PE RN SE", 6: "MG" };
/** O tribunal atende o estado do imóvel? Ajuda a separar o devedor de quem só tem o mesmo nome. */
export function tribunalAtende(sigla: string, uf: string): boolean {
  const m = sigla.toUpperCase().match(/^(TJ|TRT|TRF)-?(\w+)$/);
  if (!m) return false;
  return m[1] === "TJ" ? m[2].startsWith(uf) : ((m[1] === "TRT" ? TRT : TRF)[String(Number(m[2]))] ?? "").split(" ").includes(uf);
}
