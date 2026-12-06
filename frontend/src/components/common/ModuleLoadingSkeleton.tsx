import { ModuleListSkeleton } from "./module";

export default function ModuleLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-label="Cargando módulo..."
      className="compact-workspace space-y-5 font-sans pb-12"
    >
      {/* Header skeleton */}
      <div className="w-full max-w-[1400px] mx-auto flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between animate-pulse">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="h-6 w-6 rounded-lg bg-surface-2" />
            <div className="h-6 w-48 rounded-md bg-surface-2" />
          </div>
          <div className="h-3.5 w-72 max-w-full rounded-md bg-surface-2/70" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-28 rounded-full bg-surface-2" />
          <div className="h-8 w-32 rounded-full bg-surface-2" />
        </div>
      </div>

      {/* Compact KPI strip skeleton (~64px) */}
      <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border animate-pulse">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="px-4 py-3 space-y-2">
            <div className="h-3 w-24 rounded bg-surface-2/80" />
            <div className="h-5 w-16 rounded bg-surface-2" />
          </div>
        ))}
      </div>

      {/* Toolbar skeleton */}
      <div className="w-full max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-3 animate-pulse">
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-9 w-56 rounded-full bg-surface border border-border" />
          <div className="h-7 w-16 rounded-full bg-surface-2" />
          <div className="h-7 w-20 rounded-full bg-surface-2/80" />
          <div className="h-7 w-20 rounded-full bg-surface-2/80" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-20 rounded-full bg-surface-2" />
          <div className="h-8 w-16 rounded-full bg-surface-2" />
        </div>
      </div>

      {/* Table skeleton */}
      <ModuleListSkeleton
        viewMode="table"
        density="compact"
        count={6}
        columns={4}
        hasCheckbox
        label="Cargando módulo..."
      />

      <span className="sr-only">Cargando módulo...</span>
    </div>
  );
}
