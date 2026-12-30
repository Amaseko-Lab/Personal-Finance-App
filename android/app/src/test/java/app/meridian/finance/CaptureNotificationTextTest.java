package app.meridian.finance;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;
import static org.junit.Assert.*;

public class CaptureNotificationTextTest {
    private static final String DBS = "A card txn of SGD30.00 from DBS/POSB card ending 1702 to ANTHROPIC* CLAUDE SUB on 11 Oct 18:24 (SGT). If unauthorised, call 1800 339 6963.";
    private static final String DBS_PACKAGE = "com.dbs.sg.dbsmbanking";
    private static final String POSB_PACKAGE = "com.dbs.sg.posbmbanking";
    private static final String WALLET_PACKAGE = "com.google.android.apps.walletnfcrel";
    private static final String MARI_PACKAGE = "sg.com.maribankmobile.digitalbank";
    private static final String MARI_AUTH = "You're making a transaction of SGD 81.00 on your card ending 7079. Tap to authorise your transaction.";
    private static final String MARI_PAYNOW = "You have an outgoing PayNow transfer: You've sent S$3.80 from A/C ending 1705 to FIFTY YEARS TRADITION BREAD PL (UEN ending 562C) via PayNow on 19 Nov 2026 18:51.";

    @Test public void allowlistAcceptsExactBankAndWalletPackagesOnly() {
        assertTrue(NotificationCaptureListener.isAllowed(DBS_PACKAGE));
        assertTrue(NotificationCaptureListener.isAllowed(POSB_PACKAGE));
        assertTrue(NotificationCaptureListener.isAllowed(WALLET_PACKAGE));
        assertTrue(NotificationCaptureListener.isAllowed(MARI_PACKAGE));
        assertFalse(NotificationCaptureListener.isAllowed("com.dbs.fake"));
        assertFalse(NotificationCaptureListener.isAllowed("com.dbsfake.app"));
        assertFalse(NotificationCaptureListener.isAllowed("com.google.android.apps.messaging"));
    }

    @Test public void readableDbsLeadsWithExactAmountAndMerchantOnly() {
        CaptureNotificationText summary = CaptureNotificationText.describe(DBS_PACKAGE, "DBS digibank", DBS);
        assertEquals("SGD 30.00 at ANTHROPIC* CLAUDE SUB", summary.title);
        assertEquals("Tap to check it and confirm", summary.body);
        assertFalse((summary.title + summary.body).contains("1702"));
        assertFalse((summary.title + summary.body).contains("unauthorised"));
    }

    @Test public void walletAndLargeAmountsUseExactDecimals() {
        assertEquals("SGD 9007199254740993.10 at NTUC", CaptureNotificationText.describe(
            WALLET_PACKAGE, "NTUC", "SGD9,007,199,254,740,993.1 with DBS Visa Plat").title);
        assertEquals("SGD 9.57 at NTUC", CaptureNotificationText.describe(
            WALLET_PACKAGE, "NTUC", "S$9.57 with DBS Visa Plat").title);
    }

    @Test public void mariBankCardAuthorisationIsPendingAndHidesTheCard() {
        CaptureNotificationText summary = CaptureNotificationText.describe(MARI_PACKAGE, "Authorise Your Transaction", MARI_AUTH);
        assertEquals("SGD 81.00 card payment", summary.title);
        assertEquals("Pending. MariBank is asking you to approve it.", summary.body);
        assertFalse((summary.title + summary.body).contains("7079"));
        assertEquals("SGD 81.00 at GRAB", CaptureNotificationText.describe(MARI_PACKAGE, "Authorise Your Transaction",
            MARI_AUTH.replace("81.00 on", "81.00 at GRAB on")).title);
    }

    @Test public void mariBankPayNowNamesThePayee() {
        CaptureNotificationText summary = CaptureNotificationText.describe(MARI_PACKAGE, "MariBank", MARI_PAYNOW);
        assertEquals("SGD 3.80 at FIFTY YEARS TRADITION BREAD PL", summary.title);
        assertFalse(summary.title.contains("1705"));
    }

