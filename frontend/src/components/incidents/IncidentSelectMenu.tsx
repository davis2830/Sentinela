import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface IncidentSelectOption {
  value: string;
  label: string;
}

export interface IncidentSelectMenuProps {
  value: string;
  options: IncidentSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  size?: "sm" | "xs";
  align?: "left" | "right";
  className?: string;
}

export default function IncidentSelectMenu({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = "Seleccionar...",
  disabled = false,
  size = "sm",
  align = "left",
  className = "",
}: IncidentSelectMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const current = options.find((opt) => opt.value === value);
  const triggerSizeCls =
    size === "xs"
      ? "px-2 py-1 rounded-lg text-[11px] bg-surface-2 border-border"
      : "min-h-9 px-3 py-1.5 rounded-xl text-xs bg-surface border-border-input";

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          setOpen((v) => !v);
        }}
        className={`w-full border text-fg flex items-center justify-between gap-2 hover:border-accent/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${triggerSizeCls}`}
      >
        <span className="truncate">{current ? current.label : placeholder}</span>
        <ChevronDown
          size={size === "xs" ? 12 : 13}
          className={`text-muted shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute ${align === "right" ? "right-0" : "left-0"} mt-1.5 min-w-full w-max max-w-[240px] max-h-56 overflow-y-auto bg-surface border border-border rounded-xl shadow-xl p-1 z-50`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (opt.value !== value) {
                      onChange(opt.value);
                    }
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-accent/15 text-accent font-semibold"
                      : "text-fg hover:bg-surface-2"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check size={12} className="shrink-0" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
