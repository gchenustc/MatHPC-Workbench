package cn.hpc.term;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** A single, nonrecursive SFTP enumeration. Matching is literal, never shell/regex. */
final class DirectorySearch {
    static final int SCAN_LIMIT=100_000, MATCH_LIMIT=200;
    private final String needle;
    private final boolean hidden;
    private final ArrayList<Object> entries=Json.array();
    private final Set<String> returned=new HashSet<>();
    private final long start=System.nanoTime();
    private String stop="";
    private int scanned;

    static void validate(String query) {
        if (query==null || query.isEmpty() || query.length()>256 || query.indexOf('/')>=0 || query.indexOf(0)>=0)
            throw new IllegalArgumentException("请输入不含路径分隔符的文件名片段（最长 256 字符）。");
    }

    DirectorySearch(String query,boolean hidden) {
        validate(query);
        this.needle=query.toLowerCase(Locale.ROOT);
        this.hidden=hidden;
    }

    boolean accept(String name,boolean directory,boolean link) {
        if (!stop.isEmpty()) return false;
        if (System.nanoTime()-start>12_000_000_000L) return stop("time");
        if (".".equals(name) || "..".equals(name)) return true;
        // See one additional entry before claiming a count was truncated.
        if (scanned>=SCAN_LIMIT) return stop("scan");
        if (name==null || name.isEmpty() || name.indexOf('/')>=0 || name.indexOf(0)>=0) return stop("invalid");
        scanned++;
        if ((!hidden && name.startsWith(".")) || !name.toLowerCase(Locale.ROOT).contains(needle)) return true;
        if (entries.size()>=MATCH_LIMIT) return stop("matches");
        if (!returned.add(name)) return stop("changed");
        entries.add(Json.object().put("name",name).put("dir",directory).put("link",link));
        return true;
    }

    private boolean stop(String reason) { stop=reason; return false; }

    JsonObject result(String path) {
        return Json.object().put("path",path).put("entries",entries).put("scanned",scanned)
            .put("truncated",!stop.isEmpty()).put("reason",stop);
    }
}
