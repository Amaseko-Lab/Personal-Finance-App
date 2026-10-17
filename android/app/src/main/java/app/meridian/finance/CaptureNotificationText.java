package app.meridian.finance;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Currency;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Pure presentation logic for the local notification; never returns raw alert text. */
final class CaptureNotificationText {
    private static final String GENERIC = "A new card alert is ready to review";
    private static final String AMOUNT = "([0-9]+(?:,[0-9]{3})*(?:\\.[0-9]{1,2})?)";
    // Require the date boundary so trailing card/contact information cannot become the merchant.
    private static final Pattern DBS = Pattern.compile(
        "^\\s*(?:A\\s+)?card txn of\\s+([A-Z]{3})\\s*" + AMOUNT
        + "\\s+from\\s+[^\\r\\n]+?\\s+card ending\\s+\\d{4}\\s+to\\s+([^\\r\\n]+?)\\s+on\\s+\\d{1,2}\\s+[A-Za-z]{3}\\b.*$",
        Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern WALLET = Pattern.compile(
        "^\\s*([A-Z]{3}|S\\$)\\s*" + AMOUNT + "\\s+with\\s+[^\\r\\n]+\\s*$");
    final String title;
    final String body;

    private CaptureNotificationText(String title, String body) {
        this.title = title;
        this.body = body;
    }

    static CaptureNotificationText describe(int count, String packageName, String title, String text) {
        if (count <= 0) return null;
        if (count > 1) return new CaptureNotificationText("Purchases to confirm", count + " purchases to confirm");
        String body = GENERIC;
        Matcher match = null;
        String merchant = null;
        if (NotificationCaptureListener.isAllowed(packageName)) {
            if (NotificationCaptureListener.WALLET_PACKAGE.equals(packageName)) {
                match = WALLET.matcher(text);
                if (match.matches()) merchant = title.trim();
            } else {
                match = DBS.matcher(text);
                if (!match.matches()) match = DBS.matcher(title.trim() + " " + text);
                if (match.matches()) merchant = match.group(3).trim();
            }
        }
        if (merchant != null && !merchant.isEmpty() && merchant.length() <= 80
                && merchant.chars().noneMatch(Character::isISOControl)) {
            try {
                String code = "S$".equals(match.group(1)) ? "SGD" : match.group(1).toUpperCase(java.util.Locale.ROOT);
                Currency.getInstance(code); // Unknown currency stays generic; never guess a bare "$".
                BigDecimal amount = new BigDecimal(match.group(2).replace(",", ""));
                if (amount.signum() > 0) {
                    body = code + " " + amount.setScale(2, RoundingMode.UNNECESSARY).toPlainString() + " at " + merchant;
                }
            } catch (IllegalArgumentException | ArithmeticException ignored) {
                // Notification presentation never affects capture or ledger parsing.
            }
        }
        return new CaptureNotificationText("Purchase to confirm", body);
    }
}
