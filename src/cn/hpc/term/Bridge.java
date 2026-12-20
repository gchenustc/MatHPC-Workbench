package cn.hpc.term;

import com.jcraft.jsch.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BiConsumer;
import java.util.function.Predicate;
import java.util.regex.*;

/** Implements every RPC action. Mirrors HPC-Pocket MainActivity + adds RemoteDrive features + terminal. */
public final class Bridge {
    private final Store store;
    private final Ssh ssh;
    private final String appVersion;
    private final TransferJournal checkpoints;
    private final DirectorySync sync;
    private final Set<String> discarding=ConcurrentHashMap.newKeySet();
    // Interactive requests must not queue behind background polling (job watches, refresh).
    private final ExecutorService worker = Executors.newFixedThreadPool(6, r -> {
        Thread t = new Thread(r, "rdt-worker");
        t.setDaemon(true);
        return t;
    });
    private BiConsumer<String,Object> eventSink = (n, d) -> {};
    private String editServer = "";

    public Bridge(Store store, Ssh ssh) {
        this.store = store;
        this.ssh = ssh;
        this.checkpoints = new TransferJournal(store);
        this.sync = new DirectorySync(ssh);
        this.appVersion = readAppVersion(Paths.get(store.rootPath(), "VERSION"));
    }

    String startupVersion() { return appVersion; }

    private static String readAppVersion(Path file) {
        try {
            String version = Files.readString(file).trim();
            return version.matches("\\d+\\.\\d+\\.\\d+") ? version : "";
        } catch (IOException ignored) {
            return "";
        }
    }
    public void onEvent(BiConsumer<String,Object> sink) { this.eventSink = sink; }
    public void event(String name, Object data) { eventSink.accept(name, data); }
    public void setEditServer(String s) { this.editServer = s; }

    /** Async dispatch, callback via (id, value, error). */
    public void call(String id, String action, String json, Resolver resolver) {
        try {
            if ("cancelAnalysis".equals(action)) { ssh.cancelAnalysis(); resolver.accept(id, Json.object(), null); return; }
            if ("pauseTransfer".equals(action)) {
                RegularTransfer t=regularTransfers.get(Json.opt(Json.parse(json),"id"));
                if (t==null || !t.requestStop(true)) throw new IOException("传输已结束或当前阶段不能暂停");
                resolver.accept(id,Json.object(),null); return;
            }
            if ("cancelUpload".equals(action) || "cancelDownload".equals(action)) {
                String direction = "cancelUpload".equals(action) ? "upload" : "download";
                String transferId = Json.opt(Json.parse(json == null || json.isEmpty() ? "{}" : json), "id");
                if (transferId.isEmpty()) {
                    for (RegularTransfer t : regularTransfers.values()) if (direction.equals(t.direction)) t.requestStop(false);
                } else {
                    RegularTransfer t = regularTransfers.get(transferId);
                    if (t != null && direction.equals(t.direction)) t.requestStop(false);
                }
                resolver.accept(id, Json.object(), null); return;
            }
        } catch (Exception e) { resolver.accept(id, null, friendly(e)); return; }
        worker.submit(() -> {
            try {
                Object r = execute(action, Json.asObj(Json.parse(json == null || json.isEmpty() ? "{}" : json)));
                resolver.accept(id, r == null ? Json.object() : r, null);
            } catch (Exception e) {
                resolver.accept(id, null, friendly(e));
            } catch (Throwable t) {
                // An Error (NoClassDefFoundError, OutOfMemoryError, StackOverflowError…) is
                // not an Exception. Swallowing it used to leave the caller's future pending
                // forever, which is exactly what made whole requests hang until timeout.
                resolver.accept(id, null, "内部错误：" + t.getClass().getSimpleName()
                        + (t.getMessage() == null ? "" : "：" + t.getMessage()));
            }
        });
    }

    public static String friendly(Exception e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        if (m.contains("Auth fail")) return "认证失败。请检查用户名、密码/私钥口令、公钥授权。";
        if (Ssh.isSftpTransportError(e)) return "SFTP 连接已中断。请检查网络或 VPN 后重试。";
        if (m.toLowerCase(Locale.ROOT).contains("timeout") || m.contains("timed out")) return "连接超时。请检查服务器地址、端口及 VPN。";
        if (m.contains("Permission denied") || e instanceof SftpException && ((SftpException) e).id == ChannelSftp.SSH_FX_PERMISSION_DENIED)
            return "当前账号没有访问该目录或文件的权限。";
        if (m.contains("No such file")) return "路径已移动或不存在，请返回上级目录重新定位。";
        if (m.contains("UnknownHost")) return "无法解析服务器地址，请检查网络和主机名。";
        return m;
    }

    private LinkedHashMap<String,Object> state() {
        LinkedHashMap<String,Object> state = store.publicDb(ssh.connectedId(), editServer, true);
        state.put("appVersion", appVersion);
        return state;
    }

