package app.meridian.finance;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class CurrencyAmountFilterTest {
    @Test
    public void keepsCurrencyAmountsAndDropsMarketingText() {
        assertTrue(CurrencyAmountFilter.hasCurrencyAmount("DBS", "SGD9.57"));
        assertTrue(CurrencyAmountFilter.hasCurrencyAmount("DBS", "Paid SGD 30.00"));
        assertTrue(CurrencyAmountFilter.hasCurrencyAmount("Wallet", "S$12"));
        assertTrue(CurrencyAmountFilter.hasCurrencyAmount("Wallet", "Refund $12.50"));
        assertFalse(CurrencyAmountFilter.hasCurrencyAmount(
            "DBS",
            "Ready to grow your wealth? Hear from CIO ... on 12 Oct, 7pm, as he unveils our Barbell Strategy arriving 14 Oct. Get the insights you need to invest confidently."
        ));
        assertFalse(CurrencyAmountFilter.hasCurrencyAmount("DBS", "Join our webinar on Oct 14 for 3 sessions"));
    }
}
