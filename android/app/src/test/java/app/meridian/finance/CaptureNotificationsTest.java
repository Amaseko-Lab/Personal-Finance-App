package app.meridian.finance;

import org.junit.Test;
import static org.junit.Assert.*;

public class CaptureNotificationsTest {
    @Test public void remindersShowWhileAlertsAreQueuedAndRemindersAreOn() {
        assertTrue(CaptureNotifications.shouldShow(1, true));
        assertTrue(CaptureNotifications.shouldShow(500, true));
    }

    @Test public void anEmptyQueueNeverShowsAReminder() {
        assertFalse(CaptureNotifications.shouldShow(0, true));
        assertFalse(CaptureNotifications.shouldShow(0, false));
    }

    @Test public void turnedOffRemindersAreNeverShownEvenWithQueuedAlerts() {
        assertFalse(CaptureNotifications.shouldShow(1, false));
        assertFalse(CaptureNotifications.shouldShow(500, false));
    }

    @Test public void undoWorksOnlyWhileTheDismissedNoticeIsUp() {
        assertTrue(CaptureQueue.undoAllowed(1_000L, 1_000L));
        assertTrue(CaptureQueue.undoAllowed(1_000L, 1_000L + CaptureNotifications.UNDO_MS));
        assertFalse(CaptureQueue.undoAllowed(1_000L, 1_000L + CaptureNotifications.UNDO_MS + 10_000L));
        assertFalse(CaptureQueue.undoAllowed(0L, 1_000L));
        assertFalse(CaptureQueue.undoAllowed(5_000L, 1_000L));
    }
}
