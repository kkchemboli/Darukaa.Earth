import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from './AuthContext';
import { useAuth } from './useAuth';

const user = {
  id: '7559241d-ea8a-4150-a9f9-e5a03150db89',
  email: 'ada@example.com',
  created_at: '2026-09-18T06:48:04Z',
};

function wrapper({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(handler(String(input), init))
    )
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AuthContext', () => {
  it('starts unauthenticated when /me returns 401', async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ detail: 'Not authenticated' }), {
          status: 401,
        })
    );
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
  });

  it('hydrates the user when /me succeeds', async () => {
    mockFetch(() => new Response(JSON.stringify(user), { status: 200 }));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() =>
      expect(result.current.user?.email).toBe('ada@example.com')
    );
  });

  it('login sets the user and logout clears it', async () => {
    mockFetch((url) => {
      if (url.endsWith('/api/auth/me'))
        return new Response(JSON.stringify({ detail: 'Nope' }), {
          status: 401,
        });
      if (url.endsWith('/api/auth/login'))
        return new Response(JSON.stringify(user), { status: 200 });
      if (url.endsWith('/api/auth/logout'))
        return new Response(null, { status: 204 });
      return new Response('{}', { status: 404 });
    });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('ada@example.com', 's3cret-pw!');
    });
    expect(result.current.user?.email).toBe('ada@example.com');

    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/auth/login'),
      expect.objectContaining({ credentials: 'include' })
    );

    await act(async () => {
      await result.current.logout();
    });
    expect(result.current.user).toBeNull();
  });

  it('login surfaces the backend error message', async () => {
    mockFetch((url) => {
      if (url.endsWith('/api/auth/login'))
        return new Response(
          JSON.stringify({ detail: 'Incorrect email or password' }),
          { status: 401 }
        );
      return new Response(JSON.stringify({ detail: 'Nope' }), {
        status: 401,
      });
    });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await expect(
        result.current.login('ada@example.com', 'wrong')
      ).rejects.toThrow('Incorrect email or password');
    });
    expect(result.current.error).toBe('Incorrect email or password');
    expect(result.current.user).toBeNull();
  });
});
