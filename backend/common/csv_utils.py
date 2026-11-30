"""Shared CSV sanitization utilities to prevent spreadsheet formula injection."""

import csv
import re

_FORMULA_PREFIXES = ("=", "+", "-", "@")


def sanitize_csv_cell(value):
    """Neutralize leading formula characters in string cells while preserving values."""
    if value is None:
        return ""
    if isinstance(value, str):
        if value.startswith(("\t", "\r")) or value.lstrip().startswith(_FORMULA_PREFIXES):
            return "'" + value
    return value


class SafeCSVWriter:
    """CSV writer wrapper that neutralizes spreadsheet formula injection on every row."""

    def __init__(self, output):
        self._writer = csv.writer(output)

    def writerow(self, row):
        self._writer.writerow([sanitize_csv_cell(v) for v in row])


def safe_csv_filename(raw_name: str, fallback: str = "export") -> str:
    """Sanitize a dynamic label for safe use inside Content-Disposition CSV filenames."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", str(raw_name or "")).strip("._-")
    return cleaned or fallback
