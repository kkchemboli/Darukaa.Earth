import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';

const user = {
  id: '7559241d-ea8a-4150-a9f9-e5a03150db89',
  email: 'ada@example.com',
  created_at: '2026-09-18T06:48:04Z',
};

function mockFetch(handler: (url: string) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL | Request) =>
      Promise.resolve(handler(String(input)))
    )
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('redirects unauthenticated users to the login page', async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ detail: 'Not authenticated' }), {
          status: 401,
        })
    );
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /log in/i })
    ).toBeInTheDocument();
  });

  it('shows the dashboard with projects when authenticated', async () => {
    mockFetch((url) =>
      url.endsWith('/api/auth/me')
        ? new Response(JSON.stringify(user), { status: 200 })
        : url.endsWith('/api/projects')
          ? new Response(JSON.stringify([]), { status: 200 })
          : new Response('{}', { status: 404 })
    );
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /projects/i })
    ).toBeInTheDocument();
    expect(await screen.findByText('No projects yet.')).toBeInTheDocument();
  });
});
