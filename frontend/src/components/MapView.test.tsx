import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteFeatureCollection } from '../lib/api';
import MapView from './MapView';

interface MockMapProps {
  onClick?: (e: {
    features?: Array<{ properties?: Record<string, unknown> }>;
    lngLat?: { lng: number; lat: number };
  }) => void;
  children?: React.ReactNode;
}

let lastMapProps: MockMapProps = {};

vi.mock('react-map-gl/mapbox', () => ({
  default: (props: MockMapProps) => {
    lastMapProps = props;
    return <div data-testid="map">{props.children}</div>;
  },
  Source: ({
    id,
    data,
    children,
  }: {
    id?: string;
    data: SiteFeatureCollection;
    children?: React.ReactNode;
  }) => (
    <div data-testid={`source-${String(id)}`} data-count={data.features.length}>
      {children}
    </div>
  ),
  Layer: () => null,
}));

vi.mock('./DrawControl', () => ({
  default: () => <div data-testid="draw-control" />,
}));

const COLLECTION: SiteFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 's1',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [77.0, 28.0],
            [78.0, 28.0],
            [77.5, 29.0],
            [77.0, 28.0],
          ],
        ],
      },
      properties: { id: 's1', name: 'A1', project_id: 'p1', color: '#16a34a' },
    },
    {
      type: 'Feature',
      id: 's2',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [79.0, 20.0],
            [80.0, 20.0],
            [79.5, 21.0],
            [79.0, 20.0],
          ],
        ],
      },
      properties: { id: 's2', name: 'B1', project_id: 'p2', color: '#3b82f6' },
    },
  ],
};

const PROJECTS = [
  {
    id: 'p1',
    owner_id: 'o1',
    name: 'Green',
    description: '',
    color: '#16a34a',
    site_count: 1,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'p2',
    owner_id: 'o1',
    name: 'Blue',
    description: '',
    color: '#3b82f6',
    site_count: 1,
    created_at: '',
    updated_at: '',
  },
];

function renderMap(extra: Partial<Parameters<typeof MapView>[0]> = {}) {
  const onSiteClick = vi.fn();
  const onEmptyClick = vi.fn();
  render(
    <MapView
      sites={COLLECTION}
      projects={PROJECTS}
      selectedProjectId={null}
      selectedSiteId={null}
      onSiteClick={onSiteClick}
      onEmptyClick={onEmptyClick}
      drawing={false}
      onDrawCreate={() => {}}
      onDrawDelete={() => {}}
      {...extra}
    />
  );
  return { onSiteClick, onEmptyClick };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  lastMapProps = {};
});

describe('MapView', () => {
  it('shows a fallback when the Mapbox token is missing', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', '');
    renderMap();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'VITE_MAPBOX_TOKEN is not set'
    );
  });

  it('renders all sites dimmed when nothing is selected', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    renderMap();
    expect(screen.getByTestId('source-sites-dim')).toHaveAttribute(
      'data-count',
      '2'
    );
    expect(
      screen.queryByTestId('source-sites-emphasized')
    ).not.toBeInTheDocument();
  });

  it('emphasizes the selected project and dims the rest', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    renderMap({ selectedProjectId: 'p1' });
    expect(screen.getByTestId('source-sites-dim')).toHaveAttribute(
      'data-count',
      '1'
    );
    expect(screen.getByTestId('source-sites-emphasized')).toHaveAttribute(
      'data-count',
      '1'
    );
  });

  it('emphasizes only the selected site, siblings dimmed', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    renderMap({ selectedSiteId: 's1' });
    expect(screen.getByTestId('source-sites-emphasized')).toHaveAttribute(
      'data-count',
      '1'
    );
    expect(screen.getByTestId('source-sites-dim')).toHaveAttribute(
      'data-count',
      '1'
    );
  });

  it('renders an empty collection without crashing', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    renderMap({
      sites: { type: 'FeatureCollection', features: [] },
      projects: [],
    });
    expect(screen.getByTestId('source-sites-dim')).toHaveAttribute(
      'data-count',
      '0'
    );
  });

  it('reports the clicked site with coordinates', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    const { onSiteClick } = renderMap();
    lastMapProps.onClick?.({
      features: [{ properties: { id: 's2', name: 'B1', project_id: 'p2' } }],
      lngLat: { lng: 79.5, lat: 20.5 },
    });
    expect(onSiteClick).toHaveBeenCalledWith({
      siteId: 's2',
      projectId: 'p2',
      name: 'B1',
      longitude: 79.5,
      latitude: 20.5,
    });
  });

  it('ignores clicks with no site feature and reports empty click', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    const { onSiteClick, onEmptyClick } = renderMap();
    lastMapProps.onClick?.({
      features: [],
      lngLat: { lng: 0, lat: 0 },
    });
    expect(onSiteClick).not.toHaveBeenCalled();
    expect(onEmptyClick).toHaveBeenCalledTimes(1);
  });

  it('suppresses all clicks while drawing', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    const { onSiteClick, onEmptyClick } = renderMap({ drawing: true });
    lastMapProps.onClick?.({
      features: [{ properties: { id: 's1', project_id: 'p1' } }],
      lngLat: { lng: 1, lat: 2 },
    });
    lastMapProps.onClick?.({ features: [], lngLat: { lng: 0, lat: 0 } });
    expect(onSiteClick).not.toHaveBeenCalled();
    expect(onEmptyClick).not.toHaveBeenCalled();
  });

  it('mounts the draw control only while drawing', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    const base = {
      sites: COLLECTION,
      projects: PROJECTS,
      selectedProjectId: null,
      selectedSiteId: null,
      onSiteClick: () => {},
      onEmptyClick: () => {},
      onDrawCreate: () => {},
      onDrawDelete: () => {},
    };
    const { rerender } = render(<MapView {...base} drawing={false} />);
    expect(screen.queryByTestId('draw-control')).not.toBeInTheDocument();
    rerender(<MapView {...base} drawing={true} />);
    expect(screen.getByTestId('draw-control')).toBeInTheDocument();
  });

  it('renders the popup node inside the map', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    renderMap({ popup: <div data-testid="site-popup">Popup</div> });
    expect(screen.getByTestId('site-popup')).toBeInTheDocument();
  });
});
