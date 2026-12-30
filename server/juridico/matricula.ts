// Interpreta o texto lido da matrícula. A leitura vem de imagem e pode errar: aqui nada vira "sem ônus", só "não reconhecido".
import { documentoValido, ONUS, processoValido, type Ato, type LeituraMatricula, type Pessoa, type TipoOnus } from "../../shared/juridico.ts";
import { semAcento } from "../../shared/formato.ts";
import type { Pagina } from "./ler.ts";

const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const liso = (s: string) => semAcento(s).toLowerCase();

export function datas(s: string): string[] {
  const t = liso(s), r: { i: number; d: string }[] = [];
  const por = (i: number, a: number, m: number, d: number) => { if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && a >= 1950 && a <= new Date().getFullYear()) r.push({ i, d: `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` }); };
  for (const m of t.matchAll(/\b([\do]{1,2})[ºo°]?\s+de\s+([a-z]+)\s+de\s+(\d)\.?(\d{3})\b/g)) por(m.index, +(m[3] + m[4]), MESES.indexOf(m[2]) + 1, +m[1].replaceAll("o", "0"));
  for (const m of t.matchAll(/\b(\d\d)[/.](\d\d)[/.](\d{4})\b/g)) por(m.index, +m[3], +m[2], +m[1]);
  return r.sort((a, b) => a.i - b.i).map((x) => x.d);
}

