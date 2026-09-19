import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import type { Project } from '../lib/api';
import Dashboard from './Dashboard';

vi.mock('react-map-gl/mapbox', () => ({
  Popup: ({ children }: { children?: ReactNode }) => (
    <div data-testid="popup-stub">{children}</div>
  ),
}));

vi.mock('react-chartjs-2', () => ({
  Line: () => <div data-testid="chart-line" />,
  Bar: () => <div data-testid="chart-bar" />,
}));

vi.mock('../components/MapView', () => ({
  default: (props: {
    sites: { features: unknown[] };
    projects: Array<{ id: string }>;
    drawing: boolean;
    selectedSiteId: string | null;
    popup?: ReactNode;
    onSiteClick: (s: {
      siteId: string;
      projectId: string;
      name: string;
      longitude: number;
      latitude: number;
    }) => void;
    onEmptyClick: () => void;
    onDrawCreate: (p: { coordinates: number[][][] }) => void;
  }) => {
    const first = props.projects[0];
    return (
      <div
        data-testid="map-stub"
        data-drawing={String(props.drawing)}
        data-features={props.sites.features.length}
        data-site={props.selectedSiteId ?? ''}
      >
        {first && (
          <button
            data-testid="sim-site-click"
            onClick={() =>
              props.onSiteClick({
                siteId: 's1',
                projectId: first.id,
                name: 'A1',
                longitude: 1,
                latitude: 2,
              })
            }
          >
            site
          </button>
        )}
        <button
          data-testid="sim-empty-click"
          onClick={() => props.onEmptyClick()}
        >
          empty
        </button>
        <button
          data-testid="sim-draw-create"
          onClick={() =>
            props.onDrawCreate({
              coordinates: [
                [
                  [77.0, 28.0],
                  [78.0, 28.0],
                  [77.5, 29.0],
                  [77.0, 28.0],
                ],
              ],
            })
          }
        >
          draw
        </button>
        {props.popup}
      </div>
    );
  },
}));

const projects: Project[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    owner_id: 'owner-1',
    name: 'Green Valley',
    description: '',
    color: '#16a34a',
    site_count: 3,
    created_at: '2026-09-18T00:00:00Z',
    updated_at: '2026-09-18T00:00:00Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    owner_id: 'owner-1',
    name: 'Coastal',
    description: 'Mangroves',
    color: '#3b82f6',
    site_count: 0,
    created_at: '2026-09-18T00:00:00Z',
    updated_at: '2026-09-18T00:00:00Z',
  },
];

function mockFetch(handler: (url: string) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL | Request) =>
      Promise.resolve(handler(String(input)))
    )
  );
}

function unauthenticated() {
  return new Response(JSON.stringify({ detail: 'Not authenticated' }), {
    status: 401,
  });
}

function emptyCollection() {
  return new Response(
    JSON.stringify({ type: 'FeatureCollection', features: [] }),
    { status: 200 }
  );
}

const ANALYTICS_FIXTURE = {
  site_id: 's1',
  years: [2020, 2021],
  agb_mean: [10.0, 12.0],
  agb_total: [100.0, 120.0],
  change: [null, 20.0],
  hist_year: 2021,
  hist_edges: [0, 12],
  hist_counts: [9],
  summary: {
    years: [2020, 2021],
    total_latest: 120.0,
    change_since_first: 20.0,
    mean_latest: 12.0,
  },
  site_area_m2: 5445799.0,
  project_area_m2: 10891598.0,
  area_share_pct: 50.0,
  project_carbon_total: 240.0,
  carbon_share_pct: 50.0,
};

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <Dashboard />
      </AuthProvider>
    </MemoryRouter>
  );
}

