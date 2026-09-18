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
      return unauthenticated();
    });
    renderDashboard();
    const green = await screen.findByRole('button', { name: /green valley/i });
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
      return unauthenticated();
    });
    renderDashboard();
    const alert = await screen.findByText('Database is down');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveClass('dashboard-error');
  });
});
