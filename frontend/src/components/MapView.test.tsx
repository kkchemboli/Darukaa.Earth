import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MapView from './MapView';

vi.mock('react-map-gl/mapbox', () => ({
  default: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="map">{children}</div>
  ),
  Source: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  Layer: () => null,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('MapView', () => {
  it('shows a fallback when the Mapbox token is missing', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', '');
    render(<MapView selectedProjectId={null} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'VITE_MAPBOX_TOKEN is not set'
    );
  });

  it('renders the map when a token is present', () => {
    vi.stubEnv('VITE_MAPBOX_TOKEN', 'pk.test-token');
    render(<MapView selectedProjectId="some-id" />);
    expect(screen.getByTestId('map')).toBeInTheDocument();
  });
});
