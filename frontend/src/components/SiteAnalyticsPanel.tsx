import { useEffect, useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import {
  agbLineData,
  changeBarData,
  distributionBarData,
  type SiteAnalytics,
} from '../lib/analytics';
import { api } from '../lib/api';
import '../lib/chartSetup';

interface SiteAnalyticsPanelProps {
  siteId: string;
  siteName: string;
  projectName: string;
  onClose: () => void;
}

export default function SiteAnalyticsPanel({
  siteId,
  siteName,
  projectName,
  onClose,
}: SiteAnalyticsPanelProps) {
  const [data, setData] = useState<SiteAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.sites
      .analytics(siteId)
      .then((payload) => {
        if (!cancelled) {
          setData(payload);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Failed to load analytics');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  const line = data ? agbLineData(data) : null;
  const change = data ? changeBarData(data) : null;
  const distribution = data ? distributionBarData(data) : null;
  const hasSeries = (data?.years.length ?? 0) > 0;

  return (
    <aside className="analytics-panel" aria-label="Site analytics">
      <div className="analytics-header">
        <div>
          <h2>{siteName}</h2>
          <span className="analytics-sub">{projectName} · ESA Biomass CCI</span>
        </div>
        <button type="button" aria-label="Close analytics" onClick={onClose}>
          ×
        </button>
      </div>

      {loading && <p className="analytics-status">Loading analytics…</p>}
      {error && (
        <p className="analytics-error" role="alert">
          {error}
        </p>
      )}
      {data && !hasSeries && (
        <p className="analytics-status">
          No biomass data inside this boundary — draw where data exists.
        </p>
      )}
      {data && hasSeries && (
        <>
          <section className="analytics-cards">
            <div>
              <span>Total carbon</span>
              <strong>{data.summary.total_latest} t C</strong>
            </div>
            <div>
              <span>Since {data.years[0]}</span>
              <strong>
                {data.summary.change_since_first >= 0 ? '+' : ''}
                {data.summary.change_since_first} t C
              </strong>
            </div>
            <div>
              <span>Mean density</span>
              <strong>{data.summary.mean_latest} Mg/ha</strong>
            </div>
            <div>
              <span>Site area</span>
              <strong>{(data.site_area_m2 / 10000).toFixed(2)} ha</strong>
            </div>
            <div>
              <span>Area of project</span>
              <strong>{data.area_share_pct}%</strong>
            </div>
            <div>
              <span>Carbon of project</span>
              <strong>{data.carbon_share_pct}%</strong>
            </div>
          </section>

          <section>
            <h3>Aboveground biomass over the years</h3>
            {line && <Line data={line.data} options={line.options} />}
          </section>

          <section>
            <h3>Year-on-year change</h3>
            {change && <Bar data={change.data} options={change.options} />}
          </section>

          <section>
            <h3>
              Value distribution
              {data.hist_year ? ` (${data.hist_year})` : ''}
            </h3>
            {distribution && (
              <Bar data={distribution.data} options={distribution.options} />
            )}
          </section>

          <p className="analytics-footnote">
            ESA CCI Biomass v7 (Mg/ha); first computation may take a few
            seconds.
          </p>
        </>
      )}
    </aside>
  );
}
