import { describe, expect, it } from 'vitest';
import {
  agbLineData,
  changeBarData,
  distributionBarData,
  type SiteAnalytics,
} from './analytics';

const PAYLOAD: SiteAnalytics = {
  site_id: 's1',
  years: [2020, 2021, 2022],
  agb_mean: [10.0, 12.0, 11.0],
  agb_total: [100.0, 120.0, 110.0],
  change: [null, 20.0, -10.0],
  hist_year: 2022,
  hist_edges: [0, 6, 12],
  hist_counts: [2, 7],
  summary: {
    years: [2020, 2021, 2022],
    total_latest: 110.0,
    change_since_first: 10.0,
    mean_latest: 11.0,
  },
  site_area_m2: 5445799.0,
  project_area_m2: 10891598.0,
  area_share_pct: 50.0,
  project_carbon_total: 220.0,
  carbon_share_pct: 50.0,
};

describe('analytics chart builders', () => {
  it('builds the AGB line with themed options', () => {
    const { data, options } = agbLineData(PAYLOAD);
    expect(data.labels).toEqual(['2020', '2021', '2022']);
    expect(data.datasets.map((d) => d.label)).toEqual(['AGB total (t C)']);
    expect(data.datasets[0].data).toEqual([100.0, 120.0, 110.0]);
    expect(options.plugins?.legend).toMatchObject({ position: 'bottom' });
  });

  it('builds change bars skipping the first year', () => {
    const { data, options } = changeBarData(PAYLOAD);
    expect(data.labels).toEqual(['2021', '2022']);
    expect(data.datasets[0].data).toEqual([20.0, -10.0]);
    expect(options.plugins?.legend).toMatchObject({ position: 'bottom' });
  });

  it('builds the horizontal distribution chart', () => {
    const { data, options } = distributionBarData(PAYLOAD);
    expect(data.labels).toEqual(['0–6', '6–12']);
    expect(data.datasets[0].data).toEqual([2, 7]);
    expect(options.indexAxis).toBe('y');
  });

  it('shares one legend placement across all charts', () => {
    const placements = [
      agbLineData(PAYLOAD).options.plugins?.legend,
      changeBarData(PAYLOAD).options.plugins?.legend,
      distributionBarData(PAYLOAD).options.plugins?.legend,
    ].map((legend) => (legend as { position?: string } | undefined)?.position);
    expect(placements).toEqual(['bottom', 'bottom', 'bottom']);
  });

  it('handles empty series without throwing', () => {
    const empty: SiteAnalytics = {
      ...PAYLOAD,
      years: [],
      agb_mean: [],
      agb_total: [],
      change: [],
      hist_year: null,
      hist_edges: [],
      hist_counts: [],
    };
    expect(agbLineData(empty).data.labels).toEqual([]);
    expect(changeBarData(empty).data.labels).toEqual([]);
    expect(distributionBarData(empty).data.labels).toEqual([]);
  });
});
