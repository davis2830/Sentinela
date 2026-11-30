"""Bounded integer query/body parameter parsing without unhandled ValueError 500s."""

from rest_framework.exceptions import ValidationError


def parse_bounded_int(
    raw_value,
    *,
    default: int,
    min_value: int = 1,
    max_value: int = 500,
    param_name: str = "limit",
) -> int:
    """Parse and validate an integer parameter within [min_value, max_value]."""
    if raw_value is None or str(raw_value).strip() == "":
        return default
    try:
        val = int(str(raw_value).strip())
    except (TypeError, ValueError):
        raise ValidationError({param_name: f"Parámetro '{param_name}' debe ser un número entero."}) from None
    if val < min_value or val > max_value:
        raise ValidationError({param_name: f"Parámetro '{param_name}' debe estar entre {min_value} y {max_value}."})
    return val