function selectGreenValley() {
  const nameEl = screen.getByText('Green Valley');
  const button = nameEl.closest('button');
  if (!button) throw new Error('project select button not found');
  fireEvent.click(button);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Dashboard', () => {
  it('lists projects from the API', async () => {
    mockFetch((url) => {
      if (new URL(url, 'http://localhost').pathname === '/api/projects')
        return new Response(JSON.stringify(projects), { status: 200 });
      if (new URL(url, 'http://localhost').pathname === '/api/sites/geojson')
        return emptyCollection();
      return unauthenticated();
    });
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();
    expect(screen.getByText('Coastal')).toBeInTheDocument();
  });

  it('selects and deselects a project', async () => {
    mockFetch((url) => {
      if (new URL(url, 'http://localhost').pathname === '/api/projects')
        return new Response(JSON.stringify(projects), { status: 200 });
      if (new URL(url, 'http://localhost').pathname === '/api/sites/geojson')
        return emptyCollection();
      return unauthenticated();
    });
    renderDashboard();
    const nameEl = await screen.findByText('Green Valley');
    const green = nameEl.closest('button');
    if (!green) throw new Error('project select button not found');
    expect(green).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(green);
    expect(green).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /all sites/i }));
    expect(green).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows an empty state when there are no projects', async () => {
    mockFetch((url) => {
      if (new URL(url, 'http://localhost').pathname === '/api/projects')
        return new Response(JSON.stringify([]), { status: 200 });
      if (new URL(url, 'http://localhost').pathname === '/api/sites/geojson')
        return emptyCollection();
      return unauthenticated();
    });
    renderDashboard();
    expect(await screen.findByText('No projects yet.')).toBeInTheDocument();
  });

  it('shows an error when loading fails', async () => {
    mockFetch((url) => {
      if (new URL(url, 'http://localhost').pathname === '/api/projects')
        return new Response(JSON.stringify({ detail: 'Database is down' }), {
          status: 500,
        });
      if (new URL(url, 'http://localhost').pathname === '/api/sites/geojson')
        return emptyCollection();
      return unauthenticated();
    });
    renderDashboard();
    const alert = await screen.findByText('Database is down');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveClass('dashboard-error');
  });
});

describe('Dashboard project management', () => {
  function mockStateful() {
    let store = [...projects];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (
          new URL(url, 'http://localhost').pathname === '/api/projects' &&
          !init?.method
        ) {
          return Promise.resolve(
            new Response(JSON.stringify(store), { status: 200 })
          );
        }
        if (
          new URL(url, 'http://localhost').pathname === '/api/projects' &&
          init?.method === 'POST'
        ) {
          const body = JSON.parse(String(init.body)) as Partial<Project>;
          if (store.some((p) => p.name === body.name)) {
            return Promise.resolve(
              new Response(
                JSON.stringify({ detail: 'Project name already exists' }),
                { status: 409 }
              )
            );
          }
          const created: Project = {
            id: 'new-id',
            owner_id: 'owner-1',
            name: body.name ?? '',
            description: body.description ?? '',
            color: body.color ?? '#3b82f6',
            site_count: 0,
            created_at: '2026-09-18T00:00:00Z',
            updated_at: '2026-09-18T00:00:00Z',
          };
          store = [...store, created];
          return Promise.resolve(
            new Response(JSON.stringify(created), { status: 201 })
          );
        }
        const match = url.match(/\/api\/projects\/(.+)$/);
        if (
          new URL(url, 'http://localhost').pathname === '/api/sites/geojson'
        ) {
          return Promise.resolve(emptyCollection());
        }
        if (match && init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Partial<Project>;
          store = store.map((p) => (p.id === match[1] ? { ...p, ...body } : p));
          return Promise.resolve(
            new Response(JSON.stringify(store.find((p) => p.id === match[1])), {
              status: 200,
            })
          );
        }
        if (match && init?.method === 'DELETE') {
          store = store.filter((p) => p.id !== match[1]);
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(unauthenticated());
      })
    );
  }

  it('creates a project through the form', async () => {
    mockStateful();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ new/i }));
    fireEvent.change(screen.getByLabelText(/^name$/i), {
      target: { value: 'New Forest' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create project/i }));

    expect(await screen.findByText('New Forest')).toBeInTheDocument();
  });

  it('renames a project through the edit form', async () => {
    mockStateful();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /rename green valley/i })
    );
    fireEvent.change(screen.getByLabelText(/^name$/i), {
      target: { value: 'Green Valley 2' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(await screen.findByText('Green Valley 2')).toBeInTheDocument();
  });

  it('deletes a project after two-step confirm', async () => {
    mockStateful();
    renderDashboard();
    expect(await screen.findByText('Coastal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /delete coastal/i }));
    // First click only arms the confirm
    expect(screen.getByText('Coastal')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /confirm delete coastal/i })
    );

    await screen.findByText('Green Valley');
    expect(screen.queryByText('Coastal')).not.toBeInTheDocument();
  });

  it('validates the project name client-side', async () => {
    mockStateful();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ new/i }));
    fireEvent.click(screen.getByRole('button', { name: /create project/i }));

    expect(
      await screen.findByText('Project name is required')
    ).toBeInTheDocument();
  });

  it('shows the server duplicate-name error and adds nothing', async () => {
    mockStateful();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ new/i }));
    fireEvent.change(screen.getByLabelText(/^name$/i), {
      target: { value: 'Green Valley' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create project/i }));

    const errors = await screen.findAllByText('Project name already exists');
    expect(errors.length).toBeGreaterThan(0);
    // No duplicate row was added
    expect(screen.getAllByText('Green Valley')).toHaveLength(1);
  });
});

