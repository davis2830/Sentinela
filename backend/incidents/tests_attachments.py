"""Tests for tenant-isolated incident image attachments in timeline, RCA, and postmortem."""

import shutil
import tempfile
import uuid
from io import BytesIO

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import User
from incidents.models import IncidentAttachment
from incidents.services import IncidentService
from organizations.models import (
    Organization,
    OrganizationPlanTier,
    OrganizationSubscriptionStatus,
)


def _make_png_bytes(color=(34, 197, 94), size=(32, 24)) -> bytes:
    buf = BytesIO()
    img = Image.new("RGB", size, color=color)
    img.save(buf, format="PNG")
    return buf.getvalue()


class IncidentAttachmentsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.tmp_media = tempfile.mkdtemp(prefix="sentinel_test_media_")
        self.addCleanup(lambda: shutil.rmtree(self.tmp_media, ignore_errors=True))

        self.org = Organization.objects.create(
            name="Attachments Org",
            slug=f"att-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.other_org = Organization.objects.create(
            name="Other Org",
            slug=f"oth-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.user = User.objects.create_user(
            email="ops@att.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Ana",
            last_name="Ops",
            is_staff=True,
        )
        self.outsider = User.objects.create_user(
            email="eve@oth.test",
            password="SecurePassword123!",
            organization=self.other_org,
            first_name="Eve",
            last_name="Other",
            is_staff=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.incident = IncidentService.create_incident(
            self.org.id, "Error 500 pagos", priority="high", actor=self.user
        )

    def test_timeline_note_with_image_rca_gallery_tenant_isolation_and_postmortem(self):
        with override_settings(MEDIA_ROOT=self.tmp_media):
            png1 = SimpleUploadedFile(
                "latencia.png", _make_png_bytes(), content_type="image/png"
            )
            note_resp = self.client.post(
                f"/api/v1/incidents/{self.incident.id}/timeline/",
                {"note": "Adjunto gráfica del pico de latencia", "images": [png1]},
                format="multipart",
            )
            self.assertEqual(note_resp.status_code, 201, note_resp.data)
            event_data = note_resp.data["data"]
            self.assertEqual(len(event_data["attachments"]), 1)
            att_id = event_data["attachments"][0]["id"]
            self.assertEqual(event_data["attachments"][0]["scope"], "timeline")
            self.assertEqual(event_data["attachments"][0]["width"], 32)
            self.assertEqual(event_data["attachments"][0]["height"], 24)

            # Same-org user can stream the image with nosniff header
            file_resp = self.client.get(
                f"/api/v1/incidents/{self.incident.id}/attachments/{att_id}/file/"
            )
            self.assertEqual(file_resp.status_code, 200)
            self.assertEqual(file_resp["Content-Type"], "image/png")
            self.assertEqual(file_resp["X-Content-Type-Options"], "nosniff")
            self.assertGreater(len(file_resp.content), 0)

            # Cross-org user is blocked (404)
            outsider_client = APIClient()
            outsider_client.force_authenticate(self.outsider)
            blocked = outsider_client.get(
                f"/api/v1/incidents/{self.incident.id}/attachments/{att_id}/file/"
            )
            self.assertEqual(blocked.status_code, 404)

            # Upload RCA evidence image
            png2 = SimpleUploadedFile(
                "rca_trace.png", _make_png_bytes((239, 68, 68)), content_type="image/png"
            )
            rca_resp = self.client.post(
                f"/api/v1/incidents/{self.incident.id}/attachments/",
                {"file": png2, "scope": "rca", "caption": "Stack trace de producción"},
                format="multipart",
            )
            self.assertEqual(rca_resp.status_code, 201, rca_resp.data)
            rca_att_id = rca_resp.data["data"]["id"]
            self.assertEqual(rca_resp.data["data"]["scope"], "rca")

            # Incident detail surfaces rca_attachments
            detail_resp = self.client.get(f"/api/v1/incidents/{self.incident.id}/")
            self.assertEqual(detail_resp.status_code, 200)
            self.assertEqual(len(detail_resp.data["data"]["rca_attachments"]), 1)

            # Postmortem draft includes both attachments and Markdown section
            pm_resp = self.client.get(
                f"/api/v1/incidents/{self.incident.id}/postmortem-draft/"
            )
            self.assertEqual(pm_resp.status_code, 200, pm_resp.data)
            draft = pm_resp.data["data"]
            self.assertEqual(len(draft["attachments"]), 2)
            self.assertIn("## Evidencia visual adjunta", draft["markdown"])
            self.assertIn("Stack trace de producción", draft["markdown"])

            # Reject SVG / non-image uploads
            svg = SimpleUploadedFile(
                "xss.svg",
                b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
                content_type="image/svg+xml",
            )
            bad_resp = self.client.post(
                f"/api/v1/incidents/{self.incident.id}/attachments/",
                {"file": svg, "scope": "rca"},
                format="multipart",
            )
            self.assertEqual(bad_resp.status_code, 400)

            # Delete RCA attachment
            del_resp = self.client.delete(
                f"/api/v1/incidents/{self.incident.id}/attachments/{rca_att_id}/"
            )
            self.assertEqual(del_resp.status_code, 200)
            self.assertFalse(IncidentAttachment.objects.filter(id=rca_att_id).exists())
