import type { Project } from '../lib/api';

interface ProjectSidebarProps {
  projects: Project[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (id: string | null) => void;
}

export default function ProjectSidebar({
  projects,
  selectedId,
  loading,
  onSelect,
}: ProjectSidebarProps) {
  return (
    <aside className="sidebar">
      <h2>Projects</h2>
      {loading ? (
        <p className="sidebar-status">Loading…</p>
      ) : projects.length === 0 ? (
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
          {projects.map((project) => (
            <li key={project.id}>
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
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
