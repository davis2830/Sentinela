import ModuleLoadingSkeleton from "./ModuleLoadingSkeleton";

export default function PageLoadingSpinner() {
  return (
    <div
      role="status"
      aria-label="Cargando vista..."
      className="fixed inset-0 bg-bg flex flex-col overflow-hidden"
    >
      {/* Top navbar skeleton */}
      <div className="h-14 border-b border-border bg-surface px-4 lg:px-6 flex items-center justify-between shrink-0 animate-pulse">
        <div className="flex items-center gap-3">
          <div className="h-7 w-7 rounded-lg bg-surface-2" />
          <div className="h-4 w-24 rounded bg-surface-2" />
        </div>
        <div className="hidden md:block h-8 w-80 rounded-full bg-surface-2/80" />
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-full bg-surface-2" />
          <div className="h-8 w-24 rounded-full bg-surface-2" />
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden min-h-0">
        {/* Sidebar skeleton */}
        <aside className="hidden lg:flex w-60 border-r border-border bg-surface p-4 flex-col gap-3 shrink-0 animate-pulse">
          <div className="h-3 w-20 rounded bg-surface-2/70 mt-1" />
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="h-8 w-full rounded-xl bg-surface-2/70" />
          ))}
          <div className="h-3 w-24 rounded bg-surface-2/70 mt-4" />
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-8 w-full rounded-xl bg-surface-2/60" />
          ))}
        </aside>

        {/* Main module skeleton */}
        <main className="flex-1 min-w-0 p-4 lg:px-6 lg:py-5 overflow-y-auto h-full">
          <ModuleLoadingSkeleton />
        </main>
      </div>

      <span className="sr-only">Cargando vista...</span>
    </div>
  );
}
