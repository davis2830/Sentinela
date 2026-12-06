import {
  TABLE_CELL,
  TABLE_CHECK_CELL,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  getTableRowClass,
  type TableDensity,
} from "./tableTokens";

export interface ModuleListSkeletonProps {
  viewMode?: "table" | "grid";
  density?: TableDensity;
  /** Number of rows (table) or cards (grid). Defaults to 6. */
  count?: number;
  /** Number of trailing columns after the primary column in table mode. Defaults to 4. */
  columns?: number;
  /** Whether to render the leading SelectionCheckbox placeholder column. Defaults to true. */
  hasCheckbox?: boolean;
  /** Render compact embedded table skeleton without outer card wrapper (e.g. Delivery Logs). */
  embedded?: boolean;
  label?: string;
}

const TITLE_WIDTHS = ["w-3/5", "w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-5/12"];
const SUB_WIDTHS = ["w-2/5", "w-1/3", "w-1/2", "w-1/4", "w-2/5", "w-1/3"];

export default function ModuleListSkeleton({
  viewMode = "table",
  density = "compact",
  count = 6,
  columns = 4,
  hasCheckbox = true,
  embedded = false,
  label = "Cargando datos...",
}: ModuleListSkeletonProps) {
  const items = Array.from({ length: count }, (_, idx) => idx);
  const trailingCols = Array.from({ length: Math.max(1, columns) }, (_, idx) => idx);

  if (viewMode === "grid") {
    return (
      <div
        role="status"
        aria-label={label}
        className="w-full max-w-[1400px] mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        {items.map((idx) => (
          <div
            key={idx}
            className="bg-surface border border-border rounded-2xl p-4 sm:p-5 animate-pulse flex flex-col justify-between gap-4 shadow-sm"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {hasCheckbox && (
                    <div className="h-4 w-4 rounded bg-surface-2 border border-border/60 shrink-0" />
                  )}
                  <div className="h-5 w-16 rounded-full bg-surface-2" />
                </div>
                <div className="h-5 w-20 rounded-full bg-surface-2" />
              </div>

              <div className="space-y-2">
                <div
                  className={`h-4 rounded-md bg-surface-2 ${TITLE_WIDTHS[idx % TITLE_WIDTHS.length]}`}
                />
                <div
                  className={`h-3 rounded-md bg-surface-2/70 ${SUB_WIDTHS[idx % SUB_WIDTHS.length]}`}
                />
              </div>

              <div className="rounded-xl bg-surface-2/60 border border-border/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="h-3 w-20 rounded bg-surface-2" />
                  <div className="h-3 w-14 rounded bg-surface-2" />
                </div>
                <div className="flex items-center justify-between">
                  <div className="h-3 w-16 rounded bg-surface-2" />
                  <div className="h-3 w-12 rounded bg-surface-2" />
                </div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-border/60 flex items-center justify-between">
              <div className="h-3 w-24 rounded bg-surface-2" />
              <div className="flex items-center gap-1.5">
                <div className="h-6 w-6 rounded-full bg-surface-2" />
                <div className="h-6 w-6 rounded-full bg-surface-2" />
              </div>
            </div>
          </div>
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  const tableContent = (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse animate-pulse">
        <thead>
          <tr className={TABLE_HEAD_ROW}>
            {hasCheckbox && (
              <th className={TABLE_CHECK_CELL}>
                <div className="h-4 w-4 rounded bg-surface-2 border border-border/60" />
              </th>
            )}
            <th className={`${TABLE_HEAD_CELL} w-full`}>
              <div className="h-3 w-24 rounded bg-surface-2" />
            </th>
            {trailingCols.map((col) => (
              <th key={col} className={TABLE_HEAD_CELL}>
                <div className="h-3 w-16 rounded bg-surface-2" />
              </th>
            ))}
            <th className={`${TABLE_HEAD_CELL} text-right`}>
              <div className="h-3 w-14 rounded bg-surface-2 ml-auto" />
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((idx) => (
            <tr
              key={idx}
              className={`${getTableRowClass(density)} [&_td]:py-0 border-b border-border/50 last:border-b-0`}
            >
              {hasCheckbox && (
                <td className={TABLE_CHECK_CELL}>
                  <div className="h-4 w-4 rounded bg-surface-2 border border-border/60" />
                </td>
              )}
              <td className={`${TABLE_CELL} w-full max-w-0`}>
                <div className="space-y-1.5 py-1">
                  <div
                    className={`h-3.5 rounded-md bg-surface-2 ${TITLE_WIDTHS[idx % TITLE_WIDTHS.length]}`}
                  />
                  {density === "comfortable" && (
                    <div
                      className={`h-2.5 rounded-md bg-surface-2/70 ${SUB_WIDTHS[idx % SUB_WIDTHS.length]}`}
                    />
                  )}
                </div>
              </td>
              {trailingCols.map((col) => (
                <td key={col} className={`${TABLE_CELL} whitespace-nowrap`}>
                  <div
                    className={`h-5 rounded-full bg-surface-2 ${
                      col % 2 === 0 ? "w-16" : "w-20"
                    }`}
                  />
                </td>
              ))}
              <td className={`${TABLE_CELL} text-right whitespace-nowrap`}>
                <div className="inline-flex items-center justify-end gap-1.5">
                  <div className="h-7 w-7 rounded-md bg-surface-2" />
                  <div className="h-7 w-7 rounded-md bg-surface-2" />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  if (embedded) {
    return (
      <div role="status" aria-label={label}>
        {tableContent}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={label}
      className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm"
    >
      {tableContent}
      <span className="sr-only">{label}</span>
    </div>
  );
}
