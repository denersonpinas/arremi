import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import * as maplibregl from "maplibre-gl";
import urlDoWorker from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { titulo } from "../../shared/formato.ts";
import { SELOS, type Selo as TSelo } from "../../shared/tipos.ts";
import { useDados } from "../api.ts";
import { Dupla, Estado, Foto, Matricula, nomeOferta, pct, Prazo, reais, Selo } from "../ui.tsx";

maplibregl.setWorkerUrl(urlDoWorker);

const PRECISAO: Record<string, string> = {
  endereco: "Posição no endereço",
  rua: "Posição aproximada, na rua",
  bairro: "Posição aproximada, no bairro",
  cidade: "Endereço não localizado: ponto no centro da cidade",
};
// O mapa de fundo é sempre claro, então as cores dos pontos não mudam com o tema.
const COR: Record<TSelo, string> = { vale: "#0f5c63", atencao: "#b87400", fora: "#77817b", faltam: "#ffffff" };
const MAX_LISTA = 30;

/** Cada ponto é um imóvel. Pontos próximos se juntam num círculo com a quantidade e se separam ao aproximar. */
export default function Mapa({ consulta }: { consulta: string }) {
  const { dados: d, erro, carregando, recarregar } = useDados<{ total: number; itens: any[] }>(`/ofertas/mapa?${consulta}`);
  const el = useRef<HTMLDivElement>(null);
  const mapa = useRef<maplibregl.Map | null>(null);
  const [ids, setIds] = useState<number[]>([]);
  const [pronto, setPronto] = useState(false);
  const tem = !!d?.itens.length;

  useEffect(() => {
    if (!tem || !el.current) return;
    const m = new maplibregl.Map({ container: el.current, style: "https://tiles.openfreemap.org/styles/positron", center: [-47.9, -22], zoom: 7, maxZoom: 18, attributionControl: { compact: true, customAttribution: "Endereços: IBGE, CNEFE 2022" } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    mapa.current = m;
    m.on("load", () => {
      m.addSource("imoveis", { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 45, clusterMaxZoom: 16 });
      m.addLayer({ id: "grupos", type: "circle", source: "imoveis", filter: ["has", "point_count"], paint: { "circle-color": "#dcecec", "circle-stroke-color": "#0f5c63", "circle-stroke-width": 1.5, "circle-radius": ["step", ["get", "point_count"], 15, 10, 19, 50, 24, 200, 30] } });
      m.addLayer({ id: "grupos-n", type: "symbol", source: "imoveis", filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count"], "text-font": ["Noto Sans Regular"], "text-size": 13, "text-allow-overlap": true }, paint: { "text-color": "#17201c" } });
      m.addLayer({ id: "pontos", type: "circle", source: "imoveis", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": 8, "circle-color": ["match", ["get", "selo"], "vale", COR.vale, "atencao", COR.atencao, "fora", COR.fora, COR.faltam], "circle-stroke-width": 2, "circle-stroke-color": ["match", ["get", "selo"], "faltam", "#77817b", "#ffffff"] } });
      for (const c of ["grupos", "pontos"]) {
        m.on("mouseenter", c, () => { m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", c, () => { m.getCanvas().style.cursor = ""; });
      }
      m.on("click", async (e) => {
        const [f] = m.queryRenderedFeatures(e.point, { layers: ["grupos", "pontos"] });
        if (!f) return setIds([]);
        const pos = (f.geometry as unknown as { coordinates: [number, number] }).coordinates;
        if (f.layer.id === "pontos") {
          // Imóveis do mesmo prédio ficam exatamente no mesmo ponto: mostra todos.
          return setIds([...new Set(m.queryRenderedFeatures(e.point, { layers: ["pontos"] }).map((x) => Number(x.properties.id)))]);
        }
        const fonte = m.getSource("imoveis") as maplibregl.GeoJSONSource;
        const folhas = await fonte.getClusterLeaves(Number(f.properties.cluster_id), 6000, 0);
        const caixa = new maplibregl.LngLatBounds();
        for (const x of folhas) caixa.extend((x.geometry as unknown as { coordinates: [number, number] }).coordinates);
        const [o, s, l, n] = caixa.toArray().flat();
        // Aproximar não separaria: mostra a lista do grupo.
        if (l - o < 1e-4 && n - s < 1e-4) return setIds(folhas.map((x) => Number(x.properties!.id)));
        setIds([]);
        const separa = await fonte.getClusterExpansionZoom(Number(f.properties.cluster_id)) + 0.3;
        const cabe = m.cameraForBounds(caixa, { padding: 60, maxZoom: 17 });
        m.easeTo(cabe?.zoom && cabe.zoom > separa ? { center: cabe.center, zoom: cabe.zoom } : { center: pos, zoom: separa });
      });
      setPronto(true);
    });
    return () => { mapa.current = null; setPronto(false); m.remove(); };
  }, [tem]);

  useEffect(() => {
    const m = mapa.current;
    if (!m || !pronto || !d?.itens.length) return;
    (m.getSource("imoveis") as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features: d.itens.map((o) => ({ type: "Feature", geometry: { type: "Point", coordinates: [o.lon, o.lat] }, properties: { id: o.id, selo: o.selo } })) });
    const b = new maplibregl.LngLatBounds();
    for (const o of d.itens) b.extend([o.lon, o.lat]);
    m.fitBounds(b, { padding: 50, maxZoom: 15, animate: false });
    setIds([]);
  }, [d, pronto]);

  if (!d) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  if (!tem) return <div className="card vazio"><b>Nenhuma oferta com estes filtros</b><span>Remova alguns filtros para ver mais resultados.</span></div>;
  const n = (v: number) => v.toLocaleString("pt-BR");
  const semPosicao = d.itens.filter((o) => o.precisao === "cidade").length;
  const escolhidos = ids.map((id) => d.itens.find((o) => o.id === id)).filter(Boolean);
  return (
    <>
      <span aria-live="polite">{carregando ? "Buscando…" : `${n(d.total)} ${d.total === 1 ? "oferta" : "ofertas"}${d.itens.length < d.total ? `, ${n(d.itens.length)} no mapa` : ""}`}</span>
      <div className="legenda muted small">{(Object.keys(SELOS) as TSelo[]).map((s) => <span key={s}><i style={{ background: COR[s], border: s === "faltam" ? "2px solid #77817b" : undefined }} />{SELOS[s].nome}</span>)}<span>Clique em um ponto para ver o imóvel e em um grupo para aproximar.</span></div>
      {semPosicao > 0 && <p className="muted small">{n(semPosicao)} {semPosicao === 1 ? "imóvel não teve" : "imóveis não tiveram"} o endereço localizado e {semPosicao === 1 ? "aparece" : "aparecem"} no centro da cidade.</p>}
      <div className="mapa-quadro">
        <div className="mapa" ref={el} />
        {!!escolhidos.length && <div className="mapa-painel" role="region" aria-label="Imóveis escolhidos no mapa">
          <div className="head"><b>{escolhidos.length === 1 ? "1 imóvel" : `${escolhidos.length} imóveis neste ponto`}</b><button className="link small" onClick={() => setIds([])}>Fechar</button></div>
          {escolhidos.slice(0, MAX_LISTA).map((o) => <article key={o.id} className="cartao">
            {escolhidos.length <= 3 && <Foto o={o} classe="capa" />}
            <Selo {...o} />
            <span><Link className="ink" to={`/leiloes/${o.id}`}><b>{nomeOferta(o)}</b></Link><br /><span className="muted small">{titulo(o.endereco) || "Endereço no edital"} · {o.cidade}</span></span>
            <span className="row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 17 }}>{reais(o.preco)}</b><Prazo quando={o.proxima_data} /></span>
            <span className="row small" style={{ justifyContent: "space-between" }}><span>Retorno <Dupla a={o.ret_fav} b={o.ret_desf} f={pct} /></span><Matricula o={o} /></span>
            <span className="muted small">{PRECISAO[o.precisao]}</span>
          </article>)}
          {escolhidos.length > MAX_LISTA && <span className="muted small">Mostrando {MAX_LISTA}. Use os filtros ou a lista para ver os outros.</span>}
        </div>}
      </div>
    </>
  );
}
