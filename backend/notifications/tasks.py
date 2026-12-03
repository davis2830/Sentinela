import logging

from celery import shared_task

from .services import NotificationService

logger = logging.getLogger(__name__)


@shared_task(bind=True, name="notifications.send", max_retries=5)
def send_notification_task(self, notification_id):
    """Send a notification through its configured channel with exponential backoff retries (max 5)."""
    logger.info("Sending notification %s (attempt %s)...", notification_id, self.request.retries + 1)

    try:
        success = NotificationService.send_notification(notification_id)
        if success:
            logger.info("Notification %s sent successfully.", notification_id)
            return True
        logger.warning("Notification %s failed to send.", notification_id)
        if self.request.retries < self.max_retries:
            countdown = min(300, 10 * (2 ** self.request.retries))
            raise self.retry(countdown=countdown)
        return False
    except self.MaxRetriesExceededError:
        return False
    except Exception as exc:
        if getattr(exc, "__class__", None).__name__ == "Retry":
            raise
        logger.exception("Error sending notification %s: %s", notification_id, exc)
        if self.request.retries < self.max_retries:
            countdown = min(300, 10 * (2 ** self.request.retries))
            raise self.retry(exc=exc, countdown=countdown)
        return False


@shared_task(name="notifications.send_pending")
def send_pending_notifications():
    """Send all pending notifications.

    Runs periodically via Celery Beat to retry any
    notifications that are still in pending status.
    """
    from .models import Notification

    pending = Notification.objects.filter(status=Notification.Status.PENDING)
    count = 0

    for notification in pending:
        send_notification_task.delay(str(notification.id))
        count += 1

    logger.info("Scheduled %d pending notifications for delivery.", count)
    return count
