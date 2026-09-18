import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteFeatureCollection } from '../lib/api';
import MapView from './MapView';

interface MockMapProps {
  onClick?: (e: {
    features?: Array<{ properties?: Record<string, unknown> }>;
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  lastMapProps = {};
});

describe('MapView', () => {
  it('shows a fallback when the Mapbox token is missing', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', '');
    render(
      <MapView
        sites={COLLECTION}
        projects={PROJECTS}
        selectedProjectId={null}
        onSiteClick={() => {}}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'VITE_MAPBOX_TOKEN is not set'
    );
  });

  it('renders all sites dimmed when nothing is selected', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    render(
      <MapView
        sites={COLLECTION}
        projects={PROJECTS}
        selectedProjectId={null}
        onSiteClick={() => {}}
      />
    );
    expect(screen.getByTestId('source-sites-dim')).toHaveAttribute(
      'data-count',
      '2'
    );
    expect(
      screen.queryByTestId('source-sites-selected')
    ).not.toBeInTheDocument();
  });

  it('emphasizes the selected project and dims the rest', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    render(
      <MapView
        sites={COLLECTION}
        projects={PROJECTS}
        selectedProjectId="p1"
        onSiteClick={() => {}}
      />
    );
    expect(screen.getByTestId('source-sites-dim')).toHaveAttribute(
      'data-count',
      '1'
    );
    expect(screen.getByTestId('source-sites-selected')).toHaveAttribute(
      'data-count',
      '1'
    );
  });

  it('renders an empty collection without crashing', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    render(
      <MapView
        sites={{ type: 'FeatureCollection', features: [] }}
        projects={[]}
        selectedProjectId={null}
        onSiteClick={() => {}}
      />
    );
    expect(screen.getByTestId('source-sites-dim')).toHaveAttribute(
      'data-count',
      '0'
    );
  });

  it('reports the clicked site project', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    const onSiteClick = vi.fn();
    render(
      <MapView
        sites={COLLECTION}
        projects={PROJECTS}
        selectedProjectId={null}
        onSiteClick={onSiteClick}
      />
    );
    lastMapProps.onClick?.({
      features: [{ properties: { project_id: 'p2' } }],
    });
    expect(onSiteClick).toHaveBeenCalledWith('p2');
  });

  it('ignores clicks with no site feature', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    const onSiteClick = vi.fn();
    render(
      <MapView
        sites={COLLECTION}
        projects={PROJECTS}
        selectedProjectId={null}
        onSiteClick={onSiteClick}
      />
    );
    lastMapProps.onClick?.({ features: [] });
    lastMapProps.onClick?.({});
    expect(onSiteClick).not.toHaveBeenCalled();
  });
});
