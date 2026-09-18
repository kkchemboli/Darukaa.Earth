import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapView from '../components/MapView';
import ProjectSidebar from '../components/ProjectSidebar';
import { useAuth } from '../context/useAuth';
import {
  api,
  type Project,
  type ProjectInput,
  type SiteFeatureCollection,
} from '../lib/api';

const EMPTY_SITES: SiteFeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

export default function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [sites, setSites] = useState<SiteFeatureCollection>(EMPTY_SITES);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.projects.list(), api.sites.geojson()])
      .then(([projectList, collection]) => {
        if (cancelled) return;
        setProjects(projectList);
        setSites(collection);
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setError(e instanceof Error ? e.message : 'Failed to load dashboard');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSites = useCallback(async () => {
    setSites(await api.sites.geojson());
  }, []);

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  async function handleCreate(input: ProjectInput) {
    setError(null);
    try {
      const created = await api.projects.create(input);
      setProjects((prev) => [...prev, created]);
      setSelectedProjectId(created.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Create failed';
      setError(message);
      throw new Error(message, { cause: e });
    }
  }

  async function handleUpdate(id: string, input: ProjectInput) {
    setError(null);
    try {
      const updated = await api.projects.update(id, input);
      setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Update failed';
      setError(message);
      throw new Error(message, { cause: e });
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    try {
      await api.projects.remove(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      setSelectedProjectId((prev) => (prev === id ? null : prev));
      // Deleting a project cascades to its sites server-side.
      await refreshSites();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Delete failed';
      setError(message);
      throw new Error(message, { cause: e });
    }
  }

  return (
    <div className="dashboard">
      <header className="dashboard-topbar">
        <strong>Darukaa.Earth</strong>
        <span className="dashboard-user">{user?.email}</span>
        <button type="button" onClick={onLogout}>
          Log out
        </button>
      </header>
      {error && (
        <p className="dashboard-error" role="alert">
          {error}
        </p>
      )}
      <div className="dashboard-body">
        <ProjectSidebar
          projects={projects}
          selectedId={selectedProjectId}
          loading={loading}
          onSelect={setSelectedProjectId}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
        />
        <main className="map-canvas">
          <MapView
            sites={sites}
            projects={projects}
            selectedProjectId={selectedProjectId}
            onSiteClick={setSelectedProjectId}
          />
        </main>
      </div>
    </div>
  );
}
