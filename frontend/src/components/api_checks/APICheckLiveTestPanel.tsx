import { AlertTriangle, CheckCircle2, Sparkles, XCircle } from "lucide-react";
import type { APITestRequestResult } from "../../types/api_checks";
import { humanizeHttpFailure } from "./APICheckFormHelpers";

export interface APICheckLiveTestPanelProps {
  testResult: APITestRequestResult;
  expectedStatus: number;
  testStatusMatches: boolean;
  inferredFieldCount: number;
  contractApplied: boolean;
  showTestBody: boolean;
  onToggleTestBody: () => void;
  onUseRedirectUrl: (destination: string) => void;
  onGenerateContract: () => void;
  onUseExpectedStatus: (statusCode: number) => void;
}

export default function APICheckLiveTestPanel({
  testResult,
  expectedStatus,
  testStatusMatches,
  inferredFieldCount,
  contractApplied,
  showTestBody,
  onToggleTestBody,
  onUseRedirectUrl,
  onGenerateContract,
  onUseExpectedStatus,
}: APICheckLiveTestPanelProps) {
  return (
    <div
      className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${
        testResult.success && testStatusMatches
          ? "border-ok/35 bg-ok/10"
          : testResult.success
            ? "border-warn/35 bg-warn/10"
            : "border-down/35 bg-down/10"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono">
          {testResult.success && testStatusMatches ? (
            <CheckCircle2 size={15} className="text-ok shrink-0" />
          ) : testResult.success ? (
            <AlertTriangle size={15} className="text-warn shrink-0" />
          ) : (
            <XCircle size={15} className="text-down shrink-0" />
          )}
          {testResult.success ? (
            <span className="text-fg font-semibold">
              {testResult.status_code}
              {humanizeHttpFailure(testResult.status_code)
                ? ` · ${humanizeHttpFailure(testResult.status_code)}`
                : testResult.status_code &&
                    testResult.status_code >= 200 &&
                    testResult.status_code < 300
                  ? " OK"
                  : ""}
              {" · "}
              {Math.round(testResult.response_time_ms || 0)} ms
              {" · "}
              {testResult.is_json
                ? `JSON${inferredFieldCount > 0 ? `, ${inferredFieldCount} ${inferredFieldCount === 1 ? "campo" : "campos"}` : ""}`
                : "Texto"}
            </span>
          ) : (
            <span className="text-down font-semibold">
              Error · {testResult.error || "Sin respuesta"}
            </span>
          )}
        </div>

        {testResult.success && (
          <button
            type="button"
            onClick={onToggleTestBody}
            className="text-[11px] text-muted hover:text-fg underline cursor-pointer !min-h-0"
          >
            {showTestBody ? "Ocultar respuesta" : "Ver respuesta"}
          </button>
        )}
      </div>

      {testResult.success && testResult.redirect_location && (
        <div className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-warn">
          <span className="min-w-0 break-all">
            Redirige a{" "}
            <strong className="font-mono">{testResult.redirect_location}</strong>{" "}
            · Sentinel no sigue redirecciones automáticamente.
          </span>
          {/^https?:\/\//i.test(testResult.redirect_location) && (
            <button
              type="button"
              onClick={() => onUseRedirectUrl(testResult.redirect_location as string)}
              className="px-2.5 py-1 rounded-lg border border-warn/40 bg-bg text-fg hover:border-accent hover:text-accent text-xs font-semibold shrink-0 cursor-pointer !min-h-0"
            >
              Usar URL destino
            </button>
          )}
        </div>
      )}

      {testResult.success && (
        <div className="flex flex-wrap items-center gap-2">
          {inferredFieldCount > 0 && (
            <button
              type="button"
              onClick={onGenerateContract}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/15 border border-accent/45 text-accent hover:bg-accent hover:text-accent-fg font-semibold text-xs transition-colors cursor-pointer !min-h-0"
            >
              <Sparkles size={12} />
              <span>
                {contractApplied
                  ? "Contrato generado"
                  : "Generar contrato desde esta respuesta"}
              </span>
            </button>
          )}

          {testResult.status_code !== null &&
            testResult.status_code !== Number(expectedStatus) && (
              <button
                type="button"
                onClick={() => {
                  if (testResult.status_code !== null) {
                    onUseExpectedStatus(testResult.status_code);
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-bg text-fg hover:border-accent/50 hover:text-accent text-xs font-medium transition-colors cursor-pointer !min-h-0"
              >
                <span>Usar {testResult.status_code} como esperado</span>
              </button>
            )}
        </div>
      )}

      {showTestBody && testResult.success && (
        <pre className="p-2.5 bg-bg rounded-lg border border-border/70 font-mono text-[11px] text-muted max-h-36 overflow-y-auto whitespace-pre-wrap break-all">
          {typeof testResult.body === "object"
            ? JSON.stringify(testResult.body, null, 2)
            : String(testResult.body || "Sin contenido en la respuesta.")}
        </pre>
      )}
    </div>
  );
}
