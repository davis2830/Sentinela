export type CanonicalContractType =
  | "string"
  | "integer"
  | "number"
  | "boolean"
  | "array"
  | "object";

export interface ContractTypeOption {
  value: CanonicalContractType;
  label: string;
  shortLabel: string;
}

export const CONTRACT_TYPE_OPTIONS: readonly ContractTypeOption[] = [
  { value: "string", label: "Texto (string)", shortLabel: "string" },
  { value: "integer", label: "Entero (integer)", shortLabel: "integer" },
  { value: "number", label: "Número (number)", shortLabel: "number" },
  { value: "boolean", label: "Booleano (boolean)", shortLabel: "boolean" },
  { value: "array", label: "Lista (array)", shortLabel: "array" },
  { value: "object", label: "Objeto (object)", shortLabel: "object" },
] as const;

const LEGACY_TO_CANONICAL: Record<string, CanonicalContractType> = {
  string: "string",
  integer: "integer",
  number: "number",
  float: "number",
  boolean: "boolean",
  array: "array",
  list: "array",
  object: "object",
  dict: "object",
};

export interface ParsedContractTypeSpec {
  type: CanonicalContractType;
  optional: boolean;
  nullable: boolean;
}

export interface ContractFieldRow {
  field: string;
  type: CanonicalContractType;
  optional: boolean;
  nullable: boolean;
}

export function parseContractTypeSpec(
  raw: unknown,
): ParsedContractTypeSpec | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match =
    trimmed.match(/^([a-zA-Z]+)(\s*\|\s*null)?(\?)?$/) ||
    trimmed.match(/^([a-zA-Z]+)(\?)?(\s*\|\s*null)?$/);
  if (!match) return null;
  const canonical = LEGACY_TO_CANONICAL[match[1].toLowerCase()];
  if (!canonical) return null;
  const rest = trimmed.slice(match[1].length).replace(/\s+/g, "").toLowerCase();
  return {
    type: canonical,
    nullable: rest.includes("|null"),
    optional: rest.includes("?"),
  };
}

export function serializeContractTypeSpec(
  spec: ParsedContractTypeSpec,
): string {
  return `${spec.type}${spec.nullable ? "|null" : ""}${spec.optional ? "?" : ""}`;
}

export function formatContractTypeSpec(raw: unknown): {
  typeLabel: string;
  optional: boolean;
  nullable: boolean;
} {
  const parsed = parseContractTypeSpec(raw);
  if (!parsed) {
    return {
      typeLabel: String(raw || "string"),
      optional: false,
      nullable: false,
    };
  }
  return {
    typeLabel: parsed.type,
    optional: parsed.optional,
    nullable: parsed.nullable,
  };
}

export function isValidContractFieldPath(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed || trimmed !== path) return false;
  const segments = path.split(".");
  if (segments.length > 10) return false;
  return segments.every((s) => s.length > 0 && s === s.trim());
}

export function contractRowsToObject(
  rows: ContractFieldRow[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const key = row.field.trim();
    if (!key) continue;
    out[key] = serializeContractTypeSpec({
      type: row.type,
      optional: row.optional,
      nullable: row.nullable,
    });
  }
  return out;
}

export function objectToContractRows(
  obj: Record<string, unknown> | null | undefined,
): ContractFieldRow[] {
  if (!obj || typeof obj !== "object") return [];
  return Object.entries(obj).map(([field, rawSpec]) => {
    const parsed = parseContractTypeSpec(rawSpec);
    return {
      field,
      type: parsed?.type ?? "string",
      optional: parsed?.optional ?? false,
      nullable: parsed?.nullable ?? false,
    };
  });
}

export function validateContractObject(
  raw: unknown,
): { valid: true; normalized: Record<string, string> } | { valid: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      valid: false,
      error: "El contrato debe ser un objeto JSON (clave: tipo).",
    };
  }
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidContractFieldPath(k)) {
      return {
        valid: false,
        error: `Ruta de campo inválida: "${k}". Usa nombres simples o rutas con punto como data.user.id.`,
      };
    }
    const parsed = parseContractTypeSpec(v);
    if (!parsed) {
      return {
        valid: false,
        error: `Tipo no soportado en "${k}": ${JSON.stringify(v)}. Usa string, integer, number, boolean, array u object (con ? o |null opcionales).`,
      };
    }
    normalized[k] = serializeContractTypeSpec(parsed);
  }
  return { valid: true, normalized };
}

/**
 * Infers a Sentinel contract object from an arbitrary example JSON value.
 * Flattens small nested objects (up to depth 2) into dot-paths (e.g. data.user.id).
 */
export function inferContractFromExampleJson(
  data: unknown,
  prefix = "",
  depth = 0,
): Record<string, string> {
  if (Array.isArray(data)) {
    if (data.length > 0 && data[0] && typeof data[0] === "object" && !Array.isArray(data[0])) {
      return inferContractFromExampleJson(data[0], prefix, depth);
    }
    return {};
  }
  if (!data || typeof data !== "object") return {};

  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v === null) {
      out[path] = "string|null";
    } else if (typeof v === "boolean") {
      out[path] = "boolean";
    } else if (typeof v === "number") {
      out[path] = Number.isInteger(v) ? "integer" : "number";
    } else if (typeof v === "string") {
      out[path] = "string";
    } else if (Array.isArray(v)) {
      out[path] = "array";
    } else if (typeof v === "object") {
      const entries = Object.entries(v as Record<string, unknown>);
      if (depth < 1 && entries.length > 0 && entries.length <= 6) {
        Object.assign(out, inferContractFromExampleJson(v, path, depth + 1));
      } else {
        out[path] = "object";
      }
    }
  }
  return out;
}
