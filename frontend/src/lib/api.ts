import type { SiteAnalytics } from './analytics';

export interface User {
  id: string;
  email: string;
  created_at: string;
}

export interface Project {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  color: string;
  site_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectInput {
  name: string;
  description?: string;
  color?: string;
}

export interface SiteProperties {
  id: string;
  name: string;
  project_id: string;
  color: string;
}

export interface SiteFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: { type: 'Polygon'; coordinates: number[][][] };
    properties: SiteProperties;
  }>;
}

export interface Site {
  id: string;
  project_id: string;
  name: string;
  boundary: { type: 'Polygon'; coordinates: number[][][] };
  area_m2: number;
  created_at: string;
  updated_at: string;
}

export interface SiteInput {
  name: string;
  project_id: string;
  boundary: { type: 'Polygon'; coordinates: number[][][] };
}

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail =
      typeof data === 'object' && data !== null && 'detail' in data
        ? String((data as { detail: unknown }).detail)
        : `Request failed (${res.status})`;
    throw new Error(detail);
  }
  return data as T;
}

export const api = {
  me: () => request<User>('/api/auth/me'),
  login: (email: string, password: string) =>
    request<User>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, password: string) =>
    request<User>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  projects: {
    list: (params?: { limit?: number; offset?: number }) => {
      const qp = new URLSearchParams();
      if (params?.limit) qp.set('limit', String(params.limit));
      if (params?.offset) qp.set('offset', String(params.offset));
      const qs = qp.toString();
      return request<Project[]>(`/api/projects${qs ? `?${qs}` : ''}`);
    },
    create: (input: ProjectInput) =>
      request<Project>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    update: (id: string, input: Partial<ProjectInput>) =>
      request<Project>(`/api/projects/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    remove: (id: string) =>
      request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  },
  sites: {
    geojson: (
      projectId?: string,
      params?: { limit?: number; offset?: number; bbox?: string }
    ) => {
      const qp = new URLSearchParams();
      if (projectId) qp.set('project_id', projectId);
      if (params?.limit) qp.set('limit', String(params.limit));
      if (params?.offset) qp.set('offset', String(params.offset));
      if (params?.bbox) qp.set('bbox', params.bbox);
      const qs = qp.toString();
      return request<SiteFeatureCollection>(
        `/api/sites/geojson${qs ? `?${qs}` : ''}`
      );
    },
    list: (
      projectId?: string,
      params?: { limit?: number; offset?: number; bbox?: string }
    ) => {
      const qp = new URLSearchParams();
      if (projectId) qp.set('project_id', projectId);
      if (params?.limit) qp.set('limit', String(params.limit));
      if (params?.offset) qp.set('offset', String(params.offset));
      if (params?.bbox) qp.set('bbox', params.bbox);
      const qs = qp.toString();
      return request<Site[]>(`/api/sites${qs ? `?${qs}` : ''}`);
    },
    create: (input: SiteInput) =>
      request<Site>('/api/sites', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    update: (id: string, input: Partial<SiteInput>) =>
      request<Site>(`/api/sites/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    remove: (id: string) =>
      request<void>(`/api/sites/${id}`, { method: 'DELETE' }),
    analytics: (id: string) =>
      request<SiteAnalytics>(`/api/sites/${id}/analytics`),
  },
};