interface MockSite {
  id: string;
  project_id: string;
  name: string;
  boundary: number[][][];
}

describe('Dashboard site flows', () => {
  function mockWithSites() {
    const projectStore = [...projects];
    let siteStore: MockSite[] = [
      {
        id: 's1',
        project_id: projects[0].id,
        name: 'A1',
        boundary: [
          [
            [77.0, 28.0],
            [78.0, 28.0],
            [77.5, 29.0],
            [77.0, 28.0],
          ],
        ],
      },
    ];
    const withCounts = () =>
      projectStore.map((p) => ({
        ...p,
        site_count: siteStore.filter((s) => s.project_id === p.id).length,
      }));
    const toFeature = (s: MockSite) => ({
      type: 'Feature',
      id: s.id,
      geometry: { type: 'Polygon', coordinates: s.boundary },
      properties: {
        id: s.id,
        name: s.name,
        project_id: s.project_id,
        color: projectStore.find((p) => p.id === s.project_id)?.color ?? '#000',
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (
          new URL(url, 'http://localhost').pathname === '/api/projects' &&
          !init?.method
        ) {
          return Promise.resolve(
            new Response(JSON.stringify(withCounts()), { status: 200 })
          );
        }
        if (
          new URL(url, 'http://localhost').pathname === '/api/sites/geojson'
        ) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                type: 'FeatureCollection',
                features: siteStore.map(toFeature),
              }),
              { status: 200 }
            )
          );
        }
        if (url.endsWith('/api/sites') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as Partial<MockSite>;
          if (
            siteStore.some(
              (s) => s.project_id === body.project_id && s.name === body.name
            )
          ) {
            return Promise.resolve(
              new Response(
                JSON.stringify({ detail: 'Site name already exists' }),
                { status: 409 }
              )
            );
          }
          const created: MockSite = {
            id: `site-${siteStore.length + 1}`,
            project_id: body.project_id ?? '',
            name: body.name ?? '',
            boundary: body.boundary ?? [],
          };
          siteStore = [...siteStore, created];
          return Promise.resolve(
            new Response(JSON.stringify({ ...created, area_m2: 10 }), {
              status: 201,
            })
          );
        }
        const siteMatch = url.match(/\/api\/sites\/(.+)$/);
        if (
          siteMatch &&
          new URL(url, 'http://localhost').pathname ===
            `/api/sites/${siteMatch[1].split('/')[0]}/analytics`
        ) {
          return Promise.resolve(
            new Response(JSON.stringify(ANALYTICS_FIXTURE), { status: 200 })
          );
        }
        if (siteMatch && init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Partial<MockSite>;
          siteStore = siteStore.map((s) =>
            s.id === siteMatch[1] ? { ...s, ...body } : s
          );
          const updated = siteStore.find((s) => s.id === siteMatch[1]);
          return Promise.resolve(
            new Response(JSON.stringify({ ...updated, area_m2: 10 }), {
              status: 200,
            })
          );
        }
        if (siteMatch && init?.method === 'DELETE') {
          siteStore = siteStore.filter((s) => s.id !== siteMatch[1]);
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(unauthenticated());
      })
    );
  }

  it('disables Add Site until a project is selected', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+ site/i })).toBeDisabled();
    selectGreenValley();
    expect(screen.getByRole('button', { name: /\+ site/i })).toBeEnabled();
  });

  it('draws, names, and saves a site onto the map', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-features',
      '1'
    );

    selectGreenValley();
    fireEvent.click(screen.getByRole('button', { name: /\+ site/i }));
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-drawing',
      'true'
    );

    fireEvent.click(screen.getByTestId('sim-draw-create'));
    expect(await screen.findByText('Name this site')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^site name$/i), {
      target: { value: 'North field' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save site/i }));

    await screen.findByText('North field');
    await waitFor(() =>
      expect(screen.getByTestId('map-stub')).toHaveAttribute(
        'data-features',
        '2'
      )
    );
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-drawing',
      'false'
    );
  });

  it('validates the site name before saving', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    selectGreenValley();
    fireEvent.click(screen.getByRole('button', { name: /\+ site/i }));
    fireEvent.click(screen.getByTestId('sim-draw-create'));
    fireEvent.click(screen.getByRole('button', { name: /save site/i }));

    expect(
      await screen.findByText('Site name is required')
    ).toBeInTheDocument();
  });

  it('renames a site through the popup', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sim-site-click'));
    expect(await screen.findByText('A1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^rename$/i }));
    fireEvent.change(screen.getByLabelText(/^site name$/i), {
      target: { value: 'A1 renamed' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(await screen.findByText('A1 renamed')).toBeInTheDocument();
  });

  it('deletes a site through the popup after confirm', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-features',
      '1'
    );

    fireEvent.click(screen.getByTestId('sim-site-click'));
    expect(await screen.findByText('A1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^sure\?$/i }));

    await screen.findByText('Green Valley');
    expect(screen.queryByText('A1')).not.toBeInTheDocument();
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-features',
      '0'
    );
  });

  it('expands a project to list its sites', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();
    expect(screen.queryByText('A1')).not.toBeInTheDocument();

    selectGreenValley();
    expect(await screen.findByText('A1')).toBeInTheDocument();
  });

  it('selecting a site clears the project and marks only the site', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    selectGreenValley();
    expect(await screen.findByText('A1')).toBeInTheDocument();

    const rowButton = screen.getByText('Green Valley').closest('button');
    if (!rowButton) throw new Error('project select button not found');
    fireEvent.click(screen.getByText('A1'));
    expect(screen.getByTestId('map-stub')).toHaveAttribute('data-site', 's1');
    // Project emphasis cleared: its row is no longer pressed
    expect(rowButton).toHaveAttribute('aria-pressed', 'false');
    expect(
      within(screen.getByTestId('popup-stub')).getByText('A1')
    ).toBeInTheDocument();
  });

  it('empty map click clears the site selection', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sim-site-click'));
    expect(screen.getByTestId('map-stub')).toHaveAttribute('data-site', 's1');

    fireEvent.click(screen.getByTestId('sim-empty-click'));
    expect(screen.getByTestId('map-stub')).toHaveAttribute('data-site', '');
  });

  it('subdues the New button inside a project', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    expect(
      screen.getByRole('button', { name: /^\+ new$/i }).className
    ).not.toMatch(/plain/);

    selectGreenValley();
    expect(screen.getByRole('button', { name: /^\+ new$/i }).className).toMatch(
      /plain/
    );
  });

  it('walks the Esc ladder back out', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    // Project level
    selectGreenValley();
    const nameEl = screen.getByText('Green Valley');
    expect(nameEl.closest('button')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(nameEl.closest('button')).toHaveAttribute('aria-pressed', 'false');

    // Popup level
    fireEvent.click(screen.getByTestId('sim-site-click'));
    expect(screen.getByTestId('popup-stub')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('popup-stub')).not.toBeInTheDocument();

    // Drawing level
    selectGreenValley();
    fireEvent.click(screen.getByRole('button', { name: /\+ site/i }));
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-drawing',
      'true'
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-drawing',
      'false'
    );
  });

  it('Esc cancels the draft form first', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    selectGreenValley();
    fireEvent.click(screen.getByRole('button', { name: /\+ site/i }));
    fireEvent.click(screen.getByTestId('sim-draw-create'));
    expect(await screen.findByText('Name this site')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Name this site')).not.toBeInTheDocument();
    expect(screen.getByTestId('map-stub')).toHaveAttribute(
      'data-drawing',
      'false'
    );
  });

  it('opens the analytics panel from the popup; Esc closes panel first', async () => {
    mockWithSites();
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sim-site-click'));
    expect(await screen.findByText('A1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^analytics$/i }));
    const panel = await screen.findByRole('complementary', {
      name: 'Site analytics',
    });
    expect(await within(panel).findByText('120 t C')).toBeInTheDocument();
    expect(within(panel).getAllByTestId('chart-bar')).toHaveLength(2);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('complementary', { name: 'Site analytics' })
    ).not.toBeInTheDocument();
    // Popup underneath stays open
    expect(screen.getByTestId('popup-stub')).toBeInTheDocument();
  });
});
