const TZ = "America/Sao_Paulo";
const reais0 = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const n0 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const NAO_INFORMADO = "Não informado";

export const reais = (v?: number | null) => (v == null ? NAO_INFORMADO : reais0.format(v).replace(/\u00a0/g, " "));
export const inteiro = (v?: number | null) => (v == null ? NAO_INFORMADO : n0.format(v));
export const pct = (v?: number | null) => (v == null ? NAO_INFORMADO : `${n1.format(v * 100)}%`);
export const m2 = (v?: number | null) => (v == null || v === 0 ? NAO_INFORMADO : `${n0.format(v)} m²`);
export const km = (v?: number | null) => (v == null ? "distância não calculada" : `${n0.format(v)} km`);

export const data = (v?: string | Date | null) =>
  v ? new Date(v).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }) : NAO_INFORMADO;
export const dataHora = (v?: string | Date | null) =>
  v ? `${data(v)} às ${new Date(v).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}` : NAO_INFORMADO;

const diaLocal = (d: Date) => Date.parse(d.toLocaleDateString("en-CA", { timeZone: TZ }) + "T00:00:00Z");
/** Dias de calendário em Brasília entre hoje e a data. */
export const diasAte = (v: string | Date, agora = new Date()) => Math.round((diaLocal(new Date(v)) - diaLocal(agora)) / 86400000);

export function relativo(v: string | Date, agora = new Date()): string {
  const d = diasAte(v, agora);
  if (d === 0) return `hoje às ${new Date(v).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}`;
  if (d === 1) return "amanhã";
  if (d === -1) return "ontem";
  return d > 0 ? `em ${d} dias` : `há ${-d} dias`;
}

/** Endereço público da matrícula em PDF no site da Caixa. O PNCP não separa a matrícula dos anexos do edital. */
export const urlDaMatricula = (o: { fonte: string; codigo: string; uf: string }) =>
  o.fonte === "caixa" ? `https://venda-imoveis.caixa.gov.br/editais/matricula/${o.uf}/${o.codigo.padStart(13, "0")}.pdf` : null;

const MINUSC = new Set(["da", "de", "do", "das", "dos", "e"]);
/** "PARQUE DOS IPÊS" -> "Parque dos Ipês". Siglas curtas com número ficam como vieram. */
export function titulo(s?: string | null): string {
  if (!s) return "";
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((p, i) => (i && MINUSC.has(p) ? p : /^(ii|iii|iv|vi|vii|viii|ix|xi|xii)$/.test(p) ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ")
    .trim();
}

/** Lê "1.234,56", "1234.56" ou "R$ 98.400" como número. */
export function numero(s?: string | null): number | null {
  if (s == null) return null;
  let t = String(s).replace(/[^\d.,-]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Chave para casar nomes de município entre fontes: sem acento, espaço ou apóstrofo. */
export const chaveNome = (s: string) => semAcento(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
