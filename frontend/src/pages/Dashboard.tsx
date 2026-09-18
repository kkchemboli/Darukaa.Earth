import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapView, { type ClickedSite } from '../components/MapView';
import ProjectSidebar from '../components/ProjectSidebar';
import SiteDraftForm from '../components/SiteDraftForm';
import SitePopup, { type SelectedSite } from '../components/SitePopup';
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
  const [selectedSite, setSelectedSite] = useState<SelectedSite | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<number[][][] | null>(null);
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

  const refreshProjects = useCallback(async () => {
    setProjects(await api.projects.list());
  }, []);

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  function handleSiteClick(site: ClickedSite) {
    setSelectedProjectId(site.projectId);
    setSelectedSite({
      id: site.siteId,
      name: site.name,
      projectId: site.projectId,
      longitude: site.longitude,
      latitude: site.latitude,
    });
  }

  function handleAddSite() {
    if (!selectedProjectId) {
      setError('Select a project first, then add a site to it');
      return;
    }
    setError(null);
    setSelectedSite(null);
    setDraft(null);
    setDrawing(true);
  }

  async function handleSaveDraft(name: string) {
    if (!draft || !selectedProjectId) return;
    setError(null);
    try {
      await api.sites.create({
        name,
        project_id: selectedProjectId,
        boundary: { type: 'Polygon', coordinates: draft },
      });
      setDrawing(false);
      setDraft(null);
      await refreshSites();
      await refreshProjects();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Save failed';
      setError(message);
      throw new Error(message, { cause: e });
    }
  }

  function handleCancelDraw() {
    setDrawing(false);
    setDraft(null);
  }

  async function handleRenameSite(id: string, name: string) {
    setError(null);
    try {
      const updated = await api.sites.update(id, { name });
      setSelectedSite((prev) =>
        prev && prev.id === id ? { ...prev, name: updated.name } : prev
      );
      await refreshSites();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Rename failed';
      setError(message);
      throw new Error(message, { cause: e });
    }
  }

  async function handleDeleteSite(id: string) {
    setError(null);
    try {
      await api.sites.remove(id);
      setSelectedSite(null);
      await refreshSites();
      await refreshProjects();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Delete failed';
      setError(message);
      throw new Error(message, { cause: e });
    }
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

  const selectedSiteProject = projects.find(
    (p) => p.id === selectedSite?.projectId
  );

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
          onAddSite={handleAddSite}
        />
        <main className="map-canvas">
          <MapView
            sites={sites}
            projects={projects}
            selectedProjectId={selectedProjectId}
            onSiteClick={handleSiteClick}
            drawing={drawing}
            onDrawCreate={(polygon) => setDraft(polygon.coordinates)}
            onDrawDelete={() => setDraft(null)}
            popup={
              selectedSite && (
                <SitePopup
                  site={selectedSite}
                  projectName={selectedSiteProject?.name ?? ''}
                  onRename={handleRenameSite}
                  onDelete={handleDeleteSite}
                  onClose={() => setSelectedSite(null)}
                />
              )
            }
          />
          {drawing && !draft && (
            <p className="draw-hint">
              Click the map to draw the site boundary — double-click to finish
            </p>
          )}
          {drawing && draft && (
            <SiteDraftForm
              onSave={handleSaveDraft}
              onCancel={handleCancelDraw}
            />
          )}
        </main>
      </div>
    </div>
  );
}
