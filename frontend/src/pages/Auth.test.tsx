import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';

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

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>
  );
}

function unauthenticated() {
  return new Response(JSON.stringify({ detail: 'Not authenticated' }), {
    status: 401,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Login page', () => {
  it('shows a validation error for an invalid email', async () => {
    mockFetch(() => unauthenticated());
    renderAt('/login');
    expect(
      await screen.findByRole('heading', { name: /log in/i })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'not-an-email' },
    });
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a valid email address'
    );
  });

  it('logs in and navigates home on success', async () => {
    let loggedIn = false;
    mockFetch((url) => {
      if (url.endsWith('/api/auth/login')) {
        loggedIn = true;
        return new Response(JSON.stringify(user), { status: 200 });
      }
      if (url.endsWith('/api/auth/me') && loggedIn)
        return new Response(JSON.stringify(user), { status: 200 });
      return unauthenticated();
    });
    renderAt('/login');
    expect(
      await screen.findByRole('heading', { name: /log in/i })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 's3cret-pw!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument();
  });
});

describe('Register page', () => {
  it('shows a validation error when passwords do not match', async () => {
    mockFetch(() => unauthenticated());
    renderAt('/register');
    expect(
      await screen.findByRole('heading', { name: /create account/i })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 's3cret-pw!' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'different!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /register/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Passwords do not match'
    );
  });

  it('shows a validation error for a short password', async () => {
    mockFetch(() => unauthenticated());
    renderAt('/register');
    expect(
      await screen.findByRole('heading', { name: /create account/i })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'short' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'short' },
    });
    fireEvent.click(screen.getByRole('button', { name: /register/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Password must be at least 8 characters'
    );
  });
});
