// Lê o PDF da matrícula, que quase sempre é uma imagem escaneada. O reconhecimento de texto roda neste computador:
// o documento tem nome e CPF de pessoas e não é enviado a nenhum serviço externo.
import path from "node:path";
import { createRequire } from "node:module";

export type Pagina = { texto: string; confianca: number };
const PAGINAS_MAX = 40;
const LEITORES = 3;

type Palavra = { text: string; confidence: number; bbox: { x0: number; x1: number; y0: number; y1: number } };

/** As certidões trazem um aviso de validação de pé nas margens, que vira letra solta no meio das linhas. Fica só o que está na largura do texto. */
export function semMargem(linhas: Palavra[][], largura: number): string {
  const boas = linhas.flat().filter((p) => p.confidence > 70 && p.text.length >= 5 && p.bbox.x1 - p.bbox.x0 > p.bbox.y1 - p.bbox.y0);
  const texto = (l: Palavra[]) => l.map((p) => p.text).join(" ");
  if (boas.length < 30) return linhas.map(texto).join("\n");
  // À esquerda a sujeira encosta no texto. À direita sobra espaço, e cortar demais perderia palavra.
  const em = (v: number[], q: number) => v.sort((a, b) => a - b)[Math.floor((v.length - 1) * q)];
  const folga = largura * 0.015, esq = em(boas.map((p) => p.bbox.x0), 0.02) - folga / 2, dir = em(boas.map((p) => p.bbox.x1), 0.997) + folga;
  return linhas.map((l) => texto(l.filter((p) => p.bbox.x0 >= esq && p.bbox.x1 <= dir))).filter((t) => t.trim()).join("\n");
}

export async function lerPdf(pdf: Uint8Array, avanco: (feitas: number, total: number) => void = () => {}): Promise<Pagina[]> {
  const [{ createCanvas }, pdfjs, { createWorker }] = await Promise.all([import("@napi-rs/canvas"), import("pdfjs-dist/legacy/build/pdf.mjs"), import("tesseract.js")]);
  const req = createRequire(import.meta.url);
  const pasta = (pacote: string, sub: string) => path.join(path.dirname(req.resolve(`${pacote}/package.json`)), sub).replaceAll("\\", "/");
  const doc = await pdfjs.getDocument({ data: pdf, standardFontDataUrl: pasta("pdfjs-dist", "standard_fonts") + "/", wasmUrl: pasta("pdfjs-dist", "wasm") + "/", isEvalSupported: false } as any).promise;
  const leitores: Awaited<ReturnType<typeof createWorker>>[] = [];
  try {
    const total = Math.min(doc.numPages, PAGINAS_MAX), paginas: Pagina[] = new Array(total);
    let proxima = 1, feitas = 0;
    avanco(0, total);
    await Promise.all(Array.from({ length: Math.min(LEITORES, total) }, async () => {
      const w = await createWorker("por", 1, { langPath: pasta("@tesseract.js-data/por", "4.0.0_best_int"), cacheMethod: "none", gzip: true });
      leitores.push(w);
      for (let i; (i = proxima++) <= total; ) {
        const p = await doc.getPage(i), base = p.getViewport({ scale: 1 });
        const ler = async (giro: number): Promise<Pagina> => {
          // 200 pontos por polegada, com teto para páginas gigantes.
          const v = p.getViewport({ scale: Math.min(200 / 72, 3500 / Math.max(base.width, base.height)), rotation: (p.rotate + giro) % 360 });
          const c = createCanvas(Math.ceil(v.width), Math.ceil(v.height));
          await p.render({ canvasContext: c.getContext("2d") as any, viewport: v, canvas: c as any }).promise;
          const { data } = await w.recognize(c.toBuffer("image/png"), {}, { text: true, blocks: true });
          const linhas = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((g) => g.lines.map((l) => l.words as Palavra[])));
          return { texto: semMargem(linhas, v.width), confianca: Math.round(data.confidence) };
        };
        let melhor = await ler(0);
        // Há folhas digitalizadas de lado. Se nada se lê, tenta girar.
        if (melhor.confianca < 50 && melhor.texto.length > 300) for (const g of [90, 270, 180]) { const x = await ler(g); if (x.confianca > melhor.confianca) melhor = x; if (x.confianca >= 65) break; }
        paginas[i - 1] = melhor;
        avanco(++feitas, total);
      }
    }));
    return paginas;
  } finally {
    await Promise.allSettled(leitores.map((w) => w.terminate()));
    await doc.loadingTask.destroy();
  }
}
