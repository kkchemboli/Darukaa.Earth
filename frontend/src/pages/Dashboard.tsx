import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapView from '../components/MapView';
import ProjectSidebar from '../components/ProjectSidebar';
import { useAuth } from '../context/useAuth';
import { api, type Project } from '../lib/api';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.projects
      .list()
      .then((list) => {
        if (!cancelled) setProjects(list);
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setError(e instanceof Error ? e.message : 'Failed to load projects');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onLogout() {
    await logout();
    navigate('/login');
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
        />
        <main className="map-canvas">
          <MapView selectedProjectId={selectedProjectId} />
        </main>
      </div>
    </div>
  );
}
