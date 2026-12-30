package app.meridian.finance;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Currency;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure presentation logic for the local notifications, matching the board's
 * capture notification: "SGD 9.45 at McDonald's" for the first purchase and
 * "2 more purchases to confirm" for the rest. It never returns raw alert text
 * or card digits; anything it cannot read exactly stays generic.
 */
final class CaptureNotificationText {
    static final String GENERIC = "A new card alert is ready to review";
    /** Matches SAME_PURCHASE_WINDOW_MS in src/capture/alerts.ts. */
    static final long SAME_PURCHASE_WINDOW_MS = 10L * 60 * 1000;
    private static final String AMOUNT = "([0-9]+(?:,[0-9]{3})*(?:\\.[0-9]{1,2})?)";
    // Require the date boundary so trailing card/contact information cannot become the merchant.
    private static final Pattern DBS = Pattern.compile(
        "^\\s*(?:A\\s+)?card txn of\\s+([A-Z]{3})\\s*" + AMOUNT
        + "\\s+from\\s+[^\\r\\n]+?\\s+card ending\\s+\\d{4}\\s+to\\s+([^\\r\\n]+?)\\s+on\\s+\\d{1,2}\\s+[A-Za-z]{3}\\b.*$",
        Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    // Same wordings as DBS_PAID and DBS_RECEIVED in src/capture/alerts.ts: money that left or reached
    // a bank account. A bare "$" is never read as a currency.
    private static final String DBS_WHEN = "\\d{1,2}\\s+[A-Z]{3}\\s+\\d{1,2}:\\d{2}\\s+\\(?SGT\\)?";
    private static final String DBS_TO = "([A-Z]{3}|S\\$)\\s*" + AMOUNT
        + "\\s+from\\s+(?:your\\s+)?A/C ending\\s+\\d{4}\\s+to\\s+([^\\r\\n]+?)(?:\\s*\\([^()\\r\\n]*\\bending\\b[^()\\r\\n]*\\))?";
    private static final Pattern[] DBS_PAID = {
        Pattern.compile("\\bSuccessful PayNow:\\s*" + DBS_TO + ",\\s*" + DBS_WHEN, Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\bNETS Scan\\s*&\\s*Pay transaction of\\s+" + DBS_TO + "\\s+on\\s+" + DBS_WHEN
            + "\\s+was successful\\b", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\b(?:Funds Transfer|Bill Payment) of\\s+" + DBS_TO + "\\s+on\\s+" + DBS_WHEN
            + "(?:\\s+was completed\\b|\\s*\\.)", Pattern.CASE_INSENSITIVE),
    };
    private static final Pattern DBS_RECEIVED = Pattern.compile(
        "\\bYou(?:['’]ve| have)? received\\s+([A-Z]{3}|S\\$)\\s*" + AMOUNT
        + "\\s+from\\s+([^\\r\\n]+?)\\s+to your\\s+A/C ending\\s+\\d{4}\\s+on\\s+" + DBS_WHEN,
        Pattern.CASE_INSENSITIVE);
    private static final Pattern WALLET = Pattern.compile(
        "^\\s*([A-Z]{3}|S\\$)\\s*" + AMOUNT + "\\s+with\\s+[^\\r\\n]+\\s*$");
    // Same wordings as parseMariAlert in src/capture/alerts.ts. A bare "$" is never read as a currency.
    private static final Pattern MARI_PAYNOW = Pattern.compile(
        "you['’]ve sent\\s+([A-Z]{3}|S\\$)\\s*" + AMOUNT
        + "\\s+from\\s+[^\\r\\n]+?\\s+to\\s+([^\\r\\n]+?)\\s+(?:\\(UEN\\b[^)]*\\)\\s+)?via PayNow\\b",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern MARI_CARD_AUTH = Pattern.compile(
        "you['’]re making a transaction of\\s+([A-Z]{3}|S\\$)\\s*" + AMOUNT
        + "(?:\\s+at\\s+([^\\r\\n]+?))?\\s+on your card ending\\s+\\d{4}\\b",
        Pattern.CASE_INSENSITIVE);

    final String title;
    final String body;

    private CaptureNotificationText(String title, String body) {
        this.title = title;
        this.body = body;
    }

    /** What a notification may say about one alert: currency, exact amount, and the merchant when named. */
    static final class Reading {
        final String code;
        final String amount;
        /** Null when the alert names no shop (a MariBank card authorisation can leave it out). */
        final String merchant;
        /** MariBank is asking the person to approve the payment; it has not gone through yet. */
        final boolean authorisation;
        /** What joins the amount and the name: "at" a shop, "to" or "from" someone for a bank account alert. */
        final String link;

        Reading(String code, String amount, String merchant, boolean authorisation, String link) {
            this.code = code;
            this.amount = amount;
            this.merchant = merchant;
            this.authorisation = authorisation;
            this.link = link;
        }

        /** Money someone sent: not a purchase. */
        boolean received() {
            return "from".equals(link);
        }

        /** "SGD 9.45 at McDonald's", "SGD 12.30 to A Friend", or "SGD 81.00 card payment" when no shop is named. */
        String headline() {
            return code + " " + amount + (merchant != null ? " " + link + " " + merchant : " card payment");
        }

        /** "McDonald's SGD 9.45", for the line under "N more purchases to confirm". */
        String shortLine() {
            return (merchant != null ? merchant + " " : "") + code + " " + amount;
        }

        /** "McDonald's · SGD 9.45", under "Dismissed". */
        String doneLine() {
            return (merchant != null ? merchant + " · " : "") + code + " " + amount;
        }

        /** Bank account alerts are never the same purchase as another alert; only card payments pair up with Wallet. */
        boolean sameAmount(Reading other) {
            return other != null && "at".equals(link) && "at".equals(other.link)
                && code.equals(other.code) && amount.equals(other.amount);
        }
    }

    private static boolean safeMerchant(String merchant) {
        return merchant != null && !merchant.isEmpty() && merchant.length() <= 80
            && merchant.chars().noneMatch(Character::isISOControl);
    }

    /** The match for a DBS / POSB bank account alert, or null. Groups: currency, amount, name. */
    private static Matcher dbsAccountAlert(String joined) {
        Matcher received = DBS_RECEIVED.matcher(joined);
        if (received.find()) return received;
        for (Pattern pattern : DBS_PAID) {
            Matcher paid = pattern.matcher(joined);
            if (paid.find()) return paid;
        }
        return null;
    }

    /** Null unless the alert's own wording gives an exact amount in a known currency. */
    static Reading read(String packageName, String title, String text) {
        if (packageName == null || !NotificationCaptureListener.isAllowed(packageName)) return null;
        title = title == null ? "" : title;
        text = text == null ? "" : text;
        Matcher match;
        String merchant;
        boolean authorisation = false;
        String link = "at";
        if (NotificationCaptureListener.WALLET_PACKAGE.equals(packageName)) {
            match = WALLET.matcher(text);
            if (!match.matches()) return null;
            merchant = title.trim();
            if (!safeMerchant(merchant)) return null;
        } else if (NotificationCaptureListener.MARI_PACKAGE.equals(packageName)) {
            String joined = title.trim() + "\n" + text;
            match = MARI_PAYNOW.matcher(joined);
            if (match.find()) {
                merchant = match.group(3).trim();
                if (!safeMerchant(merchant)) return null;
            } else {
                match = MARI_CARD_AUTH.matcher(joined);
                if (!match.find()) return null;
                merchant = match.group(3) == null ? null : match.group(3).trim();
                if (merchant != null && merchant.isEmpty()) merchant = null;
                if (merchant != null && !safeMerchant(merchant)) return null;
                authorisation = true;
            }
        } else {
            match = DBS.matcher(text);
            if (!match.matches()) match = DBS.matcher(title.trim() + " " + text);
            if (!match.matches()) {
                match = dbsAccountAlert(title.trim() + "\n" + text);
                if (match == null) return null;
                link = match.pattern() == DBS_RECEIVED ? "from" : "to";
            }
            merchant = match.group(3).trim();
            if (!safeMerchant(merchant)) return null;
        }
        try {
            String code = "S$".equals(match.group(1)) ? "SGD" : match.group(1).toUpperCase(Locale.ROOT);
            Currency.getInstance(code); // Unknown currency stays generic; never guess a bare "$".
            BigDecimal amount = new BigDecimal(match.group(2).replace(",", ""));
            if (amount.signum() <= 0) return null;
            return new Reading(code, amount.setScale(2, RoundingMode.UNNECESSARY).toPlainString(), merchant, authorisation, link);
        } catch (IllegalArgumentException | ArithmeticException ignored) {
            return null; // Notification presentation never affects capture or ledger parsing.
        }
    }

    /** The first purchase's own notification. */
    static CaptureNotificationText describe(Reading reading) {
        if (reading == null) return new CaptureNotificationText("Purchase to confirm", GENERIC);
        String body = reading.authorisation
            ? "Pending. MariBank is asking you to approve it."
            : "Tap to check it and confirm";
        return new CaptureNotificationText(reading.headline(), body);
    }

    /** The first purchase's notification from one alert. */
    static CaptureNotificationText describe(String packageName, String title, String text) {
        return describe(read(packageName, title, text));
    }

    /** "2 more purchases to confirm", listing up to two that can be read exactly. Null when there are none. */
    static CaptureNotificationText more(List<Reading> rest) {
        if (rest == null || rest.isEmpty()) return null;
        int n = rest.size();
        List<String> lines = new ArrayList<>();
        int unread = 0;
        for (Reading r : rest) {
            if (r == null) unread++;
            else if (lines.size() < 2) lines.add(r.shortLine());
        }
        String body;
        if (lines.isEmpty()) body = "Open Meridian to check them";
        else body = String.join(" · ", lines) + (n > lines.size() ? " · and " + (n - lines.size()) + " more" : "");
        return new CaptureNotificationText(n + " more " + (n == 1 ? "purchase" : "purchases") + " to confirm", body);
    }

    /** After "Not a purchase": "Dismissed", with what it was. */
    static CaptureNotificationText dismissed(Reading reading) {
        return new CaptureNotificationText("Dismissed", reading == null ? "Nothing was added" : reading.doneLine());
    }

    /**
     * Alerts for the same purchase (a bank alert and a Google Wallet alert) arrive
     * within ten minutes with the same amount; they count once, as in the app.
     * Returns the alert indexes of each purchase, in queue order.
     */
    static List<List<Integer>> purchases(List<Reading> readings, List<Long> postedAt) {
        List<List<Integer>> groups = new ArrayList<>();
        boolean[] taken = new boolean[readings.size()];
        for (int i = 0; i < readings.size(); i++) {
            if (taken[i]) continue;
            List<Integer> group = new ArrayList<>();
            group.add(i);
            taken[i] = true;
            Reading r = readings.get(i);
            if (r != null) {
                for (int j = i + 1; j < readings.size(); j++) {
                    if (!taken[j] && r.sameAmount(readings.get(j))
                            && Math.abs(postedAt.get(j) - postedAt.get(i)) <= SAME_PURCHASE_WINDOW_MS) {
                        group.add(j);
                        taken[j] = true;
                    }
                }
            }
            groups.add(group);
        }
        return groups;
    }
}
