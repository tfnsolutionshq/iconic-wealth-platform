import type { ReactNode } from "react";
import { EmptyState } from "./Feedback";
import { Search } from "lucide-react";

export interface Column<T> {
  header: ReactNode;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  empty = "Nothing matches these filters",
  padding = "default",
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  onRowClick?: (r: T) => void;
  empty?: string;
  /** `relaxed` gives configuration detail rows the roomier prototype spacing. */
  padding?: "default" | "relaxed";
}) {
  const headPad = padding === "relaxed" ? "px-4 py-4" : "px-3.5 py-2.5";
  const cellPad = padding === "relaxed" ? "px-4 py-4" : "px-3.5 py-3";
  return (
    <div className="max-w-full overflow-x-auto rounded-2xl border border-line bg-white [-webkit-overflow-scrolling:touch]">
      <table className="w-full min-w-140 border-collapse text-sm">
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th
                key={typeof c.header === "string" ? c.header : i}
                className={`whitespace-nowrap border-b border-line bg-soft ${headPad} text-xs font-bold text-mute ${c.align === "right" ? "text-right" : "text-left"}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length}>
                <EmptyState icon={<Search size={24} />} title={empty}>
                  Try clearing a filter or search.
                </EmptyState>
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={() => onRowClick?.(r)}
              onKeyDown={(e) => e.key === "Enter" && onRowClick?.(r)}
              className={
                onRowClick
                  ? "cursor-pointer hover:bg-[#faf7fe] focus-visible:bg-brand-tint"
                  : ""
              }
            >
              {columns.map((c) => (
                <td
                  key={c.header}
                  className={`border-b border-line ${cellPad} font-semibold last:border-b-0 ${c.align === "right" ? "text-right tabular-nums" : ""}`}
                >
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
