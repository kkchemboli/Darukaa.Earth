import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteAnalytics } from '../lib/analytics';
import SiteAnalyticsPanel from './SiteAnalyticsPanel';

vi.mock('react-chartjs-2', () => ({
  Line: ({ data }: { data: unknown }) => (
    <div data-testid="chart-line" data-points={JSON.stringify(data)} />
  ),
  Bar: ({ data }: { data: { labels?: unknown[] }; options?: unknown }) => (
    <div
      data-testid="chart-bar"
      data-labels={JSON.stringify(data.labels ?? [])}
    />
  ),
}));

const PAYLOAD: SiteAnalytics = {
  site_id: 's1',
  years: [2020, 2021],
  agb_mean: [10.0, 12.0],
  agb_total: [100.0, 120.0],
  change: [null, 20.0],
  hist_year: 2021,
  hist_edges: [0, 12],
  hist_counts: [9],
  summary: {
    years: [2020, 2021],
    total_latest: 120.0,
    change_since_first: 20.0,
    mean_latest: 12.0,
  },
  site_area_m2: 5445799.0,
  project_area_m2: 10891598.0,
  area_share_pct: 50.0,
  project_carbon_total: 240.0,
  carbon_share_pct: 50.0,
};

function mockFetch(handler: (url: string) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL | Request) =>
      Promise.resolve(handler(String(input)))
    )
  );
}

function renderPanel() {
  return render(
    <SiteAnalyticsPanel
      siteId="s1"
      siteName="A1"
      projectName="Green Valley"
      onClose={() => {}}
    />
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SiteAnalyticsPanel', () => {
  it('fetches and renders summary plus three charts', async () => {
    mockFetch((url) =>
      url.endsWith('/analytics')
        ? new Response(JSON.stringify(PAYLOAD), { status: 200 })
        : new Response('{}', { status: 404 })
    );
    renderPanel();

    expect(await screen.findByText('120 t C')).toBeInTheDocument();
    expect(screen.getByText('544.58 ha')).toBeInTheDocument();
    expect(screen.getAllByText('50%')).toHaveLength(2);
    expect(
      await screen.findByText('Aboveground biomass over the years')
    ).toBeInTheDocument();

    expect(screen.getByTestId('chart-line')).toBeInTheDocument();
    expect(screen.getAllByTestId('chart-bar')).toHaveLength(2);
  });

  it('shows loading then an error on failure', async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ detail: 'Database is down' }), {
          status: 500,
        })
    );
    renderPanel();
    expect(screen.getByText('Loading analytics…')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Database is down'
    );
  });

  it('shows an empty note when no data intersects', async () => {
    mockFetch((url) =>
      url.endsWith('/analytics')
        ? new Response(
            JSON.stringify({
              ...PAYLOAD,
              years: [],
              agb_mean: [],
              agb_total: [],
              change: [],
              hist_year: null,
              hist_edges: [],
              hist_counts: [],
              summary: {
                ...PAYLOAD.summary,
                total_latest: 0,
                change_since_first: 0,
                mean_latest: 0,
              },
            }),
            { status: 200 }
          )
        : new Response('{}', { status: 404 })
    );
    renderPanel();
    expect(
      await screen.findByText(/No biomass data inside this boundary/)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('chart-line')).not.toBeInTheDocument();
  });

  it('calls onClose from the close button', async () => {
    mockFetch((url) =>
      url.endsWith('/analytics')
        ? new Response(JSON.stringify(PAYLOAD), { status: 200 })
        : new Response('{}', { status: 404 })
    );
    const onClose = vi.fn();
    render(
      <SiteAnalyticsPanel
        siteId="s1"
        siteName="A1"
        projectName="Green Valley"
        onClose={onClose}
      />
    );
    expect(await screen.findByText('A1')).toBeInTheDocument();
    screen.getByRole('button', { name: /close analytics/i }).click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
