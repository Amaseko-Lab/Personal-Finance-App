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
}
