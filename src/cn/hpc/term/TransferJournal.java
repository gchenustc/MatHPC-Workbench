package cn.hpc.term;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/**
 * Private, machine-local state. Never part of the portable configuration or the
 * exported SSH profiles. Only an exact transfer id can be resumed or discarded.
 * A checkpoint is a hint: offsets and digests are always rechecked at the endpoints.
 */
final class TransferJournal {
    static final long MINIMUM = 8L * 1024 * 1024;
    static final String UNAVAILABLE = "未找到可恢复的传输记录，请刷新列表";
    private static final String ID = "(?:upload|download)-[0-9a-z]{1,16}-[0-9]{1,19}";
    private final Path dir;
    private final Map<String,Entry> entries = new LinkedHashMap<>();

    static final class Entry {
        final String id, server, remote, local, token, peer, hash, identity;
        final long total, mtime, start;
        final boolean upload, history;
        long done;
        boolean cleanup,marked;
        String detail = "";

        Entry(String id, String server, String remote, String local, String token,
              String peer, String hash, String identity, long total, long mtime, long start, boolean history) {
            this.id=id; this.server=server; this.remote=remote; this.local=local; this.token=token;
            this.peer=peer; this.hash=hash; this.identity=identity;
            this.total=total; this.mtime=mtime; this.start=start;
            this.upload=id.startsWith("upload-"); this.history=history;
        }

        private Entry(Map<String,Object> r) {
            this(Json.opt(r,"id"), Json.opt(r,"server"), Json.opt(r,"remote"), Json.opt(r,"local"),
                    Json.opt(r,"token"), Json.opt(r,"peer"), Json.opt(r,"sha256"), Json.opt(r,"identity"),
                    Json.num(r.get("total")), Json.num(r.get("mtime")), Json.num(r.get("start")), Json.bool(r.get("history")));
            this.done=Json.num(r.get("done"));
            this.cleanup=Json.bool(r.get("cleanup"));
            this.marked=Json.bool(r.get("marked"));
        }

        String name() { return remote.substring(remote.lastIndexOf('/')+1); }
        Path downloadPart() { return Paths.get(local).resolveSibling(".rdt-download-"+token+".part"); }
        String uploadDir() { return remote.substring(0,remote.lastIndexOf('/')+1)+".rdt-write-"+token; }
        String uploadPart() { return uploadDir()+"/content"; }

        void validate() throws IOException {
            Path path=Paths.get(local);
            if (!id.matches(ID) || !token.matches("[a-f0-9]{32}") || server.isBlank() ||
                    !path.isAbsolute() || path.getParent()==null || !path.normalize().equals(path) ||
                    !remote.startsWith("/") || remote.contains("\0") || remote.endsWith("/") ||
                    !peer.matches("[a-f0-9]{64}") || !hash.matches("[a-f0-9]{64}") ||
                    !identity.matches("[a-f0-9]{64}") || total<MINIMUM || done<0 || start<1 ||
                    (upload && !path.getFileName().toString().equals(name())) ||
                    (!upload && path.equals(downloadPart()))) throw new IOException(UNAVAILABLE);
            for (String part:remote.split("/")) if (part.equals(".") || part.equals("..")) throw new IOException(UNAVAILABLE);
        }

        private JsonObject persisted() {
            return Json.object().put("version",1).put("id",id).put("server",server).put("remote",remote)
                    .put("local",local).put("token",token).put("peer",peer).put("sha256",hash).put("identity",identity)
                    .put("total",total).put("mtime",mtime).put("start",start).put("history",history)
                    .put("done",done).put("cleanup",cleanup).put("marked",marked);
        }

        JsonObject paused(){
            JsonObject item=Json.object().put("id",id).put("status","paused").put("method","regular")
                    .put("direction",upload?"upload":"download").put("server",server).put("remote",remote)
                    .put("name",name()).put("path",local).put("total",total).put("done",Math.min(done,total))
                    .put("time",start).put("cleanup",cleanup).put("checkpoint",true).put("sha256",hash);
            if (!detail.isBlank()) item.put("error",detail);
            return item;
        }
    }

    TransferJournal(Store store) {
        dir=Paths.get(store.rootPath(),"data","transfer-checkpoints").toAbsolutePath().normalize();
        if (!Files.isDirectory(dir,LinkOption.NOFOLLOW_LINKS)) return;
        try (DirectoryStream<Path> list=Files.newDirectoryStream(dir,"*.json")) {
            for (Path file:list) {
                try {
                    if (!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS) || Files.size(file)>131072) continue;
                    Map<String,Object> raw=Json.asObj(Json.parse(Files.readString(file,StandardCharsets.UTF_8)));
                    if (Json.num(raw.get("version"))!=1) continue;
                    Entry entry=new Entry(raw); entry.validate();
                    if (file.getFileName().toString().equals(entry.id+".json")) entries.put(entry.id,entry);
                } catch (RuntimeException | IOException ignored) {
                    // Never act on invalid, stale or user-created paths.
                }
            }
        } catch (IOException ignored) {
            // Unavailable storage should not prevent the application from starting.
        }
    }

    synchronized Entry require(String id, String server) throws IOException {
        Entry entry=entries.get(id);
        if (entry==null || !entry.server.equals(server)) throw new IOException(UNAVAILABLE);
        return entry;
    }

    synchronized List<Entry> list() { return new ArrayList<>(entries.values()); }

    synchronized void save(Entry entry) throws IOException {
        entry.validate();
        Files.createDirectories(dir);
        if (!Files.isDirectory(dir,LinkOption.NOFOLLOW_LINKS)) throw new IOException("无法保存续传进度");
        Path path=dir.resolve(entry.id+".json");
        Path tmp=Files.createTempFile(dir,".checkpoint-",".tmp");
        try {
            Files.writeString(tmp,Json.stringify(entry.persisted()),StandardCharsets.UTF_8);
            try { Files.move(tmp,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING); }
            catch (AtomicMoveNotSupportedException e) { Files.move(tmp,path,StandardCopyOption.REPLACE_EXISTING); }
            entries.put(entry.id,entry);
        } finally { Files.deleteIfExists(tmp); }
    }

    synchronized void remove(Entry entry) throws IOException {
        if (entries.get(entry.id)!=entry) return;
        if (!Files.isDirectory(dir,LinkOption.NOFOLLOW_LINKS)) throw new IOException(UNAVAILABLE);
        Files.deleteIfExists(dir.resolve(entry.id+".json"));
        entries.remove(entry.id);
    }
}
