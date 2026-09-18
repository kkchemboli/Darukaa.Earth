import { useState, type FormEvent } from 'react';
import { Popup } from 'react-map-gl/mapbox';

export interface SelectedSite {
  id: string;
  name: string;
  projectId: string;
  longitude: number;
  latitude: number;
}

interface SitePopupProps {
  site: SelectedSite;
  projectName: string;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onAnalytics: () => void;
  onClose: () => void;
}

export default function SitePopup({
  site,
  projectName,
  onRename,
  onDelete,
  onAnalytics,
  onClose,
}: SitePopupProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(site.name);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  async function handleRename(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Site name is required');
      return;
    }
    setFormError(null);
    try {
      await onRename(site.id, name.trim());
      setEditing(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Rename failed');
    }
  }

  async function handleDelete() {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setFormError(null);
    try {
      await onDelete(site.id);
    } catch (err) {
      setConfirmingDelete(false);
      setFormError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  return (
    <Popup
      longitude={site.longitude}
      latitude={site.latitude}
      onClose={onClose}
      closeOnClick={false}
      maxWidth="280px"
    >
      <div className="site-popup">
        {editing ? (
          <form onSubmit={handleRename} noValidate>
            {formError && (
              <p className="site-popup-error" role="alert">
                {formError}
              </p>
            )}
            <label>
              Site name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={255}
              />
            </label>
            <div className="site-popup-actions">
              <button type="submit">Save</button>
              <button type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <strong>{site.name}</strong>
            <span className="site-popup-project">{projectName}</span>
            {formError && (
              <p className="site-popup-error" role="alert">
                {formError}
              </p>
            )}
            <div className="site-popup-actions">
              <button type="button" onClick={onAnalytics}>
                Analytics
              </button>
              <button type="button" onClick={() => setEditing(true)}>
                Rename
              </button>
              <button
                type="button"
                className={confirmingDelete ? 'danger-armed' : ''}
                onClick={() => void handleDelete()}
              >
                {confirmingDelete ? 'Sure?' : 'Delete'}
              </button>
            </div>
          </>
        )}
      </div>
    </Popup>
  );
}
