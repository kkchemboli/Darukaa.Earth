import type { ChartData, ChartOptions } from 'chart.js';

export interface SiteAnalytics {
  site_id: string;
  years: number[];
  agb_mean: number[];
  agb_total: number[];
  change: Array<number | null>;
  hist_year: number | null;
  hist_edges: number[];
  hist_counts: number[];
  summary: {
    years: number[];
    total_latest: number;
    change_since_first: number;
    mean_latest: number;
  };
  site_area_m2: number;
  project_area_m2: number;
  area_share_pct: number;
  project_carbon_total: number;
  carbon_share_pct: number;
}

const TOTAL_COLOR = '#16a34a';
const UP_COLOR = '#22c55e';
const DOWN_COLOR = '#b91c1c';
const HIST_COLOR = '#2f6b3a';

const FONT = { family: "system-ui, 'Segoe UI', Roboto, sans-serif", size: 11 };
const TICK_COLOR = '#6b7280';
const GRID_COLOR = 'rgba(0, 0, 0, 0.06)';

function legend() {
  return {
    position: 'bottom' as const,
    labels: {
      usePointStyle: true,
      boxWidth: 8,
      font: FONT,
      color: TICK_COLOR,
    },
  };
}

function axes(stacked = false) {
  return {
    x: {
      stacked,
      ticks: { font: FONT, color: TICK_COLOR },
      grid: { color: GRID_COLOR },
    },
    y: {
      stacked,
      ticks: { font: FONT, color: TICK_COLOR },
      grid: { color: GRID_COLOR },
    },
  };
}

function tooltip() {
  return { titleFont: FONT, bodyFont: FONT };
}

export function agbLineData(analytics: SiteAnalytics): {
  data: ChartData<'line'>;
  options: ChartOptions<'line'>;
} {
  return {
    data: {
      labels: analytics.years.map(String),
      datasets: [
        {
          label: 'AGB total (t C)',
          data: analytics.agb_total,
          borderColor: TOTAL_COLOR,
          backgroundColor: TOTAL_COLOR,
        },
      ],
    },
    options: {
      plugins: { legend: legend(), tooltip: tooltip() },
      scales: axes(),
    },
  };
}

export function changeBarData(analytics: SiteAnalytics): {
  data: ChartData<'bar'>;
  options: ChartOptions<'bar'>;
} {
  const labels: string[] = [];
  const values: number[] = [];
  analytics.years.forEach((year, i) => {
    const delta = analytics.change[i];
    if (i === 0 || delta == null) return;
    labels.push(String(year));
    values.push(delta);
  });
  return {
    data: {
      labels,
      datasets: [
        {
          label: 'Year-on-year change (t C)',
          data: values,
          backgroundColor: values.map((v) => (v >= 0 ? UP_COLOR : DOWN_COLOR)),
        },
      ],
    },
    options: {
      plugins: { legend: legend(), tooltip: tooltip() },
      scales: axes(),
    },
  };
}

export function distributionBarData(analytics: SiteAnalytics): {
  data: ChartData<'bar'>;
  options: ChartOptions<'bar'>;
} {
  const labels = analytics.hist_counts.map((_, i) => {
    const lo = analytics.hist_edges[i] ?? 0;
    const hi = analytics.hist_edges[i + 1] ?? 0;
    return `${lo}–${hi}`;
  });
  return {
    data: {
      labels,
      datasets: [
        {
          label: `Pixels (Mg/ha${analytics.hist_year ? `, ${analytics.hist_year}` : ''})`,
          data: analytics.hist_counts,
          backgroundColor: HIST_COLOR,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      plugins: { legend: legend(), tooltip: tooltip() },
      scales: axes(),
    },
  };
}
