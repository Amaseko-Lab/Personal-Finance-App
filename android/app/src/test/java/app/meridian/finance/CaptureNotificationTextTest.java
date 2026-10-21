package app.meridian.finance;

import org.junit.Test;
import static org.junit.Assert.*;

public class CaptureNotificationTextTest {
    private static final String DBS = "A card txn of SGD30.00 from DBS/POSB card ending 1702 to ANTHROPIC* CLAUDE SUB on 11 Oct 18:24 (SGT). If unauthorised, call 1800 339 6963.";
    private static final String DBS_PACKAGE = "com.dbs.sg.dbsmbanking";
    private static final String POSB_PACKAGE = "com.dbs.sg.posbmbanking";
    private static final String WALLET_PACKAGE = "com.google.android.apps.walletnfcrel";

    @Test public void allowlistAcceptsExactBankAndWalletPackagesOnly() {
        assertTrue(NotificationCaptureListener.isAllowed(DBS_PACKAGE));
        assertTrue(NotificationCaptureListener.isAllowed(POSB_PACKAGE));
        assertTrue(NotificationCaptureListener.isAllowed(WALLET_PACKAGE));
        assertFalse(NotificationCaptureListener.isAllowed("com.dbs.fake"));
        assertFalse(NotificationCaptureListener.isAllowed("com.dbsfake.app"));
        assertFalse(NotificationCaptureListener.isAllowed("com.google.android.apps.messaging"));
    }

    @Test public void emptyQueueClearsAndSeveralAlertsUseOnlyCount() {
        assertNull(CaptureNotificationText.describe(0, "", "", ""));
        CaptureNotificationText summary = CaptureNotificationText.describe(3, DBS_PACKAGE, "secret", DBS);
        assertEquals("Purchases to confirm", summary.title);
        assertEquals("3 purchases to confirm", summary.body);
    }
    @Test public void readableDbsIncludesOnlyExactAmountAndMerchant() {
        CaptureNotificationText summary = CaptureNotificationText.describe(1, DBS_PACKAGE, "DBS digibank", DBS);
        assertEquals("Purchase to confirm", summary.title);
        assertEquals("SGD 30.00 at ANTHROPIC* CLAUDE SUB", summary.body);
        assertFalse(summary.body.contains("1702"));
        assertFalse(summary.body.contains("unauthorised"));
    }
    @Test public void walletAndLargeAmountsUseExactDecimals() {
        assertEquals("SGD 9007199254740993.10 at NTUC", CaptureNotificationText.describe(1,
            WALLET_PACKAGE, "NTUC", "SGD9,007,199,254,740,993.1 with DBS Visa Plat").body);
        assertEquals("SGD 9.57 at NTUC", CaptureNotificationText.describe(1,
            WALLET_PACKAGE, "NTUC", "S$9.57 with DBS Visa Plat").body);
    }
    @Test public void unknownOrUnsafeFormatsNeverExposeRawAlertText() {
        String generic = "A new card alert is ready to review";
        assertEquals(generic, CaptureNotificationText.describe(1, DBS_PACKAGE, "secret", "Your OTP is 123456").body);
        assertEquals(generic, CaptureNotificationText.describe(1, DBS_PACKAGE, "DBS", DBS.replace(" on 11 Oct", " at 11 Oct")).body);
        assertEquals(generic, CaptureNotificationText.describe(1, WALLET_PACKAGE, "NTUC", "$9.57 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe(1, WALLET_PACKAGE, "NTUC", "SGD9.571 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe(1, WALLET_PACKAGE, "NTUC\nSecret details", "SGD9.57 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe(1, "com.dbs.fake", "DBS", DBS).body);
    }
}
