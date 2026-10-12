package app.meridian.finance;

import java.util.regex.Pattern;

/** Currency amount rule kept in sync with hasCurrencyAmount() in src/capture/alerts.ts. */
final class CurrencyAmountFilter {
    // Case-sensitive on purpose: an upper-case ISO code (SGD, USD), so words
    // like "for 3" or "Oct 14" in marketing text do not count as amounts.
    private static final Pattern CURRENCY_AMOUNT = Pattern.compile(
        "(?:\\b[A-Z]{3}\\s*|S\\$\\s*|\\$\\s*)[0-9][0-9,]*(?:\\.[0-9]+)?"
    );

    private CurrencyAmountFilter() {}

    static boolean hasCurrencyAmount(String title, String text) {
        return CURRENCY_AMOUNT.matcher((title == null ? "" : title) + "\n" + (text == null ? "" : text)).find();
    }
}
