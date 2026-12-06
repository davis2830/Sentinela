import { useEffect, useState } from "react";
import { formatExactDate } from "./connectivity/RelativeTime";

export interface DataConsultationAgeProps {
  updatedAt: number;
  live?: boolean;
  paused?: boolean;
}

export default function DataConsultationAge({
  updatedAt,
  live = false,
  paused = false,
}: DataConsultationAgeProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  const ageLabel =
    seconds < 5
      ? "ahora"
      : seconds < 60
      ? `hace ${seconds} s`
      : seconds < 3600
      ? `hace ${Math.floor(seconds / 60)} min`
      : `hace ${Math.floor(seconds / 3600)} h`;

  const tooltip = updatedAt
    ? `Última actualización: ${formatExactDate(new Date(updatedAt).toISOString())}. Consulta de datos guardados (no ejecuta una nueva comprobación).`
    : "Aún no se han consultado datos.";

  if (!updatedAt) {
    return (
      <span title={tooltip} className="text-[11px] text-muted whitespace-nowrap">
        Sin consulta
      </span>
    );
  }

  if (live) {
    return (
      <span
        title={tooltip}
        aria-live="off"
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted whitespace-nowrap"
      >
        <span
          className="h-1.5 w-1.5 rounded-full bg-ok shrink-0"
          aria-hidden="true"
        />
        <span>En vivo · {ageLabel}</span>
      </span>
    );
  }

  if (paused) {
    return (
      <span
        title={tooltip}
        aria-live="off"
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted whitespace-nowrap"
      >
        <span
          className="h-1.5 w-1.5 rounded-full bg-muted/60 shrink-0"
          aria-hidden="true"
        />
        <span>Pausado · {ageLabel}</span>
      </span>
    );
  }

  return (
    <span
      title={tooltip}
      aria-live="off"
      className="text-[11px] text-muted whitespace-nowrap"
    >
      Actualizado {ageLabel}
    </span>
  );
}
