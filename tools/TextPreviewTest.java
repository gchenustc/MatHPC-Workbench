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

    private static TextPreview.Watch watch(byte[] file,boolean onlyNew,long previousSize,
                                            TextPreview.Watch old)throws Exception {
        return TextPreview.watch((offset,length)->{
            check(offset>=0&&length<=2*TextPreview.PAGE_BYTES&&offset+length<=file.length,"bounded input read");
            return Arrays.copyOfRange(file,(int)offset,(int)offset+length);
        },file.length,onlyNew,previousSize,old==null?0:old.origin,old==null?"":old.proof,false);
    }
    private static void watchChecks()throws Exception {
        byte[] file=utf8("before\n"+"a".repeat(80000));
        var first=watch(file,true,-1,null);
        check(first.status.equals("baseline")&&first.text.isEmpty()&&first.origin==file.length,"new lines start empty");
        var stable=watch(file,true,file.length,first);
        check(stable.delta&&stable.text.isEmpty()&&stable.status.equals("stable"),"unchanged cursor");
        byte[] appended=utf8(new String(file,StandardCharsets.UTF_8)+"\nnew 晶");
        byte[] incomplete=Arrays.copyOf(appended,appended.length-1);
        var partial=watch(incomplete,true,file.length,stable);
        check(partial.delta&&partial.text.equals("\nnew "),"partial last character deferred");
        var finished=watch(appended,true,incomplete.length,partial);
        check(finished.delta&&finished.text.equals("晶")&&finished.page.text.equals("\nnew 晶"),"only the missing character returned");
        var reset=watch(utf8("restart"),true,appended.length,finished);
        check(!reset.delta&&reset.status.equals("truncated")&&reset.text.isEmpty(),"truncation clears append view");
        var replaced=appended.clone();replaced[0]='x';
        check(watch(replaced,true,appended.length,finished).status.equals("replaced"),"rewritten header, matching tail");
        replaced=appended.clone();replaced[file.length+1]='x';
        check(watch(replaced,true,appended.length,finished).status.equals("replaced"),"same-size changed displayed content");
        var gap=watch(Arrays.copyOf(appended,appended.length+TextPreview.PAGE_BYTES+1),true,appended.length,finished);
        check(gap.status.equals("gap")&&gap.text.isEmpty()&&!gap.delta,"gap is not a valid append");
        var large=utf8("ab".repeat(TextPreview.PAGE_BYTES));
        var tail=watch(large,false,-1,null);
        check(!tail.delta&&tail.text.length()==TextPreview.PAGE_BYTES,"normal follow keeps a bounded tail");
        large[large.length-5]='x';
        var fresh=watch(large,false,large.length,tail);
        check(fresh.status.equals("replaced")&&fresh.text.endsWith("xabab"),"regular follow replaces changed bytes");
        var start=watch(new byte[0],true,-1,null);
        byte[] full=utf8("z".repeat(TextPreview.PAGE_BYTES));
        var visible=watch(full,true,0,start);
        var roll=watch(utf8("z".repeat(TextPreview.PAGE_BYTES)+"end"),true,full.length,visible);
        check(!roll.delta&&roll.text.length()==TextPreview.PAGE_BYTES&&roll.text.endsWith("end"),"rolling window replaces, never duplicates");
        try{
            TextPreview.watch((pos,len)->new byte[0],12,true,-1,0,"",false);
            throw new AssertionError("short read must fail");
        }catch(java.io.IOException expected){/* interrupted */}
        System.out.println("PASS: bounded log follow, delta cursor, UTF-8, rotation, growth gap and truncation");
    }
    public static void main(String[] args)throws Exception {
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
        watchChecks();
        System.out.println("PASS: UTF-8 pages, multibyte characters, live tail, EOF and truncated position");
    }
}
