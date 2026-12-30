// Cadastro de municípios: IBGE (nome, população, área), coordenadas públicas e distância por estrada via OSRM.
// Roda uma vez e fica guardado. As telas nunca consultam esses serviços.
import type { Db } from "../db.ts";
import { chaveNome } from "../../shared/formato.ts";

const IBGE = "https://servicodados.ibge.gov.br/api";
const COORDS = "https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv";
export const SAO_CARLOS = 3548906;
/** Fator de estrada sobre a linha reta, usado onde não há rota calculada. */
export const FATOR_ESTRADA = 1.25;
const RAIO_ROTA_KM = 250;

const json = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`Erro ${r.status} em ${new URL(url).host}`);
  return r.json();
};

export function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const g = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * g) / 2) ** 2 + Math.cos(a.lat * g) * Math.cos(b.lat * g) * Math.sin(((b.lon - a.lon) * g) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

async function serie(tabela: number, variavel: number): Promise<Map<number, number>> {
  const r: any = await json(`${IBGE}/v3/agregados/${tabela}/periodos/-1/variaveis/${variavel}?localidades=N6[all]`);
  return new Map(r[0].resultados[0].series.map((s: any) => [Number(s.localidade.id), Number(Object.values(s.serie)[0])]));
}

export async function sincronizarMunicipios(db: Db): Promise<{ total: number; comRota: number; aviso: string | null }> {
  const [locais, pop, area, csv] = await Promise.all([
    json(`${IBGE}/v1/localidades/municipios?view=nivelado`) as Promise<any[]>,
    serie(6579, 9324),
    serie(4714, 6318),
    fetch(COORDS, { signal: AbortSignal.timeout(60_000) }).then((r) => { if (!r.ok) throw new Error(`Erro ${r.status} nas coordenadas`); return r.text(); }),
  ]);
  const coord = new Map<number, { lat: number; lon: number }>();
  const [cab, ...linhas] = csv.trim().split(/\r?\n/);
  const col = cab.split(",");
  const [iC, iLat, iLon] = ["codigo_ibge", "latitude", "longitude"].map((n) => col.indexOf(n));
  for (const l of linhas) { const c = l.split(","); coord.set(Number(c[iC]), { lat: Number(c[iLat]), lon: Number(c[iLon]) }); }
  const origem = coord.get(SAO_CARLOS);
  if (!origem) throw new Error("Coordenadas de São Carlos não encontradas.");

  const ms = locais.map((m) => {
    const codigo = m["municipio-id"] as number;
    const p = coord.get(codigo);
    const reta = p ? haversine(origem, p) : null;
    return {
      codigo, nome: m["municipio-nome"] as string, uf: m["UF-sigla"] as string, chave: chaveNome(m["municipio-nome"]),
      populacao: pop.get(codigo) || null, area_km2: area.get(codigo) || null, lat: p?.lat ?? null, lon: p?.lon ?? null,
      dist_km: reta == null ? null : codigo === SAO_CARLOS ? 0 : reta * FATOR_ESTRADA,
      tempo_min: codigo === SAO_CARLOS ? 0 : (null as number | null), dist_estimada: codigo !== SAO_CARLOS, reta,
    };
  });

  // OSRM: poucas consultas em lote, só para a região. Se falhar, vale a estimativa.
  let aviso: string | null = null;
  let comRota = 0;
  const perto = ms.filter((m) => m.codigo !== SAO_CARLOS && m.reta != null && m.reta <= RAIO_ROTA_KM);
  try {
    for (let i = 0; i < perto.length; i += 90) {
      const lote = perto.slice(i, i + 90);
      const pts = [origem, ...lote].map((m) => `${m.lon},${m.lat}`).join(";");
      const r: any = await json(`https://router.project-osrm.org/table/v1/driving/${pts}?sources=0&annotations=duration,distance`);
      lote.forEach((m, k) => {
        const d = r.distances?.[0]?.[k + 1], t = r.durations?.[0]?.[k + 1];
        if (d != null && t != null) { m.dist_km = d / 1000; m.tempo_min = t / 60; m.dist_estimada = false; comRota++; }
      });
      await new Promise((s) => setTimeout(s, 1500));
    }
  } catch (e) {
    aviso = `Sem rota por estrada para parte das cidades (${(e as Error).message}). Usando estimativa.`;
  }

  for (let i = 0; i < ms.length; i += 1000) {
    await db.q(
      `INSERT INTO municipio (codigo,nome,uf,chave,populacao,area_km2,lat,lon,dist_km,tempo_min,dist_estimada)
       SELECT codigo,nome,uf,chave,populacao,area_km2,lat,lon,dist_km,tempo_min,dist_estimada
       FROM jsonb_to_recordset($1::text::jsonb) AS x(codigo int,nome text,uf text,chave text,populacao int,area_km2 float8,lat float8,lon float8,dist_km float8,tempo_min float8,dist_estimada bool)
       ON CONFLICT (codigo) DO UPDATE SET nome=EXCLUDED.nome, chave=EXCLUDED.chave, populacao=EXCLUDED.populacao, area_km2=EXCLUDED.area_km2,
         lat=EXCLUDED.lat, lon=EXCLUDED.lon,
         dist_km=CASE WHEN EXCLUDED.dist_estimada AND NOT municipio.dist_estimada THEN municipio.dist_km ELSE EXCLUDED.dist_km END,
         tempo_min=coalesce(EXCLUDED.tempo_min, municipio.tempo_min),
         dist_estimada=EXCLUDED.dist_estimada AND municipio.dist_estimada`,
      [JSON.stringify(ms.slice(i, i + 1000))],
    );
  }
  return { total: ms.length, comRota, aviso };
}
