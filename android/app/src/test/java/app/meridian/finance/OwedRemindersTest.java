package app.meridian.finance;

import org.junit.Test;
import static org.junit.Assert.*;

public class OwedRemindersTest {
    @Test public void notificationIdsStayClearOfTheCaptureNotifications() {
        for (String id : new String[] { "", "a", "owed-1", "zzzzzzzzzzzzzzzzzzzzzzzz", "\u00e9\u00e8" }) {
            int nid = OwedReminders.notificationId(id);
            assertTrue(id, nid >= 1_000);
        }
    }

    @Test public void eachItemKeepsItsOwnNotificationId() {
        assertEquals(OwedReminders.notificationId("owed-1"), OwedReminders.notificationId("owed-1"));
        assertNotEquals(OwedReminders.notificationId("owed-1"), OwedReminders.notificationId("owed-2"));
    }

    @Test public void aReminderIsDueAtItsTimeAndAfter() {
        assertFalse(OwedReminders.due(2_000L, 1_999L));
        assertTrue(OwedReminders.due(2_000L, 2_000L));
        assertTrue(OwedReminders.due(2_000L, 9_000L));
    }
}