const CABECALHO = /^[^\p{L}\d]{0,3}(?:(?:\S{1,2}\s+){1,3}|[IJl|])?(R|AV|Av|av)\s?[.,:\-–]?\s?([\dOlI]{1,3})\s*(?:[ºo°]\s*)?(?=[\/\-–—,.:(]|\s*(?:em|EM|Em|DATA|Data)\b|\s+M\b|\s+\d)/u;

// Com o número da matrícula logo depois da barra não há dúvida, mesmo com sujeira da margem antes.
const CABECALHO_BARRA = /^(?!.{0,8}\p{L}{3}).{0,10}?(?<!\p{L})(R|AV|Av)\s?[.,\-]?\s?([\dOlI]{1,3})\s?(?=\/\s?\d{1,3}[.,]?\d{3}\b)/u;

/** Cada ato é numerado em sequência. A sequência separa o cabeçalho de um ato da citação a outro ato no começo da linha. */
function separar(paginas: Pagina[]): { sigla: string; numero: number; texto: string; pagina: number }[] {
  const atos: { sigla: string; numero: number; texto: string; pagina: number }[] = [];
  paginas.forEach((p, i) => {
    for (const linha of p.texto.split("\n")) {
      // Alguns cartórios abrem o primeiro ato só com o número da matrícula: "AV. 77371, feita em".
      if (!atos.length && /^\W{0,3}(?:AV|R)[. -]+\d{4,6}\s?,/.test(linha)) { atos.push({ sigla: /^\W*AV/.test(linha) ? "Av" : "R", numero: 1, texto: linha.trim(), pagina: i + 1 }); continue; }
      const m = linha.match(CABECALHO) ?? linha.match(CABECALHO_BARRA), n = m ? Number(m[2].replace(/O/g, "0").replace(/[lI]/g, "1")) : 0, ult = atos.at(-1)?.numero ?? 0;
      if (m && n > ult && n <= ult + 3) atos.push({ sigla: m[1].toUpperCase() === "R" ? "R" : "Av", numero: n, texto: linha.trim(), pagina: i + 1 });
      else if (atos.length && !/^\W*(CNM|MATR[ÍI]CULA|LIVRO N|Para verificar a autent|Valide|Esse documento foi)/i.test(linha)) atos.at(-1)!.texto += "\n" + linha.trim();
    }
  });
  // O texto da certidão de encerramento não faz parte do último ato.
  const u = atos.at(-1);
  if (u) u.texto = u.texto.split(/\n[^\n]*(?:CERTIFIC[OA]\b|C\s?E\s?R\s?T\s?I\s?D\s?[ÃA]\s?O\b|FIM DOS ATOS)/)[0];
  return atos;
}

const TITULOS: [RegExp, string][] = [
  [/leil(?:ao|oes)\b.{0,60}negativ|quitacao da divida|extin(?:ta|cao) da divida/, "Leilões negativos e quitação"],
  [/cadastr|contribuinte|inscricao/, "Cadastro na prefeitura"], [/construcao|habite-se|edificad/, "Construção"], [/patrimonio de(?: a)?fetacao/, "Patrimônio de afetação"],
  [/casamento|casou|divorci|separacao|estado civil/, "Estado civil"], [/vende(?:u|ram)|compra e venda|venda e compra/, "Compra e venda"], [/doacao|doou/, "Doação"], [/partilha|inventario/, "Partilha"], [/retifica/, "Retificação"],
];
const CONSOLIDA = /^.{0,90}consolidacao(?! em matricula)|(?:foi|fica|ficou|constar que|procedo a|procede-se a) .{0,80}consolida(?:da|cao)|consolida(?:da|do|cao|r|ndo)\b.{0,90}(?:em|no) (?:nome|favor) d[ao]/;
const REGRAS: [TipoOnus, RegExp][] = [
  ["indisponibilidade", /indisponibilidade/], ["penhora", /penhora/], ["arresto", /\barrest|sequestro/],
  ["acao", /existencia d[ae] (?:acao|execucao)|acao de execucao|premonitori|art(?:igo|\.)? ?(?:828|615-a)|ajuizamento/],
  ["fiduciaria", /alien(?:aram|ou|acao|am?|ado|ada)(?: \S+){0,4} fiduciari|propriedade fiduciaria|alienado a favor|cao fiduciaria/], ["hipoteca", /hipoteca/],
  ["usufruto", /usufruto/], ["servidao", /servidao/], ["clausula", /inalienabilidade|incomunicabilidade|impenhorabilidade/],
];

export function interpretar(paginas: Pagina[]): LeituraMatricula {
  const inteiro = paginas.map((p) => p.texto).join("\n"), t = liso(inteiro).replace(/\s+/g, " ");
  const falhas: string[] = [];
  const brutos = separar(paginas);
  if (!brutos.length) falhas.push("Nenhum registro ou averbação foi reconhecido no documento.");
  for (let i = 1; i < brutos.length; i++) if (brutos[i].numero > brutos[i - 1].numero + 1) falhas.push(`A leitura pulou do ato ${brutos[i - 1].numero} para o ${brutos[i].numero}.`);
  if (brutos.length && brutos[0].numero > 1) falhas.push(`O primeiro ato reconhecido foi o ${brutos[0].numero}.`);
  const ruins = paginas.flatMap((p, i) => (p.confianca < 65 && p.texto.length > 400 ? [i + 1] : []));
  if (ruins.length) falhas.push(`Leitura ruim na${ruins.length > 1 ? "s páginas" : " página"} ${ruins.join(", ")}.`);

  const atos: (Ato & { cancela: boolean; l: string })[] = brutos.map((b) => {
    const l = liso(b.texto).replace(/\s+/g, " "), inicio = l.slice(0, 700);
    const consolida = CONSOLIDA.test(l) && /propriedade|fiduciari/.test(l) && !/alien(?:ou|aram) (?:\S+ ){0,4}fiduciari/.test(l);
    const cancela = /cancela(?:mento|d[ao]s?|r|-se|ndo)|deslig(?:amento|ad[ao]) d[ao]|\bbaixa d[ao]|levantamento d[ao]|liberacao d[ao]|sem efeito|autorizou o cancel/.test(l) && !/cancelamento do protesto/.test(l);
    // Cancelamentos citam o ônus que baixam, e a consolidação cita a alienação fiduciária: nenhum dos dois cria um ônus novo.
    // Um registro de venda costuma citar o financiamento, que tem registro próprio logo depois. Cédula de crédito também só cita a garantia.
    const venda = /vende(?:u|ram)|compra e venda|venda e compra/.test(inicio) && !/alien(?:ou|aram)(?: \S+){0,4} fiduciari|deu em hipoteca/.test(l), cedula = /^.{0,160}cedula de credito/.test(l);
    const onus = cancela || consolida || venda || cedula ? null : REGRAS.find(([k, r]) => (k === "clausula" || k === "servidao" || k === "usufruto" ? r.test(inicio) : r.test(l)))?.[0] ?? null;
    const titulo = consolida ? "Consolidação da propriedade" : cancela && /cancela|sem efeito|deslig|baixa|levantamento|liberacao/.test(l.slice(0, 260)) ? "Cancelamento" : cedula ? "Cédula de crédito" : onus ? ONUS[onus] : TITULOS.find(([r]) => r.test(inicio))?.[1] ?? "Outro ato";
    const valor = l.match(/(?:divida|debito|execucao|causa|hipoteca|importancia)[^$]{0,60}valor (?:total )?(?:d[eao] )*r ?\$ ?\.?([\d.]+,\d\d)/)?.[1] ?? (onus && l.match(/r ?\$ ?\.?([\d.]+,\d\d)/)?.[1]);
    return { ...b, valor: onus && valor ? Number(valor.replace(/\./g, "").replace(",", ".")) || null : null, data: datas(b.texto.slice(0, 220).replace(/(?:prenota|protocol)[^\n]*(?:\n[^\n]{0,12}\d{4})?/gi, ""))[0] ?? null, titulo, onus, situacao: onus ? "vigente" : null, porque: null, cancela, l };
  });
  const consolidacao = atos.findLast((a) => a.titulo === "Consolidação da propriedade");
  for (const a of atos) {
    if (!a.onus) continue;
    const depois = atos.filter((x) => x.numero > a.numero && x.cancela);
    const cita = (x: { l: string }) => [...x.l.matchAll(/\b(?:r|av|averbacao|registro|averbad[ao]|registrad[ao]|n)[ .,:º°o]*(?:sob )?(?:o )?(?:n(?:umero)?[ .:º°o]*)?0?(\d{1,3}|[li])\b(?![.\d]*\d{3})/g)].some((m) => +m[1].replace(/[li]/, "1") === a.numero);
    const nome = new RegExp({ fiduciaria: "fiduciari", hipoteca: "hipoteca", penhora: "penhora", arresto: "arrest|sequestro", indisponibilidade: "indisponibilidade", acao: "acao|execucao|averbacao premonitoria", usufruto: "usufruto", servidao: "servidao", clausula: "clausula" }[a.onus]);
    // Só vale como baixa se o cancelamento fala deste tipo de ônus e aponta o número dele.
    const alvo = (x: { l: string }) => [...x.l.matchAll(/cancela|deslig|baixa d|levantamento d|liberacao d/g)].some((m) => nome.test(x.l.slice(Math.max(0, m.index - 90), m.index + 150)));
    const certo = depois.find((x) => alvo(x) && cita(x)), talvez = depois.find(alvo);
    if (certo) { a.situacao = "baixado"; a.porque = `Cancelado pelo ato ${certo.sigla}.${certo.numero}.`; }
    else if (a.onus === "fiduciaria" && consolidacao && consolidacao.numero > a.numero) { a.situacao = "baixado"; a.porque = `O credor assumiu o imóvel no ato ${consolidacao.sigla}.${consolidacao.numero}.`; }
    else if (talvez) { a.situacao = "conferir"; a.porque = `O ato ${talvez.sigla}.${talvez.numero} fala em cancelamento. Confira se é deste ônus.`; }
  }

  for (const [k, re, nome] of [["penhora", /\bpenhora(?:d[ao])?\b/, "penhora"], ["arresto", /\barrest(?:o|ad[ao])\b/, "arresto"], ["indisponibilidade", /indisponibilidade\b/, "indisponibilidade de bens"]] as const)
    if (re.test(t) && !atos.some((a) => a.onus === k)) falhas.push(`O documento fala em ${nome} fora de um ato reconhecido como tal. Confira no PDF.`);

  // Pessoas: só entra quem tem CPF ou CNPJ com dígito verificador certo.
  const pessoas = new Map<string, Pessoa>(), corrido = inteiro.replace(/\s+/g, " ");
  const devedores = atos.filter((a) => a.onus === "fiduciaria" || a === consolidacao).map((a) => semAcento(a.texto).toUpperCase().replace(/[^A-Z]/g, "")).join("|");
  for (const m of corrido.matchAll(/\b(\d{3}[.,]{0,2}\s?\d{3}[.,]{0,2}\s?\d{3}\s?[-/]?\s?\d\d|\d\d[.,]{0,2}\s?\d{3}[.,]{0,2}\s?\d{3}\s?\/\s?\d{4}\s?-?\s?\d\d)\b/g)) {
    const doc = m[1].replace(/\D/g, "");
    if (!documentoValido(doc) || pessoas.has(doc) || doc.startsWith("00360305")) continue;
    const antes = corrido.slice(Math.max(0, m.index - 420), m.index);
    if (!/(?:CPF|CNPJ|CIC|CGC|C\.P\.F|MF)[^\d]{0,30}$/i.test(antes) || /(?:representa|procurador|escrevente|oficial|tabeli)[^;]{0,110}$/i.test(antes)) continue;
    const nomes = [...antes.matchAll(/\p{Lu}[\p{Lu}'.&-]+(?:,? (?:\p{Lu}[\p{Lu}'.&-]*|E|&))+/gu)].map((x) => x[0].replace(/^(?:RG|CPF|SSP|E|SR|SRA|DE|DA|DO)[ .]+/, "").replace(/[ ,.]+(?:RG|CPF|CNPJ|SSP|SP|E)?[ ,.]*$/, "").trim())
      .filter((x) => x.split(" ").length >= 2 && !/\b(?:SSP|RG|CPF|CNPJ|MF|OAB|CAIXA|IM[ÓO]VEL|MATR[ÍI]CULA|REGISTRO|CERTID[ÃA]O|VERSO|PROPRIET[ÁA]RI|ALIENA|VENDA|TRANSMITENTE|ADQUIRENTE|CART[ÓO]RIO|COMARCA|CNM|LIVRO|CEP|NIRE|JUCESP|FGTS)/.test(x));
    const nome = nomes.at(-1);
    if (!nome || nome.length > 90) continue;
    const chave = semAcento(nome).toUpperCase().replace(/[^A-Z]/g, "");
    pessoas.set(doc, { nome: doc.length === 14 ? nome.replace(/ S$/, " S/A") : nome, documento: doc, devedor: doc.length === 11 && devedores.includes(chave) });
  }

  // Sem o nome do devedor no ato do financiamento, vale quem aparece como dono, se não houver dúvida de quem é.
  const fisicas = [...pessoas.values()].filter((p) => p.documento.length === 11);
  if (!fisicas.some((p) => p.devedor) && fisicas.length <= 2 && (consolidacao || atos.some((a) => a.onus === "fiduciaria"))) for (const p of fisicas) p.devedor = true;

  const processos = new Set<string>();
  for (const m of corrido.matchAll(/(?<![\d.])\d{7}\s?[-.,]?\s?\d\d\s?[.,]?\s?\d{4}\s?[.,]?\s?\d\s?[.,]?\s?\d\d\s?[.,]?\s?\d{4}(?!\d)/g)) {
    const p = m[0].replace(/\D/g, "");
    // O dígito do ramo da Justiça só pode ser 8 (estadual), 5 (trabalho) ou 4 (federal). Se foi lido errado, o verificador diz qual é o certo.
    const certo = [p, ...["8", "5", "4"].map((j) => p.slice(0, 13) + j + p.slice(14))].find(processoValido);
    if (certo) processos.add(certo);
  }

  const insc = [...corrido.matchAll(/(?:CONTRIBUINTES?|CADASTRO(?: MUNICIPAL| IMOBILI[ÁA]RIO)?|CADASTRAD[OA][^.;]{0,120}?(?:sob|inscri[çc][ãa]o|n[º°o.])|INSCRI[ÇC][ÃA]O(?: IMOBILI[ÁA]RIA| MUNICIPAL| CADASTRAL)*)\s*(?:sob\s*)?(?:a\s*)?(?:inscri[çc][ãa]o\s*)?(?:o\s*)?(?:n[º°o.]*\s*[.:]*\s*)?[:.]?\s*(\d[\d.,\/-]{5,28}\d)(.{0,40})/gi)]
    .map((m) => ({ n: m[1].replaceAll(",", "."), parcial: /maior (?:por[çc][ãa]o|[áa]rea)/i.test(m[2]) })).filter((x) => { const d = x.n.replace(/\D/g, ""); return d.length >= 6 && !documentoValido(d) && !/^\d\d\/\d\d\/\d{4}$/.test(x.n); });
  const cnm = t.match(/\b\d{6}[.,]\s?2[.,]\s?(\d{7})\s?-\s?\d\d/)?.[1], votos = brutos.map((b) => b.texto.slice(0, 40).match(/\d\s?\/\s?(\d{1,3}(?:[.,]\d{3})+|\d{3,6})\b/)?.[1].replace(/\D/g, "")).filter(Boolean) as string[];
  // Sem o código nacional, vale o número que mais aparece no cabeçalho dos atos: o texto também cita a matrícula de origem.
  const voto = votos.sort((a, b) => votos.filter((x) => x === b).length - votos.filter((x) => x === a).length)[0];
  const num = cnm ? +cnm : voto ? +voto : +(t.match(/matricula n?[.º°o ]*(\d{1,3}(?:\.\d{3})+|\d{3,6})\b/)?.[1].replaceAll(".", "") ?? 0);
  const fim = datas(paginas.slice(-2).map((p) => p.texto).join("\n")).filter((d) => d <= new Date().toISOString().slice(0, 10)).sort().at(-1) ?? null;
  return {
    matricula: num ? num.toLocaleString("pt-BR") : null, inscricao: insc.at(-1)?.n ?? null, inscricaoParcial: insc.at(-1)?.parcial ?? false, certidao: fim,
    atos: atos.map(({ cancela, l, ...a }) => a), pessoas: [...pessoas.values()], processos: [...processos], consolidada: !!consolidacao, falhas,
  };
}
