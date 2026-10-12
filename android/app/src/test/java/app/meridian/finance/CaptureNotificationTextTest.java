package app.meridian.finance;

import org.junit.Test;
import static org.junit.Assert.*;

public class CaptureNotificationTextTest {
    private static final String DBS = "A card txn of SGD30.00 from DBS/POSB card ending 1702 to ANTHROPIC* CLAUDE SUB on 11 Oct 18:24 (SGT). If unauthorised, call 1800 339 6963.";

    @Test public void emptyQueueClearsAndSeveralAlertsUseOnlyCount() {
        assertNull(CaptureNotificationText.describe(0, "", "", ""));
        CaptureNotificationText summary = CaptureNotificationText.describe(3, "com.dbs.sg", "secret", DBS);
        assertEquals("Purchases to confirm", summary.title);
        assertEquals("3 purchases to confirm", summary.body);
    }
    @Test public void readableDbsIncludesOnlyExactAmountAndMerchant() {
        CaptureNotificationText summary = CaptureNotificationText.describe(1, "com.dbs.sg", "DBS digibank", DBS);
        assertEquals("Purchase to confirm", summary.title);
        assertEquals("SGD 30.00 at ANTHROPIC* CLAUDE SUB", summary.body);
        assertFalse(summary.body.contains("1702"));
        assertFalse(summary.body.contains("unauthorised"));
    }
    @Test public void walletAndLargeAmountsUseExactDecimals() {
        assertEquals("SGD 9007199254740993.10 at NTUC", CaptureNotificationText.describe(1,
            "com.google.android.apps.walletnfcrel", "NTUC", "SGD9,007,199,254,740,993.1 with DBS Visa Plat").body);
        assertEquals("SGD 9.57 at NTUC", CaptureNotificationText.describe(1,
            "com.google.android.apps.walletnfcrel", "NTUC", "S$9.57 with DBS Visa Plat").body);
    }
    @Test public void unknownOrUnsafeFormatsNeverExposeRawAlertText() {
        String generic = "A new card alert is ready to review";
        assertEquals(generic, CaptureNotificationText.describe(1, "com.dbs.sg", "secret", "Your OTP is 123456").body);
        assertEquals(generic, CaptureNotificationText.describe(1, "com.dbs.sg", "DBS", DBS.replace(" on 11 Oct", " at 11 Oct")).body);
        assertEquals(generic, CaptureNotificationText.describe(1, "com.google.android.apps.walletnfcrel", "NTUC", "$9.57 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe(1, "com.google.android.apps.walletnfcrel", "NTUC", "SGD9.571 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe(1, "com.google.android.apps.walletnfcrel", "NTUC\nSecret details", "SGD9.57 with DBS Visa").body);
    }
}
