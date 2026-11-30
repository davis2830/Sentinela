import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Lock } from "lucide-react";

export interface DarkListboxOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  muted?: boolean;
}

/** Dark-themed custom dropdown replacing native OS selects inside Endpoint 360. */
export default function DarkListbox({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  placeholder = "Seleccionar…",
  footerAction,
  className = "",
}: {
  value: string;
  options: DarkListboxOption[];
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  footerAction?: { label: string; onClick: () => void };
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 rounded-lg border border-border-base bg-bg-dark/80 px-3 py-2 text-xs text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed !min-h-0 ${
          current?.muted ? "text-text-dim" : "text-text-main"
        } hover:border-border-subtle`}
      >
        <span className="truncate">{current?.label ?? placeholder}</span>
        <ChevronDown
          size={14}
          className={`shrink-0 text-text-dim transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 z-40 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border-subtle bg-bg-card shadow-2xl py-1"
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={opt.disabled}
                onClick={() => {
                  if (opt.disabled) return;
                  setOpen(false);
                  onChange(opt.value);
                }}
                className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-xs text-left transition-colors !min-h-0 ${
                  opt.disabled
                    ? "text-text-dim opacity-60 cursor-not-allowed"
                    : selected
                      ? "bg-emerald-500/15 text-emerald-200 font-medium cursor-pointer"
                      : opt.muted
                        ? "text-text-dim hover:bg-bg-card-hover hover:text-text-muted cursor-pointer"
                        : "text-text-main hover:bg-bg-card-hover cursor-pointer"
                }`}
              >
                <span className="truncate flex items-center gap-2">
                  {opt.disabled && <Lock size={11} className="shrink-0 text-text-dim" />}
                  <span className="truncate">{opt.label}</span>
                  {opt.hint && (
                    <span className="text-[11px] text-text-dim shrink-0">{opt.hint}</span>
                  )}
                </span>
                {selected && !opt.disabled && (
                  <Check size={13} className="shrink-0 text-emerald-300" />
                )}
              </button>
            );
          })}

          {footerAction && (
            <div className="mt-1 pt-1 border-t border-border-base/70">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  footerAction.onClick();
                }}
                className="w-full px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/10 text-left cursor-pointer !min-h-0"
              >
                {footerAction.label}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
