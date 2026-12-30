// Leitura de anúncios escritos em texto livre: processo, vara, matrícula, áreas e se a venda é só de uma parte do imóvel.
import { numero, semAcento } from "../../shared/formato.ts";
import { formatarProcesso, processoValido } from "../../shared/juridico.ts";

const ENTIDADES: Record<string, string> = { nbsp: " ", amp: "&", quot: '"', lt: "<", gt: ">", ordm: "º", ordf: "ª", sup2: "²", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", atilde: "ã", otilde: "õ", ccedil: "ç", acirc: "â", ecirc: "ê", ocirc: "ô", agrave: "à", ndash: "–", mdash: "—" };
const acento = (nome: string) => { const base = ENTIDADES[nome.toLowerCase()]; return base && /^[A-Z]/.test(nome) ? base.toUpperCase() : base; };
export const semHtml = (s: unknown): string =>
  String(s ?? "").replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")
    .replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff))).replace(/&(\w+);/g, (t, n) => acento(n) ?? t).replace(/\s+/g, " ").trim();

/** Não guarda o nome nem o CPF de quem perdeu o imóvel: para a análise basta o processo. */
export const semPartes = (s: string): string =>
  s.replace(/\b((?:de\s+)?propriedade\s+d[eoa]s?|executad[oa]s?\s*:|exequentes?\s*:|propriet[áa]ri[oa]s?\s*:|r[ée]us?\s*:)\s+[A-ZÀ-Ý][\wÀ-ÿ'’]*(?:\s+(?:(?:de|da|do|dos|das|e)\s+)*[A-ZÀ-Ý][\wÀ-ÿ'’]*)*/g, "$1 (nome omitido)")
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "(CPF omitido)");

export function processoDe(s: string): string | null {
  for (const m of s.matchAll(/(?<!\d)\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}(?!\d)/g)) {
    const d = m[0].replace(/\D/g, "");
    if (processoValido(d)) return formatarProcesso(d);
  }
  return null;
}
/** O número do processo diz o tribunal. O site da vara só aparece no texto ou no edital. */
export function tribunalDe(processo: string | null): string | null {
  const m = processo?.match(/\.(\d)\.(\d\d)\.\d{4}$/);
  if (!m) return null;
  const n = Number(m[2]);
  if (m[1] === "5") return `TRT da ${n}ª Região`;
  if (m[1] === "4") return `TRF da ${n}ª Região`;
  if (m[1] === "8") return n ? `TJ${"AC AL AP AM BA CE DFT ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SE SP TO".split(" ")[n - 1] ?? ""}` : null;
  return null;
}
export const varaDe = (s: string): string | null => s.match(/\d{1,3}\s?[ªaº°]\s*(?:VT\b|Vara\b)[^,.;()–]{0,60}/i)?.[0].trim() ?? null;

export const matriculaDe = (s: string): string | null =>
  (s.match(/matr[íi]cul(?:a|ad[oa])(?:\s+sob)?(?:\s+o)?\s*(?:n[úu]mero|n)?[.\sº°o]*(\d[\d.]*\d)/i) ?? s.match(/\bCRI\b(?:\s+local)?(?:\s+sob)?(?:\s+o)?\s*n?[.\sº°o]*(\d[\d.]*\d)/i))?.[1] ?? null;

const NUM = String.raw`(\d[\d.]*(?:,\d+)?)\s?(?:m2\b|m²|metros quadrados)`;
const area = (s: string, antes: string): number | null => {
  const n = numero(s.match(new RegExp(`${antes}${NUM}`, "i"))?.[1]);
  return n && n >= 5 ? n : null;
};
/** Só usa medida que o texto diz o que é. O título vale mais, porque a descrição cita cômodos, vizinhos e área comum. */
export function areasDe(titulo: string, descricao: string) {
  [titulo, descricao] = [titulo, descricao].map((s) => s.replace(/\baprox(?:imadamente)?\.?\s*/gi, ""));
  const achar = (antes: string) => area(titulo, antes) ?? area(descricao, antes);
  const dita = String.raw`(?:[áa]rea\s+(?:[úu]til|privativa|constru[íi]da|edificada)|constru[íi]d[oa]s?)\b[^.;\d²]{0,25}`;
  return {
    area_terreno: achar(String.raw`(?:terrenos?|glebas?(?: de terras?)?|lote)\b[^.;\d²]{0,40}`),
    area_privativa: area(titulo, dita) ?? area(titulo, String.raw`\b(?:apart[a-z.]*|apto\.?|casas?|sobrados?|sala|galp[ãa]o|loja|pr[ée]dio)\b(?:(?!terreno)[^;²]){0,45}?(?<![\d.,])`) ?? area(descricao, dita),
    area_total: achar(String.raw`[áa]rea\s+total\b[^.;\d²]{0,20}`),
  };
}

