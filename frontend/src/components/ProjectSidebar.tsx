import { useEffect, useState } from 'react';
import type { Project, ProjectInput } from '../lib/api';
import ProjectForm from './ProjectForm';

export interface SidebarSite {
  id: string;
  name: string;
}

interface ProjectSidebarProps {
  projects: Project[];
  sitesByProject: Record<string, SidebarSite[]>;
  selectedId: string | null;
  selectedSiteId: string | null;
  loading: boolean;
  onSelect: (id: string | null) => void;
  onSiteSelect: (projectId: string, siteId: string) => void;
  onCreate: (input: ProjectInput) => Promise<void>;
  onUpdate: (id: string, input: ProjectInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onAddSite: () => void;
}

export default function ProjectSidebar({
  projects,
  sitesByProject,
  selectedId,
  selectedSiteId,
  loading,
  onSelect,
  onSiteSelect,
  onCreate,
  onUpdate,
  onDelete,
  onAddSite,
}: ProjectSidebarProps) {
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Local escape hatch: cancel forms, disarm delete. Map-level Esc
  // (drawing/popup/selection) is handled by the Dashboard.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      setCreating(false);
      setEditingId(null);
      setConfirmingDeleteId(null);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function handleDelete(id: string) {
    if (confirmingDeleteId !== id) {
      setConfirmingDeleteId(id);
      return;
    }
    setConfirmingDeleteId(null);
    await onDelete(id);
  }

  function handleProjectClick(projectId: string) {
    setExpandedId((prev) => (prev === projectId ? null : projectId));
    onSelect(projectId);
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <h2>Projects</h2>
        <span className="sidebar-header-actions">
          {!creating && (
            <button
              type="button"
              className={selectedId ? 'sidebar-add plain' : 'sidebar-add'}
              onClick={() => {
                setCreating(true);
                setEditingId(null);
              }}
            >
              + New
            </button>
          )}
          <button
            type="button"
            className="sidebar-add"
            disabled={!selectedId}
            title={selectedId ? 'Draw a new site' : 'Select a project first'}
            onClick={onAddSite}
          >
            + Site
          </button>
        </span>
      </div>
      {creating && (
        <ProjectForm
          submitLabel="Create project"
          onSubmit={async (input) => {
            await onCreate(input);
            setCreating(false);
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      {loading ? (
        <p className="sidebar-status">Loading…</p>
      ) : projects.length === 0 && !creating ? (
        <p className="sidebar-status">No projects yet.</p>
      ) : (
        <ul className="project-list">
          <li>
            <button
              type="button"
              className={selectedId === null ? 'selected' : ''}
              onClick={() => onSelect(null)}
            >
              All sites
            </button>
          </li>
          {projects.map((project) =>
            editingId === project.id ? (
              <li key={project.id}>
                <ProjectForm
                  initial={project}
                  submitLabel="Save"
                  onSubmit={async (input) => {
                    await onUpdate(project.id, input);
                    setEditingId(null);
                  }}
                  onCancel={() => setEditingId(null)}
                />
              </li>
            ) : (
              <li key={project.id}>
                <div className="project-row">
                  <button
                    type="button"
                    className={selectedId === project.id ? 'selected' : ''}
                    onClick={() => handleProjectClick(project.id)}
                    aria-pressed={selectedId === project.id}
                    aria-expanded={expandedId === project.id}
                  >
                    <span className="chevron" aria-hidden="true">
                      {expandedId === project.id ? '▾' : '▸'}
                    </span>
                    <span
                      className="color-dot"
                      style={{ backgroundColor: project.color }}
                      aria-hidden="true"
                    />
                    <span className="project-name">{project.name}</span>
                    <span className="site-count">{project.site_count}</span>
                  </button>
                  <span className="row-actions">
                    <button
                      type="button"
                      title={`Rename ${project.name}`}
                      aria-label={`Rename ${project.name}`}
                      onClick={() => {
                        setEditingId(project.id);
                        setCreating(false);
                        setConfirmingDeleteId(null);
                      }}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      title={
                        confirmingDeleteId === project.id
                          ? 'Click again to confirm delete'
                          : `Delete ${project.name}`
                      }
                      aria-label={
                        confirmingDeleteId === project.id
                          ? `Confirm delete ${project.name}`
                          : `Delete ${project.name}`
                      }
                      className={
                        confirmingDeleteId === project.id ? 'danger-armed' : ''
                      }
                      onClick={() => void handleDelete(project.id)}
                    >
                      {confirmingDeleteId === project.id ? 'Sure?' : '×'}
                    </button>
                  </span>
                </div>
                {expandedId === project.id && (
                  <ul className="site-sublist">
                    {(sitesByProject[project.id] ?? []).length === 0 ? (
                      <li className="sidebar-status">No sites yet.</li>
                    ) : (
                      (sitesByProject[project.id] ?? []).map((site) => (
                        <li key={site.id}>
                          <button
                            type="button"
                            className={
                              selectedSiteId === site.id ? 'selected' : ''
                            }
                            onClick={() => onSiteSelect(project.id, site.id)}
                          >
                            {site.name}
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                )}
              </li>
            )
          )}
        </ul>
      )}
    </aside>
  );
}
