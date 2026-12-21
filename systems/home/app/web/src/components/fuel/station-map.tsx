import "maplibre-gl/dist/maplibre-gl.css";
import { type GeoJSONSource, Map as MapLibre, NavigationControl, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "urql";
import type { Fuel } from "@/gql/graphql";
import { FuelMapQuery } from "@/graphql/fuel";

// Le worker est résolu par rapport au module ; une fois bundlé par Vite, il faut lui donner
// son URL d'asset.
setWorkerUrl(workerUrl);

// Fond OpenFreeMap : tuiles vectorielles OpenStreetMap, sans clé ni compte.
const STYLE = "https://tiles.openfreemap.org/styles/positron";
const FRANCE: [[number, number], [number, number]] = [
  [-5.2, 41.3],
  [9.6, 51.1],
];

type Bbox = { south: number; west: number; north: number; east: number };
export type Point = { latitude: number; longitude: number };

/**
 * Stations du rectangle visible, colorées par l'écart à la médiane nationale (vert = moins
 * cher). Recharge à chaque fin de déplacement ; au-delà de 3000 stations, l'API renvoie un
 * échantillon stable.
 */
export function StationMap({
  fuel,
  focus,
  onSelect,
  onMove,
}: {
  fuel: Fuel;
  focus: Point | null;
  onSelect: (stationId: string) => void;
  onMove: (center: Point) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const handlers = useRef({ onSelect, onMove });
  useEffect(() => {
    handlers.current = { onSelect, onMove };
  });
  const [bbox, setBbox] = useState<Bbox | null>(null);
  const [ready, setReady] = useState(false);

  const [{ data }] = useQuery({
    query: FuelMapQuery,
    variables: { fuel, ...(bbox ?? { south: 0, west: 0, north: 0, east: 0 }) },
    pause: bbox === null,
  });

  useEffect(() => {
    if (!container.current) return;
    const m = new MapLibre({
      container: container.current,
      style: STYLE,
      bounds: FRANCE,
      maxBounds: [
        [-25, 30],
        [30, 60],
      ],
      attributionControl: { compact: true },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    const publish = () => {
      const b = m.getBounds();
      setBbox({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
      const c = m.getCenter();
      handlers.current.onMove({ latitude: c.lat, longitude: c.lng });
    };
    m.on("load", () => {
      m.addSource("stations", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      m.addLayer({
        id: "stations",
        type: "circle",
        source: "stations",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 10, 5, 14, 8],
          "circle-color": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "gap"], 0],
            -0.15,
            "#15803d",
            0,
            "#a1a1aa",
            0.15,
            "#b91c1c",
          ],
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 5, 0, 10, 1],
          "circle-stroke-color": "#ffffff",
        },
      });
      m.on("click", "stations", (e) => {
        const id = e.features?.[0]?.properties?.id;
        if (id != null) handlers.current.onSelect(String(id));
      });
      m.on("mouseenter", "stations", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "stations", () => (m.getCanvas().style.cursor = ""));
      setReady(true);
      publish();
    });
    m.on("moveend", publish);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const points = data?.fuelWatch?.map;
    const source = map.current?.getSource<GeoJSONSource>("stations");
    if (!ready || !points || !source) return;
    source.setData({
      type: "FeatureCollection",
      features: points.map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
        properties: { id: p.stationId, gap: p.nationalGap },
      })),
    });
  }, [data, ready]);

  useEffect(() => {
    if (focus && map.current) {
      map.current.flyTo({ center: [focus.longitude, focus.latitude], zoom: 12 });
    }
  }, [focus]);

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={container}
        className="h-[28rem] w-full overflow-hidden rounded-lg border"
        role="region"
        aria-label="Carte des stations"
      />
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>moins cher</span>
        <span
          className="h-2 w-24 rounded-full"
          style={{ background: "linear-gradient(90deg, #15803d, #a1a1aa, #b91c1c)" }}
        />
        <span>plus cher que la médiane nationale (± 0,15 €)</span>
      </div>
    </div>
  );
}