const TIPOS: [RegExp, string][] = [
  [/\b(vagas?|box)\b/, "Outro"], [/\b(apart\w*|apto?s?|flat|kitnet|cobertura)\b/, "Apartamento"], [/\b(casas?|sobrados?|residencia)\b(?! branca)/, "Casa"],
  [/\b(galpao|galpoes|barracao|salas?|lojas?|predios?|comercia(l|is)|industria(l|is)|edificacoes)\b/, "Comercial"],
  [/\b(sitio|fazenda|chacara|rural)\b/, "Outro"], [/\b(terrenos?|glebas?|lotes?)\b/, "Terreno"],
];
/** O primeiro tipo citado é o que se vende: em "Galpão - Terreno com 500 m²", é o galpão. */
export function tipoDe(titulo: string, categoria = ""): string {
  const t = semAcento(titulo).toLowerCase(), k = semAcento(categoria).toLowerCase();
  if (/\bresidencial\b/.test(t) && /\bpredio\b/.test(t)) return "Casa";
  let melhor = Infinity, tipo = "";
  for (const [re, nome] of TIPOS) { const i = t.search(re); if (i >= 0 && i < melhor) { melhor = i; tipo = nome; } }
  return tipo || TIPOS.find(([re]) => re.test(k))?.[1] || "Outro";
}

/** Diz o que se vende quando não é o imóvel inteiro. "Fração ideal" na descrição de apartamento é normal e não conta. */
export function parcialDe(titulo: string, descricao: string): string | null {
  const comeco = descricao.replace(/^(?:\s*\([^)]*\)|\s*LOTE\s+\d+[^(]{0,20})+/i, "").slice(0, 200);
  const parte = String.raw`(?<![\d.,])(\d{1,2}(?:[.,]\d+)?)\s?%\s*(?:\([^)]*\)\s*)?(?:-\s*)?(?:d[eoa]s?\s+)?(?:uma?\s+)?`;
  const coisa = "(?:im[óo]ve|terreno|apart|apto|casa|sobrado|gleba|pr[ée]dio|lote|sala|galp|parte ideal|propriedade|matr[íi]cula)";
  const p = titulo.match(new RegExp(parte + coisa, "i")) ?? comeco.match(new RegExp(parte + coisa, "i")) ?? descricao.match(/parte ideal (?:de |correspondente a )(\d{1,2}(?:[.,]\d+)?)\s?%\s*(?:\([^)]*\)\s*)?d[oa]\s+im[óo]vel/i);
  if (p) return `${p[1].replace(".", ",")}% do imóvel`;
  if (/partes? idea(?:l|is)|fra[çc](?:[ãa]o|[õo]es) idea(?:l|is)/i.test(titulo) || /^\W*partes? idea(?:l|is)/i.test(comeco)) return "Parte ideal do imóvel";
  if (/nua[ -]propriedade/i.test(titulo + comeco)) return "Nua-propriedade";
  if (/\busufruto\b/i.test(titulo)) return "Usufruto";
  if (/\bdireitos?\b/i.test(titulo) || /^\W*(?:os\s+)?direitos?\b/i.test(comeco) || /\bdireitos? (?:aquisitivos?|decorrentes)/i.test(comeco)) return "Direitos sobre o imóvel";
  return null;
}

/** Endereço no formato que o cadastro do IBGE entende: "Rua 06, N. 1460". */
export function enderecoDe(s: string): { endereco: string; bairro: string | null } | null {
  const m = s.match(/\b((?:Rua|Avenida|Av\.|Travessa|Alameda|Rodovia|Estrada|Praça|R\.)\s+[^,;.()]{1,60}),\s*(?:n[úu]mero|n)?[.\sº°o]*(\d[\d.]*)\b(?:\s*,\s*((?:Vila|Jardim|Jd\.?|Parque|Residencial|Centro|Bairro|Loteamento|Distrito|Conjunto|Núcleo)\b[^,;.()–-]{0,60}))?/i);
  return m ? { endereco: `${m[1].trim()}${Number(m[2].replace(/\D/g, "")) ? `, N. ${m[2].replace(/\D/g, "")}` : ""}`, bairro: m[3]?.replace(/^bairro\s+/i, "").trim() || null } : null;
}
