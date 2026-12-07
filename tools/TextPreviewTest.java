package cn.hpc.term;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Isolated byte fixtures with the same window size as the SSH text reader. */
public final class TextPreviewTest {
    private static void check(boolean pass, String reason) {
        if (!pass) throw new AssertionError(reason);
    }

    private static byte[] utf8(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }

    private static TextPreview.Slice page(byte[] bytes, long offset) {
        int start = (int) offset;
        return TextPreview.decode(Arrays.copyOfRange(bytes, start, start + TextPreview.readLength(bytes.length, offset)),
                bytes.length, offset);
    }

    public static void main(String[] args) {
        final int window = TextPreview.PAGE_BYTES;
        for (String character : new String[] {"é", "晶", "🧪"}) {
            for (int before = 1; before < utf8(character).length; before++) {
                String prefix = "a".repeat(window - before);
                byte[] complete = utf8(prefix + character + "温度 300 K\n");
                var first = page(complete, 0);
                var second = page(complete, first.nextOffset);
                check(first.text.equals(prefix + character), "page end includes the whole UTF-8 character");
                check(second.text.equals("温度 300 K\n"), "next page skips the preceding character's continuation bytes");
                check(first.hasNext && !second.hasNext, "the two pages have correct navigation state");
                check(second.pageOffset == window && second.offset == first.offset + first.length, "byte ranges meet exactly");
            }
        }
        byte[] tail = utf8("🧪" + "b".repeat(window - 1));
        long tailOffset = TextPreview.offset(tail.length, "end", null, true);
        check(tailOffset == 3 && page(tail, tailOffset).offset == 4, "a live tail starts on a whole character");
        byte[] partial = Arrays.copyOf(utf8("A晶"), 3);
        var current = page(partial, 0);
        check(current.text.equals("A") && current.length == 1 && !current.hasNext,
                "an incomplete character on a growing file is withheld until a later read");
        check(page(utf8("A晶"), 0).text.equals("A晶"), "the completed character appears on the next read");
        check(TextPreview.offset(10, "offset", 150L, false) == 0, "an old position beyond a truncated file falls back to the tail");
        check(page(new byte[0], 0).text.isEmpty(), "empty file does not require a read");
        System.out.println("PASS: UTF-8 pages, multibyte characters, live tail, EOF and truncated position");
    }
}
