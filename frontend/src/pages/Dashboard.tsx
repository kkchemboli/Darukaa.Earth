import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapView, { type ClickedSite } from '../components/MapView';
import ProjectSidebar, { type SidebarSite } from '../components/ProjectSidebar';
import SiteAnalyticsPanel from '../components/SiteAnalyticsPanel';
import SiteDraftForm from '../components/SiteDraftForm';
import SitePopup, { type SelectedSite } from '../components/SitePopup';
import { useAuth } from '../context/useAuth';
import {
  api,
  type Project,
  type ProjectInput,
  type SiteFeatureCollection,
} from '../lib/api';
import { centroidOf } from '../lib/geo';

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
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [selectedSite, setSelectedSite] = useState<SelectedSite | null>(null);
  const [analyticsSiteId, setAnalyticsSiteId] = useState<string | null>(null);
  const [analyticsSite, setAnalyticsSite] = useState<SelectedSite | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<number[][][] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sitesByProject = useMemo<Record<string, SidebarSite[]>>(() => {
    const grouped: Record<string, SidebarSite[]> = {};
    for (const feature of sites.features) {
      const { id, name, project_id } = feature.properties;
      (grouped[project_id] ??= []).push({ id, name });
    }
    return grouped;
  }, [sites]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.projects.list({ limit: 100 }),
      api.sites.geojson(undefined, { limit: 50 }),
    ])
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
    setSites(await api.sites.geojson(undefined, { limit: 50 }));
  }, []);

  const refreshProjects = useCallback(async () => {
    setProjects(await api.projects.list({ limit: 100 }));
  }, []);

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  function handleSiteClick(site: ClickedSite) {
    // Site selection is exclusive: siblings go dim.
    setSelectedProjectId(null);
    setSelectedSiteId(site.siteId);
    setSelectedSite({
      id: site.siteId,
      name: site.name,
      projectId: site.projectId,
      longitude: site.longitude,
      latitude: site.latitude,
    });
  }

  function handleProjectSelect(id: string | null) {
    setSelectedProjectId(id);
    setSelectedSiteId(null);
    setSelectedSite(null);
  }

  function handleEmptyMapClick() {
    setSelectedSiteId(null);
    setSelectedSite(null);
  }

  function handleSiteSelect(projectId: string, siteId: string) {
    const feature = sites.features.find((f) => f.properties.id === siteId);
    if (!feature) return;
    const { longitude, latitude } = centroidOf(feature.geometry.coordinates);
    setSelectedProjectId(null);
    setSelectedSiteId(siteId);
    setSelectedSite({
      id: siteId,
      name: feature.properties.name,
      projectId,
      longitude,
      latitude,
    });
  }

  // Esc ladder: draft form -> drawing -> analytics panel -> popup/site
  // -> project. (Sidebar create/edit forms handle their own Escape.)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (draft) {
        setDrawing(false);
        setDraft(null);
      } else if (drawing) {
        setDrawing(false);
      } else if (analyticsSiteId) {
        setAnalyticsSiteId(null);
        setAnalyticsSite(null);
      } else if (selectedSiteId) {
        setSelectedSiteId(null);
        setSelectedSite(null);
      } else if (selectedProjectId) {
        setSelectedProjectId(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft, drawing, analyticsSiteId, selectedSiteId, selectedProjectId]);

  function handleAddSite() {
    if (!selectedProjectId) {
      setError('Select a project first, then add a site to it');
      return;
    }
    setError(null);
    setSelectedSite(null);
    setSelectedSiteId(null);
    setAnalyticsSiteId(null);
    setAnalyticsSite(null);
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
      setSelectedSiteId(null);
      setSelectedSite(null);
      setAnalyticsSiteId(null);
      setAnalyticsSite(null);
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
      setSelectedSiteId(null);
      setSelectedSite(null);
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
      setSelectedSiteId(null);
      setSelectedSite(null);
      setAnalyticsSiteId(null);
      setAnalyticsSite(null);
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
          sitesByProject={sitesByProject}
          selectedId={selectedProjectId}
          selectedSiteId={selectedSiteId}
          loading={loading}
          onSelect={handleProjectSelect}
          onSiteSelect={handleSiteSelect}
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
            selectedSiteId={selectedSiteId}
            onSiteClick={handleSiteClick}
            onEmptyClick={handleEmptyMapClick}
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
                  onAnalytics={() => {
                    setAnalyticsSite(selectedSite);
                    setAnalyticsSiteId(selectedSite.id);
                  }}
                  onClose={() => {
                    setSelectedSiteId(null);
                    setSelectedSite(null);
                  }}
                />
              )
            }
          />
          {analyticsSite && (
            <SiteAnalyticsPanel
              key={analyticsSite.id}
              siteId={analyticsSite.id}
              siteName={analyticsSite.name}
              projectName={
                projects.find((p) => p.id === analyticsSite.projectId)?.name ??
                ''
              }
              onClose={() => {
                setAnalyticsSiteId(null);
                setAnalyticsSite(null);
              }}
            />
          )}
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
