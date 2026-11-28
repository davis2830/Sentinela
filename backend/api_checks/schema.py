"""Explicit response contracts with dot-path nesting, optional and nullable modifiers.

Never retain response values or secrets in validation output.
Supports canonical JSON type names (string, integer, number, boolean, array, object)
and legacy aliases (float, list, dict).

Modifier syntax in contract values:
- "string"         -> required, non-null string
- "string?"        -> optional, non-null string
- "string|null"    -> required, nullable string
- "string|null?"   -> optional, nullable string

Keys may be top-level ("status") or dot-separated nested paths ("data.user.id").
"""

import re
from rest_framework import serializers

TYPES = {
    "string": str,
    "integer": int,
    "number": (int, float),
    "float": (int, float),
    "boolean": bool,
    "array": list,
    "list": list,
    "object": dict,
    "dict": dict,
}

CANONICAL_TYPE_NAMES = {
    "string": "string",
    "integer": "integer",
    "number": "number",
    "float": "number",
    "boolean": "boolean",
    "array": "array",
    "list": "array",
    "object": "object",
    "dict": "object",
}

_SPEC_RE = re.compile(r"^\s*([a-zA-Z]+)(\s*\|\s*null)?(\?)?\s*$")
_SPEC_ALT_RE = re.compile(r"^\s*([a-zA-Z]+)(\?)?(\s*\|\s*null)?\s*$")


def parse_type_spec(raw_spec):
    """Parse a contract type spec string into (base_type, optional, nullable) or None."""
    if not isinstance(raw_spec, str):
        return None
    text = raw_spec.strip()
    if not text:
        return None
    match = _SPEC_RE.match(text) or _SPEC_ALT_RE.match(text)
    if not match:
        return None
    base = match.group(1).lower()
    if base not in TYPES:
        return None
    rest = text[len(match.group(1)):]
    nullable = "|null" in rest.replace(" ", "").lower()
    optional = "?" in rest
    return base, optional, nullable


def _is_valid_field_path(path):
    if not isinstance(path, str):
        return False
    stripped = path.strip()
    if not stripped or stripped != path:
        return False
    segments = path.split(".")
    if len(segments) > 10:
        return False
    return all(bool(seg.strip()) and seg == seg.strip() for seg in segments)


def validate_contract(value):
    if not isinstance(value, dict):
        raise serializers.ValidationError(
            "El contrato debe ser un objeto JSON con campos y tipos válidos."
        )
    for k, v in value.items():
        if not _is_valid_field_path(k) or parse_type_spec(v) is None:
            raise serializers.ValidationError(
                "Usa campos (o rutas con punto como data.user.id) y tipos: "
                "string, integer, number, boolean, array u object (con modificadores opcionales ? y |null)."
            )
    return value


def _resolve_path(body, field_path):
    """Resolve a dot-separated field path inside a JSON dict.

    Returns (found: bool, value: Any).
    """
    current = body
    for segment in field_path.split("."):
        if not isinstance(current, dict) or segment not in current:
            return False, None
        current = current[segment]
    return True, current


def _received_type_name(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return type(value).__name__


def differences(body, contract):
    if not isinstance(body, dict):
        return [
            {
                "field": "$",
                "expected": "object",
                "received": "non_object",
                "code": "INVALID_JSON_OBJECT",
            }
        ]
    result = []
    for field, expected in contract.items():
        parsed = parse_type_spec(expected)
        if parsed is None:
            result.append(
                {
                    "field": field,
                    "expected": "unsupported",
                    "received": "missing" if not _resolve_path(body, field)[0] else _received_type_name(_resolve_path(body, field)[1]),
                    "code": "UNSUPPORTED_TYPE",
                }
            )
            continue

        base, optional, nullable = parsed
        found, actual = _resolve_path(body, field)
        if not found:
            if optional:
                continue
            result.append(
                {
                    "field": field,
                    "expected": expected,
                    "received": "missing",
                    "code": "TYPE_MISMATCH",
                }
            )
            continue

        if actual is None:
            if nullable:
                continue
            result.append(
                {
                    "field": field,
                    "expected": expected,
                    "received": "null",
                    "code": "TYPE_MISMATCH",
                }
            )
            continue

        matches = isinstance(actual, TYPES[base])
        if base in ("integer", "number", "float") and isinstance(actual, bool):
            matches = False
        if not matches:
            result.append(
                {
                    "field": field,
                    "expected": expected,
                    "received": _received_type_name(actual),
                    "code": "TYPE_MISMATCH",
                }
            )
    return result
