import Map, { Layer, Source } from 'react-map-gl/mapbox';
import type { MapMouseEvent } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { Project, SiteFeatureCollection } from '../lib/api';

interface MapViewProps {
  sites: SiteFeatureCollection;
  projects: Project[];
  selectedProjectId: string | null;
  onSiteClick: (projectId: string) => void;
}

const DIM_FILL = 'rgba(100, 116, 139, 0.25)';
const DIM_LINE = 'rgba(100, 116, 139, 0.6)';

export default function MapView({
  sites,
  projects,
  selectedProjectId,
  onSiteClick,
}: MapViewProps) {
  const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;

  if (!token) {
    return (
      <div className="map-fallback" role="alert">
        <p>Map is unavailable: VITE_MAPBOX_TOKEN is not set.</p>
      </div>
    );
  }

  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const selectedFeatures = selectedProjectId
    ? sites.features.filter(
        (f) => f.properties.project_id === selectedProjectId
      )
    : [];
  const dimmedFeatures = selectedProjectId
    ? sites.features.filter(
        (f) => f.properties.project_id !== selectedProjectId
      )
    : sites.features;

  function handleClick(e: MapMouseEvent) {
    const feature = e.features?.[0] as
      { properties?: { project_id?: unknown } } | undefined;
    const projectId = feature?.properties?.project_id;
    if (typeof projectId === 'string') onSiteClick(projectId);
  }

  return (
    <Map
      mapboxAccessToken={token}
      initialViewState={{ longitude: 78.9629, latitude: 22.5937, zoom: 4 }}
      mapStyle="mapbox://styles/mapbox/streets-v12"
      style={{ width: '100%', height: '100%' }}
      attributionControl={false}
      interactiveLayerIds={['sites-dim-fill', 'sites-selected-fill']}
      onClick={handleClick}
    >
      <Source
        id="sites-dim"
        type="geojson"
        data={{ ...sites, features: dimmedFeatures }}
      >
        <Layer
          id="sites-dim-fill"
          type="fill"
          paint={{ 'fill-color': DIM_FILL, 'fill-opacity': 1 }}
        />
        <Layer
          id="sites-dim-outline"
          type="line"
          paint={{
            'line-color': DIM_LINE,
            'line-opacity': 1,
            'line-width': 1.5,
          }}
        />
      </Source>
      {selectedProject && (
        <Source
          id="sites-selected"
          type="geojson"
          data={{ ...sites, features: selectedFeatures }}
        >
          <Layer
            id="sites-selected-fill"
            type="fill"
            paint={{
              'fill-color': selectedProject.color,
              'fill-opacity': 0.55,
            }}
          />
          <Layer
            id="sites-selected-outline"
            type="line"
            paint={{
              'line-color': selectedProject.color,
              'line-opacity': 1,
              'line-width': 2.5,
            }}
          />
        </Source>
      )}
    </Map>
  );
}
