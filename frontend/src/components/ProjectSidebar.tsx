import { useState } from 'react';
import type { Project, ProjectInput } from '../lib/api';
import ProjectForm from './ProjectForm';

interface ProjectSidebarProps {
  projects: Project[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (id: string | null) => void;
  onCreate: (input: ProjectInput) => Promise<void>;
  onUpdate: (id: string, input: ProjectInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onAddSite: () => void;
}

export default function ProjectSidebar({
  projects,
  selectedId,
  loading,
  onSelect,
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

  async function handleDelete(id: string) {
    if (confirmingDeleteId !== id) {
      setConfirmingDeleteId(id);
      return;
    }
    setConfirmingDeleteId(null);
    await onDelete(id);
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <h2>Projects</h2>
        <span className="sidebar-header-actions">
          {!creating && (
            <button
              type="button"
              className="sidebar-add"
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
              <li key={project.id} className="project-row">
                <button
                  type="button"
                  className={selectedId === project.id ? 'selected' : ''}
                  onClick={() => onSelect(project.id)}
                  aria-pressed={selectedId === project.id}
                >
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
              </li>
            )
          )}
        </ul>
      )}
    </aside>
  );
}
