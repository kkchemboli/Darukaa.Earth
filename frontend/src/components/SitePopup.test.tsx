import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SitePopup from './SitePopup';

vi.mock('react-map-gl/mapbox', () => ({
  Popup: ({ children }: { children?: ReactNode }) => (
    <div data-testid="popup-stub">{children}</div>
  ),
}));

const SITE = {
  id: 's1',
  name: 'A1',
  projectId: 'p1',
  longitude: 1,
  latitude: 2,
};

function renderPopup(extra: Partial<Parameters<typeof SitePopup>[0]> = {}) {
  const onRename = vi.fn(() => Promise.resolve());
  const onDelete = vi.fn(() => Promise.resolve());
  const onAnalytics = vi.fn();
  const onClose = vi.fn();
  render(
    <SitePopup
      site={SITE}
      projectName="Green Valley"
      onRename={onRename}
      onDelete={onDelete}
      onAnalytics={onAnalytics}
      onClose={onClose}
      {...extra}
    />
  );
  return { onRename, onDelete, onAnalytics, onClose };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SitePopup', () => {
  it('shows site name and project', () => {
    renderPopup();
    expect(screen.getByText('A1')).toBeInTheDocument();
    expect(screen.getByText('Green Valley')).toBeInTheDocument();
  });

  it('renames through the inline form', async () => {
    const { onRename } = renderPopup();
    fireEvent.click(screen.getByRole('button', { name: /^rename$/i }));
    fireEvent.change(screen.getByLabelText(/^site name$/i), {
      target: { value: 'A1 new' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(await screen.findByText('A1')).toBeInTheDocument();
    expect(onRename).toHaveBeenCalledWith('s1', 'A1 new');
  });

  it('validates the name before renaming', async () => {
    const { onRename } = renderPopup();
    fireEvent.click(screen.getByRole('button', { name: /^rename$/i }));
    fireEvent.change(screen.getByLabelText(/^site name$/i), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(
      await screen.findByText('Site name is required')
    ).toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();
  });

  it('deletes only after confirm', async () => {
    const { onDelete } = renderPopup();
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^sure\?$/i }));
    expect(onDelete).toHaveBeenCalledWith('s1');
  });
});
