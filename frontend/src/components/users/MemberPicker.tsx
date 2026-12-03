import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Search, User, X } from "lucide-react";
import { useMemberDirectory } from "../../hooks/useMemberDirectory";
import type { TeamMember } from "../../types/users";

function getInitials(member?: TeamMember): string {
  if (!member) return "?";
  const first = (member.first_name || "").trim();
  const last = (member.last_name || "").trim();
  if (first || last) {
    return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase() || first.charAt(0).toUpperCase();
  }
  return (member.email || "?").charAt(0).toUpperCase();
}

function getDisplayName(member: TeamMember): string {
  const full = `${member.first_name || ""} ${member.last_name || ""}`.trim();
  return full || member.email;
}

export default function MemberPicker({
  value,
  onChange,
  label,
  placeholder = "Seleccionar integrante...",
  excludeIds = [],
  allowClear = true,
}: {
  value: string;
  onChange: (id: string) => void;
  label?: string;
  placeholder?: string;
  excludeIds?: string[];
  allowClear?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedCache, setSelectedCache] = useState<TeamMember | undefined>();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const directory = useMemberDirectory({
    page: 1,
    search: search.trim(),
    status: "active",
  });

  const options = useMemo(() => {
    const excluded = new Set(excludeIds);
    return (directory.data?.data || []).filter(
      (u) => !u.is_invitation && (!excluded.has(u.id) || u.id === value)
    );
  }, [directory.data, excludeIds, value]);

  const currentMember = useMemo(() => {
    if (!value) return undefined;
    return options.find((u) => u.id === value) || (selectedCache?.id === value ? selectedCache : undefined);
  }, [options, selectedCache, value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    if (open) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleKey);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const handleSelect = (member: TeamMember | null) => {
    if (!member) {
      setSelectedCache(undefined);
      onChange("");
    } else {
      setSelectedCache(member);
      onChange(member.id);
    }
    setOpen(false);
    setSearch("");
  };

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <span className="block text-xs font-medium text-muted mb-1">{label}</span>
      )}
      <div className="relative flex items-center">
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={label || "Integrante asignado"}
          onClick={() => setOpen((prev) => !prev)}
          className="w-full min-h-9 px-3 py-1.5 rounded-xl bg-surface-2 border border-border-input text-left text-xs text-fg flex items-center justify-between gap-2 hover:border-accent/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            {currentMember ? (
              <>
                <span className="w-5 h-5 rounded-full bg-accent/15 text-accent border border-accent/30 text-[10px] font-bold flex items-center justify-center shrink-0">
                  {getInitials(currentMember)}
                </span>
                <span className="truncate font-medium text-fg">
                  {getDisplayName(currentMember)}
                </span>
              </>
            ) : value ? (
              <>
                <User size={13} className="text-accent shrink-0" />
                <span className="truncate text-fg">Integrante asignado</span>
              </>
            ) : (
              <>
                <User size={13} className="text-muted shrink-0" />
                <span className="truncate text-muted">{placeholder}</span>
              </>
            )}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            {allowClear && value && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Quitar selección"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelect(null);
                }}
                className="p-0.5 rounded hover:bg-surface text-muted hover:text-fg"
              >
                <X size={12} />
              </span>
            )}
            <ChevronDown
              size={14}
              className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}
            />
          </span>
        </button>
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute z-50 mt-1.5 w-full min-w-[240px] bg-surface border border-border rounded-2xl shadow-xl overflow-hidden"
        >
          <div className="p-2 border-b border-border flex items-center gap-2 bg-surface-2/60">
            <Search size={13} className="text-muted shrink-0" />
            <input
              ref={inputRef}
              type="search"
              placeholder="Buscar por nombre o correo..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-transparent text-xs text-fg placeholder:text-muted focus:outline-none"
            />
          </div>

          <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
            {allowClear && (
              <button
                type="button"
                onClick={() => handleSelect(null)}
                className={`w-full px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                  !value
                    ? "bg-accent/10 text-accent font-semibold"
                    : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <span>Sin asignar</span>
                {!value && <Check size={13} />}
              </button>
            )}

            {directory.isLoading ? (
              <div className="py-4 flex items-center justify-center gap-2 text-xs text-muted">
                <Loader2 size={14} className="animate-spin text-accent" />
                <span>Buscando integrantes...</span>
              </div>
            ) : directory.isError ? (
              <button
                type="button"
                onClick={() => void directory.refetch()}
                className="w-full py-3 text-center text-xs text-down hover:underline cursor-pointer"
              >
                Error al cargar. Reintentar
              </button>
            ) : options.length === 0 ? (
              <div className="py-4 text-center text-xs text-muted">
                No se encontraron integrantes.
              </div>
            ) : (
              options.map((u) => {
                const isSelected = u.id === value;
                return (
                  <button
                    key={u.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(u)}
                    className={`w-full px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-accent/15 text-fg font-semibold"
                        : "text-fg hover:bg-surface-2"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-accent/15 text-accent border border-accent/30 text-[10px] font-bold flex items-center justify-center shrink-0">
                        {getInitials(u)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate">{getDisplayName(u)}</span>
                        <span className="block text-[10px] text-muted truncate">
                          {u.email}
                        </span>
                      </span>
                    </span>
                    {isSelected && <Check size={13} className="text-accent shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
