import { Link } from "react-router-dom";
import { Calendar, Globe2, Lock } from "lucide-react";
import type { DashboardExpiringItem } from "../../types/dashboard";

function formatShortDateUtc(epochMs: number): string {
  const d = new Date(epochMs);
  return d
    .toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    })
    .replace(/\.$/, "");
}

interface DashboardExpiringListProps {
  items: DashboardExpiringItem[];
  nextBeyond90d: DashboardExpiringItem | null;
}

export default function DashboardExpiringList({
  items,
  nextBeyond90d,
}: DashboardExpiringListProps) {
  return (
    <section
      aria-label="Próximos vencimientos"
      className="rounded-2xl border border-border-base bg-bg-card overflow-hidden"
    >
      <div className="px-4 py-2.5 border-b border-border-base/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar size={14} className="text-text-muted shrink-0" />
          <h2 className="text-xs font-semibold text-text-main">
            Próximos vencimientos
          </h2>
        </div>
        <span className="text-[11px] text-text-dim font-mono">
          Certificados y dominios · ≤ 90 d
        </span>
      </div>

      {items.length === 0 ? (
        <div className="px-4 py-3 text-xs text-text-dim flex items-center justify-between gap-2 flex-wrap">
          <span>
            Nada vence en 90 días
            {nextBeyond90d && (
              <>
                {" · próximo: "}
                <Link
                  to={nextBeyond90d.link}
                  className="font-mono text-text-muted hover:text-accent-green hover:underline"
                >
                  {nextBeyond90d.resource}
                </Link>{" "}
                en {nextBeyond90d.days} d
              </>
            )}
          </span>
        </div>
      ) : (
        <div className="divide-y divide-border-base/50">
          {items.map((item) => {
            const toneClass =
              item.severity === "down"
                ? "text-rose-400 font-semibold"
                : item.severity === "degraded"
                  ? "text-amber-400 font-semibold"
                  : "text-text-muted";

            return (
              <Link
                key={`${item.type}:${item.id}`}
                to={item.link}
                className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-bg-card-hover/60 transition-colors text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.type === "certificate" ? (
                    <Lock size={13} className="text-text-dim shrink-0" />
                  ) : (
                    <Globe2 size={13} className="text-text-dim shrink-0" />
                  )}
                  <span className="font-mono text-text-main truncate">
                    {item.resource}
                  </span>
                  <span className="text-[11px] text-text-dim shrink-0">
                    {item.type === "certificate" ? "certificado" : "dominio"}
                  </span>
                  {item.auto_renew === true && (
                    <span className="hidden sm:inline-flex px-1.5 py-px rounded border border-border-base bg-bg-dark text-[10px] text-text-dim shrink-0">
                      renovación automática
                    </span>
                  )}
                </div>

                <span className="font-mono text-[11px] whitespace-nowrap shrink-0 tabular-nums">
                  <span className={toneClass}>
                    {item.days <= 0
                      ? `venció hace ${Math.abs(item.days)} d`
                      : `en ${item.days} d`}
                  </span>
                  <span className="text-text-dim">
                    {" · "}
                    {formatShortDateUtc(item.expires_at)}
                  </span>
                </span>
              </Link>
            );
          })}
          {items.length < 5 && (
            <div className="px-4 py-2 text-[11px] text-text-dim">
              Nada más vence en 90 d
              {nextBeyond90d && (
                <>
                  {" · próximo: "}
                  <Link
                    to={nextBeyond90d.link}
                    className="font-mono text-text-muted hover:text-accent-green hover:underline"
                  >
                    {nextBeyond90d.resource}
                  </Link>{" "}
                  en {nextBeyond90d.days} d
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
