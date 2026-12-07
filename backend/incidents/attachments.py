"""Secure validation and storage helpers for incident image attachments."""

from __future__ import annotations

import os
from io import BytesIO
from typing import Any

from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image, UnidentifiedImageError

MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024  # 5 MB per image
MAX_IMAGES_PER_NOTE = 4
MAX_ATTACHMENTS_PER_INCIDENT = 20

# Explicitly allow only raster image formats (never SVG/HTML)
FORMAT_TO_META: dict[str, tuple[str, str]] = {
    "PNG": ("image/png", "png"),
    "JPEG": ("image/jpeg", "jpg"),
    "WEBP": ("image/webp", "webp"),
    "GIF": ("image/gif", "gif"),
}


def validate_uploaded_image(uploaded_file: Any) -> dict[str, Any]:
    """Validate uploaded image bytes with Pillow and return sanitized metadata + file."""
    if uploaded_file is None:
        raise ValueError("Debes seleccionar una imagen para adjuntar.")

    size = int(getattr(uploaded_file, "size", 0) or 0)
    if size <= 0:
        raise ValueError("El archivo seleccionado está vacío.")
    if size > MAX_ATTACHMENT_BYTES:
        raise ValueError("Cada imagen debe pesar máximo 5 MB.")

    uploaded_file.seek(0)
    raw_bytes = uploaded_file.read()
    if len(raw_bytes) > MAX_ATTACHMENT_BYTES:
        raise ValueError("Cada imagen debe pesar máximo 5 MB.")

    try:
        with Image.open(BytesIO(raw_bytes)) as probe:
            fmt = (probe.format or "").upper()
            width, height = probe.size
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError(
            "El archivo no es una imagen válida. Usa PNG, JPG, WEBP o GIF."
        ) from exc

    if fmt not in FORMAT_TO_META:
        raise ValueError(
            "Formato no permitido. Solo se aceptan imágenes PNG, JPG, WEBP o GIF."
        )

    if width <= 0 or height <= 0 or width > 10000 or height > 10000:
        raise ValueError("Dimensiones de imagen fuera del rango permitido.")

    content_type, ext = FORMAT_TO_META[fmt]
    raw_name = os.path.basename(getattr(uploaded_file, "name", "") or f"captura.{ext}")
    clean_name = raw_name.replace("\x00", "").strip()[:240] or f"captura.{ext}"
    if not clean_name.lower().endswith(f".{ext}"):
        base = clean_name.rsplit(".", 1)[0] if "." in clean_name else clean_name
        clean_name = f"{base[:220]}.{ext}"

    safe_file = SimpleUploadedFile(
        name=clean_name,
        content=raw_bytes,
        content_type=content_type,
    )
    return {
        "file": safe_file,
        "original_filename": clean_name,
        "content_type": content_type,
        "size_bytes": len(raw_bytes),
        "width": int(width),
        "height": int(height),
    }
