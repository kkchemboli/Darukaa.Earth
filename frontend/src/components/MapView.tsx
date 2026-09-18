import Map, { Layer, Source } from 'react-map-gl/mapbox';
import type { MapMouseEvent } from 'react-map-gl/mapbox';
import type { ReactNode } from 'react';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { Project, SiteFeatureCollection } from '../lib/api';
import DrawControl, { type DrawnPolygon } from './DrawControl';

export interface ClickedSite {
  siteId: string;
  projectId: string;
  name: string;
  longitude: number;
  latitude: number;
}

interface MapViewProps {
  sites: SiteFeatureCollection;
  projects: Project[];
  selectedProjectId: string | null;
  selectedSiteId: string | null;
  onSiteClick: (site: ClickedSite) => void;
  onEmptyClick: () => void;
  drawing: boolean;
  onDrawCreate: (polygon: DrawnPolygon) => void;
  onDrawDelete: () => void;
  popup?: ReactNode;
}

const DIM_FILL = 'rgba(100, 116, 139, 0.25)';
const DIM_LINE = 'rgba(100, 116, 139, 0.6)';

export default function MapView({
  sites,
  projects,
  selectedProjectId,
  selectedSiteId,
  onSiteClick,
  onEmptyClick,
  drawing,
  onDrawCreate,
  onDrawDelete,
  popup,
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
  const emphasizedColor =
    selectedSiteId != null
      ? (sites.features.find((f) => f.properties.id === selectedSiteId)
          ?.properties.color ?? '#3b82f6')
      : (selectedProject?.color ?? '#3b82f6');

  const isEmphasized = (projectId: string, siteId: string) => {
    if (selectedSiteId != null) return siteId === selectedSiteId;
    if (selectedProjectId != null) return projectId === selectedProjectId;
    return false;
  };
  const emphasizedFeatures = sites.features.filter((f) =>
    isEmphasized(f.properties.project_id, f.properties.id)
  );
  const dimmedFeatures = sites.features.filter(
    (f) => !isEmphasized(f.properties.project_id, f.properties.id)
  );

  function handleClick(e: MapMouseEvent) {
    // Stray clicks must not reselect while drawing a new site.
    if (drawing) return;
    const feature = e.features?.[0] as
      | { properties?: { id?: unknown; name?: unknown; project_id?: unknown } }
      | undefined;
    const projectId = feature?.properties?.project_id;
    if (typeof projectId !== 'string') {
      onEmptyClick();
      return;
    }
    onSiteClick({
      siteId: String(feature?.properties?.id ?? ''),
      projectId,
      name: String(feature?.properties?.name ?? ''),
      longitude: e.lngLat.lng,
      latitude: e.lngLat.lat,
    });
  }

  return (
    <Map
      mapboxAccessToken={token}
      initialViewState={{ longitude: 78.9629, latitude: 22.5937, zoom: 4 }}
      mapStyle="mapbox://styles/mapbox/streets-v12"
      style={{ width: '100%', height: '100%' }}
      attributionControl={false}
      interactiveLayerIds={['sites-dim-fill', 'sites-emphasized-fill']}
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
      {(selectedProjectId != null || selectedSiteId != null) && (
        <Source
          id="sites-emphasized"
          type="geojson"
          data={{ ...sites, features: emphasizedFeatures }}
        >
          <Layer
            id="sites-emphasized-fill"
            type="fill"
            paint={{
              'fill-color': emphasizedColor,
              'fill-opacity': 0.55,
            }}
          />
          <Layer
            id="sites-emphasized-outline"
            type="line"
            paint={{
              'line-color': emphasizedColor,
              'line-opacity': 1,
              'line-width': 2.5,
            }}
          />
        </Source>
      )}
      {drawing && (
        <DrawControl onCreate={onDrawCreate} onDelete={onDrawDelete} />
      )}
      {popup}
    </Map>
  );
}