    private Object execute(String a, LinkedHashMap<String,Object> p) throws Exception {
        switch (a) {
            case "state": return state();
            case "quit": return Json.object();
            case "notifications": return Json.object();
            case "disconnect": ssh.disconnect(); return state();

            case "saveServer": return saveServer(p);
            case "deleteServer": {
                String id = Json.opt(p, "id");
                LinkedHashMap<String,Object> d = store.db();
                Json.asArr(d.get("servers")).removeIf(o -> Json.opt(o, "id").equals(id));
                for (String key : new String[]{"favorites","recent","templates","watched"})
                    Json.asArr(d.get(key)).removeIf(o -> Json.opt(o, "server").equals(id));
                store.save(); return state();
            }
            case "importKey": {
                String b64 = Json.opt(p, "key");
                if (b64.isEmpty()) throw new Exception("私钥内容为空");
                store.db().put("importedKey", b64);
                try {
                    com.jcraft.jsch.KeyPair kp = com.jcraft.jsch.KeyPair.load(new JSch(), Base64.getDecoder().decode(b64), null);
                    String fp = "SHA256:" + Store.sha256(b64);
                    kp.dispose();
                    event("keyImported", Json.object().put("fingerprint", fp));
                } catch (Exception e) { event("keyImported", Json.object().put("fingerprint", "SHA256:" + Store.sha256(b64))); }
                store.save(); return state();
            }
            case "keyFingerprint": {
                LinkedHashMap<String,Object> s = ssh.server(Json.opt(p, "server"));
                String fp = resolveKeyFingerprint(s);
                if (fp == null) throw new Exception("未配置私钥");
                return Json.object().put("fingerprint", fp);
            }

            case "prewarm": {
                // The first SFTP operation after connecting costs seconds on many clusters
                // (sftp-server start + directory cache warm-up). Do it in the background so
                // the user's first click on 文件 is already fast. Never surfaces errors.
                String srv = Json.opt(p, "server");
                if (srv.isEmpty()) return Json.object().put("ok", false).put("reason", "no-server");
                try {
                    String dir = ssh.warmSftp(srv, channel -> {
                        String home = channel.realpath(".");
                        if (Json.bool(p.get("list"))) listResolved(channel, srv, home, false, false);
                        homeDirs.put(srv, home);
                        return home;
                    });
                    return dir == null ? Json.object().put("ok", false).put("reason", "another-server")
                            : Json.object().put("ok", true).put("path", dir);
                } catch (Exception e) {
                    return Json.object().put("ok", false).put("reason", friendly(e));
                }
            }
            case "homeDir": {
                String srv = Json.opt(p, "server");
                // Resolved once per server per session; SFTP "." is the login directory.
                String cached = homeDirs.get(srv);
                if (cached == null) {
                    cached = ssh.withSftpRead(srv, channel -> channel.realpath("."));
                    homeDirs.put(srv, cached);
                }
                return Json.object().put("path", cached);
            }
            case "list": return list(p);
            case "searchDirectory": return searchDirectory(p);
            case "fileSystemCapacity": return fileSystemCapacity(p);
            case "read": return read(p);
            case "structureRead": return structureRead(p);
            case "structureStat": return structureStat(p);
            case "structureChunk": return structureChunk(p);
            case "structureDigest": return structureDigest(p);
            case "structureClose": return structureClose(p);
            case "structureExportProbe": return structureExport(p,true);
            case "structureExport": return structureExport(p,false);
            case "cp2kCheck": return cp2kCheck(p);
            case "analysisRead": return analysisRead(p);
            case "syncPick": {
                Object chosen=pickPath(Json.object().put("kind","sync"));
                String dir=Json.opt(chosen,"path");
                if(dir.isEmpty())return chosen;
                return sync.local(Paths.get(dir));
            }
            case "syncOpen": case "syncList": case "syncClose": case "syncText": case "syncCancel": case "syncProgress":
            case "syncPreview": case "syncDigest": case "syncDiscard": return sync.action(a,p);
            case "syncApply": {
                try{return sync.action(a,p);}
                finally{synchronized(this){listCache.clear();}}
            }
            case "editorRead": return editorRead(p);
            case "editorSave": return editorSave(p);
            case "fileOperation": return fileOperation(p);
            case "batchDelete": {
                int done = 0; ArrayList<Object> errors = Json.array();
                for (Object o : Json.asArr(p.get("paths"))) {
                    String path = Json.str(o);
                    if (path.isEmpty() || "/".equals(path)) { errors.add(path + "：非法路径"); continue; }
                    try { doDelete(Json.opt(p, "server"), path); done++; }
                    catch (Exception e) { errors.add(path + "：" + e.getMessage()); }
                }
                invalidateListCache(Json.opt(p, "server"));
                return Json.object().put("done", done).put("errors", errors);
            }
            case "batchFavorite": {
                for (Object o : Json.asArr(p.get("paths"))) {
                    String path = Json.str(o);
                    if (path.startsWith("/")) addFavorite(Json.opt(p, "server"), path, basename(path), Json.opt(p, "group"));
                }
                store.save(); return state();
            }
            case "favorite": {
                String srv = Json.opt(p, "server"), path = Json.opt(p, "path");
                ArrayList<Object> f = Json.asArr(store.db().get("favorites"));
                Optional<Object> found = f.stream().filter(o -> Json.opt(o, "server").equals(srv) && Json.opt(o, "path").equals(path)).findFirst();
                if (found.isPresent()) f.remove(found.get());
                else addFavorite(srv, path, Json.opt(p, "name", basename(path)), "");
                store.save(); return state();
            }
            case "editFavorite": {
                for (Object o : Json.asArr(store.db().get("favorites"))) {
                    LinkedHashMap<String,Object> f = Json.asObj(o);
                    if (Json.opt(f, "server").equals(Json.opt(p, "server")) && Json.opt(f, "path").equals(Json.opt(p, "path"))) {
                        for (Map.Entry<String,Object> e : p.entrySet()) if (!"server".equals(e.getKey()) && !"path".equals(e.getKey())) f.put(e.getKey(), e.getValue());
                    }
                }
                store.save(); return state();
            }
            case "favoriteStatus": {
                ArrayList<Object> items = Json.array();
                String connected = ssh.connectedId();
                if (connected == null || connected.isEmpty() || !connected.equals(Json.opt(p, "server")))
                    return Json.object().put("items", items);
                ArrayList<Object> favorites;
                synchronized (store) { favorites = new ArrayList<>(Json.asArr(store.db().get("favorites"))); }
                if (favorites.stream().noneMatch(f -> connected.equals(Json.opt(f, "server"))))
                    return Json.object().put("items", items);
                // Separate channel: a dashboard status request must not interleave with ls/get on the browser's SFTP channel.
                ChannelSftp sftp = transferChannel(connected);
                try {
                    int n = 0;
                    for (Object f : favorites) {
                        if (!connected.equals(ssh.connectedId())) break;
                        if (!connected.equals(Json.opt(f, "server"))) continue;
                        if (n++ >= 30) break;
                        String path = Json.opt(f, "path");
                        LinkedHashMap<String,Object> r = Json.object().put("path", path);
                        try { r.put("modified", (long) sftp.stat(sftpLiteral(path)).getMTime() * 1000); }
                        catch (Exception e) { r.put("error", friendly(e)); }
                        items.add(r);
                    }
                    return Json.object().put("items", items);
                } finally { sftp.disconnect(); }
            }
            case "setHomeOrder": {
                ArrayList<String> allowed = new ArrayList<>(Arrays.asList("jobs","favorites","recent","expiry","downloads","cases"));
                ArrayList<Object> order = Json.asArr(p.get("order"));
                if (order.size() != allowed.size()) throw new Exception("顺序设置无效");
                Set<String> seen = new HashSet<>();
                for (Object o : order) { String s = Json.str(o); if (!allowed.contains(s) || !seen.add(s)) throw new Exception("顺序设置无效"); }
                store.db().put("homeOrder", order); store.save(); return state();
            }

            case "position": {
                String key = Base64.getEncoder().encodeToString((Json.opt(p, "server") + "\n" + Json.opt(p, "path")).getBytes(StandardCharsets.UTF_8));
                Json.asObj(store.db().get("positions")).put(key, Json.object().put("offset", Json.num(p.get("offset"))).put("scroll", Json.num(p.get("scroll"))));
                store.save(); return Json.object();
            }
            case "getPosition": {
                String key = Base64.getEncoder().encodeToString((Json.opt(p, "server") + "\n" + Json.opt(p, "path")).getBytes(StandardCharsets.UTF_8));
                Object v = Json.asObj(store.db().get("positions")).get(key);
                return v == null ? Json.object() : Json.asObj(Json.parse(Json.stringify(v)));
            }
            case "diagnose": return diagnose(Json.opt(p, "server"));
            case "jobs": return Json.object().put("text", execJobs(Json.opt(p, "server"), Json.opt(p, "scheduler"), "jobs"));
            case "jobUsage": return Json.object().put("text",
                    jobUsageCmd(Json.opt(p, "server"), Json.opt(p, "scheduler"),
                            Json.opt(p, "start"), Json.opt(p, "end")));
            case "jobHistory": return Json.object().put("text", execJobs(Json.opt(p, "server"), Json.opt(p, "scheduler"), "history"));
            case "jobDetail": return jobDetail(Json.opt(p, "server"), Json.opt(p, "scheduler"), Json.opt(p, "id"));
            case "restartCase": return restartCase(p,null);
            case "jobCancel": return Json.object().put("text", jobCmd(Json.opt(p, "server"), Json.opt(p, "scheduler"), "cancel", Json.opt(p, "id")));
            case "submitJob": {
                String srv = Json.opt(p, "server"), path = Json.opt(p, "path"), dir = Json.opt(p, "directory");
                if (!path.startsWith("/") || !dir.startsWith("/")) throw new Exception("脚本路径和工作目录必须是绝对路径");
                String text;
                if (Json.bool(p.get("flow"))) {
                    String kind=Json.opt(p,"scheduler");
                    if (!("slurm".equals(kind)||"pbs".equals(kind)) || !path.equals(("/".equals(dir)?"":dir)+"/"+basename(path)) ||
                            path.matches("(?s).*[\\x00-\\x1f].*")) throw new IOException("请核对流程脚本和工作目录。");
                    text=ssh.withSftpRead(srv,ch->{
                        if(!dir.equals(ch.realpath(dir))||!path.equals(ch.realpath(path)))throw new IOException("请核对流程脚本和工作目录。");
                        return editorText(editorBytes(ch,path,ch.lstat(sftpLiteral(path))));
                    });
                } else text = readAll(srv, path, 524288);
                String hash = sha256Text(text);
                if (!hash.equals(Json.opt(p, "hash"))) throw new Exception("脚本内容已变化，请重新核对");
                if(p.containsKey("restart"))restartCase(Json.asObj(p.get("restart")),p);
                String cmd = "cd -- " + Ssh.shellQuote(dir) + " && " + ("pbs".equals(Json.opt(p, "scheduler")) ? "qsub " : "sbatch -- ") + Ssh.shellQuote(path);
                return Json.object().put("text", ssh.exec(srv, cmd));
            }
            case "templateToggle": {
                ArrayList<Object> t = Json.asArr(store.db().get("templates"));
                String srv = Json.opt(p, "server"), path = Json.opt(p, "path");
                Optional<Object> found = t.stream().filter(o -> Json.opt(o, "server").equals(srv) && Json.opt(o, "path").equals(path)).findFirst();
                if (found.isPresent()) t.remove(found.get());
                else { if (!path.startsWith("/")) throw new Exception("模板路径必须绝对"); t.add(Json.object().put("server", srv).put("path", path)); }
                store.save(); return state();
            }
            case "watchJob": {
                String id = Json.opt(p, "id");
                if (!validJobId(id, Json.opt(p, "scheduler"))) throw new Exception("作业号格式无效");
                synchronized (store) {
                    var data = store.db();
                    var current = Json.asArr(data.get("watched"));
                    String srv = Json.opt(p, "server"), scheduler = Json.opt(p, "scheduler", "slurm");
                    Predicate<Object> sameJob = o -> Json.opt(o, "server").equals(srv)
                            && Json.opt(o, "id").equals(id) && Json.opt(o, "scheduler", "slurm").equals(scheduler);
                    boolean ensureWatched = Json.bool(p.get("watch"));
                    if (ensureWatched && current.stream().anyMatch(sameJob)) return state();
                    var updated = new ArrayList<>(current);
                    if (ensureWatched || !updated.removeIf(sameJob)) {
                        String observed=JobObservation.state(Json.opt(p,"observedState"));
                        if (!JobObservation.active(observed,"pbs".equals(scheduler))) observed="";
                        updated.add(Json.object().put("server",srv).put("id",id).put("name",Json.opt(p,"name"))
                            .put("scheduler",scheduler).put("state",observed));
                    }
                    data.put("watched", updated);
                    try { store.save(); }
                    catch (RuntimeException e) { data.put("watched", current); throw e; }
                    return state();
                }
            }
            case "unwatchJob": {
                String srv = Json.opt(p, "server"), id = Json.opt(p, "id"), scheduler = Json.opt(p, "scheduler", "slurm");
                if (srv.isEmpty() || id.isEmpty()) throw new Exception("缺少服务器或作业号");
                synchronized (store) {
                    LinkedHashMap<String,Object> data = store.db();
                    var current = Json.asArr(data.get("watched"));
                    var remaining = new ArrayList<>(current);
                    // The persisted watch is the only source of truth: no scheduler or SSH lookup.
                    if (remaining.removeIf(o -> Json.opt(o, "server").equals(srv) && Json.opt(o, "id").equals(id)
                            && Json.opt(o, "scheduler", "slurm").equals(scheduler))) {
                        data.put("watched", remaining);
                        try { store.save(); }
                        catch (RuntimeException e) { data.put("watched", current); throw e; }
                    }
                    return Json.object().put("watched", Json.parse(Json.stringify(remaining)));
                }
            }
            case "pollWatches": return pollWatches(Json.bool(p.get("background")));
            case "jobNotifications": {
                synchronized(store){
                    store.db().put("jobNotifications",Json.bool(p.get("enabled")));
                    store.save();return state();
                }
            }
            case "jobReceipt": return jobReceipt(Json.opt(p,"server"),Json.opt(p,"scheduler"),Json.opt(p,"id"));
            case "jobObservation": return jobObservation(Json.opt(p,"server"),Json.opt(p,"scheduler"),Json.opt(p,"id")).json();
            case "backgroundJobs": store.db().put("backgroundJobs", Json.bool(p.get("enabled"))); store.save(); return state();

            case "upload": return upload(p);
            case "download": return download(p);
            case "pickPath": return pickPath(p);
            case "uploadPlan": {
                // Which of these names already exist in the target folder? The UI asks the
                // user about conflicts only when there actually are some.
                String srv = Json.opt(p, "server"), dir = Json.opt(p, "dir");
                return ssh.withSftpRead(srv, channel -> {
                    ArrayList<Object> existing = Json.array();
                    for (Object o : Json.asArr(p.get("names"))) {
                        String name = Json.str(o);
                        if (name.isEmpty()) continue;
                        String dest = (dir.endsWith("/") ? dir : dir + "/") + name;
                        if (remoteAttrsIfPresent(channel, dest) != null) existing.add(name);
                    }
                    return Json.object().put("existing", existing).put("dir", dir);
                });
            }
            case "setPassword": {
                // In-memory only for this run; "remember" still controls on-disk storage.
                ssh.setTempSecret(Json.opt(p, "server"), Json.opt(p, "password"));
                return Json.object().put("ok", true);
            }
            case "authStatus": {
                String id = Json.opt(p, "server");
                LinkedHashMap<String,Object> c = ssh.server(id);
                boolean keyMode = "key".equals(Json.opt(c, "mode"));
                boolean has = keyMode
                        || !Json.opt(c, "password").isEmpty()
                        || ssh.hasTempSecret(id);
                return Json.object().put("needPassword", !has)
                        .put("mode", Json.opt(c, "mode"))
                        .put("name", Json.opt(c, "name"));
            }
            case "setDownloadDir": {
                String dir = Json.opt(p, "dir");
                if (!dir.isEmpty()) {
                    Path d = Paths.get(dir);
                    // Create it when asked; a typo still fails loudly below.
                    try { Files.createDirectories(d); } catch (Exception ignored) {}
                    if (!Files.isDirectory(d)) throw new Exception("无法使用该目录：" + dir);
                }
                store.db().put("downloadDir", dir); store.save();
                return state();
            }
            case "downloadHistoryClear":
            case "uploadHistoryClear": {
                store.clearTransferHistory(a.equals("downloadHistoryClear") ? "downloadHistory" : "uploadHistory");
                return state();
            }
            case "transferHistorySnapshot":
                return store.transferHistorySnapshot();
            case "transferSnapshot":
                return transferSnapshot();
            case "revealPath": {
                // Open the containing folder in Explorer; ignore failures (no shell).
                String target = Json.opt(p, "path");
                try {
                    if (Files.exists(Paths.get(target))) new ProcessBuilder("explorer.exe", "/select,", target).start();
                    else new ProcessBuilder("explorer.exe", Paths.get(target).getParent().toString()).start();
                } catch (Exception ignored) {}
                return Json.object().put("ok", true);
            }
            case "batchDownload": return batchDownload(p);
            case "resumeTransfer": return resumeTransfer(p);
            case "discardTransfer": return discardTransfer(p);
            case "saveChart": {
                String data = Json.opt(p, "data");
                if (!data.startsWith("data:image/png;base64,") || data.length() > 5 * 1024 * 1024) throw new Exception("图表数据无效或超过 5 MB");
                Path out = Paths.get(System.getProperty("user.home"), "Desktop", "HPC-chart-" + System.currentTimeMillis() + ".png");
                Files.write(out, Base64.getDecoder().decode(data.substring("data:image/png;base64,".length())));
                event("notice", "图表已保存：" + out); return Json.object();
            }

            // ---- RemoteDrive integration ----
            case "rdHistory": return Json.object().put("items", store.history());
            case "rdClearHistory": store.clearHistory(); return Json.object();
            case "rdExportSshConfig": return exportSshConfig(p);
            case "rdSettings": return remoteDriveSettings();

            case "exportBackup": return exportBackup(p);
            case "importBackup": return importBackup(p);

            // ---- terminal (real PTY) ----
            case "ptyOpen": {
                String srv = Json.opt(p, "server");
                String dir = Json.opt(p, "directory");
                ssh.openPty(srv, dir);
                // Give the shell a moment to paint its prompt.
                long until = System.currentTimeMillis() + 1200;
                StringBuilder first = new StringBuilder();
                while (System.currentTimeMillis() < until) {
                    String chunk = ssh.readPty();
                    if (chunk != null && !chunk.isEmpty()) first.append(chunk);
                    else if (first.length() > 0) break;
                    Thread.sleep(20);
                }
                return Json.object().put("data", first.toString()).put("seq", ssh.ptySeq());
            }
            case "ptyInput": {
                String srv = Json.opt(p, "server");
                ssh.writePty(srv, Json.opt(p, "data"));
                return Json.object();
            }
            case "ptyRead": {
                String data = ssh.readPty();
                return Json.object().put("data", data).put("seq", ssh.ptySeq()).put("alive", ssh.ptyReadable());
            }
            case "ptyTail": {
                int chars = (int) Json.num(p.get("chars"));
                if (chars <= 0 || chars > 200000) chars = 60000;
                return Json.object().put("data", ssh.ptyTail(chars)).put("alive", ssh.ptyAlive());
            }
            case "ptyResize": {
                ssh.resizePty((int) Json.num(p.get("cols")), (int) Json.num(p.get("rows")));
                return Json.object();
            }
            case "ptyCwd":
            case "ptySetCwd": {
                synchronized (ssh) {
                    if ("ptySetCwd".equals(a)) {
                        String server=Json.opt(p, "server");
                        if (ssh.ptyAlive() && !server.isEmpty() && server.equals(ssh.ptyServerId())) {
                            // An independent exec("pwd") returns a different shell's
                            // initial directory. Leave unresolved paths unknown.
                            ssh.setPtyCwd(Json.opt(p, "cwd"));
                        }
                    }
                    return Json.object().put("cwd", ssh.ptyCwd()).put("reported", ssh.ptyReportsCwd())
                            .put("alive", ssh.ptyAlive()).put("server", ssh.ptyServerId());
                }
            }
            case "ptyClose": {
                ssh.closePty();
                return Json.object();
            }

            case "terminalExec": {
                String cmd = Json.opt(p, "command");
                String dir = Json.opt(p, "directory");
                long timeout = Json.num(p.get("timeout"));
                if (timeout <= 0) timeout = 120000;
                String full = dir.isEmpty() ? cmd : "cd -- " + Ssh.shellQuote(dir) + " && " + cmd;
                long started = System.currentTimeMillis();
                String text = ssh.exec(Json.opt(p, "server"), full, timeout);
                return Json.object().put("text", text).put("cwd", dir)
                        .put("elapsed", System.currentTimeMillis() - started);
            }
            case "terminalCd": {
                String path = Json.opt(p, "path", "/");
                if (!path.startsWith("/")) throw new Exception("目录必须是绝对路径");
                ssh.withSftpRead(Json.opt(p, "server"), channel -> channel.stat(path));
                return Json.object().put("path", path);
            }
            case "terminalOpen": return openTerminal(p);
            case "uploadData": return uploadData(p);

            default: throw new Exception("未知操作：" + a);
        }
    }

    /** Resolve a server's private key fingerprint from stored content, a key file path, or the imported key. */
    private String resolveKeyFingerprint(LinkedHashMap<String,Object> s) {
        String key = Json.opt(s, "key");
        if (!key.isEmpty()) return "SHA256:" + Store.sha256(key);
        String path = Json.opt(s, "keyPath");
        if (path.isEmpty()) path = Json.opt(s, "rdKeyPath");
        if (!path.isEmpty()) {
            try {
                if (!Files.exists(Paths.get(path))) return "文件不存在: " + path;
                byte[] bytes = Files.readAllBytes(Paths.get(path));
                return "SHA256:" + Store.sha256(Base64.getEncoder().encodeToString(bytes));
            } catch (Exception e) { return "读取失败: " + e.getMessage(); }
        }
        String imp = Json.opt(store.db(), "importedKey");
        return imp.isEmpty() ? null : "SHA256:" + Store.sha256(imp);
    }

    /** Resolve a server's private key bytes from stored content or a key file path. */
    private String resolveKeyBytes(LinkedHashMap<String,Object> s) throws Exception {
        String key = Json.opt(s, "key");
        if (!key.isEmpty()) return key;
        String path = Json.opt(s, "keyPath");
        if (path.isEmpty()) path = Json.opt(s, "rdKeyPath");
        if (path.isEmpty()) return Json.opt(store.db(), "importedKey");
        if (!Files.exists(Paths.get(path))) throw new Exception("私钥文件不存在: " + path);
        return Base64.getEncoder().encodeToString(Files.readAllBytes(Paths.get(path)));
    }

    private LinkedHashMap<String,Object> saveServer(LinkedHashMap<String,Object> p) throws Exception {
        String id = Json.opt(p, "id");
        if (id.isEmpty()) id = UUID.randomUUID().toString().replace("-", "");
        String host = Json.opt(p, "host").trim(), user = Json.opt(p, "user").trim();
        int port = (int) Json.num(p.get("port"));
        if (host.isEmpty() || user.isEmpty()) throw new Exception("请填写地址与用户名");
        if (port < 1 || port > 65535) throw new Exception("端口无效");
        LinkedHashMap<String,Object> s = Json.object();
        s.put("id", id); s.put("name", Json.opt(p, "name", host)); s.put("host", host); s.put("port", port); s.put("user", user);
        s.put("mode", "key".equals(Json.opt(p, "mode")) ? "key" : "password");
        s.put("password", Json.opt(p, "password")); s.put("remember", Json.bool(p.get("remember")));
        String key = Json.opt(p, "key");
        if (key.isEmpty() && Json.bool(p.get("useImported"))) key = Json.opt(store.db(), "importedKey");
        s.put("key", key);
        // A key FILE PATH chosen by the user (new desktop capability). Kept separate from
        // the imported-content key so either source works; content wins when both exist.
        s.put("keyPath", Json.opt(p, "keyPath").trim());
        s.put("start", Json.opt(p, "start", "/"));
        s.put("reminderDays", Json.opt(p, "reminderDays", "7,1,0"));
        s.put("expires", Json.num(p.get("expires"))); s.put("stopExpired", Json.bool(p.get("stopExpired")));
        // A key-mode server needs one usable key source: stored content, a chosen file,
        // an imported key, or the RemoteDrive-imported path it already carries.
        if ("key".equals(Json.opt(s, "mode"))) {
            String fp = resolveKeyFingerprint(s);
            if (fp == null) throw new Exception("请先选择私钥文件或私钥路径");
        }
        // verify connection
        Session test = ssh.newSession(s);
        try { ChannelSftp t = (ChannelSftp) test.openChannel("sftp"); t.connect(15000); t.stat(Json.opt(s, "start", "/")); t.disconnect(); }
        finally { test.disconnect(); }
        ArrayList<Object> servers = Json.asArr(store.db().get("servers"));
        final String finalId = id;
        servers.removeIf(o -> Json.opt(o, "id").equals(finalId));
        servers.add(s);
        if (!Json.bool(p.get("remember"))) { s.remove("password"); s.remove("key"); }
        else ssh.setTempSecret(id, Json.opt(p, "password"));
        store.save();
        return state();
    }

