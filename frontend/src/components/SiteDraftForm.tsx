import { useState, type FormEvent } from 'react';

interface SiteDraftFormProps {
  onSave: (name: string) => Promise<void>;
  onCancel: () => void;
}

export default function SiteDraftForm({
  onSave,
  onCancel,
}: SiteDraftFormProps) {
  const [name, setName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Site name is required');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await onSave(name.trim());
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="draft-form" onSubmit={handleSubmit} noValidate>
      <strong>Name this site</strong>
      {formError && (
        <p className="draft-form-error" role="alert">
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
      <div className="draft-form-actions">
        <button type="submit" disabled={submitting}>
          {submitting ? 'Saving…' : 'Save site'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
