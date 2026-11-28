import { finite, formatMetric } from "../../utils/endpointPresentation";

export interface CheckOutcomeCounts {
  operational_checks?: number;
  degraded_checks?: number;
  failed_checks?: number;
  total_checks?: number;
}

export default function CheckOutcomes({
  counts,
  period,
}: {
  counts?: CheckOutcomeCounts;
  period: string;
}) {
  const values = [
    counts?.operational_checks,
    counts?.degraded_checks,
    counts?.failed_checks,
  ];
  const valid = values.every(
    (v) => finite(v) && Number.isInteger(v) && (v as number) >= 0,
  );
  const total = valid ? values.reduce<number>((n, v) => n + (v || 0), 0) : null;
  const consistent =
    valid && (counts?.total_checks == null || counts.total_checks === total);
  const labels = ["Saludables", "Degradadas", "Fallidas"];
  const tones = ["success", "warning", "danger"];

  return (
    <section
      className="dashboard-check-outcomes"
      aria-label="Resultados de las comprobaciones"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-text-main">
          Resultados · {period}
        </span>
        <span className="text-text-dim font-mono text-[11px] tabular-nums">
          {consistent && total != null
            ? `${formatMetric(total)} comprobaciones`
            : "Desglose no disponible"}
        </span>
      </div>
      {consistent && total != null && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs mt-1">
            {values.map((v, i) => (
              <span key={tones[i]} className="ui-tone" data-tone={tones[i]}>
                {labels[i]}: <strong>{formatMetric(v!)}</strong>
              </span>
            ))}
          </div>
          <div
            className="flex h-1.5 rounded-full overflow-hidden bg-bg-dark mt-2"
            role="img"
            aria-label={`${total} comprobaciones: ${values[0]} saludables, ${values[1]} degradadas, ${values[2]} fallidas`}
          >
            {total > 0 &&
              values.map((v, i) =>
                v! > 0 ? (
                  <span
                    key={tones[i]}
                    data-tone={tones[i]}
                    style={{
                      width: `${(v! * 100) / total}%`,
                      backgroundColor: "rgb(var(--ui-tone))",
                    }}
                  />
                ) : null,
              )}
          </div>
          {total === 0 && (
            <p className="text-xs text-text-muted mt-1">
              Sin comprobaciones en este período.
            </p>
          )}
        </>
      )}
    </section>
  );
}