    private void addFavorite(String srv, String path, String name, String group) {
        LinkedHashMap<String,Object> f = Json.object();
        f.put("server", srv); f.put("path", path); f.put("name", name); f.put("pinned", false);
        f.put("group", group); f.put("color", ""); f.put("note", ""); f.put("log", ""); f.put("logs", "");
        Json.asArr(store.db().get("favorites")).add(f);
    }

    private final Map<String,String> homeDirs = new ConcurrentHashMap<>();

    /** Short-lived directory cache: walking into and out of folders should feel instant. */
    private static final long LIST_TTL_MS = 5000;
    private static final int LIST_CACHE_MAX = 24;
    private static final class DirEntry {
        final Object entries; final boolean truncated; final long at;
        DirEntry(Object entries, boolean truncated) { this.entries = entries; this.truncated = truncated; this.at = System.currentTimeMillis(); }
        boolean fresh() { return System.currentTimeMillis() - at < LIST_TTL_MS; }
    }
    private final LinkedHashMap<String,DirEntry> listCache =
            new LinkedHashMap<>(32, 0.75f, true) {
                @Override protected boolean removeEldestEntry(Map.Entry<String,DirEntry> e) { return size() > LIST_CACHE_MAX; }
            };

    /** Drop cached listings for a server (after any write that can change a directory). */
    private synchronized void invalidateListCache(String srv) {
        if (srv == null || srv.isEmpty()) { listCache.clear(); return; }
        listCache.keySet().removeIf(k -> k.startsWith(srv + "\u0000"));
    }

