import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ClipboardPaste,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import type { APITestRequestResult } from "../../types/api_checks";
import {
  CONTRACT_TYPE_OPTIONS,
  contractRowsToObject,
  inferContractFromExampleJson,
  objectToContractRows,
  validateContractObject,
  type CanonicalContractType,
  type ContractFieldRow,
} from "./contractSchema";

interface APIContractBuilderProps {
  rows: ContractFieldRow[];
  onChangeRows: (rows: ContractFieldRow[]) => void;
  onValidationErrorChange?: (error: string | null) => void;
  testResult?: APITestRequestResult | null;
  onGenerateFromTest?: () => void;
}

const RAW_CONTRACT_PLACEHOLDER = `{
  "status": "string",
  "data.user.id": "integer",
  "next_cursor": "string|null?"
}`;

const EXAMPLE_JSON_PLACEHOLDER = `{
  "status": "ok",
  "data": {
    "user": { "id": 42, "email": "ops@empresa.com" }
  }
}`;

function TypeDropdown({
  value,
  onChange,
}: {
  value: CanonicalContractType;
  onChange: (next: CanonicalContractType) => void;
}) {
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

  const current =
    CONTRACT_TYPE_OPTIONS.find((opt) => opt.value === value) ||
    CONTRACT_TYPE_OPTIONS[0];

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="w-[152px] flex items-center justify-between gap-1.5 bg-bg-card border border-border-base hover:border-border-accent rounded-lg px-2.5 py-1.5 text-xs text-text-main transition-colors cursor-pointer !min-h-0"
      >
        <span className="truncate">{current.label}</span>
        <ChevronDown size={13} className="text-text-dim shrink-0" />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute right-0 top-full mt-1 z-30 w-44 rounded-xl border border-border-accent/80 bg-bg-dark p-1 shadow-2xl"
        >
          {CONTRACT_TYPE_OPTIONS.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer !min-h-0 ${
                  active
                    ? "bg-accent-green/15 text-accent-green font-semibold"
                    : "text-text-main hover:bg-bg-card-hover"
                }`}
              >
                <span>{opt.label}</span>
                {active && <Check size={12} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function APIContractBuilder({
  rows,
  onChangeRows,
  onValidationErrorChange,
  testResult,
  onGenerateFromTest,
}: APIContractBuilderProps) {
  const [mode, setMode] = useState<"builder" | "raw">("builder");
  const [rawText, setRawText] = useState(() => {
    const obj = contractRowsToObject(rows);
    return Object.keys(obj).length > 0 ? JSON.stringify(obj, null, 2) : "";
  });
  const [rawError, setRawError] = useState<string | null>(null);
  const [showExamplePaste, setShowExamplePaste] = useState(false);
  const [exampleJsonText, setExampleJsonText] = useState("");
  const [exampleError, setExampleError] = useState<string | null>(null);

  const reportError = (err: string | null) => {
    setRawError(err);
    onValidationErrorChange?.(err);
  };

  const switchToRaw = () => {
    const obj = contractRowsToObject(rows);
    setRawText(
      Object.keys(obj).length > 0 ? JSON.stringify(obj, null, 2) : "{\n  \n}",
    );
    reportError(null);
    setMode("raw");
  };

  const switchToBuilder = () => {
    if (rawError) return;
    if (rows.length === 0) {
      onChangeRows([
        { field: "", type: "string", optional: false, nullable: false },
      ]);
    }
    setMode("builder");
  };

  const handleRawChange = (nextText: string) => {
    setRawText(nextText);
    const trimmed = nextText.trim();
    if (!trimmed) {
      onChangeRows([]);
      reportError(null);
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      const result = validateContractObject(parsed);
      if (!result.valid) {
        reportError(result.error);
        return;
      }
      reportError(null);
      onChangeRows(objectToContractRows(result.normalized));
    } catch {
      reportError("JSON inválido. Revisa comillas, comas y llaves.");
    }
  };

  const handleFormatRaw = () => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      const result = validateContractObject(parsed);
      if (!result.valid) {
        reportError(result.error);
        return;
      }
      const formatted = JSON.stringify(result.normalized, null, 2);
      setRawText(formatted);
      reportError(null);
      onChangeRows(objectToContractRows(result.normalized));
    } catch {
      reportError("No se puede formatear: el JSON tiene errores de sintaxis.");
    }
  };

  const handleGenerateFromExample = () => {
    setExampleError(null);
    const trimmed = exampleJsonText.trim();
    if (!trimmed) {
      setExampleError("Pega un objeto JSON de ejemplo primero.");
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      const inferred = inferContractFromExampleJson(parsed);
      if (Object.keys(inferred).length === 0) {
        setExampleError(
          "El ejemplo debe ser un objeto JSON (o un arreglo de objetos) con al menos un campo.",
        );
        return;
      }
      const nextRows = objectToContractRows(inferred);
      onChangeRows(nextRows);
      setRawText(JSON.stringify(inferred, null, 2));
      reportError(null);
      setExampleJsonText("");
      setShowExamplePaste(false);
    } catch {
      setExampleError("JSON de ejemplo inválido. Verifica la sintaxis.");
    }
  };

  const updateRow = (idx: number, patch: Partial<ContractFieldRow>) => {
    const next = rows.map((row, i) => (i === idx ? { ...row, ...patch } : row));
    onChangeRows(next);
  };

  const addRow = () => {
    onChangeRows([
      ...rows,
      { field: "", type: "string", optional: false, nullable: false },
    ]);
  };

  const removeRow = (idx: number) => {
    const next = rows.filter((_, i) => i !== idx);
    onChangeRows(
      next.length > 0
        ? next
        : [{ field: "", type: "string", optional: false, nullable: false }],
    );
  };

  const activeRows =
    rows.length > 0
      ? rows
      : [{ field: "", type: "string" as CanonicalContractType, optional: false, nullable: false }];

  return (
    <div className="space-y-3 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={switchToBuilder}
            disabled={mode === "raw" && Boolean(rawError)}
            title={
              mode === "raw" && rawError
                ? "Corrige el JSON antes de volver al constructor"
                : undefined
            }
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 !min-h-0 ${
              mode === "builder"
                ? "bg-accent-green/15 border-accent-green/45 text-accent-green font-semibold"
                : "bg-bg-dark border-border-base text-text-muted hover:text-text-main"
            }`}
          >
            Constructor visual
          </button>
          <button
            type="button"
            onClick={switchToRaw}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer !min-h-0 ${
              mode === "raw"
                ? "bg-accent-green/15 border-accent-green/45 text-accent-green font-semibold"
                : "bg-bg-dark border-border-base text-text-muted hover:text-text-main"
            }`}
          >
            JSON raw
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowExamplePaste((p) => !p);
              setExampleError(null);
            }}
            className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-accent-green transition-colors cursor-pointer !min-h-0"
          >
            <ClipboardPaste size={12} />
            <span>Pegar JSON de ejemplo</span>
          </button>

          {testResult?.success &&
            testResult.schema_inferred &&
            Object.keys(testResult.schema_inferred).length > 0 &&
            onGenerateFromTest && (
              <button
                type="button"
                onClick={() => {
                  onGenerateFromTest();
                  if (mode === "raw" && testResult.schema_inferred) {
                    setRawText(
                      JSON.stringify(testResult.schema_inferred, null, 2),
                    );
                    reportError(null);
                  }
                }}
                className="inline-flex items-center gap-1 text-xs text-accent-green hover:underline font-medium cursor-pointer !min-h-0"
              >
                <Sparkles size={12} />
                <span>Desde prueba</span>
              </button>
            )}
        </div>
      </div>

      {/* Paste example JSON inline helper */}
      {showExamplePaste && (
        <div className="rounded-xl border border-accent-green/35 bg-bg-dark/90 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-text-main">
              Generar contrato desde un JSON de ejemplo
            </span>
            <button
              type="button"
              onClick={() => setShowExamplePaste(false)}
              className="text-text-dim hover:text-text-main text-[11px] cursor-pointer !min-h-0"
            >
              Cerrar
            </button>
          </div>
          <textarea
            rows={4}
            placeholder={EXAMPLE_JSON_PLACEHOLDER}
            value={exampleJsonText}
            onChange={(e) => {
              setExampleJsonText(e.target.value);
              setExampleError(null);
            }}
            className="w-full bg-bg-card border border-border-base rounded-lg p-2.5 text-xs font-mono text-text-main focus:outline-none focus:border-accent-green"
          />
          {exampleError && (
            <p className="text-[11px] text-rose-400 flex items-center gap-1">
              <AlertCircle size={12} className="shrink-0" />
              <span>{exampleError}</span>
            </p>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleGenerateFromExample}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-green text-black font-semibold text-xs hover:bg-accent-green/90 cursor-pointer !min-h-0"
            >
              <Sparkles size={12} />
              <span>Generar contrato</span>
            </button>
          </div>
        </div>
      )}

      {mode === "builder" ? (
        <div className="space-y-2">
          {activeRows.map((item, idx) => (
            <div
              key={idx}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2"
            >
              <input
                type="text"
                placeholder="Campo o ruta (ej. status, data.user.id)"
                value={item.field}
                onChange={(e) => updateRow(idx, { field: e.target.value })}
                className="flex-1 min-w-[140px] bg-bg-card border border-border-base rounded-lg px-2.5 py-1.5 text-xs text-text-main font-mono focus:outline-none focus:border-accent-green"
              />
              <TypeDropdown
                value={item.type}
                onChange={(nextType) => updateRow(idx, { type: nextType })}
              />
              <button
                type="button"
                onClick={() => updateRow(idx, { optional: !item.optional })}
                title={
                  item.optional
                    ? "Campo opcional (no falla si falta)"
                    : "Campo obligatorio (falla si falta)"
                }
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer !min-h-0 ${
                  item.optional
                    ? "bg-bg-dark border-border-base text-text-dim"
                    : "bg-accent-green/10 border-accent-green/35 text-accent-green"
                }`}
              >
                {item.optional ? "Opcional" : "Obligatorio"}
              </button>
              <button
                type="button"
                onClick={() => updateRow(idx, { nullable: !item.nullable })}
                title="Permitir valor null en este campo"
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono whitespace-nowrap transition-colors cursor-pointer !min-h-0 ${
                  item.nullable
                    ? "bg-sky-500/15 border-sky-400/45 text-sky-300"
                    : "bg-bg-dark border-border-base text-text-dim hover:text-text-muted"
                }`}
              >
                null
              </button>
              <button
                type="button"
                onClick={() => removeRow(idx)}
                aria-label="Eliminar campo"
                className="p-1.5 text-text-dim hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer shrink-0 !min-h-0"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-green hover:underline cursor-pointer !min-h-0"
            >
              <Plus size={14} />
              <span>Agregar campo</span>
            </button>
            <span className="text-[11px] text-text-dim">
              Admite rutas anidadas con punto, p. ej.{" "}
              <code className="font-mono text-text-muted">data.user.id</code>
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-text-dim">
            <span>
              Contrato Sentinel (no JSON Schema estándar): usa{" "}
              <code className="font-mono text-text-muted">?</code> para opcional
              y <code className="font-mono text-text-muted">|null</code> si
              puede ser nulo.
            </span>
            <button
              type="button"
              onClick={handleFormatRaw}
              className="inline-flex items-center gap-1 text-xs text-accent-green hover:underline font-medium shrink-0 cursor-pointer !min-h-0"
            >
              <Wand2 size={12} />
              <span>Formatear</span>
            </button>
          </div>
          <textarea
            rows={5}
            placeholder={RAW_CONTRACT_PLACEHOLDER}
            value={rawText}
            onChange={(e) => handleRawChange(e.target.value)}
            className={`w-full bg-bg-card border rounded-xl p-3 text-xs font-mono text-text-main focus:outline-none ${
              rawError
                ? "border-rose-500/70 focus:border-rose-400"
                : "border-border-base focus:border-accent-green"
            }`}
          />
          {rawError && (
            <p className="text-[11px] text-rose-400 flex items-center gap-1.5">
              <AlertCircle size={12} className="shrink-0" />
              <span>{rawError}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
