import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { HTTPMethod } from "../../types/api_checks";
import { HTTP_METHODS } from "./APICheckFormHelpers";

export interface APICheckMethodDropdownProps {
  value: HTTPMethod;
  onChange: (next: HTTPMethod) => void;
}

export default function APICheckMethodDropdown({
  value,
  onChange,
}: APICheckMethodDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Método HTTP"
        className="h-10 min-w-[92px] flex items-center justify-between gap-2 bg-bg border border-border hover:border-border-input rounded-xl px-3 text-xs font-mono font-bold text-fg transition-colors cursor-pointer !min-h-0"
      >
        <span>{value}</span>
        <ChevronDown size={13} className="text-muted" />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute left-0 top-full mt-1 z-30 w-28 rounded-xl border border-border-input/80 bg-bg p-1 shadow-2xl"
        >
          {HTTP_METHODS.map((m) => {
            const active = m === value;
            return (
              <button
                key={m}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(m);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold cursor-pointer transition-colors !min-h-0 ${
                  active
                    ? "bg-accent/15 text-accent"
                    : "text-fg hover:bg-surface-2"
                }`}
              >
                <span>{m}</span>
                {active && <Check size={12} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