    @Test public void dbsAccountAlertsNameWhoWasPaidOrPaidYou() {
        String sent = "Fr DBS: Successful PayNow: S$12.30 from A/C ending 0001 to TEST PAYEE (MOBILE ending 0002), 01 Dec 10:20 SGT. If unauthorised, call DBS hotline.";
        CaptureNotificationText summary = CaptureNotificationText.describe(DBS_PACKAGE, "", sent);
        assertEquals("SGD 12.30 to TEST PAYEE", summary.title);
        assertEquals("Tap to check it and confirm", summary.body);
        assertEquals("SGD 1234.00 to EXAMPLE FOODS (S) PTE. LTD.", CaptureNotificationText.describe(DBS_PACKAGE, "",
            "Fr DBS: Successful PayNow: S$1,234.00 from A/C ending 0001 to EXAMPLE FOODS (S) PTE. LTD. (UEN ending 000A), 18 Jun 17:39 SGT.").title);
        assertEquals("SGD 8.80 to TEST KOPI", CaptureNotificationText.describe(DBS_PACKAGE, "",
            "Your NETS Scan & Pay transaction of S$8.80 from A/C ending 0001 to TEST KOPI on 08 Dec 12:49 SGT was successful.").title);
        assertEquals("SGD 400.00 to TEST SERVICES", CaptureNotificationText.describe(POSB_PACKAGE, "",
            "A FAST Funds Transfer of SGD400.00 from A/C ending 0001 to TEST SERVICES (A/C ending 0002) on 02 Sep 16:58 (SGT) was completed.").title);
        CaptureNotificationText.Reading in = CaptureNotificationText.read(DBS_PACKAGE, "",
            "You received SGD 12.30 from TEST, SENDER to your A/C ending 0001 on 06 Dec 16:57 SGT. Didn't expect this?");
        assertEquals("SGD 12.30 from TEST, SENDER", in.headline());
        assertTrue(in.received());
        assertNull(CaptureNotificationText.read(DBS_PACKAGE, "", sent.replace("Successful", "Unsuccessful")));
        // Same amount within minutes, but a PayNow is never the Wallet payment.
        CaptureNotificationText.Reading wallet = CaptureNotificationText.read(WALLET_PACKAGE, "Shop", "SGD12.30 with DBS Visa Plat");
        assertEquals(2, CaptureNotificationText.purchases(
            Arrays.asList(CaptureNotificationText.read(DBS_PACKAGE, "", sent), wallet), Arrays.asList(1_000L, 2_000L)).size());
    }

    @Test public void unknownOrUnsafeFormatsNeverExposeRawAlertText() {
        String generic = CaptureNotificationText.GENERIC;
        assertEquals(generic, CaptureNotificationText.describe(DBS_PACKAGE, "secret", "Your OTP is 123456").body);
        assertEquals("Purchase to confirm", CaptureNotificationText.describe(DBS_PACKAGE, "secret", "Your OTP is 123456").title);
        assertEquals(generic, CaptureNotificationText.describe(DBS_PACKAGE, "DBS", DBS.replace(" on 11 Oct", " at 11 Oct")).body);
        assertEquals(generic, CaptureNotificationText.describe(WALLET_PACKAGE, "NTUC", "$9.57 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe(WALLET_PACKAGE, "NTUC", "SGD9.571 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe(WALLET_PACKAGE, "NTUC\nSecret details", "SGD9.57 with DBS Visa").body);
        assertEquals(generic, CaptureNotificationText.describe("com.dbs.fake", "DBS", DBS).body);
        assertEquals(generic, CaptureNotificationText.describe(MARI_PACKAGE, "MariBank", "You're making a transaction of $81.00 on your card ending 7079.").body);
        assertEquals(generic, CaptureNotificationText.describe(MARI_PACKAGE, "MariBank", "Your login code is 991122").body);
    }

    @Test public void morePurchasesListUpToTwoReadableOnes() {
        CaptureNotificationText.Reading a = CaptureNotificationText.read(WALLET_PACKAGE, "FairPrice Finest", "SGD62.35 with DBS Visa Plat");
        CaptureNotificationText.Reading b = CaptureNotificationText.read(WALLET_PACKAGE, "Grab ride", "SGD14.20 with DBS Visa Plat");
        CaptureNotificationText.Reading c = CaptureNotificationText.read(WALLET_PACKAGE, "Kopitiam", "SGD3.10 with DBS Visa Plat");
        CaptureNotificationText two = CaptureNotificationText.more(Arrays.asList(a, b));
        assertEquals("2 more purchases to confirm", two.title);
        assertEquals("FairPrice Finest SGD 62.35 · Grab ride SGD 14.20", two.body);
        assertEquals("FairPrice Finest SGD 62.35 · Grab ride SGD 14.20 · and 1 more", CaptureNotificationText.more(Arrays.asList(a, b, c)).body);
        assertEquals("1 more purchase to confirm", CaptureNotificationText.more(Collections.singletonList(null)).title);
        assertEquals("Open Meridian to check them", CaptureNotificationText.more(Collections.singletonList(null)).body);
        assertNull(CaptureNotificationText.more(Collections.emptyList()));
    }

    @Test public void bankAndWalletAlertsForOnePurchaseCountOnce() {
        CaptureNotificationText.Reading dbs = CaptureNotificationText.read(DBS_PACKAGE, "DBS", DBS);
        CaptureNotificationText.Reading wallet = CaptureNotificationText.read(WALLET_PACKAGE, "Claude", "SGD30.00 with DBS Visa Plat");
        CaptureNotificationText.Reading later = CaptureNotificationText.read(WALLET_PACKAGE, "Claude", "SGD30.00 with DBS Visa Plat");
        List<List<Integer>> groups = CaptureNotificationText.purchases(
            Arrays.asList(wallet, null, dbs, later), Arrays.asList(1_000L, 2_000L, 61_000L, 3_600_000L));
        assertEquals(Arrays.asList(Arrays.asList(0, 2), Collections.singletonList(1), Collections.singletonList(3)), groups);
    }

    @Test public void dismissedNoticeNamesThePurchaseWithoutCardDigits() {
        CaptureNotificationText text = CaptureNotificationText.dismissed(CaptureNotificationText.read(DBS_PACKAGE, "DBS", DBS));
        assertEquals("Dismissed", text.title);
        assertEquals("ANTHROPIC* CLAUDE SUB · SGD 30.00", text.body);
        assertEquals("Nothing was added", CaptureNotificationText.dismissed(null).body);
    }
}
