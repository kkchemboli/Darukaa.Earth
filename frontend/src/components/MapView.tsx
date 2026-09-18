import Map, { Layer, Source } from 'react-map-gl/mapbox';
import type { FeatureCollection } from 'geojson';
import 'mapbox-gl/dist/mapbox-gl.css';

// Empty until the sites round lands; kept as a real Source/Layer so the
// GeoJSON wiring (and dim/highlight paint expressions) drop in without
// restructuring this component.
const EMPTY_SITES: FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

interface MapViewProps {
  selectedProjectId: string | null;
}

export default function MapView({ selectedProjectId }: MapViewProps) {
  const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;

  if (!token) {
    return (
      <div className="map-fallback" role="alert">
        <p>Map is unavailable: VITE_MAPBOX_TOKEN is not set.</p>
      </div>
    );
  }

  return (
    <Map
      mapboxAccessToken={token}
      initialViewState={{ longitude: 78.9629, latitude: 22.5937, zoom: 4 }}
      mapStyle="mapbox://styles/mapbox/streets-v12"
      style={{ width: '100%', height: '100%' }}
      attributionControl={false}
    >
      <Source id="sites" type="geojson" data={EMPTY_SITES}>
        <Layer
          id="site-fills"
          type="fill"
          paint={{
            // No features yet; expression is ready for per-project colors.
            'fill-opacity': selectedProjectId ? 0.5 : 0.35,
            'fill-color': '#3b82f6',
          }}
        />
        <Layer
          id="site-outlines"
          type="line"
          paint={{
            'line-opacity': selectedProjectId ? 0.9 : 0.6,
            'line-color': '#1d4ed8',
            'line-width': 2,
          }}
        />
      </Source>
    </Map>
  );
}
