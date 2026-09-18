import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import type { Project } from '../lib/api';
import Dashboard from './Dashboard';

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

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <Dashboard />
      </AuthProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Dashboard', () => {
  it('lists projects from the API', async () => {
    mockFetch((url) => {
      if (url.endsWith('/api/projects'))
        return new Response(JSON.stringify(projects), { status: 200 });
      if (url.endsWith('/api/sites/geojson')) return emptyCollection();
      return unauthenticated();
    });
    renderDashboard();
    expect(await screen.findByText('Green Valley')).toBeInTheDocument();
    expect(screen.getByText('Coastal')).toBeInTheDocument();
  });

  it('selects and deselects a project', async () => {
    mockFetch((url) => {
      if (url.endsWith('/api/projects'))
        return new Response(JSON.stringify(projects), { status: 200 });
      if (url.endsWith('/api/sites/geojson')) return emptyCollection();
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
      if (url.endsWith('/api/projects'))
        return new Response(JSON.stringify([]), { status: 200 });
      if (url.endsWith('/api/sites/geojson')) return emptyCollection();
      return unauthenticated();
    });
    renderDashboard();
    expect(await screen.findByText('No projects yet.')).toBeInTheDocument();
  });

  it('shows an error when loading fails', async () => {
    mockFetch((url) => {
      if (url.endsWith('/api/projects'))
        return new Response(JSON.stringify({ detail: 'Database is down' }), {
          status: 500,
        });
      if (url.endsWith('/api/sites/geojson')) return emptyCollection();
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
        if (url.endsWith('/api/projects') && !init?.method) {
          return Promise.resolve(
            new Response(JSON.stringify(store), { status: 200 })
          );
        }
        if (url.endsWith('/api/projects') && init?.method === 'POST') {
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
        if (url.endsWith('/api/sites/geojson')) {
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
