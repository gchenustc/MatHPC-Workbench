package cn.hpc.term;

import java.nio.charset.StandardCharsets;

/** Keeps byte-based text pages from decoding halves of the same UTF-8 character. */
final class TextPreview {
    static final int PAGE_BYTES = 64 * 1024;
    static final int LOOKAHEAD = 3;

    private TextPreview() {}

    static final class Slice {
        final long offset;
        final int length;
        final long pageOffset;
        final long nextOffset;
        final boolean hasNext;
        final String text;

        Slice(long offset, int length, long pageOffset, long nextOffset, boolean hasNext, String text) {
            this.offset = offset;
            this.length = length;
            this.pageOffset = pageOffset;
            this.nextOffset = nextOffset;
            this.hasNext = hasNext;
            this.text = text;
        }
    }

    static long offset(long size, String position, Long savedOffset, boolean follow) {
        if ("start".equals(position)) return 0;
        if (!follow && savedOffset != null) {
            long requested = Math.max(0, savedOffset);
            if (requested < size) return requested;
        }
        return Math.max(0, size - PAGE_BYTES);
    }

    static int readLength(long size, long pageOffset) {
        return (int) Math.min(PAGE_BYTES + LOOKAHEAD, size - pageOffset);
    }

    static Slice decode(byte[] bytes, long size, long pageOffset) {
        int start = 0;
        // A tail or a stored byte offset may start partway through a character.
        while (pageOffset > 0 && start < Math.min(LOOKAHEAD, bytes.length)
                && continuation(bytes[start])) start++;
        int end = Math.min(PAGE_BYTES, bytes.length);
        while (end < bytes.length && end < PAGE_BYTES + LOOKAHEAD && continuation(bytes[end])) end++;
        final boolean hasNext = end < bytes.length || (bytes.length == PAGE_BYTES + LOOKAHEAD && pageOffset + end < size);

        // A running calculation can expose a partial UTF-8 sequence at EOF.
        // Keep complete characters visible and let follow mode pick up the rest.
        if (end > start) {
            int lead = end - 1;
            while (lead >= start && end - lead <= LOOKAHEAD && continuation(bytes[lead])) lead--;
            if (lead >= start && expectedWidth(bytes[lead]) > end - lead) end = lead;
        }
        return new Slice(pageOffset + start, end - start, pageOffset,
                pageOffset + Math.min(PAGE_BYTES, bytes.length), hasNext,
                new String(bytes, start, end - start, StandardCharsets.UTF_8));
    }

    private static boolean continuation(byte value) {
        return (value & 0xc0) == 0x80;
    }

    private static int expectedWidth(byte value) {
        int unsigned = value & 0xff;
        if (unsigned >= 0xc2 && unsigned <= 0xdf) return 2;
        if (unsigned >= 0xe0 && unsigned <= 0xef) return 3;
        if (unsigned >= 0xf0 && unsigned <= 0xf4) return 4;
        return 1;
    }
}
