import type { LiveVoteCountDimensionRow } from '@/lib/types';

// Keep category colours identical to the dashboard ParticipationBarChart.
const PARTICIPATION_COLORS = ['#0EA5E9', '#16A34A', '#D97706', '#DC2626', '#8B5CF6', '#0D9488'];

function participationColor(label: string): string {
  const normalized = label.trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) hash = (hash * 31 + normalized.charCodeAt(i)) | 0;
  return PARTICIPATION_COLORS[Math.abs(hash) % PARTICIPATION_COLORS.length];
}

export function ParticipationBars({ rows, labelWidth = 88 }: {
  rows: LiveVoteCountDimensionRow[];
  labelWidth?: number;
}) {
  return (
    <div className="live-monitoring__participation-bars">
      {rows.map((row) => {
        // Each bar measures turnout within its own group, as on the dashboard.
        const fillPercent = row.registered > 0
          ? Math.min(100, Math.max(0, row.voted / row.registered * 100)) : 0;
        const percent = fillPercent.toFixed(1);
        return (
          <div
            className="live-monitoring__bar-row"
            key={row.group}
            style={{ gridTemplateColumns: `${labelWidth}px minmax(0, 1fr)` }}
          >
            <span className="live-monitoring__bar-label" title={row.group}>{row.group}</span>
            <div className="live-monitoring__bar-data">
              <div
                className="live-monitoring__participation-track"
                role="progressbar"
                aria-label={`${row.group} participation`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Number(percent)}
                aria-valuetext={`${formatCount(row.voted)} of ${formatCount(row.registered)} registered voters (${percent}%)`}
              >
                <span
                  className="live-monitoring__participation-fill"
                  style={{ width: `${fillPercent}%`, backgroundColor: participationColor(row.group) }}
                />
              </div>
              <span className="live-monitoring__bar-values">
                {formatCount(row.voted)} / {formatCount(row.registered)} ({percent}%)
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function formatCount(value: number): string {
  return new Intl.NumberFormat('en-NG').format(value);
}