    private LinkedHashMap<String,Object> list(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), path = Json.opt(p, "path", "/");
        boolean noCache = Json.bool(p.get("nocache"));
        boolean remember = !Json.bool(p.get("noRecent"));
        return ssh.withSftpRead(srv, channel -> listResolved(channel, srv, channel.realpath(path), noCache, remember));
    }

    // This is an explicit read, not a larger listing. Never put a filtered result
    // in listCache: later folder actions require the original directory scope.
    private Object searchDirectory(LinkedHashMap<String,Object> p) throws Exception {
        String server=Json.opt(p,"server"), path=Json.opt(p,"path");
        if (!path.startsWith("/") || path.indexOf(0)>=0) throw new IOException("目录搜索需要已解析的绝对路径。");
        String query=Json.opt(p,"query");
        boolean hidden=Json.bool(p.get("hidden"));
        DirectorySearch.validate(query);
        return ssh.withSftpRead(server, channel -> {
            String full=channel.realpath(path);
            if (!path.equals(full) || !channel.stat(sftpLiteral(full)).isDir())
                throw new IOException("目录路径已变化，请刷新后再搜索。");
            DirectorySearch scan=new DirectorySearch(query,hidden);
            channel.ls(sftpLiteral(full), (ChannelSftp.LsEntrySelector) entry -> {
                SftpATTRS attrs=entry.getAttrs();
                return scan.accept(entry.getFilename(),attrs.isDir(),attrs.isLink())
                    ? ChannelSftp.LsEntrySelector.CONTINUE : ChannelSftp.LsEntrySelector.BREAK;
            });
            return scan.result(full);
        });
    }

    private static final Pattern DF_ROW = Pattern.compile("^.+?\\s+(\\d+)\\s+(\\d+)\\s+-?\\d+\\s+(?:-?\\d+%|-)\\s+.+$");

    private Object fileSystemCapacity(LinkedHashMap<String,Object> p) throws Exception {
        String server = Json.opt(p, "server"), path = Json.opt(p, "path");
        if (!path.startsWith("/") || path.indexOf(0) >= 0) throw new IOException("容量查询需要已解析的绝对目录。");
        String report = ssh.exec(server, "LC_ALL=C df -Pk " + Ssh.shellQuote(path), 7000);
        for (String line : report.split("\\R")) {
            Matcher row = DF_ROW.matcher(line);
            if (!row.matches()) continue;
            long total = Math.multiplyExact(Long.parseLong(row.group(1)), 1024L);
            long used = Math.multiplyExact(Long.parseLong(row.group(2)), 1024L);
            if (total > 0) return Json.object().put("used", used).put("total", total);
        }
        return Json.object();
    }

    private LinkedHashMap<String,Object> listResolved(ChannelSftp sftp, String srv, String full,
                                                     boolean noCache, boolean remember) throws Exception {
        String cacheKey = srv + "\u0000" + full;
        if (!noCache) {
            synchronized (this) {
                DirEntry hit = listCache.get(cacheKey);
                if (hit != null && hit.fresh()) {
                    if (remember) recent(srv, full, true);
                    return Json.object().put("path", full).put("entries", hit.entries).put("truncated", hit.truncated);
                }
            }
        }
        SftpATTRS attr = sftp.stat(full);
        if (!attr.isDir()) {
            if (remember) recent(srv, full, false);
            return Json.object().put("file", full);
        }
        ArrayList<Object> entries = Json.array();
        final boolean[] truncated = {false};
        sftp.ls(full, (ChannelSftp.LsEntrySelector) e -> {
            String name = e.getFilename();
            if (".".equals(name) || "..".equals(name)) return 0;
            if (entries.size() >= 20000) { truncated[0] = true; return 1; }
            SftpATTRS a = e.getAttrs();
            LinkedHashMap<String,Object> r = Json.object();
            r.put("name", name); r.put("dir", a.isDir()); r.put("link", a.isLink());
            r.put("size", a.getSize()); r.put("modified", (long) a.getMTime() * 1000);
            entries.add(r); return 0;
        });
        synchronized (this) { listCache.put(cacheKey, new DirEntry(entries, truncated[0])); }
        if (remember) recent(srv, full, true);
        // Deliberately no full-state payload here: serialising the whole db on every
        // directory listing was the dominant cost of opening a folder.
        return Json.object().put("path", full).put("entries", entries).put("truncated", truncated[0]);
    }

    private void recent(String srv, String path, boolean dir) {
        synchronized (store) {
            ArrayList<Object> r = Json.asArr(store.db().get("recent"));
            r.removeIf(o -> Json.opt(o, "server").equals(srv) && Json.opt(o, "path").equals(path));
            r.add(0, Json.object().put("server", srv).put("path", path).put("dir", dir));
            while (r.size() > 15) r.remove(r.size() - 1);
            store.saveSoon();
        }
    }

    // Bounded snapshot: never run a simulation input or follow directives inside it.
    private static final int STRUCTURE_LIMIT = 64 * 1024 * 1024;
    private static final int STRUCTURE_CHUNK_LIMIT = 1024 * 1024;
    private static final int NATIVE_DRAG_LIMIT = 256 * 1024 * 1024;
    static final int NATIVE_DRAG_RANGE_LIMIT = 512 * 1024;
    private static final long STRUCTURE_SOURCE_IDLE_MS = 10 * 60 * 1000L;
    private final LinkedHashMap<String, StructureSource> structureSources = new LinkedHashMap<>();
    private static final class StructureSource {
        final String server, path;
        final long size;
        final int mtime;
        final boolean allowLiveRead;
        final ChannelSftp channel;
        long lastAccess;
        int readers;
        volatile boolean retired;
        StructureSource(String server, String path, SftpATTRS attrs, ChannelSftp channel, boolean allowLiveRead) {
            this.server=server; this.path=path; this.size=attrs.getSize(); this.mtime=attrs.getMTime(); this.channel=channel; this.lastAccess=System.currentTimeMillis();
            this.allowLiveRead=allowLiveRead;
        }
        void close() { try { channel.disconnect(); } catch (Exception ignored) {} }
    }
    private static final String STRUCTURE_SOURCE_ID = "^[a-f0-9]{64}$";

    private synchronized void cleanupStructureSources() throws IOException {
        long now = System.currentTimeMillis();
        java.util.Iterator<Map.Entry<String,StructureSource>> it = structureSources.entrySet().iterator();
        while (it.hasNext()) {
            StructureSource src = it.next().getValue();
            if (src.readers == 0 && now - src.lastAccess > STRUCTURE_SOURCE_IDLE_MS) {
                it.remove();
                src.close();
            }
        }
        if (structureSources.size() < 4) return;
        Map.Entry<String,StructureSource> oldest = null;
        for (Map.Entry<String,StructureSource> candidate : structureSources.entrySet()) {
            StructureSource src = candidate.getValue();
            if (src.readers == 0 && (oldest == null || src.lastAccess < oldest.getValue().lastAccess)) oldest = candidate;
        }
        if (oldest == null) throw new IOException("当前有多个结构正在读取，请稍后再打开");
        closeStructureSource(oldest.getKey());
    }
    private synchronized void closeStructureSource(String id) {
        StructureSource src=structureSources.remove(id);
        if (src == null) return;
        src.retired = true;
        if (src.readers == 0) src.close();
    }

    private static void validateRemoteRead(String server, String path) throws IOException {
        if (server.isEmpty() || !path.startsWith("/") || path.indexOf('\0') >= 0)
            throw new IOException("请选择服务器上的普通文件");
    }

    private Object structureStat(LinkedHashMap<String,Object> p) throws Exception {
        String server = Json.opt(p, "server"), path = Json.opt(p, "path");
        validateRemoteRead(server, path);
        ChannelSftp channel = transferChannel(server);
        String token=UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "");
        boolean installed=false;
        try {
            SftpATTRS attrs = channel.stat(sftpLiteral(path));
            if (!attrs.isReg()) throw new IOException("只支持普通文件");
            boolean allowLiveRead=Json.bool(p.get("cp2kLive")) || Json.bool(p.get("lammpsLive"));
            synchronized(this) { cleanupStructureSources(); structureSources.put(token, new StructureSource(server,path,attrs,channel,allowLiveRead)); installed=true; }
            if (!Json.bool(p.get("noRecent"))) recent(server, path, false);
            return Json.object().put("source", token).put("size", attrs.getSize()).put("mtime", attrs.getMTime());
        } finally { if(!installed) channel.disconnect(); }
    }
    private synchronized StructureSource acquireStructureSource(String token, String server, String path, long size, int mtime) throws IOException {
        if(!token.matches(STRUCTURE_SOURCE_ID)) throw new IOException("结构读取会话无效，请重新打开文件");
        StructureSource src=structureSources.get(token);
        if(src==null) throw new IOException("结构读取会话已过期，请重新打开文件");
        if (!src.server.equals(server) || !src.path.equals(path)) throw new IOException("结构读取会话与请求文件不匹配");
        if (src.size != size || src.mtime != mtime) throw new IOException("轨迹源文件已变化，请重新打开后再读取");
        src.readers++;
        src.lastAccess = System.currentTimeMillis();
        return src;
    }
    private synchronized void releaseStructureSource(StructureSource src) {
        src.lastAccess = System.currentTimeMillis();
        if (--src.readers == 0 && src.retired) src.close();
    }

    private Object structureChunk(LinkedHashMap<String,Object> p) throws Exception {
        String token=Json.opt(p,"source"), server = Json.opt(p, "server"), path = Json.opt(p, "path");
        validateRemoteRead(server, path);
        long offset = Long.parseLong(Json.opt(p, "offset")), size = Long.parseLong(Json.opt(p, "size"));
        int length = Integer.parseInt(Json.opt(p, "length")), mtime = Integer.parseInt(Json.opt(p, "mtime"));
        if (length < 1 || length > STRUCTURE_CHUNK_LIMIT || size < length || offset < 0 || offset > size - length)
            throw new IOException("无效的结构文件读取区间");
        StructureSource src = acquireStructureSource(token, server, path, size, mtime);
        boolean appendable = Json.bool(p.get("allowGrowth")) && (src.allowLiveRead || basename(path).matches("(?i)(?:OUTCAR|XDATCAR)(?:[._-].*)?|.*\\.xdatcar"));
        byte[] bytes;
        try {
            // A JSch SFTP channel has one protocol stream. Index reads and frame seeks must not interleave on it.
            synchronized (src) {
                if (src.retired || !src.channel.isConnected())
                    throw new IOException("结构读取会话已过期，请重新打开文件");
                String literal = sftpLiteral(path);
                try {
                    assertStructureVersion(src.channel.stat(literal),size,mtime,appendable);
                    bytes = readAt(src.channel,literal,offset,length);
                    assertStructureVersion(src.channel.stat(literal),size,mtime,appendable);
                } catch (SftpException e) {
                    closeStructureSource(token);
                    throw new IOException("结构读取会话已过期，请重新打开文件", e);
                }
                if (bytes.length != length) throw new IOException("轨迹读取不完整，请重新打开");
            }
        } finally {
            releaseStructureSource(src);
        }
        return Json.object().put("base64",Base64.getEncoder().encodeToString(bytes));
    }

    // Hash just the requested, already indexed prefix on the host. A shell or
    // utility unavailable on an SFTP-only system triggers block verification.
    private Object structureDigest(LinkedHashMap<String,Object> p) throws Exception {
        String token=Json.opt(p,"source"), server=Json.opt(p,"server"), path=Json.opt(p,"path");
        validateRemoteRead(server,path);
        long size=Long.parseLong(Json.opt(p,"size")), length=Long.parseLong(Json.opt(p,"length"));
        int mtime=Integer.parseInt(Json.opt(p,"mtime"));
        if (length<1 || length>size) throw new IOException("无效的结构文件读取区间");
        StructureSource src=acquireStructureSource(token,server,path,size,mtime);
        try {
            boolean appendable=Json.bool(p.get("allowGrowth")) && (src.allowLiveRead ||
                    basename(path).matches("(?i)(?:OUTCAR|XDATCAR)(?:[._-].*)?|.*\\.xdatcar"));
            String literal=sftpLiteral(path);
            synchronized (src) {
                assertStructureVersion(src.channel.stat(literal),size,mtime,appendable);
            }
            // Use positional parameters even for paths containing quotes and newlines.
            String cmd="bash -o pipefail -c 'head -c \"$1\" < \"$2\" | sha256sum' rdt-digest " +
                    length + " " + Ssh.shellQuote(path);
            String report=ssh.exec(server,cmd,45000);
            synchronized (src) {
                assertStructureVersion(src.channel.stat(literal),size,mtime,appendable);
            }
            Matcher hash=Pattern.compile("(?m)^([a-f0-9]{64})  -\\r?$").matcher(report);
            return hash.find() ? Json.object().put("hash",hash.group(1)) : Json.object();
        } finally {
            releaseStructureSource(src);
        }
    }

    private Object structureClose(LinkedHashMap<String,Object> p) {
        closeStructureSource(Json.opt(p,"source"));
        return Json.object().put("closed",true);
    }

    private static void assertStructureVersion(SftpATTRS attrs, long size, int mtime, boolean appendable) throws IOException {
        boolean original = attrs.getSize() == size && attrs.getMTime() == mtime;
        boolean grew = appendable && attrs.getSize() > size && attrs.getMTime() >= mtime;
        if (!attrs.isReg() || !(original || grew)) throw new IOException("轨迹源文件已变化，请重新打开后再读取");
    }

    // Only the authenticated Electron main process can request this read. No local path or write RPC.
    void nativeDragContent(String server, String path, java.util.function.LongFunction<OutputStream> target) throws Exception {
        validateRemoteRead(server, path);
        ChannelSftp channel = transferChannel(server);
        try {
            String literal = sftpLiteral(path);
            SftpATTRS attrs = channel.lstat(literal);
            long size = attrs.getSize();
            if (!attrs.isReg() || size < 0 || size > NATIVE_DRAG_LIMIT)
                throw new IOException("拖出缓存仅支持不超过 256 MiB 的普通文件，请使用另存为");
            try (InputStream in = channel.get(literal)) {
                OutputStream out = target.apply(size);
                byte[] buffer = new byte[64 * 1024];
                for (long remaining = size; remaining > 0;) {
                    int count = in.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (count < 0) throw new IOException("远程文件在传输期间被截短");
                    out.write(buffer, 0, count);
                    remaining -= count;
                }
                out.flush();
            }
        } finally { channel.disconnect(); }
    }

    byte[] nativeDragRange(String server, String path, long size, int mtime, long offset, int length) throws Exception {
        validateRemoteRead(server, path);
        if (size < 0 || size > 9_007_199_254_740_991L || length < 0 || length > NATIVE_DRAG_RANGE_LIMIT
                || (length == 0 && size != 0) || offset < 0 || offset > size - length)
            throw new IOException("无效的拖出文件区间");
        String literal = sftpLiteral(path);
        ChannelSftp channel = transferChannel(server);
        try {
            assertDragVersion(channel.lstat(literal), size, mtime);
            if (length == 0) return new byte[0];
            byte[] bytes = readAt(channel, literal, offset, length);
            assertDragVersion(channel.lstat(literal), size, mtime);
            if (bytes.length != length) throw new EOFException("远程文件在读取期间被截短");
            return bytes;
        } finally { channel.disconnect(); }
    }

    private static void assertDragVersion(SftpATTRS attrs, long size, int mtime) throws IOException {
        if (!attrs.isReg() || attrs.getSize() != size || attrs.getMTime() != mtime)
            throw new IOException("远程文件已变化，请刷新列表后重试");
    }
    private Object structureRead(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), source = Json.opt(p, "path");
        if (srv.isEmpty() || !source.startsWith("/") || source.indexOf('\0') >= 0)
            throw new IOException("请选择服务器上的结构文件");
        ChannelSftp channel = transferChannel(srv);
        try {
            String literal = sftpLiteral(source);
            SftpATTRS attrs = channel.stat(literal);
            if (!attrs.isReg()) throw new IOException("只支持普通文件");
            if (attrs.getSize() > STRUCTURE_LIMIT) throw new IOException("单体结构文本读取上限为 64 MiB；XDATCAR、XYZ 和 LAMMPS dump 轨迹可分段打开");
            byte[] data = readAllBytes(channel, literal, STRUCTURE_LIMIT);
            String text = StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(data)).toString();
            if (text.indexOf('\0') >= 0) throw new IOException("当前只支持文本结构和轨迹");
            recent(srv, source, false);
            return Json.object().put("text", text).put("size", data.length).put("mtime", (long) attrs.getMTime());
        } finally { channel.disconnect(); }
    }

    private Object structureExport(LinkedHashMap<String,Object> p, boolean probe) throws Exception {
        StructureExport request = new StructureExport(p,probe,STRUCTURE_LIMIT);
        ChannelSftp channel = transferChannel(request.server);
        try {
            JsonObject result = request.execute(channel,TransferChecks.peer(channel));
            if (!probe) invalidateListCache(request.server);
            return result;
        } finally { channel.disconnect(); }
    }

    private Object cp2kLab(String server, String directory, LinkedHashMap<String,Object> p) throws Exception {
        String task = Json.opt(p, "labTask");
        if (!(task.equals("profile") || task.equals("preflight") || task.equals("compare")))
            throw new IOException("远程仅允许参数表、预检和有效输入对照");
        java.nio.file.Path helper = java.nio.file.Paths.get(store.rootPath(), "web", "structure", "cp2k-lab-runner.mjs");
        if (!java.nio.file.Files.isRegularFile(helper)) helper = java.nio.file.Paths.get("web", "structure", "cp2k-lab-runner.mjs");
        String code = java.nio.file.Files.readString(helper).replace("\r\n", "\n");
        int begin = code.indexOf("# WB_CP2K_START\n"), end = code.indexOf("\n# WB_CP2K_END");
        if (begin < 0 || end <= begin) throw new IOException("CP2K helper unavailable");
        // Never forward the server id or unrelated RPC fields to the temporary file.
        LinkedHashMap<String,Object> body = new LinkedHashMap<>();
        for (String key : new String[]{"labTask","directory","executable","dataDirectory","text","original","libraryChecks","dependencies"})
            if (p.containsKey(key)) body.put(key,p.get(key));
        byte[] data = Json.stringify(body).getBytes(StandardCharsets.UTF_8);
        if (data.length > 6 * 1024 * 1024) throw new IOException("CP2K request exceeds 6 MiB");
        ChannelSftp channel = transferChannel(server);
        String staging = null;
        try {
            String dir = directory + (directory.endsWith("/") ? "" : "/") + ".rdt-cp2k-lab-" + UUID.randomUUID();
            channel.mkdir(dir);
            staging = dir;
            channel.chmod(0700,sftpLiteral(dir));
            String file = dir + "/request.json";
            channel.put(new ByteArrayInputStream(data),sftpLiteral(file));
            String command = "python3 -I -c " + Ssh.shellQuote(code.substring(begin,end)) + " " + Ssh.shellQuote(file);
            String answer = ssh.exec(server,command,55000).trim();
            if (!answer.startsWith("{")) throw new IOException("需要目标机器上的 Python 3 和 CP2K 程序");
            return Json.parse(answer);
        } finally {
            if (staging != null) {
                try { channel.rm(sftpLiteral(staging + "/request.json")); } catch (SftpException ignored) {}
                try { channel.rmdir(sftpLiteral(staging)); } catch (SftpException ignored) {}
            }
            channel.disconnect();
        }
    }

    private Object cp2kCheck(LinkedHashMap<String,Object> p) throws Exception {
        String server = Json.opt(p, "server"), directory = Json.opt(p, "directory");
        String executable = Json.opt(p, "executable"), data = Json.opt(p, "dataDirectory");
        String input = Json.opt(p, "existingInput"), text = Json.opt(p, "text");
        if (server.isEmpty() || !directory.startsWith("/") || directory.matches("(?s).*[\\p{Cntrl}].*")
                || !executable.matches("(?:/[^\\p{Cntrl}]+|[a-zA-Z0-9][a-zA-Z0-9_.+-]*)")
                || (!data.isEmpty() && (!data.startsWith("/") || data.matches("(?s).*[\\p{Cntrl}].*"))))
            throw new IOException("请选择服务器目录和有效的 CP2K 程序路径");
        if (!Json.opt(p, "labTask").isEmpty()) return cp2kLab(server,directory,p);
        if (!input.isEmpty() && (!input.startsWith("/") || input.matches("(?s).*[\\p{Cntrl}].*") || !text.isEmpty()))
            throw new IOException("无效的 CP2K 源路径");
        String libraryCommands = Cp2kLibraryProbe.commands(p.get("libraryChecks"), store.rootPath());
        String staging = null;
        ChannelSftp channel = transferChannel(server);
        try {
            if (!channel.stat(sftpLiteral(directory)).isDir()) throw new IOException("目标工作路径需要是目录");
            if (input.isEmpty()) {
                byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
                if (bytes.length == 0 || bytes.length > 12 * 1024 * 1024 || text.indexOf('\0') >= 0)
                    throw new IOException("语法检查的输入大小上限为 12 MiB");
                String temporary = directory + (directory.endsWith("/") ? "" : "/") + ".rdt-cp2k-check-" + UUID.randomUUID();
                channel.mkdir(temporary);
                staging = temporary;
                input = staging + "/input.inp";
                channel.put(new ByteArrayInputStream(bytes), sftpLiteral(input));
            } else if (!channel.stat(sftpLiteral(input)).isReg()) {
                throw new IOException("请选择服务器上的 CP2K 输入文件");
            }
            String prefix = "cd -- " + Ssh.shellQuote(directory) + " || exit 2; ulimit -c 0; export OMP_NUM_THREADS=1; ";
            if (!data.isEmpty()) prefix += "export CP2K_DATA_DIR=" + Ssh.shellQuote(data) + "; ";
            String command = Ssh.shellQuote(executable);
            StringBuilder script = new StringBuilder(prefix);
            script.append(command).append(" --version 2>&1 | head -n 10; ");
            script.append(command).append(" --check -i ").append(Ssh.shellQuote(input))
                    .append(" 2>&1; check_status=$?; printf '\\nRDT_CP2K_EXIT=%s\\n' \"$check_status\"; ");
            Object dependencies = p.get("dependencies");
            if (dependencies instanceof List<?>) {
                List<?> rows = (List<?>) dependencies;
                if (rows.size() > 100) throw new IOException("配套文件数超过检查上限");
                for (int i = 0; i < rows.size(); i++) {
                    Map<String,Object> row = Json.asObj(rows.get(i));
                    String value = Json.opt(row, "value");
                    if (value.isEmpty() || value.length() > 1024 || value.matches("(?s).*[\\p{Cntrl}].*"))
                        throw new IOException("输入包含无效的配套文件路径");
                    String file = Ssh.shellQuote(value);
                    script.append("if [ -f ").append(file).append(" ] && [ -r ")
                            .append(file).append(" ]; then printf 'RDT_DEP_").append(i).append("=ok\\n'; ");
                    if (Json.bool(row.get("data")) && !value.startsWith("/")) {
                        script.append("elif [ ! -e ").append(file).append(" ] && [ -n \"$CP2K_DATA_DIR\" ] && [ -f \"$CP2K_DATA_DIR/\"")
                                .append(file).append(" ] && [ -r \"$CP2K_DATA_DIR/\"")
                                .append(file).append(" ]; then printf 'RDT_DEP_").append(i).append("=ok\\n'; ");
                        script.append("elif [ ! -e ").append(file).append(" ] && [ -z \"${CP2K_DATA_DIR+x}\" ]; then printf 'RDT_DEP_").append(i)
                                .append("=unknown\\n'; ");
                    }
                    script.append("else printf 'RDT_DEP_").append(i).append("=missing\\n'; fi; ");
                }
            }
            script.append(libraryCommands);
            return Json.object().put("text", ssh.exec(server, script.toString(), 45000));
        } finally {
            if (staging != null) {
                try { channel.rm(sftpLiteral(staging + "/input.inp")); } catch (SftpException ignored) {}
                try { channel.rmdir(sftpLiteral(staging)); } catch (SftpException ignored) {}
            }
            channel.disconnect();
        }
    }

    /** Raw bytes of a previewable file, for the /media endpoint. */
    public byte[] previewBytes(String srv, String path) throws Exception {
        ChannelSftp channel = transferChannel(srv);
        try {
            long size = channel.stat(path).getSize();
            if (size > 64L * 1024 * 1024) throw new Exception("文件超过 64 MB，请先下载再看");
            return readAllBytes(channel, path, (int) size);
        } finally { channel.disconnect(); }
    }

    private static final Pattern IMAGE_EXT = Pattern.compile("(?i).*\\.(png|jpg|jpeg|webp|gif|bmp)$");
    private static final Pattern PDF_EXT = Pattern.compile("(?i).*\\.pdf$");
    private LinkedHashMap<String,Object> read(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), path = Json.opt(p, "path");
        ChannelSftp channel = transferChannel(srv);
        try { return readFile(channel, srv, path, p); }
        finally { channel.disconnect(); }
    }

    private LinkedHashMap<String,Object> readFile(ChannelSftp sftp, String srv, String path,
                                                 LinkedHashMap<String,Object> p) throws Exception {
        // One stat for both size and mtime: each stat is a full SSH round trip.
        String literalPath = sftpLiteral(path);
        SftpATTRS attrs = sftp.stat(literalPath);
        long size = attrs.getSize();
        Long requested = p.containsKey("offset") ? Json.num(p.get("offset")) : null;
        boolean follow = Json.bool(p.get("follow"));
        long offset = TextPreview.offset(size, Json.opt(p, "position", "end"), requested, follow);
        LinkedHashMap<String,Object> r = Json.object();
        r.put("size", size); r.put("offset", offset); r.put("time", System.currentTimeMillis());
        r.put("modified", (long) attrs.getMTime() * 1000);
        if (IMAGE_EXT.matcher(basename(path)).matches() && size <= 32L * 1024 * 1024) {
            byte[] bytes = readAllBytes(sftp, literalPath, (int) size);
            String ext = basename(path).toLowerCase();
            String mime = ext.endsWith(".png") ? "image/png" : ext.endsWith(".webp") ? "image/webp"
                    : ext.endsWith(".gif") ? "image/gif" : ext.endsWith(".bmp") ? "image/bmp" : "image/jpeg";
            r.put("image", "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(bytes));
            r.put("offset", 0); r.put("length", bytes.length);
            if (!Json.bool(p.get("follow"))) recent(srv, path, false);
            return r;
        }
        if (PDF_EXT.matcher(basename(path)).matches() && size <= 64L * 1024 * 1024) {
            byte[] bytes = readAllBytes(sftp, literalPath, (int) size);
            r.put("pdf", "data:application/pdf;base64," + Base64.getEncoder().encodeToString(bytes));
            if (!Json.bool(p.get("follow"))) recent(srv, path, false);
            r.put("offset", 0); r.put("length", bytes.length);
            return r;
        }
        TextPreview.Slice slice;
        if(follow&&Json.bool(p.get("watch"))){
            long prior=p.containsKey("watchSize")?Json.num(p.get("watchSize")):-1;
            boolean changed=size==prior && p.containsKey("watchModified") &&
                Json.num(p.get("watchModified"))!=(long)attrs.getMTime()*1000;
            TextPreview.Watch tick=TextPreview.watch((at,n)->readAt(sftp,literalPath,at,n),size,
                Json.bool(p.get("newOnly")),prior,Json.num(p.get("watchOrigin")),Json.opt(p,"watchProof"),changed);
            slice=tick.page;
            r.put("watchProof",tick.proof);r.put("watchOrigin",tick.origin);
            r.put("watchStatus",tick.status);r.put("delta",tick.delta);r.put("text",tick.text);
        }else{
            int length=TextPreview.readLength(size,offset);
            byte[] bytes=length>0?readAt(sftp,literalPath,offset,length):new byte[0];
            slice=TextPreview.decode(bytes,size,offset);
            r.put("text",slice.text);
        }
        if (slice.text.indexOf('\0') >= 0) throw new Exception("此文件包含二进制内容，无法作为文本读取");
        r.put("offset", slice.offset); r.put("length", slice.length);
        r.put("pageOffset", slice.pageOffset); r.put("nextOffset", slice.nextOffset); r.put("hasNext", slice.hasNext);
        if (!follow) recent(srv, path, false);
        return r;
    }

    private static final int ANALYSIS_MAX = 512 * 1024 * 1024;

    /**
     * Desktop has no need for the phone's 64 KB / 2 MB split: read the whole file.
     * LAMMPS/OSZICAR still get their numeric rows extracted so the chart stays usable.
     */
    private LinkedHashMap<String,Object> analysisRead(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), path = Json.opt(p, "path");
        String name = basename(path).toLowerCase();
        // Accept any *.lammps log (people name them log.lammps, log.20, *.lammps …) and OSZICAR.
        boolean structured = "oszicar".equals(name) || name.endsWith(".lammps") || name.startsWith("log.lammps");
        boolean lammps = name.endsWith(".lammps") || name.startsWith("log.lammps");
        ssh.resetAnalysis();
        String text = readAll(srv, path, ANALYSIS_MAX);
        int size = text.getBytes(StandardCharsets.UTF_8).length;
        if (!structured) {
            return Json.object().put("text", text).put("offset", 0).put("size", size)
                    .put("scanned", size).put("streamed", true).put("wholeFile", true);
        }
        String[] lines = text.split("\\R");
        StringBuilder b = new StringBuilder();
        int samples = 0, records = 0;
        for (int i = 0; i < lines.length; i++) {
            if (ssh.analysisCancelled()) throw new Exception("扫描已取消");
            String t = lines[i];
            boolean ok = false;
            if (lammps) {
                String[] parts = t.trim().split("\\s+");
                if (parts.length > 0 && "Step".equals(parts[0])) ok = true;
                else if (parts.length >= 2) { try { for (String x : parts) Double.parseDouble(x); ok = true; } catch (Exception ignored) {} }
            } else ok = t.matches("^\\d+\\s+F=.*E0=.*");
            if (ok) { b.append(t).append('\n'); records++; }
            if ((i & 1023) == 0) event("analysisProgress", Json.object().put("done", i).put("total", lines.length));
            samples++;
        }
        return Json.object().put("text", b.toString()).put("size", size)
                .put("offset", 0).put("scanned", size)
                .put("samples", samples).put("records", records)
                .put("streamed", true).put("wholeFile", true);
    }


    private String readAll(String srv, String path, int max) throws Exception {
        ChannelSftp channel = transferChannel(srv);
        try { return new String(readAllBytes(channel, path, max), StandardCharsets.UTF_8); }
        finally { channel.disconnect(); }
    }
    private byte[] readAllBytes(ChannelSftp sftp, String path, int max) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = sftp.get(path)) {
            byte[] buf = new byte[8192]; int n; long total = 0;
            while ((n = in.read(buf)) != -1) { total += n; if (total > max) throw new Exception("文件超过大小限制"); out.write(buf, 0, n); }
        }
        return out.toByteArray();
    }
    private byte[] readAt(ChannelSftp sftp, String path, long offset, int length) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = sftp.get(path, null, offset)) {
            byte[] buf = new byte[8192]; int n;
            while (out.size() < length && (n = in.read(buf, 0, Math.min(buf.length, length - out.size()))) != -1) out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static final int EDITOR_LIMIT = 512 * 1024;

    private byte[] editorBytes(ChannelSftp channel, String path, SftpATTRS attrs) throws Exception {
        if (!attrs.isReg()) throw new IOException("只能编辑普通文本文件");
        if (attrs.getSize() > EDITOR_LIMIT) throw new IOException("文件超过 512 KB 编辑上限");
        return readAllBytes(channel, sftpLiteral(path), EDITOR_LIMIT);
    }

    static String editorText(byte[] bytes) throws IOException {
        try {
            String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
            if (text.indexOf('\0') >= 0) throw new IOException("此文件包含二进制内容");
            return text;
        } catch (CharacterCodingException invalid) {
            throw new IOException("编辑器只支持有效的 UTF-8 文本");
        }
    }

    private LinkedHashMap<String,Object> editorRead(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), path = Json.opt(p, "path");
        return ssh.withSftpRead(srv, channel -> {
            byte[] bytes = editorBytes(channel, path, channel.lstat(sftpLiteral(path)));
            return Json.object().put("text", editorText(bytes)).put("hash", sha256Bytes(bytes));
        });
    }

    private LinkedHashMap<String,Object> editorSave(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), path = Json.opt(p, "path");
        String text = Json.opt(p, "text"), expected = Json.opt(p, "hash");
        byte[] data = text.getBytes(StandardCharsets.UTF_8);
        if (data.length > EDITOR_LIMIT) throw new IOException("文件超过 512 KB 编辑上限");
        editorText(data);
        ssh.withSftp(srv, channel -> {
            String literal = sftpLiteral(path);
            byte[] current = editorBytes(channel, path, channel.lstat(literal));
            editorText(current);
            if (!sha256Bytes(current).equals(expected)) throw new IOException("文件已被其他人修改，请重新打开");
            try (StagedRemoteFile staged = new StagedRemoteFile(channel, path)) {
                try (OutputStream out = staged.open()) { out.write(data); }
                SftpATTRS latest = channel.lstat(literal);
                if (!sha256Bytes(editorBytes(channel, path, latest)).equals(expected))
                    throw new IOException("文件已被其他人修改，请重新打开");
                staged.copyPermissions(latest);
                staged.replace(path);
            }
            return null;
        });
        invalidateListCache(srv);
        return Json.object().put("hash", sha256Bytes(data));
    }

    private Object fileOperation(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), op = Json.opt(p, "op"), path = Json.opt(p, "path");
        ssh.withSftp(srv, channel -> {
            switch (op) {
                case "mkdir": channel.mkdir(path); break;
                case "rename": renameEntry(channel, path, Json.opt(p, "target")); break;
                case "delete": doDelete(channel, path); break;
                default: throw new Exception("未知文件操作");
            }
            return null;
        });
        invalidateListCache(srv);   // a write can change the cached listing
        return Json.object();
    }
    private void doDelete(String srv, String path) throws Exception {
        ssh.withSftp(srv, channel -> { doDelete(channel, path); return null; });
    }

    private static void doDelete(ChannelSftp channel, String path) throws Exception {
        SftpATTRS a = channel.lstat(path);
        if (a.isDir() && !a.isLink()) channel.rmdir(path); else channel.rm(path);
    }

    private LinkedHashMap<String,Object> diagnose(String srv) throws Exception {
        ArrayList<Object> steps = Json.array();
        LinkedHashMap<String,Object> c = ssh.server(srv);
        String host = Json.opt(c, "host"); int port = (int) Json.num(c.get("port"));
        try {
            java.net.InetAddress[] addrs = java.net.InetAddress.getAllByName(host);
            steps.add("地址解析：成功（" + addrs.length + " 条记录）");
        } catch (Exception e) { steps.add("地址解析：失败 · " + e.getMessage()); }
        try (java.net.Socket s = new java.net.Socket()) { s.connect(new java.net.InetSocketAddress(host, port), 8000); steps.add("端口连接：成功（" + port + "）"); }
        catch (Exception e) { steps.add("端口连接：失败 · " + e.getMessage()); return Json.object().put("steps", steps); }
        try {
            Session s = ssh.newSession(c); s.disconnect(); steps.add("SSH 认证：成功");
        } catch (Exception e) { steps.add("SSH 认证：失败 · " + e.getMessage()); return Json.object().put("steps", steps); }
        try { ssh.withSftpRead(srv, channel -> channel.stat("/")); steps.add("SFTP：启动成功"); }
        catch (Exception e) { steps.add("SFTP：失败 · " + e.getMessage()); }
        return Json.object().put("steps", steps);
    }

    private String execJobs(String srv, String scheduler, String kind) throws Exception {
        boolean pbs = "pbs".equals(scheduler);
        String cmd;
        if ("history".equals(kind)) {
            // CPUTime is the scheduler's own core-hour accounting for the job.
            cmd = pbs
                ? "qstat -x -u \"$(id -un)\""
                : "sacct -X -n -P -u \"$(id -un)\" -S now-7days -o JobID,JobName,State,ExitCode,Elapsed,Partition,AllocNodes,AllocCPUS,NodeList,CPUTime";
        } else {
            // %D nodes, %N node names, %C allocated CPUs, %M elapsed, %b allocated TRES.
            // Widths are widened so long job names and partitions are not truncated.
            cmd = pbs
                ? "qstat -u \"$(id -un)\""
                : "squeue -h --array -u \"$(id -un)\" -o '%i|%.60j|%T|%.24P|%D|%.80N|%C|%M|%b'";
        }
        return ssh.exec(srv, cmd);
    }

    /**
     * Core-hour accounting over a time window. sacct reports CPUTime (the scheduler's own
     * core-hour figure) and each job's Start, so the UI can total a period and break it
     * down by day. -X keeps parent jobs only (no .batch/.extern steps, which would
     * double-count).
     */
    private String jobUsageCmd(String srv, String scheduler, String start, String end) throws Exception {
        if ("pbs".equals(scheduler)) return ssh.exec(srv, "qstat -x -u \"$(id -un)\"");
        StringBuilder cmd = new StringBuilder("SLURM_TIME_FORMAT='%Y-%m-%dT%H:%M:%S' sacct -X -T -n -P -u \"$(id -un)\"");
        if (!start.isEmpty()) cmd.append(" -S ").append(Ssh.shellQuote(start));
        if (!end.isEmpty()) cmd.append(" -E ").append(Ssh.shellQuote(end));
        cmd.append(" -o JobID,JobName,State,Start,End,Elapsed,AllocNodes,AllocCPUS,CPUTime");
        return ssh.exec(srv, cmd.toString());
    }

    // Let the cluster interpret its own scheduler timestamps, including DST.
    // Querying the raw job still works on hosts without GNU date.
    static String schedulerStart(String scheduler, String text) {
        Matcher m = Pattern.compile("pbs".equals(scheduler)
            ? "(?im)^\\s*stime\\s*=\\s*([A-Za-z]{3} [A-Za-z]{3} +\\d{1,2} \\d{2}:\\d{2}:\\d{2} \\d{4}|\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2})\\s*$"
            : "(?:^|\\s)StartTime=(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2})(?=\\s|$)").matcher(text);
        return m.find() ? m.group(1) : "";
    }

    private final RestartCase restartCases=new RestartCase();
    private Object restartCase(LinkedHashMap<String,Object> request,LinkedHashMap<String,Object> submission) throws Exception {
        String server=Json.opt(request,"server");
        if(server.isEmpty() || (submission!=null&&!server.equals(submission.get("server"))))
            throw new IOException("请核对续算连接。");
        ChannelSftp channel=transferChannel(server);
        try {
            return restartCases.run(new RestartCase.Remote(channel),request,
                job->jobCmd(server,"slurm","detail",job),submission);
        } finally {
            channel.disconnect();
            if(submission==null && "create".equals(request.get("op")))invalidateListCache(server);
        }
    }

    private JsonObject jobDetail(String srv, String scheduler, String id) throws Exception {
        String text;
        try { text = jobCmd(srv, scheduler, "detail", id); }
        catch (Exception e) {
            if ("slurm".equals(scheduler) && SlurmHistory.expired(e.getMessage()))
                return SlurmHistory.lookup(id,command->ssh.exec(srv,command,15000));
            if (!"pbs".equals(scheduler) || !validJobId(id, scheduler)) throw e;
            try { text = ssh.exec(srv, "qstat -xf " + Ssh.shellQuote(id)); }
            catch (Exception noHistory) { throw e; }
        }
        if ("slurm".equals(scheduler) && (text.trim().isEmpty() || (!text.contains("JobId=") && SlurmHistory.expired(text))))
            return SlurmHistory.lookup(id,command->ssh.exec(srv,command,15000));
        JsonObject result = Json.object().put("text", text).put("source","pbs".equals(scheduler)?"qstat":"scontrol");
        String local = schedulerStart(scheduler, text);
        if (!local.isEmpty()) {
            try {
                String epoch = ssh.exec(srv, "LC_ALL=C date -d " + Ssh.shellQuote(local) + " +%s").trim();
                if (epoch.matches("[0-9]{10}")) result.put("startMillis", Long.parseLong(epoch) * 1000L);
            } catch (Exception ignored) { /* ambiguous clocks stay unverified */ }
        }
        return result;
    }

    private String jobCmd(String srv, String scheduler, String kind, String id) throws Exception {        if (!validJobId(id, scheduler)) throw new Exception("作业号格式无效");
        boolean pbs = "pbs".equals(scheduler);
        String cmd;
        switch (kind) {
            case "cancel": cmd = pbs ? "qdel " + Ssh.shellQuote(id) : "scancel " + Ssh.shellQuote(id); break;
            case "detail": cmd = pbs ? "qstat -f " + Ssh.shellQuote(id) : "scontrol show job -o " + Ssh.shellQuote(id); break;
            default: cmd = pbs ? "qstat -f " + Ssh.shellQuote(id) : "squeue -h -j " + Ssh.shellQuote(id) + " -o %T"; break;
        }
        return ssh.exec(srv, cmd);
    }

    /** Read-only lookup. Do not accept a queue entry from another user or an ambiguous accounting row. */
    private JsonObject jobReceipt(String srv, String scheduler, String id) throws Exception {
        if(!("slurm".equals(scheduler)||"pbs".equals(scheduler))||!validJobId(id,scheduler)||id.length()>160)
            throw new IOException("作业号格式无效");
        String q=Ssh.shellQuote(id);
        JobReceipt proof;
        if("pbs".equals(scheduler)){
            String text;
            try{text=ssh.exec(srv,"qstat -f "+q,15000);}
            catch(Exception expired){text=ssh.exec(srv,"qstat -xf "+q,15000);}
            proof=JobReceipt.pbs(id,text);
        }else{
            String format="SLURM_TIME_FORMAT='%Y-%m-%dT%H:%M:%S' ",text="";
            try{text=ssh.exec(srv,format+"squeue -h -r -u \"$(id -un)\" -j "+q+" -o '%i|%u|%V|%Z'",15000);}
            catch(Exception expired){
                if(!String.valueOf(expired.getMessage()).toLowerCase(Locale.ROOT).contains("invalid job id"))throw expired;
            }
            if(!text.trim().isEmpty())proof=JobReceipt.slurm(id,text,"squeue");
            else proof=JobReceipt.slurm(id,ssh.exec(srv,format+"sacct -X -n -P -u \"$(id -un)\" -j "+q+
                " -o JobID%160,User%160,Submit,WorkDir%4096",15000),"sacct");
        }
        if(proof==null)return Json.object();
        // Interpret the scheduler timestamp in the server's time zone, not the PC's.
        return proof.verified(ssh.exec(srv,"id -un && LC_ALL=C date -d "+Ssh.shellQuote(proof.submitted)+" +%s",15000));
    }

    private final java.util.concurrent.atomic.AtomicBoolean pollInFlight = new java.util.concurrent.atomic.AtomicBoolean();
    private JsonObject pollWatches(boolean background) {
        ArrayList<Object> alerts=Json.array(),watched;
        String connected=ssh.connectedId();
        synchronized(store){
            if(background&&!Json.bool(store.db().get("backgroundJobs")))return Json.object().put("alerts",alerts);
            watched=new ArrayList<>(Json.asArr(store.db().get("watched")));
        }
        if(connected!=null&&!connected.isEmpty()&&pollInFlight.compareAndSet(false,true))try {
            for(Object watch:watched) {
                LinkedHashMap<String,Object> w=Json.asObj(watch);
                String scheduler=Json.opt(w,"scheduler","slurm"),id=Json.opt(w,"id");
                if(!connected.equals(Json.opt(w,"server"))||!connected.equals(ssh.connectedId()))continue;
                synchronized(store){
                    if(background&&!Json.bool(store.db().get("backgroundJobs")))break;
                    if(!Json.opt(w,"outcome").isEmpty()&&!"ended".equals(Json.opt(w,"outcome")))continue;
                }
                JobObservation observed=JobObservation.UNKNOWN;
                String fault="";
                try{observed=jobObservation(connected,scheduler,id);}
                catch(Exception error){fault=JobObservation.watchIssue(error);}
                if(!connected.equals(ssh.connectedId()))continue;
                boolean changed=false;
                synchronized(store){
                    for(Object current:Json.asArr(store.db().get("watched")))if(current==watch){
                        String before=Json.opt(w,"state"),oldOutcome=Json.opt(w,"outcome"),oldIssue=Json.opt(w,"checkIssue");
                        long previous=Json.num(w.get("verifiedAt")),now=System.currentTimeMillis();
                        changed=JobObservation.recordWatch(w,observed,fault,now);
                        if(changed&&!observed.result.isEmpty()&&oldOutcome.isEmpty()&&JobObservation.active(before,"pbs".equals(scheduler))
                            &&Json.bool(store.db().get("jobNotifications"))){
                            alerts.add(Json.object().put("id",id).put("scheduler",scheduler).put("outcome",observed.result));
                        }
                        if(changed||!oldIssue.equals(Json.opt(w,"checkIssue"))||
                            Json.num(w.get("verifiedAt"))/60000L!=previous/60000L)store.saveSoon();
                        break;
                    }
                }
                if(changed&&!background)event("notice","作业 "+id+" 状态："+observed.state);
            }
        } finally {pollInFlight.set(false);}
        synchronized(store){
            JsonObject result=Json.object().put("alerts",alerts);
            return background?result:result.put("watched",Json.parse(Json.stringify(store.db().get("watched"))));
        }
    }

    private JobObservation jobObservation(String srv,String scheduler,String id)throws Exception {
        if(!("slurm".equals(scheduler)||"pbs".equals(scheduler))||!validJobId(id,scheduler)||id.length()>160)
            throw new IOException("作业号格式无效");
        String q=Ssh.shellQuote(id);
        if("pbs".equals(scheduler)){
            String text;
            try{text=ssh.exec(srv,"qstat -f "+q,15000);}
            catch(Exception e){text=ssh.exec(srv,"qstat -xf "+q,15000);}
            return JobObservation.pbs(id,text);
        }
        String text;
        try{text=ssh.exec(srv,"squeue -h -r -j "+q+" -o '%i|%T'",15000);}
        catch(Exception expired){
            if(!String.valueOf(expired.getMessage()).toLowerCase(Locale.ROOT).contains("invalid job id"))throw expired;
            text="";
        }
        JobObservation queue=JobObservation.slurmRows(id,text,false);
        if(!queue.state.isEmpty()&&queue.result.isEmpty())return queue;
        if(queue.state.isEmpty()&&!text.trim().isEmpty())return JobObservation.UNKNOWN;
        try{
            String report=ssh.exec(srv,"sacct -X -n -P -j "+q+" -o JobID,State%40,ExitCode,Start,End",15000);
            JobObservation accounting=JobObservation.slurmRows(id,report,true);
            return accounting.state.isEmpty()?queue:accounting;
        }catch(Exception e){if(!queue.state.isEmpty())return queue;throw e;}
    }

    private static boolean validJobId(String id, String scheduler) {
        if ("pbs".equals(scheduler)) return id.matches("[0-9]+(?:\\[[0-9]*\\])?(?:\\.[A-Za-z0-9_-]+)*");
        return id.matches("[0-9]+(?:_[0-9]+)?");
    }

    private final Map<String,RegularTransfer> regularTransfers = new ConcurrentHashMap<>();
    private final String transferSession = Long.toUnsignedString(ThreadLocalRandom.current().nextLong(), 36);
    private final java.util.concurrent.atomic.AtomicLong transferSeq = new java.util.concurrent.atomic.AtomicLong();
    // Transfers get their own threads so a long copy never blocks UI requests.
    private final ExecutorService transfers = Executors.newFixedThreadPool(4, r -> {
        Thread t = new Thread(r, "rdt-transfer");
        t.setDaemon(true);
        return t;
    });

    private final class RegularTransfer implements TransferChecks.Progress {
        final String id;
        final String direction, server, name;
        volatile String path;
        final long started = System.currentTimeMillis();
        String remote;
        long done, total = -1, lastUpdate;
        volatile boolean cancelled, pause, publishing;
        volatile TransferJournal.Entry record;
        String phase="";
        long recorded, savedAt;
        String verifiedHash="";
        volatile JsonObject latest;

        RegularTransfer(String direction, String server, String remote, String name, String path) {
            // History outlives the process. Scope the counter to this session without blocking on system entropy.
            this(direction+"-"+transferSession+"-"+transferSeq.incrementAndGet(),direction,server,remote,name,path);
        }

        RegularTransfer(String id,String direction,String server,String remote,String name,String path) {
            this.id=id;
            this.direction = direction; this.server = server; this.remote = remote;
            this.name = name; this.path = path;
            if (regularTransfers.putIfAbsent(id,this)!=null) throw new IllegalStateException("此任务已在运行");
        }

        void publish(String status, Exception error) {
            JsonObject state = Json.object().put("id", id).put("direction", direction).put("method", "regular")
                    .put("status", status).put("name", name).put("server", server).put("remote", remote)
                    .put("path", path).put("done", done).put("total", total).put("time", started);
            state.put("phase",phase).put("checkpoint",record!=null).put("canPause",canPause());
            if (!verifiedHash.isEmpty()) state.put("sha256",verifiedHash);
            if (error!=null) state.put("error",friendly(error));
            latest=state;
            event("transferProgress", latest);
        }

        boolean canPause(){return record!=null && !publishing && !record.cleanup && !cancelled && !pause;}
        synchronized boolean requestStop(boolean onlyPause){
            if (publishing || (onlyPause && !canPause())) return false;
            if (onlyPause) pause=true; else cancelled=true;
            return true;
        }
        synchronized void beforeCommit() throws IOException {
            checkCancelled();
            publishing=true;
            record.cleanup=true;
            record.done=done;
            // On a power loss at publication the final name may already exist.
            // A cleanup-only record must never repeat publication.
            checkpoints.save(record);
            phase("publish");
        }
        public void check() throws IOException { checkCancelled(); }
        public void fallback(){phase("sftp-check");}
        void phase(String value) { phase=value; publish("running",null); }

        void checkCancelled() throws IOException {
            if (pause && !cancelled) throw new IOException("传输已暂停");
            if (cancelled) throw new IOException("upload".equals(direction) ? "上传已取消" : "下载已取消");
        }

        void advance(long bytes) {
            done += bytes;
            long now = System.nanoTime();
            // Report promptly: a small file finishes in well under one 250 ms window, and a
            // throttled first update meant the UI never saw a single "running" event.
            if (latest == null || now - lastUpdate >= TimeUnit.MILLISECONDS.toNanos(200)) {
                lastUpdate = now;
                publish("running", null);
                if (record!=null && done-recorded>=8L*1024*1024 && now-savedAt>TimeUnit.SECONDS.toNanos(4)) {
                    record.done=recorded=done; savedAt=now;
                    try { checkpoints.save(record); } catch (IOException ignored) { /* Resume re-stats the part. */ }
                }
            }
        }

        void complete(boolean saveHistory) {
            if (saveHistory) store.addTransferHistory(direction + "History", Json.object().put("id", id)
                    .put("method", "regular").put("status", "completed").put("server", server)
                    .put("remote", remote).put("path", path)
                    .put("name", "download".equals(direction) ? Paths.get(path).getFileName().toString() : name).put("size", done).put("sha256",verifiedHash)
                    .put("time", started).put("elapsed", System.currentTimeMillis() - started));
            publish("completed", null);
        }

        void fail(Exception e) {
            if (cancelled) publish("cancelled", null);
            else if (Ssh.NEED_PASSWORD.equals(e.getMessage())) publish("cancelled", null);
            else publish("failed", e);
        }
    }

    private Object transferSnapshot() {
        ArrayList<Object> live = Json.array();
        for (RegularTransfer t : regularTransfers.values()) {
            JsonObject latest = t.latest;
            if (latest != null && ("queued".equals(Json.opt(latest, "status")) || "running".equals(Json.opt(latest, "status")))) live.add(latest);
        }
        List<Object> paused=Json.array();
        for (TransferJournal.Entry entry:checkpoints.list()) {
            if (!regularTransfers.containsKey(entry.id) && !discarding.contains(entry.id)) paused.add(entry.paused());
        }
        return Json.object().put("live",live).put("paused",paused);
    }

    /** A separate channel avoids sharing SFTP packet state with listing, drag or another transfer. */
    private ChannelSftp transferChannel(String server) throws Exception {
        ChannelSftp sftp = (ChannelSftp) ssh.session(server).openChannel("sftp");
        try { sftp.connect(15000); return sftp; }
        catch (Exception e) { sftp.disconnect(); throw e; }
    }

    private Object queueUploads(String server,String dir,String policy,List<Object> files) throws Exception {
        validateRemoteRead(server,dir);
        if (files.size()>100 || !Set.of("rename","skip","overwrite").contains(policy))
            throw new IOException("请核对上传数量和重名策略");
        List<Path> sources=new ArrayList<>();
        for (Object file:files) {
            Path src=Paths.get(Json.str(file));
            if (!src.isAbsolute() || !Files.isRegularFile(src,LinkOption.NOFOLLOW_LINKS) ||
                    !validUploadName(src.getFileName().toString())) throw new IOException("请选择本机普通文件");
            sources.add(src.normalize());
        }
        // Resolve missing passwords while the caller can still show the sign-in prompt.
        ssh.session(server);
        ArrayList<Object> ids=Json.array();
        for (Path source:sources) {
            String name=source.getFileName().toString();
            RegularTransfer t=new RegularTransfer("upload",server,(dir.endsWith("/")?dir:dir+"/")+name,name,source.toString());
            ids.add(t.id);
            t.publish("queued",null);
            transfers.submit(()->runUpload(t,source,policy));
        }
        return Json.object().put("ids",ids).put("queued",ids.size()).put("background",true);
    }

    private void runUpload(RegularTransfer t,Path local,String policy) {
        ChannelSftp ch=null;
        try {
            t.checkCancelled();
            if (!Files.isRegularFile(local,LinkOption.NOFOLLOW_LINKS)) throw new IOException("请选择本机普通文件");
            t.total=Files.size(local);
            t.publish("running",null);
            if (t.total<TransferJournal.MINIMUM) {
                try (InputStream in=Files.newInputStream(local,LinkOption.NOFOLLOW_LINKS)) {
                    uploadSmall(t,policy,in,t.total);
                }
                return;
            }
            ch=transferChannel(t.server);
            if ("skip".equals(policy) && remoteAttrsIfPresent(ch,t.remote)!=null) {
                t.publish("cancelled",null); return;
            }
            checkedTransfer(t,ch,local,policy,true,false);
        } catch (Exception e) {
            if (regularTransfers.get(t.id)==t) t.fail(e);
        } finally {
            if (ch!=null) ch.disconnect();
            regularTransfers.remove(t.id,t);
        }
    }

    private void checkTransferServer(String server) throws IOException {
        if (ssh.connected() && !server.equals(ssh.connectedId()))
            throw new IOException("请切换至该传输原来的服务器后重试");
    }
    private Object resumeTransfer(Map<String,Object> p) throws Exception {
        String id=Json.opt(p,"id"),server=Json.opt(p,"server");
        TransferJournal.Entry entry=checkpoints.require(id,server);
        if (entry.cleanup) throw new IOException("该任务只能清理，请先核对目标目录");
        checkTransferServer(server);
        ssh.session(server);
        RegularTransfer t;
        synchronized (checkpoints) {
            if (checkpoints.require(id,server)!=entry || entry.cleanup || discarding.contains(id))
                throw new IOException(TransferJournal.UNAVAILABLE);
            t=new RegularTransfer(id,entry.upload?"upload":"download",server,entry.remote,entry.name(),entry.local);
            t.record=entry;t.total=entry.total;t.done=entry.done;
            t.publish("queued",null);
        }
        transfers.submit(()->{
            ChannelSftp ch=null;
            try {
                t.checkCancelled();
                ch=transferChannel(server);
                // Replacement permission is scoped to the initial transfer only.
                checkedTransfer(t,ch,Paths.get(entry.local),"rename",entry.history,false);
            } catch (Exception e) { suspendOrClean(t,ch,e); }
            finally {
                if (ch!=null) ch.disconnect();
                regularTransfers.remove(t.id,t);
            }
        });
        return Json.object().put("id",id).put("background",true);
    }

    private Object discardTransfer(Map<String,Object> p) throws Exception {
        String id=Json.opt(p,"id"),server=Json.opt(p,"server");
        TransferJournal.Entry entry;
        synchronized (checkpoints) {
            entry=checkpoints.require(id,server);
            if (regularTransfers.containsKey(id) || !discarding.add(id)) throw new IOException("此任务已在运行");
        }
        ChannelSftp ch=null;
        try {
            if (entry.upload) {
                checkTransferServer(server);
                ch=transferChannel(server);
            }
            TransferParts.remove(checkpoints,ch,entry);
            if (entry.upload) invalidateListCache(server);
            event("transferProgress",entry.paused().put("status","cancelled").put("error",""));
            return Json.object().put("removed",true);
        } finally {
            if (ch!=null) ch.disconnect();
            discarding.remove(id);
        }
    }

    private void suspendOrClean(RegularTransfer t,ChannelSftp ch,Exception failure) {
        TransferJournal.Entry entry=t.record;
        if (entry==null) { t.fail(failure);return; }
        if (t.cancelled) {
            entry.cleanup=true;
            try {
                if (entry.upload && ch==null) throw new IOException("网络已断开，请重新连接后清理上传临时文件");
                TransferParts.remove(checkpoints,ch,entry);
                if (entry.upload) invalidateListCache(entry.server);
                t.publish("cancelled",null);
                return;
            } catch (Exception e) { failure=e; }
        }
        entry.detail=t.pause && !t.cancelled ? "" : friendly(failure);
        try { entry.done=TransferParts.size(ch,entry); }
        catch (Exception e) { entry.done=Math.max(0,Math.min(entry.total,t.done)); }
        try { checkpoints.save(entry); }
        catch (Exception ignored) { /* Previous record still names the same staging file. */ }
        synchronized (checkpoints) {
            regularTransfers.remove(t.id,t);
            event("transferProgress",entry.paused());
        }
    }

    private void checkedTransfer(RegularTransfer t,ChannelSftp ch,Path local,String policy,boolean history,boolean replace) throws Exception {
        boolean resuming=t.record!=null;
        boolean upload="upload".equals(t.direction);
        try {
            t.phase(resuming?"prefix":"source");
            t.checkCancelled();
            if (!resuming) {
                t.record=TransferParts.create(checkpoints,ch,t,t.id,t.server,t.remote,local,t.total,t.started,history);
            }
            TransferJournal.Entry e=t.record;
            t.done=resuming?TransferParts.verifyPrefix(ch,e,t):0;
            t.recorded=t.done;
            t.checkCancelled();
            t.phase("copy");
            if (t.done<t.total) {
                try (InputStream in=TransferParts.input(ch,e,t.done); OutputStream out=TransferParts.output(ch,e,t.done)) {
                    copyTransfer(in,out,t);
                }
            }
            t.checkCancelled();
            if (t.done!=t.total) throw new IOException(TransferChecks.CHANGED);
            t.phase("verify");
            TransferParts.verifyAll(ch,e,t);
            t.verifiedHash=e.hash;
            t.beforeCommit();
            boolean committed;
            if (upload) {
                StagedRemoteFile staged=new StagedRemoteFile(ch,e);
                committed=publishUpload(staged,t,e.remote,policy);
                invalidateListCache(t.server);
            } else {
                Path tmp=e.downloadPart();
                TransferChecks.unmark(e);
                try {
                    if (replace) {
                        if (Files.isSymbolicLink(local) || (Files.exists(local) && !Files.isRegularFile(local)))
                            throw new IOException("只能覆盖本机普通文件");
                        Files.move(tmp,local,StandardCopyOption.REPLACE_EXISTING);
                    } else t.path=commitUniqueDownload(tmp,local,t).toString();
                } catch (Exception move) {
                    if (e.marked && Files.isRegularFile(tmp,LinkOption.NOFOLLOW_LINKS) &&
                            e.identity.equals(TransferChecks.identity(tmp))) TransferChecks.mark(tmp,e.token);
                    throw move;
                }
                committed=true;
            }
            try { TransferParts.remove(checkpoints,ch,e); }
            catch (Exception cleanup) {
                e.detail="请核对目标目录，并清理临时文件";
                event("notice",e.detail);
            }
            if (committed) t.complete(history); else t.publish("cancelled",null);
        } catch (Exception failure) {
            if (t.record==null) throw failure;
            suspendOrClean(t,ch,failure);
        }
    }

    private Object upload(LinkedHashMap<String,Object> p) throws Exception {
        // Desktop: browser sends local file path list; server streams them into the remote directory.
        String srv = Json.opt(p, "server"), dir = Json.opt(p, "path");
        String policy = Json.opt(p, "policy", "skip");
        ArrayList<Object> files = Json.asArr(p.get("files"));
        if (files.isEmpty()) throw new Exception("没有选择文件");
        if (Json.bool(p.get("background"))) {
            if (p.containsKey("expectedSize") && files.size()==1 &&
                    Files.size(Paths.get(Json.str(files.get(0))))!=Json.num(p.get("expectedSize"))) throw new IOException(TransferChecks.CHANGED);
            return queueUploads(srv,dir,policy,files);
        }
        int done = 0;
        for (Object o : files) {
            Path src = Paths.get(Json.str(o));
            if (!Files.isRegularFile(src)) continue;
            String name = src.getFileName().toString();
            if (!validUploadName(name)) continue;
            try (InputStream in = Files.newInputStream(src)) {
                if (uploadFile(srv, dir, name, src.toString(), policy, in, Files.size(src))) done++;
            }
        }
        return Json.object().put("done", done);
    }

    /** Upload files sent as base64 by the browser file picker. */
    private Object uploadData(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), dir = Json.opt(p, "path");
        String policy = Json.opt(p, "policy", "skip");
        ArrayList<Object> files = Json.asArr(p.get("files"));
        if (files.isEmpty()) throw new Exception("没有选择文件");
        int done = 0;
        for (Object o : files) {
            String name = Json.opt(o, "name");
            if (!validUploadName(name)) continue;
            byte[] bytes = Base64.getDecoder().decode(Json.opt(o, "data"));
            if (uploadFile(srv, dir, name, "", policy, new ByteArrayInputStream(bytes), bytes.length)) done++;
        }
        return Json.object().put("done", done);
    }

    private static boolean validUploadName(String name) {
        return !name.isEmpty() && !name.contains("/") && !name.contains("\\") && !".".equals(name) && !"..".equals(name);
    }

    private boolean uploadFile(String srv, String dir, String name, String local, String policy,
                               InputStream in, long size) throws Exception {
        if (!Set.of("skip", "rename", "overwrite").contains(policy)) throw new IOException("无效的上传同名处理策略");
        String dest = (dir.endsWith("/") ? dir : dir + "/") + name;
        RegularTransfer t = new RegularTransfer("upload", srv, dest, name, local);
        return uploadSmall(t,policy,in,size);
    }

    private boolean uploadSmall(RegularTransfer t,String policy,InputStream in,long size) throws Exception {
        String srv=t.server, dest=t.remote;
        ChannelSftp sftp = null;
        t.total = size;
        t.publish("running", null);
        try {
            sftp = transferChannel(srv);
            t.checkCancelled();
            if ("skip".equals(policy) && remoteAttrsIfPresent(sftp, dest) != null) {
                t.publish("cancelled", null);
                return false;
            }
            try (StagedRemoteFile staged = new StagedRemoteFile(sftp, dest)) {
                try (OutputStream out = staged.open()) { copyTransfer(in, out, t); }
                t.checkCancelled();
                if (t.done != size) throw new IOException("本机文件大小在上传期间发生变化，请重试");
                if (!publishUpload(staged, t, dest, policy)) {
                    t.publish("cancelled", null);
                    return false;
                }
            }
            invalidateListCache(srv);
            t.complete(true);
            return true;
        } catch (Exception e) {
            t.fail(e);
            throw e;
        } finally {
            if (sftp != null) sftp.disconnect();
            regularTransfers.remove(t.id,t);
        }
    }

    private boolean publishUpload(StagedRemoteFile staged, RegularTransfer t, String dest, String policy) throws Exception {
        if ("overwrite".equals(policy)) {
            SftpATTRS existing = remoteAttrsIfPresent(staged.channel, dest);
            if (existing != null && !existing.isReg()) throw new IOException("只能覆盖远程普通文件");
            if (existing != null) staged.copyPermissions(existing);
            t.checkCancelled();
            if (existing != null) staged.replace(dest);
            else staged.publishNew(dest);
            return true;
        }
        for (int i = 0; i <= 999; i++) {
            String candidate = i == 0 ? dest : dest + " (" + i + ")";
            t.checkCancelled();
            if (remoteAttrsIfPresent(staged.channel, candidate) == null) {
                try {
                    t.checkCancelled();
                    staged.publishNew(candidate);
                    t.remote = candidate;
                    return true;
                } catch (SftpException e) {
                    if (remoteAttrsIfPresent(staged.channel, candidate) == null) throw e;
                }
            }
            if ("skip".equals(policy)) return false;
        }
        throw new IOException("无法分配不重复的上传文件名");
    }

    static String sftpLiteral(String path) {
        // JSch interprets wildcard characters even for single-file get/put.
        return path.replace("\\", "\\\\").replace("*", "\\*").replace("?", "\\?");
    }

    private void copyTransfer(InputStream in, OutputStream out, RegularTransfer t) throws IOException {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) != -1) {
            t.checkCancelled();
            if (t.total>=0 && n>t.total-t.done) throw new IOException(t.record!=null ?
                    TransferChecks.CHANGED : "文件大小在传输期间发生变化，请刷新后重试");
            out.write(buf, 0, n);
            t.advance(n);
        }
        // Make the last byte visible even when the whole file arrived inside one interval.
        t.publish("running", null);
    }

    static SftpATTRS remoteAttrsIfPresent(ChannelSftp sftp, String path) throws SftpException {
        try { return sftp.lstat(sftpLiteral(path)); }
        catch (SftpException e) {
            if (e.id == ChannelSftp.SSH_FX_NO_SUCH_FILE) return null;
            throw e;
        }
    }

    static final class StagedRemoteFile implements AutoCloseable {
        final ChannelSftp channel;
        private final String directory;
        private final String content;
        private final String raw;

        StagedRemoteFile(ChannelSftp channel, String target) throws SftpException {
            this.channel = channel;
            String parent = target.substring(0, target.lastIndexOf('/') + 1);
            raw=parent+".rdt-write-"+UUID.randomUUID()+"/content";
            directory=sftpLiteral(raw.substring(0,raw.lastIndexOf('/')));
            content = directory + "/content";
            // mkdir sends its input literally. The other JSch paths accept glob syntax.
            channel.mkdir(raw.substring(0,raw.lastIndexOf('/')));
        }

        StagedRemoteFile(ChannelSftp channel,TransferJournal.Entry record) {
            this.channel=channel;
            this.directory=sftpLiteral(record.uploadDir());
            this.content=sftpLiteral(record.uploadPart());
            this.raw=record.uploadPart();
        }

        // Only confirmed structure replacement opts into this stricter path.
        // A private target must not become readable through a permissive server umask.
        private boolean restricted, emptyAtStart;
        void restrictDirectory() throws SftpException, IOException {
            restricted = true;
            if (!channel.lstat(directory).isDir()) throw new IOException("暂存目录不是普通目录。");
            channel.chmod(0700,directory);
            SftpATTRS attrs = channel.lstat(directory);
            if (!attrs.isDir() || (attrs.getPermissions() & 0777) != 0700)
                throw new IOException("无法确认暂存目录仅本人可读写，未覆盖原文件。");
            if (remoteAttrsIfPresent(channel,raw) != null) throw new IOException("暂存路径已被占用。");
            emptyAtStart = true;
        }

        String stagedPath() { return raw; }
        OutputStream open() throws SftpException { return channel.put(content); }
        boolean verify(long size,String expected,TransferChecks.Progress op)throws Exception{
            SftpATTRS attrs=channel.lstat(content);
            return attrs.isReg()&&attrs.getSize()==size&&(size==0||expected.equals(TransferChecks.remote(channel,raw,size,op)));
        }
        void mode(int bits)throws SftpException{channel.chmod(bits,content);}
        void time(long millis)throws SftpException{
            if(millis>0&&millis/1000<=Integer.MAX_VALUE){
                try{channel.setMtime(content,(int)(millis/1000));}
                catch(SftpException e){if(e.id!=ChannelSftp.SSH_FX_OP_UNSUPPORTED&&e.id!=ChannelSftp.SSH_FX_PERMISSION_DENIED)throw e;}
            }
        }

        void copyPermissions(SftpATTRS existing) throws SftpException {
            channel.chmod(existing.getPermissions() & 0777, content);
        }

        void replace(String target) throws SftpException {
            channel.rename(content, sftpLiteral(target));
        }

        void publishNew(String target) throws Exception {
            if (channel.getExtension("hardlink@openssh.com") != null) {
                channel.hardlink(content, sftpLiteral(target));
            } else if (channel.getExtension("posix-rename@openssh.com") == null) {
                // Standard SFTP rename fails if a competing writer creates the target.
                channel.rename(content, sftpLiteral(target));
            } else {
                throw new IOException("服务器缺少可安全创建文件且避免覆盖同名文件的 SFTP 操作");
            }
        }

        @Override public void close() {
            if (restricted) {
                // Do not walk through a substituted link or remove a pre-existing file.
                try { if (!channel.lstat(directory).isDir()) return; }
                catch (SftpException ignored) { return; }
            }
            if (!restricted || emptyAtStart) {
                try { channel.rm(content); } catch (SftpException ignored) {}
            }
            try { channel.rmdir(directory); } catch (SftpException ignored) {}
        }
    }

    static boolean validDownloadName(String name) {
        return !name.isEmpty() && !name.endsWith(".") && !name.endsWith(" ") &&
                !name.matches("(?s).*[\\\\/:*?\"<>|\\p{Cntrl}].*") &&
                !name.matches("(?i)^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\\..*)?$");
    }
    private Object download(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), path = Json.opt(p, "path");
        String target = Json.opt(p, "target"), dropDir = Json.opt(p, "desktopDir");
        boolean desktopDrop = !dropDir.isEmpty();
        // Only the native Save As dialog can explicitly authorize replacement.
        boolean replace = !desktopDrop && !target.isEmpty() && Json.bool(p.get("replaceConfirmed"));
        if ((desktopDrop || target.isEmpty()) && !validDownloadName(basename(path)))
            throw new IOException("无法保存到本机，请通过另存为选择有效的文件名");
        if (desktopDrop) {
            String name = basename(path);
            Path folder = Paths.get(dropDir);
            if (!folder.isAbsolute() || !Files.isDirectory(folder))
                throw new IOException("无法保存到桌面：目录不可用或文件名无效");
            target = folder.resolve(name).toString();
        } else if (target.isEmpty()) {
            // Use the user's saved download folder when they set one.
            target = defaultDownloadDirectory().resolve(basename(path)).toString();
        }
        Path dest = Paths.get(target).toAbsolutePath();
        boolean saveHistory = !Json.bool(p.get("nohist"));
        // Queue the copy and answer at once. A synchronous download holds the request open
        // for its whole duration, which freezes the page along with any progress display
        // and the cancel button.
        RegularTransfer t = new RegularTransfer("download", srv, path, basename(path), dest.toString());
        t.publish("queued", null);
        transfers.submit(() -> runDownload(t, srv, path, dest, saveHistory, replace));
        // state() is deliberately not called here: it takes the store lock that the worker
        // also needs when recording history, and the page refreshes state on its own.
        return Json.object().put("id", t.id).put("path", dest.toString())
                .put("size", -1).put("background", true);
    }

    private void runDownload(RegularTransfer t, String srv, String path, Path dest, boolean saveHistory, boolean replace) {
        ChannelSftp sftp = null;
        Path tmp = null;
        try {
            t.checkCancelled(); // A job cancelled while queued must not open an SSH channel.
            t.publish("running", null);
            sftp = transferChannel(srv);
            String remote = sftpLiteral(path);
            t.total = sftp.stat(remote).getSize();
            t.publish("running", null);
            t.checkCancelled();
            Files.createDirectories(dest.getParent());
            String oneShotHash=null;
            if (t.total>=TransferJournal.MINIMUM && sftp.lstat(remote).isReg()) {
                try {
                    checkedTransfer(t,sftp,dest.toAbsolutePath().normalize(),"",saveHistory,replace);
                    return;
                } catch (TransferParts.OneShot fallback) {
                    oneShotHash=fallback.expected;
                    t.phase("single");
                    event("notice",fallback.getMessage());
                }
            }
            // Keep an interrupted transfer from truncating an existing destination.
            tmp = Files.createTempFile(dest.getParent(), ".rdt-download-", ".part");
            try (InputStream in = sftp.get(remote); OutputStream out = Files.newOutputStream(tmp)) {
                copyTransfer(in, out, t);
            }
            t.checkCancelled();
            if (t.done != t.total) throw new IOException("文件大小在下载期间发生变化，请刷新后重试");
            if (oneShotHash!=null) {
                t.phase("verify");
                if (!oneShotHash.equals(TransferChecks.local(tmp,t.total,t))) throw new IOException(TransferChecks.VERIFY);
                t.verifiedHash=oneShotHash;
            }
            if (!replace) {
                dest = commitUniqueDownload(tmp, dest, t);
                t.path = dest.toString();
            } else {
                Files.move(tmp, dest, StandardCopyOption.REPLACE_EXISTING);
            }
            t.complete(saveHistory);
        } catch (Exception e) {
            t.fail(e);
            if (!t.cancelled) event("notice", "下载失败：" + friendly(e));
        } finally {
            if (sftp != null) sftp.disconnect();
            regularTransfers.remove(t.id,t);
            if (tmp != null) try { Files.deleteIfExists(tmp); } catch (IOException ignored) {}
        }
    }

    private Path commitUniqueDownload(Path tmp, Path dest, RegularTransfer t) throws IOException {
        String name = dest.getFileName().toString();
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name;
        String extension = dot > 0 ? name.substring(dot) : "";
        for (int i = 0; i <= 999; i++) {
            t.checkCancelled();
            Path candidate = i == 0 ? dest : dest.resolveSibling(stem + " (" + i + ")" + extension);
            try { return Files.move(tmp, candidate); }
            catch (FileAlreadyExistsException ignored) { /* Try the next name without replacing anyone's file. */ }
        }
        throw new IOException("无法分配不重复的下载文件名");
    }

    /** Pick a folder / file with the desktop shell's native dialog. */
    private Object pickPath(LinkedHashMap<String,Object> p) throws Exception {
        int port = 18764;
        String kind = Json.opt(p, "kind", "dir");
        String name = Json.opt(p, "name");
        String base = "http://127.0.0.1:" + port + "/" + ("save".equals(kind) ? "pick-save?name=" + java.net.URLEncoder.encode(name, "UTF-8") : "sync".equals(kind)?"pick-sync":"pick-dir");
        try {
            java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(base).openConnection();
            c.setConnectTimeout(1500); c.setReadTimeout(600000);
            try (InputStream in = c.getInputStream()) {
                String body = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                return Json.parse(body);
            }
        } catch (Exception e) {
            // No desktop shell (plain browser) or the dialog was closed.
            return Json.object().put("cancelled", true).put("unsupported", true);
        }
    }

    private Path defaultDownloadDirectory() {
        String dir = Json.opt(store.db(), "downloadDir");
        return dir.isEmpty() ? Paths.get(System.getProperty("user.home"), "Downloads") : Paths.get(dir);
    }

    private Object batchDownload(LinkedHashMap<String,Object> p) throws Exception {
        String srv = Json.opt(p, "server"), dir = Json.opt(p, "directory");
        Path folder = (dir.isEmpty() ? defaultDownloadDirectory() : Paths.get(dir)).toAbsolutePath().normalize();
        ArrayList<Object> paths = Json.asArr(p.get("paths"));
        if (paths.isEmpty() || paths.size() > 100) throw new Exception("批量下载需 1–100 个文件");
        Set<Path> destinations = new HashSet<>();
        List<LinkedHashMap<String,Object>> requests = new ArrayList<>();
        for (Object o : paths) {
            String remote = Json.str(o), name = basename(remote);
            if (!validDownloadName(name)) throw new IOException("批量下载含无效的本机文件名");
            Path target = folder.resolve(name).normalize();
            if (name.isEmpty() || !folder.equals(target.getParent())) throw new IOException("批量下载含无效的本机文件名");
            if (!destinations.add(target)) throw new IOException("所选文件在本机使用同一文件名，请分开下载");
            requests.add(Json.object().put("server", srv).put("path", remote).put("target", target.toString()));
        }
        Files.createDirectories(folder);
        // Preserve the request order. A fast worker may have emitted its final event
        // before this RPC returns; the UI joins events to rows by ID, never by name.
        ArrayList<Object> ids=Json.array();
        for (LinkedHashMap<String,Object> request : requests) {
            JsonObject queued=(JsonObject)download(request);
            ids.add(queued.get("id"));
        }
        // Each download now runs in the background; the UI follows them in 传输 → 进行中.
        return Json.object().put("done", requests.size()).put("background", true).put("ids",ids);
    }

    private Object exportSshConfig(LinkedHashMap<String,Object> p) throws Exception {
        String alias = Json.opt(p, "alias");
        if (!alias.matches("[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}")) throw new Exception("Host 别名无效");
        LinkedHashMap<String,Object> c = ssh.server(Json.opt(p, "server"));
        Path config = Paths.get(System.getProperty("user.home"), ".ssh", "config");
        StringBuilder block = new StringBuilder("\nHost ").append(alias).append("\n  HostName ").append(Json.opt(c, "host"))
                .append("\n  User ").append(Json.opt(c, "user")).append("\n  Port ").append(Json.num(c.get("port")));
        String keyPath = Json.opt(c, "rdKeyPath");
        if (!keyPath.isEmpty()) block.append("\n  IdentityFile ").append(keyPath.contains(" ") ? "\"" + keyPath + "\"" : keyPath);
        block.append('\n');
        String existing = Files.exists(config) ? new String(Files.readAllBytes(config), StandardCharsets.UTF_8) : "";
        if (Pattern.compile("(?m)^\\s*Host\\s+").matcher(existing).find() || existing.contains("Include ") || existing.contains("Match "))
            return Json.object().put("manual", true).put("preview", block.toString()).put("path", config.toString());
        Files.createDirectories(config.getParent());
        Files.write(config, (existing + block).getBytes(StandardCharsets.UTF_8));
        return Json.object().put("manual", false).put("path", config.toString());
    }

    private Object exportBackup(LinkedHashMap<String,Object> p) throws Exception {
        boolean secrets = Json.bool(p.get("secrets"));
        LinkedHashMap<String,Object> data = Json.asObj(Json.parse(Json.stringify(store.db())));
        LinkedHashMap<String,Object> out = Json.object();
        if (!secrets) {
            for (Object o : Json.asArr(data.get("servers"))) {
                LinkedHashMap<String,Object> s = Json.asObj(o);
                s.remove("key"); s.remove("password"); s.put("remember", false); s.put("useImported", false);
            }
            data.remove("importedKey");
        }
        String name = (secrets ? "RemoteDrive-Term-backup-encrypted-" : "RemoteDrive-Term-backup-") + System.currentTimeMillis() + ".json";
        Path dest = Paths.get(System.getProperty("user.home"), "Desktop", name);
        String payload;
        if (secrets) {
            // A backup with credentials must never be written in the clear.
            String password = Json.opt(p, "password");
            if (password.isEmpty()) throw new Exception("加密备份需要口令");
            out.put("format", "rdt-encrypted-v1");
            data.put("envelope", Crypto.encrypt(Json.stringify(data), password));
            data.remove("servers"); data.remove("favorites"); data.remove("templates");
            payload = Json.stringify(data);
        } else {
            out.put("format", "hpc-pocket-config-v1");
            out.put("servers", data.get("servers"));
            out.put("favorites", data.get("favorites"));
            out.put("templates", data.get("templates"));
            payload = Json.stringify(out);
        }
        Store.writeText(dest, payload);
        event("notice", "备份已导出：" + dest);
        return Json.object().put("path", dest.toString()).put("encrypted", secrets);
    }

    private Object importBackup(LinkedHashMap<String,Object> p) throws Exception {
        // Desktop: read the most recent exported backup on Desktop; browser can also send content directly.
        String content = Json.opt(p, "content");
        if (content.isEmpty()) {
            Path dir = Paths.get(System.getProperty("user.home"), "Desktop");
            Optional<Path> latest = Files.list(dir)
                    .filter(x -> {
                        String n = x.getFileName().toString();
                        return (n.startsWith("RemoteDrive-Term-backup-") || n.startsWith("HPC-Pocket-"))
                                && n.endsWith(".json");
                    })
                    .max(Comparator.comparingLong(x -> x.toFile().lastModified()));
            if (!latest.isPresent()) throw new Exception("桌面上未找到备份文件，请先导出一份备份");
            content = new String(Files.readAllBytes(latest.get()), StandardCharsets.UTF_8);
        }
        LinkedHashMap<String,Object> backup = Json.asObj(Json.parse(content));
        String format = Json.opt(backup, "format");
        if ("rdt-encrypted-v1".equals(format)) {
            // Credentials are inside the envelope; the password is required to unwrap it.
            String password = Json.opt(p, "password");
            if (password.isEmpty()) throw new Exception("这是加密备份，请输入导出时设置的口令");
            String inner;
            try { inner = Crypto.decrypt(Json.opt(backup, "envelope"), password); }
            catch (javax.crypto.AEADBadTagException e) { throw new Exception("口令不正确，或备份文件已损坏"); }
            backup = Json.asObj(Json.parse(inner));
            format = Json.opt(backup, "format");
        }
        if (!"hpc-pocket-config-v1".equals(format)) throw new Exception("备份格式不受支持");
        ArrayList<Object> servers = Json.asArr(backup.get("servers"));
        if (servers.size() > 100) throw new Exception("备份中的连接数量超过限制");
        for (Object o : servers) {
            LinkedHashMap<String,Object> s = Json.asObj(o);
            String host = Json.opt(s, "host"), user = Json.opt(s, "user");
            int port = (int) Json.num(s.get("port"));
            if (host.isEmpty() || user.isEmpty() || port < 1 || port > 65535) throw new Exception("备份包含无效的连接记录");
            s.put("id", UUID.randomUUID().toString().replace("-", ""));
        }
        Json.asArr(store.db().get("servers")).addAll(servers);
        for (Object o : Json.asArr(backup.get("favorites"))) {
            LinkedHashMap<String,Object> f = Json.asObj(Json.parse(Json.stringify(o)));
            f.put("server", ""); // old ids replaced; user can re-point
            Json.asArr(store.db().get("favorites")).add(f);
        }
        for (Object o : Json.asArr(backup.get("templates"))) {
            LinkedHashMap<String,Object> t = Json.asObj(Json.parse(Json.stringify(o)));
            t.put("server", "");
            Json.asArr(store.db().get("templates")).add(t);
        }
        store.save();
        event("backupImported", state());
        return Json.object();
    }

    private static void renameEntry(ChannelSftp channel, String path, String target) throws Exception {
        int separator = target.lastIndexOf('/');
        String name = target.substring(separator + 1);
        if (!path.startsWith("/") || path.endsWith("/") || path.indexOf('\0') >= 0 || separator < 0
                || separator != path.lastIndexOf('/') || !path.startsWith(target.substring(0, separator + 1))
                || name.isBlank() || name.equals(".") || name.equals("..")
                || name.chars().anyMatch(c -> c < 32 || c == 127)) {
            throw new IOException("请输入有效的文件或目录名称，名称不能包含 / 或控制字符。");
        }
        if (path.equals(target)) return;
        if (remoteAttrsIfPresent(channel, target) != null) throw new IOException("当前目录已有同名文件或目录。");
        channel.rename(sftpLiteral(path), sftpLiteral(target));
    }

    private Object remoteDriveSettings() {
        LinkedHashMap<String,Object> st = store.readJson(Paths.get(store.rootPath(), "data", "settings.json"));
        return Json.object().put("settings", st);
    }

    private Object openTerminal(LinkedHashMap<String,Object> p) throws Exception {
        LinkedHashMap<String,Object> c = ssh.server(Json.opt(p, "server"));
        String dir = Json.opt(p, "directory");
        String cmd = "ssh -p " + Json.num(c.get("port")) + " " + Json.opt(c, "user") + "@" + Json.opt(c, "host");
        if (!dir.isEmpty()) cmd += " -t 'cd -- " + Ssh.shellQuote(dir) + " && exec $SHELL -l'";
        if (System.getProperty("os.name").toLowerCase().contains("win")) Runtime.getRuntime().exec(new String[]{"cmd", "/c", "start", "cmd", "/k", cmd});
        else Runtime.getRuntime().exec(new String[]{"x-terminal-emulator", "-e", cmd});
        return Json.object().put("command", cmd);
    }

    private static String basename(String path) { String[] a = path.split("/"); return a.length == 0 ? "" : a[a.length - 1]; }
    private static String sha256Text(String s) {
        return sha256Bytes(s.getBytes(StandardCharsets.UTF_8));
    }
    private static String sha256Bytes(byte[] bytes) {
        try { return Base64.getEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (Exception e) { throw new RuntimeException(e); }
    }
}
