const COMMON_HTTP_STATUSES = [
  {
    group: "2xx · Éxito (Recomendado)",
    codes: [
      { code: 200, label: "200 — OK (Estándar para webs y APIs)" },
      { code: 201, label: "201 — Created (Recurso creado exitosamente)" },
      { code: 202, label: "202 — Accepted (Petición aceptada / En proceso)" },
      { code: 204, label: "204 — No Content (Éxito sin cuerpo de respuesta)" },
    ],
  },
  {
    group: "3xx · Redirecciones",
    codes: [
      { code: 301, label: "301 — Moved Permanently (Redirección fija)" },
      { code: 302, label: "302 — Found (Redirección temporal)" },
      { code: 304, label: "304 — Not Modified (Caché válida)" },
      { code: 307, label: "307 — Temporary Redirect (Redirección estricta)" },
      { code: 308, label: "308 — Permanent Redirect (Redirección estricta)" },
    ],
  },
  {
    group: "4xx · Respuestas de cliente (Casos especiales)",
    codes: [
      { code: 400, label: "400 — Bad Request" },
      { code: 401, label: "401 — Unauthorized (Requiere autenticación)" },
      { code: 403, label: "403 — Forbidden (Acceso denegado)" },
      { code: 404, label: "404 — Not Found (Validar recurso inexistente)" },
      { code: 405, label: "405 — Method Not Allowed" },
      { code: 422, label: "422 — Unprocessable Entity" },
      { code: 429, label: "429 — Too Many Requests (Rate limit)" },
    ],
  },
  {
    group: "5xx · Respuestas de servidor",
    codes: [
      { code: 500, label: "500 — Internal Server Error" },
      { code: 502, label: "502 — Bad Gateway" },
      { code: 503, label: "503 — Service Unavailable" },
    ],
  },
];

export const HTTP_METHODS = ["GET", "POST", "HEAD", "PUT", "PATCH", "DELETE"];

const latencyThresholds = [250, 500, 1000, 2000, 3000, 5000, 10000];
const failureCounts = [1, 2, 3, 5];

export function MonitorSettingOptions({ field, saved }: {
  field: "status" | "latency" | "failures";
  saved?: number | null;
}) {
  if (field === "status") {
    return (
      <>
        {saved != null && !COMMON_HTTP_STATUSES.some(group => group.codes.some(item => item.code === saved)) && (
          <option value={saved}>{saved} (configurado)</option>
        )}
        {COMMON_HTTP_STATUSES.map(({ group, codes }) => (
          <optgroup key={group} label={group}>
            {codes.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
          </optgroup>
        ))}
      </>
    );
  }

  const presets = field === "latency" ? latencyThresholds : failureCounts;
  const values = saved != null && !presets.includes(saved)
    ? [...presets, saved].sort((a, b) => a - b)
    : presets;
  return values.map(value => (
    <option key={value} value={value}>
      {value} {field === "latency" ? "ms" : value === 1 ? "fallo" : "fallos"}
    </option>
  ));
}
