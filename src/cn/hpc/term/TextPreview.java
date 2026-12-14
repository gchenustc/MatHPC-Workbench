package cn.hpc.term;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;

/** Keeps byte-based text pages from decoding halves of the same UTF-8 character. */
final class TextPreview {
    static final int PAGE_BYTES = 64 * 1024;
    static final int LOOKAHEAD = 3;

    private TextPreview() {}

    @FunctionalInterface
    interface Reader { byte[] read(long offset, int length) throws Exception; }

    static final class Watch {
        final Slice page;
        final String status, proof, text;
        final long origin;
        final boolean delta;
        Watch(Slice page, String status, String proof, long origin, Slice previous) {
            this.page=page;
            this.status=status;
            this.proof=proof;
            this.origin=origin;
            delta=previous!=null && previous.offset==page.offset && page.text.startsWith(previous.text);
            text=delta?page.text.substring(previous.text.length()):page.text;
        }
    }

    private static long guard(long size,long origin) {
        // Include the previous visible segment and a seam even when the
        // user has just enabled "new lines" and the segment is empty.
        return Math.max(0,Math.max(size-PAGE_BYTES,Math.min(origin,size-1024)));
    }

    private static byte[] exact(Reader read,long offset,int length)throws Exception {
        if(length==0)return new byte[0];
        byte[] bytes=read.read(offset,length);
        if(bytes.length!=length)throw new IOException("读取时日志发生变化，请重新打开文件。");
        return bytes;
    }

    private static String proof(byte[] head,byte[] bytes,long base,long size,long origin)throws Exception {
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        digest.update(head,0,(int)Math.min(size,256));
        long from=guard(size,origin);
        digest.update(bytes,(int)(from-base),(int)(size-from));
        return Base64.getEncoder().encodeToString(digest.digest());
    }

    private static Slice window(byte[] bytes,long base,long size,long origin){
        long from=Math.max(origin,size-PAGE_BYTES);
        return decode(Arrays.copyOfRange(bytes,(int)(from-base),(int)(size-base)),size,from);
    }

    /** SFTP does not guarantee an inode. Bind a follow cursor to the header
     * and every retained byte. Never merge snapshots across a mismatch.
     * Work is bounded even when the writer grows by many gigabytes. */
    static Watch watch(Reader read,long size,boolean onlyNew,long priorSize,long origin,String previousProof,
                       boolean sameSizeTimeChanged)throws Exception {
        boolean first=priorSize<0;
        if(!first&&(origin<0||origin>priorSize||previousProof.length()!=44))throw new IOException("无效的日志读取位置。");
        if(!onlyNew)origin=0;
        else if(first)origin=size;
        String status=first?"baseline":size<priorSize?"truncated":size-priorSize>PAGE_BYTES?"gap":
            size==priorSize?"stable":"growth";
        boolean compare="growth".equals(status)||"stable".equals(status);
        if(!compare&&onlyNew)origin=size;
        long base=guard(compare?priorSize:size,origin);
        byte[] bytes=exact(read,base,(int)(size-base));
        byte[] head=base==0?bytes:exact(read,0,(int)Math.min(256,size));
        Slice previous=null;
        if(compare){
            String check=proof(head,bytes,base,priorSize,origin);
            if(!check.equals(previousProof)||sameSizeTimeChanged){
                status="replaced";
                if(onlyNew)origin=size;
            }else if(onlyNew)previous=window(bytes,base,priorSize,origin);
        }
        Slice page=window(bytes,base,size,origin);
        return new Watch(page,status,proof(head,bytes,base,size,origin),origin,previous);
    }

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
