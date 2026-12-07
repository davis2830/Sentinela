import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  Code2,
  Eye,
  EyeOff,
  FileCode2,
  Loader2,
  Lock,
  Play,
  Plus,
  ShieldAlert,
  Terminal,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { api } from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import type { SubscriptionSummary } from "../../types/organization";
import type {
  APICheckTarget,
  APITestRequestResult,
  CreateAPICheckTargetData,
  HTTPMethod,
} from "../../types/api_checks";
import CheckIntervalSelector, {
  formatCheckInterval,
  getDefaultCheckInterval,
} from "../common/connectivity/CheckIntervalSelector";
import ModalSurface from "../common/ModalSurface";
import APIContractBuilder from "./APIContractBuilder";
import {
  ALERT_FAILURE_OPTIONS,
  parseInitialHeaders,
  RAW_BODY_PLACEHOLDER,
  REDACTED_MARKER,
  type AuthType,
  type FormTab,
  type KeyValuePair,
} from "./APICheckFormHelpers";
import APICheckLiveTestPanel from "./APICheckLiveTestPanel";
import APICheckMethodDropdown from "./APICheckMethodDropdown";
import {
  contractRowsToObject,
  objectToContractRows,
  type ContractFieldRow,
} from "./contractSchema";
import {
  defaultExpectedStatusForMethod,
  isPrivateOrLocalUrl,
  looksLikeCurl,
  parseCurlCommand,
  suggestEndpointNameFromUrl,
} from "./curlParser";

interface APICheckFormProps {
  target: APICheckTarget | null;
  onSubmit: (data: CreateAPICheckTargetData) => Promise<void>;
  onClose: () => void;
}

