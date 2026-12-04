import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import type { Bank } from "@/domain/entities";
import { cn } from "../../../design-system";

interface BankSelectProps {
  label?: string;
  value: string;
  onChange: (bankCode: string) => void;
  banks: Bank[];
  placeholder?: string;
  disabled?: boolean;
  error?: string;
}

/** Searchable bank dropdown matching the design-system SelectField look. */
export function BankSelect({
  label = "Bank",
  value,
  onChange,
  banks,
  placeholder = "Select your bank",
  disabled,
  error,
}: BankSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const uniqueBanks = useMemo(() => {
    const seen = new Set<string>();
    return banks.filter((b) => {
      const k = `${String(b.code ?? "").trim()}|${String(b.name ?? "").trim().toLowerCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [banks]);

  const selected = useMemo(
    () => uniqueBanks.find((b) => b.code === value) ?? null,
    [uniqueBanks, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return uniqueBanks;
    return uniqueBanks.filter(
      (b) =>
        (b.name ?? "").toLowerCase().includes(q) ||
        String(b.code ?? "").toLowerCase().includes(q),
    );
  }, [uniqueBanks, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery("");
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  return (
    <div ref={containerRef} className="relative flex flex-col gap-1.5">
      {label && <span className="text-sm font-bold text-ink">{label}</span>}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        className={cn(
          "flex h-12 w-full items-center justify-between gap-2 rounded-input border-[1.5px] bg-white px-3.5 text-left text-[15px] font-semibold outline-none transition",
          error
            ? "border-fail"
            : open
              ? "border-brand ring-2 ring-brand/15"
              : "border-line hover:border-brand/50",
          disabled && "cursor-not-allowed bg-soft opacity-60",
        )}
      >
        <span
          className={cn("truncate", selected ? "text-ink" : "text-mute")}
        >
          {selected ? selected.name : placeholder}
        </span>
        <ChevronDown
          size={18}
          className={cn(
            "shrink-0 text-mute transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          className="absolute top-full right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-2xl border border-line bg-white shadow-xl"
        >
          <div className="flex items-center gap-2 border-b border-line bg-soft/60 px-3 py-2">
            <Search size={15} className="shrink-0 text-mute" />
            <input
              ref={inputRef}
              type="text"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search bank name…"
              className="w-full bg-transparent text-sm font-semibold text-ink outline-none placeholder:text-mute"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="flex size-5 items-center justify-center rounded-full text-mute hover:bg-line/60 hover:text-ink"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <p className="px-3.5 py-4 text-center text-sm font-semibold text-mute">
                No bank matches “{query}”.
              </p>
            ) : (
              filtered.map((b, idx) => {
                const isSelected = b.code === value;
                return (
                  <button
                    key={`${b.code}-${b.name}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(b.code);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm font-semibold transition",
                      isSelected
                        ? "bg-brand-tint/60 text-brand-dark"
                        : "text-ink hover:bg-soft",
                    )}
                  >
                    <span className="truncate">{b.name}</span>
                    {isSelected && (
                      <Check size={15} className="shrink-0 text-brand" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {error && <span className="text-xs font-bold text-fail">{error}</span>}
    </div>
  );
}
