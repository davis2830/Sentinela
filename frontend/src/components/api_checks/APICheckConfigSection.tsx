import { Check, CheckCircle2, Code2, Copy, Terminal, XCircle } from "lucide-react";
import type {
  APICheckSchemaFailure,
  APICheckTarget,
} from "../../types/api_checks";
import { formatContractTypeSpec } from "./contractSchema";

export interface APICheckConfigSectionProps {
  target: APICheckTarget;
  schemaEntries: [string, unknown][];
  latestFailureMap: Map<string, APICheckSchemaFailure>;
  alertAfter: number;
  curlCommand: string;
  copiedCurl: boolean;
  onCopyCurl: () => void;
}

export default function APICheckConfigSection({
  target,
  schemaEntries,
  latestFailureMap,
  alertAfter,
  curlCommand,
  copiedCurl,
  onCopyCurl,
}: APICheckConfigSectionProps) {
  return (
    <div className="space-y-4 font-sans">
      {/* Per-field Schema Contract with live status */}
      <div className="bg-bg/80 border border-border rounded-xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-fg flex items-center gap-1.5">
            <Code2 size={14} className="text-accent" />
            <span>Contrato JSON</span>
          </h4>
          {schemaEntries.length > 0 && (
            <span className="text-[11px] font-mono text-muted">
              {schemaEntries.length}{" "}
              {schemaEntries.length === 1 ? "campo" : "campos"}
            </span>
          )}
        </div>

        {target.method === "HEAD" ? (
          <p className="text-xs text-muted">
            No aplica para solicitudes{" "}
            <code className="font-mono text-muted">HEAD</code> (no devuelven
            cuerpo).
          </p>
        ) : schemaEntries.length > 0 ? (
          <div className="divide-y divide-border/50 rounded-lg border border-border/70 bg-surface/60">
            {schemaEntries.map(([field, expectedType]) => {
              const failure = latestFailureMap.get(field);
              const checked =
                target.last_schema_valid !== null &&
                target.last_schema_valid !== undefined;
              const parsedType = formatContractTypeSpec(expectedType);
              return (
                <div
                  key={field}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-mono"
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="text-fg font-semibold truncate">
                      {field}
                    </span>
                    <span className="text-muted">·</span>
                    <span className="text-muted">{parsedType.typeLabel}</span>
                    {parsedType.optional && (
                      <span className="px-1.5 py-0.5 rounded bg-surface-2 text-[10px] text-muted font-sans">
                        opcional
                      </span>
                    )}
                    {parsedType.nullable && (
                      <span className="px-1.5 py-0.5 rounded bg-surface-2 text-[10px] text-muted font-sans">
                        puede ser null
                      </span>
                    )}
                  </div>
                  <div className="shrink-0">
                    {failure ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-down">
                        <XCircle size={12} />
                        <span>
                          {failure.received === "missing"
                            ? "falta"
                            : `recibido ${failure.received}`}
                        </span>
                      </span>
                    ) : checked ? (
                      <CheckCircle2
                        size={13}
                        className="text-ok"
                        aria-label="Campo válido"
                      />
                    ) : (
                      <span className="text-[11px] text-muted">pendiente</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted">
            Sin contrato de campos configurado. Puedes agregarlo en{" "}
            <strong className="text-fg font-medium">Editar</strong>.
          </p>
        )}
      </div>

      {/* Static evaluation thresholds */}
      <div className="bg-bg/80 border border-border rounded-xl p-3.5 space-y-2 text-xs">
        <div className="flex justify-between border-b border-border/40 pb-1.5">
          <span className="text-muted">Éxito si responde</span>
          <span className="font-mono font-semibold text-fg">
            HTTP {target.expected_status}
          </span>
        </div>
        <div className="flex justify-between border-b border-border/40 pb-1.5">
          <span className="text-muted">Lento si supera</span>
          <span className="font-mono font-semibold text-fg">
            {target.expected_response_time_ms} ms
          </span>
        </div>
        <div className="flex justify-between border-b border-border/40 pb-1.5">
          <span className="text-muted">Regla anti-ruido</span>
          <span className="font-mono font-semibold text-fg">
            Alertar tras {alertAfter}{" "}
            {alertAfter === 1 ? "fallo seguido" : "fallos seguidos"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted">Estado del monitor</span>
          <span
            className={`font-semibold ${
              target.enabled ? "text-ok" : "text-muted"
            }`}
          >
            {target.enabled ? "Activo" : "Pausado"}
          </span>
        </div>
      </div>

      {/* Reproducible cURL */}
      <div className="bg-bg/80 border border-border rounded-xl p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted flex items-center gap-1.5">
            <Terminal size={14} className="text-accent" />
            <span>Solicitud y cURL</span>
          </span>
          <button
            type="button"
            onClick={onCopyCurl}
            className="flex items-center gap-1 text-xs text-accent hover:underline font-semibold cursor-pointer !min-h-0"
          >
            {copiedCurl ? (
              <>
                <Check size={13} />
                <span>Copiado</span>
              </>
            ) : (
              <>
                <Copy size={13} />
                <span>Copiar cURL</span>
              </>
            )}
          </button>
        </div>
        <pre className="p-3 bg-surface border border-border/60 rounded-lg text-[11px] font-mono text-muted overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">
          {curlCommand}
        </pre>
      </div>
    </div>
  );
}