export default function APICheckForm({
  target,
  onSubmit,
  onClose,
}: APICheckFormProps) {
  const organization = useAuthStore((state) => state.user?.organization);
  const { data: subscription } = useQuery<SubscriptionSummary>({
    queryKey: ["org-subscription", organization?.id],
    queryFn: async () =>
      (await api.get("organizations/current/subscription/")).data?.data,
    enabled: Boolean(organization?.id),
    staleTime: 60_000,
  });
  const minInterval = subscription?.limits?.min_check_interval_seconds || 300;
  const defaultInterval = getDefaultCheckInterval(minInterval);

  const initialParsed = useMemo(
    () => parseInitialHeaders(target?.request_headers),
    [target],
  );

  // Core identity
  const [method, setMethod] = useState<HTTPMethod>(target?.method || "GET");
  const [url, setUrl] = useState(target?.url || "");
  const [name, setName] = useState(target?.name || "");
  const [nameTouched, setNameTouched] = useState(Boolean(target?.name));

  // Thresholds & cadence
  const [expectedStatus, setExpectedStatus] = useState(
    target?.expected_status ?? 200,
  );
  const [statusTouched, setStatusTouched] = useState(Boolean(target));
  const [expectedTimeMs, setExpectedTimeMs] = useState(
    target?.expected_response_time_ms ?? 2000,
  );
  const [checkInterval, setCheckInterval] = useState(
    target?.check_interval || defaultInterval,
  );
  const [alertAfterFailures, setAlertAfterFailures] = useState(
    target?.alert_after_failures ?? 2,
  );
  const [enabled, setEnabled] = useState(target?.enabled ?? true);

  // Import cURL popover
  const [showCurlImport, setShowCurlImport] = useState(false);
  const [curlInput, setCurlInput] = useState("");
  const [curlFeedback, setCurlFeedback] = useState<string | null>(null);

  // Advanced tabs (collapsed by default on create unless populated)
  const hasInitialAdvanced = Boolean(
    target &&
      (initialParsed.authType !== "none" ||
        initialParsed.customHeaders.length > 0 ||
        (target.request_body && Object.keys(target.request_body).length > 0) ||
        (target.expected_schema &&
          Object.keys(target.expected_schema).length > 0)),
  );
  const [advancedOpen, setAdvancedOpen] = useState(hasInitialAdvanced);
  const [activeTab, setActiveTab] = useState<FormTab>("auth");

  // Auth state
  const [authType, setAuthType] = useState<AuthType>(initialParsed.authType);
  const [authUser, setAuthUser] = useState(initialParsed.authUser);
  const [authPass, setAuthPass] = useState(initialParsed.authPass);
  const [authToken, setAuthToken] = useState(initialParsed.authToken);
  const [apiKeyHeader, setApiKeyHeader] = useState(initialParsed.apiKeyHeader);
  const [apiKeyValue, setApiKeyValue] = useState(initialParsed.apiKeyValue);
  const [hasStoredBearer, setHasStoredBearer] = useState(
    initialParsed.hasStoredBearer,
  );
  const [hasStoredBasic, setHasStoredBasic] = useState(
    initialParsed.hasStoredBasic,
  );
  const [hasStoredApiKey, setHasStoredApiKey] = useState(
    initialParsed.hasStoredApiKey,
  );
  const [showBearerSecret, setShowBearerSecret] = useState(false);
  const [showApiKeySecret, setShowApiKeySecret] = useState(false);
  const [showBasicPass, setShowBasicPass] = useState(false);

  // Custom request headers state
  const [customHeaders, setCustomHeaders] = useState<KeyValuePair[]>(
    initialParsed.customHeaders.length > 0
      ? initialParsed.customHeaders
      : [{ key: "", value: "" }],
  );

  // Request body state
  const [bodyMode, setBodyMode] = useState<"kv" | "raw">(() => {
    if (target?.request_body && Object.keys(target.request_body).length > 0) {
      const hasComplex = Object.values(target.request_body).some(
        (v) => typeof v === "object" && v !== null,
      );
      return hasComplex ? "raw" : "kv";
    }
    return "kv";
  });
  const [bodyPairs, setBodyPairs] = useState<KeyValuePair[]>(() => {
    if (target?.request_body && Object.keys(target.request_body).length > 0) {
      return Object.entries(target.request_body).map(([k, v]) => ({
        key: k,
        value: typeof v === "object" ? JSON.stringify(v) : String(v),
      }));
    }
    return [{ key: "", value: "" }];
  });
  const [requestBodyJson, setRequestBodyJson] = useState(() =>
    target?.request_body && Object.keys(target.request_body).length > 0
      ? JSON.stringify(target.request_body, null, 2)
      : "",
  );
  const [bodyJsonError, setBodyJsonError] = useState<string | null>(null);

  // Contract state
  const [contractRows, setContractRows] = useState<ContractFieldRow[]>(() =>
    objectToContractRows(target?.expected_schema),
  );
  const [contractError, setContractError] = useState<string | null>(null);

  // Live Test state
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<APITestRequestResult | null>(
    null,
  );
  const [showTestBody, setShowTestBody] = useState(false);
  const [contractApplied, setContractApplied] = useState(false);

  // Form submission state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch real notification channels to show honest "Nadie será notificado" banner
  const { data: notificationChannels } = useQuery<
    { id: string; name: string; enabled: boolean }[]
  >({
    queryKey: ["notification-channels-summary", organization?.id],
    queryFn: async () => {
      try {
        const res = await api.get("notifications/channels/");
        const raw = res.data?.data ?? res.data ?? [];
        return Array.isArray(raw) ? raw : [];
      } catch {
        return [];
      }
    },
    staleTime: 60_000,
  });

  const activeChannels = useMemo(
    () => (notificationChannels || []).filter((c) => c.enabled),
    [notificationChannels],
  );

  const isPrivateHost = useMemo(() => isPrivateOrLocalUrl(url), [url]);
  const isMutatingMethod = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
  const supportsBody = method !== "GET" && method !== "HEAD";
  const supportsContract = method !== "HEAD";

  // Auto-suggest name when creating and user hasn't typed a custom name
  useEffect(() => {
    if (nameTouched) return;
    const suggested = suggestEndpointNameFromUrl(url);
    setName(suggested);
  }, [url, nameTouched]);

  const handleMethodChange = (nextMethod: HTTPMethod) => {
    setMethod(nextMethod);
    if (!statusTouched) {
      setExpectedStatus(defaultExpectedStatusForMethod(nextMethod));
    }
    if ((nextMethod === "GET" || nextMethod === "HEAD") && activeTab === "body") {
      setActiveTab("auth");
    }
  };

  const applyParsedCurl = (rawCurl: string): boolean => {
    const parsed = parseCurlCommand(rawCurl);
    if (!parsed) {
      setCurlFeedback(
        "No se pudo interpretar el comando cURL. Asegúrate de incluir una URL http:// o https://.",
      );
      return false;
    }

    setMethod(parsed.method);
    setUrl(parsed.url);
    if (!nameTouched) {
      setName(suggestEndpointNameFromUrl(parsed.url));
    }
    if (!statusTouched) {
      setExpectedStatus(defaultExpectedStatusForMethod(parsed.method));
    }

    // Parse headers & auth
    const parsedHeaders = parseInitialHeaders(parsed.headers);
    if (parsed.basicUser !== undefined) {
      setAuthType("basic");
      setAuthUser(parsed.basicUser);
      setAuthPass(parsed.basicPass || "");
      setHasStoredBasic(false);
    } else {
      setAuthType(parsedHeaders.authType);
      setAuthUser(parsedHeaders.authUser);
      setAuthPass(parsedHeaders.authPass);
      setAuthToken(parsedHeaders.authToken);
      setApiKeyHeader(parsedHeaders.apiKeyHeader);
      setApiKeyValue(parsedHeaders.apiKeyValue);
      setHasStoredBearer(false);
      setHasStoredBasic(false);
      setHasStoredApiKey(false);
    }

    if (parsedHeaders.customHeaders.length > 0) {
      setCustomHeaders(parsedHeaders.customHeaders);
      setAdvancedOpen(true);
    }
    if (
      parsedHeaders.authType !== "none" ||
      parsed.basicUser !== undefined
    ) {
      setAdvancedOpen(true);
    }

    if (parsed.body) {
      setAdvancedOpen(true);
      try {
        const jsonObj = JSON.parse(parsed.body);
        setRequestBodyJson(JSON.stringify(jsonObj, null, 2));
        setBodyMode("raw");
        setBodyJsonError(null);
      } catch {
        setRequestBodyJson(parsed.body);
        setBodyMode("raw");
      }
    }

    setCurlFeedback(null);
    setCurlInput("");
    setShowCurlImport(false);
    setError(null);
    return true;
  };

  const handleUrlChange = (val: string) => {
    if (looksLikeCurl(val)) {
      applyParsedCurl(val);
      return;
    }
    setUrl(val);
  };

  const buildRequestHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {};

    for (const pair of customHeaders) {
      const k = pair.key.trim();
      const v = pair.value.trim();
      if (k && v) {
        headers[k] = v;
      }
    }

    if (authType === "basic") {
      if (authUser.trim() || authPass) {
        headers["Authorization"] = `Basic ${btoa(`${authUser}:${authPass}`)}`;
      } else if (hasStoredBasic) {
        headers["Authorization"] = `Basic ${REDACTED_MARKER}`;
      }
    } else if (authType === "bearer") {
      if (authToken.trim()) {
        headers["Authorization"] = `Bearer ${authToken.trim()}`;
      } else if (hasStoredBearer) {
        headers["Authorization"] = `Bearer ${REDACTED_MARKER}`;
      }
    } else if (authType === "apikey") {
      const headerKey = apiKeyHeader.trim() || "X-API-Key";
      if (apiKeyValue.trim()) {
        headers[headerKey] = apiKeyValue.trim();
      } else if (hasStoredApiKey) {
        headers[headerKey] = REDACTED_MARKER;
      }
    }

    return headers;
  };

  const buildRequestBody = (): {
    body: Record<string, unknown>;
    error: string | null;
  } => {
    if (!supportsBody) return { body: {}, error: null };

    if (bodyMode === "kv") {
      const body: Record<string, unknown> = {};
      for (const pair of bodyPairs) {
        const k = pair.key.trim();
        if (!k) continue;
        const v = pair.value.trim();
        if (v === "true") body[k] = true;
        else if (v === "false") body[k] = false;
        else if (v !== "" && !Number.isNaN(Number(v))) body[k] = Number(v);
        else body[k] = v;
      }
      return { body, error: null };
    }

    const trimmed = requestBodyJson.trim();
    if (!trimmed) return { body: {}, error: null };
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return {
          body: {},
          error: "El cuerpo JSON debe ser un objeto válido ({ ... }).",
        };
      }
      return { body: parsed as Record<string, unknown>, error: null };
    } catch {
      return {
        body: {},
        error: "El cuerpo JSON tiene errores de sintaxis.",
      };
    }
  };

  const handleTestEndpoint = async () => {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      setError("Ingresa una URL válida antes de probar.");
      return;
    }
    const { body, error: bodyErr } = buildRequestBody();
    if (bodyErr) {
      setError(bodyErr);
      setAdvancedOpen(true);
      setActiveTab("body");
      return;
    }

    setError(null);
    setTesting(true);
    setTestResult(null);
    setContractApplied(false);

    const isMutating = ["POST", "PUT", "PATCH", "DELETE"].includes(
      method.toUpperCase(),
    );

    try {
      const response = await api.post("api-checks/test-request/", {
        url: cleanUrl,
        method,
        headers: buildRequestHeaders(),
        body: supportsBody ? body : undefined,
        target_id: target?.id,
        ...(isMutating ? { confirm_side_effects: true } : {}),
      });
      setTestResult(response.data?.data as APITestRequestResult);
    } catch (err: unknown) {
      const axiosErr = err as {
        response?: { data?: { message?: string; error?: string } };
      };
      setTestResult({
        success: false,
        status_code: null,
        response_time_ms: null,
        headers: {},
        body: null,
        is_json: false,
        size_bytes: 0,
        error:
          axiosErr?.response?.data?.message ||
          axiosErr?.response?.data?.error ||
          "Error de conexión al probar el endpoint.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleGenerateContractFromTest = () => {
    if (!testResult?.schema_inferred) return;
    const rows = objectToContractRows(testResult.schema_inferred);
    if (rows.length === 0) return;
    setContractRows(rows);
    setContractError(null);
    setContractApplied(true);
    setAdvancedOpen(true);
    setActiveTab("contract");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUrl = url.trim();
    if (!cleanUrl) {
      setError("La URL del endpoint es obligatoria.");
      return;
    }
    if (contractError) {
      setError(contractError);
      setAdvancedOpen(true);
      setActiveTab("contract");
      return;
    }

    const { body, error: bodyErr } = buildRequestBody();
    if (bodyErr) {
      setError(bodyErr);
      setAdvancedOpen(true);
      setActiveTab("body");
      return;
    }

    const parsedTimeMs = Number(expectedTimeMs) || 2000;
    if (parsedTimeMs < 10 || parsedTimeMs > 15000) {
      setError("El umbral de latencia debe estar entre 10 y 15 000 ms (tiempo límite del chequeo).");
      return;
    }

    const expectedSchema = supportsContract
      ? contractRowsToObject(contractRows)
      : {};
    const finalName =
      name.trim() || suggestEndpointNameFromUrl(cleanUrl) || cleanUrl;

    setSubmitting(true);
    try {
      await onSubmit({
        name: finalName,
        url: cleanUrl,
        method,
        expected_status: Number(expectedStatus) || 200,
        expected_response_time_ms: parsedTimeMs,
        check_interval: Number(checkInterval) || defaultInterval,
        alert_after_failures: Number(alertAfterFailures) || 2,
        enabled,
        request_headers: buildRequestHeaders(),
        request_body: body,
        expected_schema: expectedSchema,
      });
    } catch (err: unknown) {
      const axiosErr = err as {
        response?: { data?: { message?: string; error?: string } };
      };
      setError(
        axiosErr?.response?.data?.message ||
          axiosErr?.response?.data?.error ||
          "No se pudo guardar el endpoint. Verifica los campos.",
      );
      setSubmitting(false);
    }
  };

  const contractFieldCount = contractRows.filter((r) => r.field.trim()).length;
  const customHeaderCount = customHeaders.filter(
    (h) => h.key.trim() && h.value.trim(),
  ).length;
  const inferredFieldCount = testResult?.schema_inferred
    ? Object.keys(testResult.schema_inferred).length
    : 0;
  const testStatusMatches =
    testResult?.success &&
    testResult.status_code !== null &&
    testResult.status_code === Number(expectedStatus);

  const tabs: { id: FormTab; label: string; badge?: string | number }[] = [
    {
      id: "auth",
      label: "Autenticación",
      badge: authType !== "none" ? "•" : undefined,
    },
    {
      id: "headers",
      label: "Cabeceras",
      badge: customHeaderCount > 0 ? customHeaderCount : undefined,
    },
    {
      id: "body",
      label: "Cuerpo",
      badge:
        supportsBody &&
        (bodyMode === "raw"
          ? requestBodyJson.trim().length > 0
          : bodyPairs.some((p) => p.key.trim()))
          ? "•"
          : undefined,
    },
    {
      id: "contract",
      label: "Contrato",
      badge: contractFieldCount > 0 ? contractFieldCount : undefined,
    },
  ];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <ModalSurface
        onClose={onClose}
        label={target ? "Editar endpoint" : "Agregar endpoint"}
        className="w-full max-w-2xl bg-surface border border-border-accent/70 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-fg">
              {target ? "Editar endpoint" : "Agregar endpoint"}
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Valida código HTTP, latencia y contrato JSON desde la nube.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowCurlImport((p) => !p);
                setCurlFeedback(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer !min-h-0 ${
                showCurlImport
                  ? "bg-accent/15 border-accent/45 text-accent"
                  : "bg-bg border-border text-muted hover:text-fg"
              }`}
            >
              <Terminal size={13} />
              <span>Importar cURL</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar modal"
              className="h-8 w-8 grid place-items-center rounded-lg text-muted hover:text-fg hover:bg-fg/10 transition-colors cursor-pointer !min-h-0 !min-w-0"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 min-h-0"
        >
          {/* Scrollable Body */}
          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            {error && (
              <div className="rounded-xl border border-down/40 bg-down/10 px-3.5 py-2.5 text-xs text-down flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-down" />
                <span>{error}</span>
              </div>
            )}

            {/* Collapsible Import cURL box */}
            {showCurlImport && (
              <div className="rounded-xl border border-accent/35 bg-bg/90 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-fg">
                    Pega un comando cURL para rellenar el formulario
                  </span>
                  <span className="text-[11px] text-muted">
                    También puedes pegarlo directo en la URL
                  </span>
                </div>
                <textarea
                  rows={3}
                  placeholder='curl -X POST "https://api.empresa.com/v1/health" -H "Authorization: Bearer ..."'
                  value={curlInput}
                  onChange={(e) => {
                    setCurlInput(e.target.value);
                    setCurlFeedback(null);
                  }}
                  className="w-full bg-surface border border-border rounded-lg p-2.5 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                />
                {curlFeedback && (
                  <p className="text-[11px] text-down">{curlFeedback}</p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCurlImport(false)}
                    className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted hover:text-fg cursor-pointer !min-h-0"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => applyParsedCurl(curlInput)}
                    className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-semibold text-xs hover:bg-accent/90 cursor-pointer !min-h-0"
                  >
                    Aplicar cURL
                  </button>
                </div>
              </div>
            )}

            {/* Method + URL single row */}
            <div className="space-y-1.5">
              <label
                htmlFor="api-endpoint-url"
                className="block text-xs font-medium text-muted"
              >
                Endpoint
              </label>
              <div className="flex items-center gap-2">
                <APICheckMethodDropdown value={method} onChange={handleMethodChange} />
                <input
                  id="api-endpoint-url"
                  data-autofocus
                  type="text"
                  required
                  placeholder="https://api.empresa.com/v1/health (o pega un comando cURL)"
                  value={url}
                  onChange={(e) => handleUrlChange(e.target.value)}
                  className="flex-1 h-10 bg-bg border border-border rounded-xl px-3.5 text-sm font-mono text-fg focus:outline-none focus:border-accent"
                />
              </div>

              {/* SSRF / Private IP notice */}
              {isPrivateHost && (
                <div className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn flex items-start gap-2">
                  <ShieldAlert size={14} className="shrink-0 mt-0.5 text-warn" />
                  <span>
                    API Endpoints ejecuta verificaciones desde la nube y bloquea
                    direcciones privadas o locales por seguridad. Para hosts
                    internos, monitorea desde{" "}
                    <Link
                      to="/monitoring"
                      className="underline font-semibold text-warn hover:text-fg"
                    >
                      Uptime con un Guardián Senti9
                    </Link>
                    .
                  </span>
                </div>
              )}

              {/* Mutating method safety warning */}
              {isMutatingMethod && (
                <div className="rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 text-xs text-warn flex items-start gap-2">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5 text-warn" />
                  <span>
                    Este método (<strong className="font-mono">{method}</strong>)
                    puede modificar datos y se ejecutará en cada ciclo. Usa un
                    endpoint de prueba o credenciales con permisos mínimos.
                  </span>
                </div>
              )}
            </div>

            {/* Name (auto-filled from host + path, editable) */}
            <div className="space-y-1.5">
              <label
                htmlFor="api-endpoint-name"
                className="block text-xs font-medium text-muted"
              >
                Nombre
              </label>
              <input
                id="api-endpoint-name"
                type="text"
                required
                placeholder="api.empresa.com · /v1/health"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameTouched(e.target.value.trim().length > 0);
                }}
                className="w-full h-10 bg-bg border border-border rounded-xl px-3.5 text-sm text-fg focus:outline-none focus:border-accent"
              />
            </div>

            {/* Thresholds: Éxito si responde + Lento si supera */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="api-expected-status"
                  className="block text-xs font-medium text-muted"
                >
                  Éxito si responde
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-muted">
                    HTTP
                  </span>
                  <input
                    id="api-expected-status"
                    type="number"
                    required
                    min={100}
                    max={599}
                    value={expectedStatus}
                    onChange={(e) => {
                      setExpectedStatus(Number(e.target.value));
                      setStatusTouched(true);
                    }}
                    className="w-full h-10 bg-bg border border-border rounded-xl pl-12 pr-3 text-sm font-mono text-fg focus:outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="api-slow-threshold"
                  className="block text-xs font-medium text-muted"
                >
                  Lento si supera
                </label>
                <div className="relative">
                  <input
                    id="api-slow-threshold"
                    type="number"
                    required
                    min={10}
                    max={15000}
                    step={1}
                    value={expectedTimeMs}
                    onChange={(e) => setExpectedTimeMs(Number(e.target.value))}
                    className="w-full h-10 bg-bg border border-border rounded-xl pl-3.5 pr-11 text-sm font-mono text-fg focus:outline-none focus:border-accent"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-muted">
                    ms
                  </span>
                </div>
                <p className="text-[11px] text-muted">
                  Máximo 15 000 ms (tiempo límite del chequeo)
                </p>
              </div>
            </div>

            {/* Frequency chips (real commercial intervals: 30 s · 1 min · 5 min) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted">Frecuencia</span>
                <span className="text-[11px] text-muted">
                  Mínimo de tu plan: {formatCheckInterval(minInterval)}
                </span>
              </div>
              <CheckIntervalSelector
                value={checkInterval}
                minAllowedInterval={minInterval}
                onChange={setCheckInterval}
                variant="buttons"
              />
            </div>

            {/* Live Test Result Panel */}
            {testResult && (
              <APICheckLiveTestPanel
                testResult={testResult}
                expectedStatus={Number(expectedStatus)}
                testStatusMatches={Boolean(testStatusMatches)}
                inferredFieldCount={inferredFieldCount}
                contractApplied={contractApplied}
                showTestBody={showTestBody}
                onToggleTestBody={() => setShowTestBody((p) => !p)}
                onUseRedirectUrl={(dest) => {
                  setUrl(dest);
                  if (!nameTouched) {
                    setName(suggestEndpointNameFromUrl(dest));
                  }
                  setTestResult(null);
                }}
                onGenerateContract={handleGenerateContractFromTest}
                onUseExpectedStatus={(statusCode) => {
                  setExpectedStatus(statusCode);
                  setStatusTouched(true);
                }}
              />
            )}

            {/* Collapsible Advanced Configuration: Autenticación · Cabeceras · Cuerpo · Contrato */}
            <div className="rounded-xl border border-border/80 bg-bg/45 overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedOpen((p) => !p)}
                className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-fg hover:bg-surface-2/60 transition-colors cursor-pointer !min-h-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ChevronDown
                    size={14}
                    className={`text-muted transition-transform ${
                      advancedOpen ? "rotate-0" : "-rotate-90"
                    }`}
                  />
                  <span>Autenticación · Cabeceras · Cuerpo · Contrato</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted shrink-0">
                  {authType !== "none" && (
                    <span className="px-1.5 py-0.5 rounded bg-accent/10 text-accent">
                      auth
                    </span>
                  )}
                  {customHeaderCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-surface-2 text-muted">
                      {customHeaderCount} hdr
                    </span>
                  )}
                  {contractFieldCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-accent/10 text-accent">
                      {contractFieldCount}{" "}
                      {contractFieldCount === 1 ? "campo" : "campos"}
                    </span>
                  )}
                </div>
              </button>

              {advancedOpen && (
                <div className="border-t border-border/70 p-4 space-y-4">
                  {/* Tab bar */}
                  <div className="flex flex-wrap gap-1 border-b border-border/60 pb-2">
                    {tabs.map((tab) => {
                      const active = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer !min-h-0 ${
                            active
                              ? "bg-accent/15 text-accent font-semibold"
                              : "text-muted hover:text-fg hover:bg-surface-2/60"
                          }`}
                        >
                          {tab.id === "auth" && <Lock size={12} />}
                          {tab.id === "headers" && <FileCode2 size={12} />}
                          {tab.id === "body" && <Code2 size={12} />}
                          {tab.id === "contract" && <CheckCircle2 size={12} />}
                          <span>{tab.label}</span>
                          {tab.badge !== undefined && (
                            <span className="px-1.5 py-0.2 rounded-full bg-accent/20 text-accent text-[10px] font-mono">
                              {tab.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* TAB 1: AUTH */}
                  {activeTab === "auth" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: "none", label: "Sin autenticación" },
                            { id: "bearer", label: "Bearer token" },
                            { id: "apikey", label: "API key" },
                            { id: "basic", label: "Basic auth" },
                          ] as const
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setAuthType(item.id)}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer !min-h-0 ${
                              authType === item.id
                                ? "bg-accent/15 border-accent/45 text-accent font-semibold"
                                : "bg-bg border-border text-muted hover:text-fg"
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      {authType === "bearer" && (
                        <div className="space-y-1.5 pt-1">
                          <label className="block text-xs text-muted">
                            Token Bearer
                          </label>
                          <div className="relative">
                            <input
                              type={showBearerSecret ? "text" : "password"}
                              autoComplete="new-password"
                              placeholder={
                                hasStoredBearer
                                  ? "•••••••• (guardado — escribe para reemplazar)"
                                  : "Pega tu token de solo lectura"
                              }
                              value={authToken}
                              onChange={(e) => setAuthToken(e.target.value)}
                              className="w-full bg-surface border border-border rounded-lg pl-3 pr-9 py-2 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                            />
                            <button
                              type="button"
                              onClick={() => setShowBearerSecret((p) => !p)}
                              aria-label={
                                showBearerSecret
                                  ? "Ocultar token"
                                  : "Mostrar token"
                              }
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-fg cursor-pointer !min-h-0"
                            >
                              {showBearerSecret ? (
                                <EyeOff size={14} />
                              ) : (
                                <Eye size={14} />
                              )}
                            </button>
                          </div>
                          <p className="text-[11px] text-muted">
                            Recomendación: usa tokens de solo lectura. El valor
                            se almacena protegido y nunca se vuelve a mostrar al
                            editar.
                          </p>
                        </div>
                      )}

                      {authType === "apikey" && (
                        <div className="space-y-2 pt-1">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="block text-xs text-muted">
                                Nombre de la cabecera
                              </label>
                              <input
                                type="text"
                                placeholder="X-API-Key"
                                value={apiKeyHeader}
                                onChange={(e) =>
                                  setApiKeyHeader(e.target.value)
                                }
                                className="w-full bg-surface border border-border rounded-lg px-3 py-2 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-xs text-muted">
                                Valor de la llave
                              </label>
                              <div className="relative">
                                <input
                                  type={showApiKeySecret ? "text" : "password"}
                                  autoComplete="new-password"
                                  placeholder={
                                    hasStoredApiKey
                                      ? "•••••••• (guardada — escribe para reemplazar)"
                                      : "Pega tu llave de solo lectura"
                                  }
                                  value={apiKeyValue}
                                  onChange={(e) =>
                                    setApiKeyValue(e.target.value)
                                  }
                                  className="w-full bg-surface border border-border rounded-lg pl-3 pr-9 py-2 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowApiKeySecret((p) => !p)}
                                  aria-label={
                                    showApiKeySecret
                                      ? "Ocultar llave"
                                      : "Mostrar llave"
                                  }
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-fg cursor-pointer !min-h-0"
                                >
                                  {showApiKeySecret ? (
                                    <EyeOff size={14} />
                                  ) : (
                                    <Eye size={14} />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted">
                            Recomendación: usa llaves de solo lectura. Al editar
                            no devolvemos el secreto guardado.
                          </p>
                        </div>
                      )}

                      {authType === "basic" && (
                        <div className="space-y-2 pt-1">
                          {hasStoredBasic && !authUser && !authPass && (
                            <p className="text-[11px] text-accent">
                              Credenciales Basic guardadas. Déjalas vacías para
                              conservarlas o escribe unas nuevas para
                              reemplazarlas.
                            </p>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="block text-xs text-muted">
                                Usuario
                              </label>
                              <input
                                type="text"
                                autoComplete="off"
                                placeholder="usuario@empresa.com"
                                value={authUser}
                                onChange={(e) => setAuthUser(e.target.value)}
                                className="w-full bg-surface border border-border rounded-lg px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-xs text-muted">
                                Contraseña
                              </label>
                              <div className="relative">
                                <input
                                  type={showBasicPass ? "text" : "password"}
                                  autoComplete="new-password"
                                  placeholder="••••••••"
                                  value={authPass}
                                  onChange={(e) => setAuthPass(e.target.value)}
                                  className="w-full bg-surface border border-border rounded-lg pl-3 pr-9 py-2 text-xs text-fg focus:outline-none focus:border-accent"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowBasicPass((p) => !p)}
                                  aria-label={
                                    showBasicPass
                                      ? "Ocultar contraseña"
                                      : "Mostrar contraseña"
                                  }
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-fg cursor-pointer !min-h-0"
                                >
                                  {showBasicPass ? (
                                    <EyeOff size={14} />
                                  ) : (
                                    <Eye size={14} />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: CUSTOM HEADERS */}
                  {activeTab === "headers" && (
                    <div className="space-y-2">
                      {customHeaders.map((pair, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Cabecera (ej. Content-Type, Accept)"
                            value={pair.key}
                            onChange={(e) =>
                              setCustomHeaders((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, key: e.target.value } : row,
                                ),
                              )
                            }
                            className="flex-1 bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                          />
                          <input
                            type={pair.masked ? "password" : "text"}
                            placeholder={
                              pair.masked
                                ? "•••••••• (guardada)"
                                : "Valor (ej. application/json)"
                            }
                            value={pair.value}
                            onChange={(e) =>
                              setCustomHeaders((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        value: e.target.value,
                                        masked: false,
                                      }
                                    : row,
                                ),
                              )
                            }
                            className="flex-1 bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCustomHeaders((prev) => {
                                const next = prev.filter((_, i) => i !== idx);
                                return next.length > 0
                                  ? next
                                  : [{ key: "", value: "" }];
                              })
                            }
                            aria-label="Eliminar cabecera"
                            className="p-1.5 text-muted hover:text-down hover:bg-down/10 rounded-lg transition-colors cursor-pointer !min-h-0"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setCustomHeaders((prev) => [
                            ...prev,
                            { key: "", value: "" },
                          ])
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline pt-1 cursor-pointer !min-h-0"
                      >
                        <Plus size={14} />
                        <span>Agregar cabecera</span>
                      </button>
                    </div>
                  )}

                  {/* TAB 3: BODY */}
                  {activeTab === "body" && (
                    <div className="space-y-3">
                      {!supportsBody ? (
                        <p className="text-xs text-muted">
                          Las solicitudes{" "}
                          <code className="font-mono text-muted">
                            {method}
                          </code>{" "}
                          no envían cuerpo. Cambia el método a POST, PUT, PATCH
                          o DELETE si necesitas enviar payload.
                        </p>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setBodyMode("kv")}
                                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer !min-h-0 ${
                                  bodyMode === "kv"
                                    ? "bg-accent/15 border-accent/45 text-accent font-semibold"
                                    : "bg-bg border-border text-muted"
                                }`}
                              >
                                Clave - valor
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (bodyMode === "kv") {
                                    const { body } = buildRequestBody();
                                    if (Object.keys(body).length > 0) {
                                      setRequestBodyJson(
                                        JSON.stringify(body, null, 2),
                                      );
                                    }
                                  }
                                  setBodyMode("raw");
                                }}
                                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer !min-h-0 ${
                                  bodyMode === "raw"
                                    ? "bg-accent/15 border-accent/45 text-accent font-semibold"
                                    : "bg-bg border-border text-muted"
                                }`}
                              >
                                JSON raw
                              </button>
                            </div>
                            {bodyMode === "raw" && (
                              <button
                                type="button"
                                onClick={() => {
                                  try {
                                    const parsed = JSON.parse(requestBodyJson);
                                    setRequestBodyJson(
                                      JSON.stringify(parsed, null, 2),
                                    );
                                    setBodyJsonError(null);
                                  } catch {
                                    setBodyJsonError(
                                      "JSON inválido: no se pudo formatear.",
                                    );
                                  }
                                }}
                                className="inline-flex items-center gap-1 text-xs text-accent hover:underline font-medium cursor-pointer !min-h-0"
                              >
                                <Wand2 size={12} />
                                <span>Formatear</span>
                              </button>
                            )}
                          </div>

                          {bodyMode === "kv" ? (
                            <div className="space-y-2">
                              {bodyPairs.map((pair, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    placeholder="Clave (ej. event)"
                                    value={pair.key}
                                    onChange={(e) =>
                                      setBodyPairs((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? { ...row, key: e.target.value }
                                            : row,
                                        ),
                                      )
                                    }
                                    className="flex-1 bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Valor"
                                    value={pair.value}
                                    onChange={(e) =>
                                      setBodyPairs((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? { ...row, value: e.target.value }
                                            : row,
                                        ),
                                      )
                                    }
                                    className="flex-1 bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setBodyPairs((prev) => {
                                        const next = prev.filter(
                                          (_, i) => i !== idx,
                                        );
                                        return next.length > 0
                                          ? next
                                          : [{ key: "", value: "" }];
                                      })
                                    }
                                    aria-label="Eliminar par"
                                    className="p-1.5 text-muted hover:text-down hover:bg-down/10 rounded-lg transition-colors cursor-pointer !min-h-0"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  setBodyPairs((prev) => [
                                    ...prev,
                                    { key: "", value: "" },
                                  ])
                                }
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline pt-1 cursor-pointer !min-h-0"
                              >
                                <Plus size={14} />
                                <span>Agregar campo</span>
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <textarea
                                rows={4}
                                placeholder={RAW_BODY_PLACEHOLDER}
                                value={requestBodyJson}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setRequestBodyJson(val);
                                  if (!val.trim()) {
                                    setBodyJsonError(null);
                                    return;
                                  }
                                  try {
                                    const parsed = JSON.parse(val);
                                    if (
                                      typeof parsed !== "object" ||
                                      parsed === null ||
                                      Array.isArray(parsed)
                                    ) {
                                      setBodyJsonError(
                                        "El cuerpo debe ser un objeto JSON.",
                                      );
                                    } else {
                                      setBodyJsonError(null);
                                    }
                                  } catch {
                                    setBodyJsonError(
                                      "JSON inválido. Revisa la sintaxis.",
                                    );
                                  }
                                }}
                                className={`w-full bg-surface border rounded-xl p-3 text-xs font-mono text-fg focus:outline-none ${
                                  bodyJsonError
                                    ? "border-down/70 focus:border-down"
                                    : "border-border focus:border-accent"
                                }`}
                              />
                              {bodyJsonError && (
                                <p className="text-[11px] text-down">
                                  {bodyJsonError}
                                </p>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* TAB 4: CONTRACT */}
                  {activeTab === "contract" && (
                    supportsContract ? (
                      <APIContractBuilder
                        rows={contractRows}
                        onChangeRows={setContractRows}
                        onValidationErrorChange={setContractError}
                        testResult={testResult}
                        onGenerateFromTest={handleGenerateContractFromTest}
                      />
                    ) : (
                      <p className="text-xs text-muted">
                        Las solicitudes{" "}
                        <code className="font-mono text-muted">HEAD</code>{" "}
                        solo devuelven cabeceras HTTP y no incluyen cuerpo, por lo
                        que no se puede validar un contrato JSON.
                      </p>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Notification Channels Notice */}
            {notificationChannels !== undefined && activeChannels.length === 0 && (
              <div className="rounded-xl border border-warn/35 bg-warn/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-warn min-w-0">
                  <Bell size={14} className="shrink-0 text-warn" />
                  <span className="truncate">
                    Nadie será notificado si este endpoint falla
                  </span>
                </div>
                <Link
                  to="/notifications"
                  className="inline-flex items-center gap-1 text-warn hover:text-warn font-semibold whitespace-nowrap shrink-0"
                >
                  <span>Agregar destino</span>
                  <ArrowUpRight size={12} />
                </Link>
              </div>
            )}

            {/* Alert after consecutive failures + Monitoreo activo switch */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border/70 bg-bg/50 px-3.5 py-2.5 space-y-2">
                <span className="block text-xs font-medium text-fg">
                  Alertar tras fallos seguidos
                </span>
                <div className="flex items-center gap-1.5">
                  {ALERT_FAILURE_OPTIONS.map((count) => {
                    const active = alertAfterFailures === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        onClick={() => setAlertAfterFailures(count)}
                        className={`flex-1 py-1 rounded-lg border text-xs font-mono font-semibold transition-colors cursor-pointer !min-h-0 ${
                          active
                            ? "bg-accent/15 border-accent text-accent"
                            : "bg-bg border-border text-muted hover:text-fg"
                        }`}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-border/70 bg-bg/50 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-fg">
                    Monitoreo activo
                  </span>
                  <span className="block text-[11px] text-muted">
                    {enabled
                      ? "Se comprobará automáticamente al guardar"
                      : "Se guardará en pausa"}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label="Monitoreo activo"
                  onClick={() => setEnabled((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer !min-h-0 ${
                    enabled
                      ? "bg-accent border-accent"
                      : "bg-surface border-border"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full transition-transform ${
                      enabled
                        ? "translate-x-5 bg-accent-fg"
                        : "translate-x-1 bg-text-dim"
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Sticky Footer: [Probar] ... Cancelar [Agregar endpoint] */}
          <div className="px-5 py-3.5 border-t border-border bg-bg/70 flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={handleTestEndpoint}
              disabled={testing || !url.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-border bg-surface text-fg hover:border-accent/50 hover:text-accent text-xs font-semibold transition-colors disabled:opacity-45 cursor-pointer !min-h-0"
            >
              {testing ? (
                <Loader2 size={14} className="animate-spin text-accent" />
              ) : (
                <Play size={13} className="text-accent fill-accent-green" />
              )}
              <span>{testing ? "Probando..." : "Probar"}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full border border-border text-xs font-medium text-muted hover:text-fg hover:bg-surface transition-colors cursor-pointer !min-h-0"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || Boolean(contractError) || Boolean(bodyJsonError)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-full bg-accent text-accent-fg font-semibold text-xs hover:bg-accent/90 transition-opacity disabled:opacity-50 shadow-sm cursor-pointer !min-h-0"
              >
                {submitting ? (
                  <Loader2 className="animate-spin" size={15} />
                ) : target ? (
                  "Guardar cambios"
                ) : (
                  "Agregar endpoint"
                )}
              </button>
            </div>
          </div>
        </form>
      </ModalSurface>
    </div>,
    document.body,
  );
}
