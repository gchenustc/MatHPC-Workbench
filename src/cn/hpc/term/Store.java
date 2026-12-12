package cn.hpc.term;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/** Persistent store. Loads/writes HPC-Pocket db and RemoteDrive profiles/settings/history in their native formats. */
public final class Store {
    private final Path root;
    private final Path dbFile;
    private final Path profilesFile;
    private final Path settingsFile;
    private final Path historyFile;
    private final Path knownHostsFile;
    private final Path legacyDirectory;
    private LinkedHashMap<String,Object> db;

    public String rootPath() { return root.toString(); }

    public Store(Path root) {
        // This application owns its own configuration; it never reads another product's
        // data directory.
        this(root, null);
    }

    // The optional legacy source is kept only for fixture tests of the parser.
    Store(Path root, Path legacyDirectory) {
        this.root = root;
        this.legacyDirectory = legacyDirectory;
        this.dbFile = root.resolve("data").resolve("hpc-db.json");
        this.profilesFile = root.resolve("data").resolve("profiles.json");
        this.settingsFile = root.resolve("data").resolve("settings.json");
        this.historyFile = root.resolve("data").resolve("history.json");
        this.knownHostsFile = root.resolve("data").resolve("known_hosts");
        try { Files.createDirectories(root.resolve("data")); } catch (IOException e) { throw new RuntimeException(e); }
    }

    public synchronized LinkedHashMap<String,Object> db() {
        if (db == null) {
            db = readJson(dbFile);
            // A legacy profile can already contain servers but lack the lists/maps that
            // callers mutate in place. Keep their defaults attached to the loaded store.
            for (String key : new String[]{"servers","favorites","recent","templates","watched"})
                db.putIfAbsent(key, Json.array());
            db.putIfAbsent("positions", Json.object());
            db.putIfAbsent("homeOrder", new ArrayList<>(Arrays.asList("jobs","favorites","recent","expiry","downloads")));
            db.putIfAbsent("backgroundJobs", false);
            db.putIfAbsent("partialDownload", Json.object());
            // Older stores predate upload history; preserve existing download records.
            for (String history : new String[]{"downloadHistory", "uploadHistory"}) {
                if (!(db.get(history) instanceof List)) db.put(history, Json.array());
            }
            //_seedFromRemoteDrive();
            String kh = readText(knownHostsFile);
            if (!kh.isEmpty() && !db.containsKey("knownHosts")) db.put("knownHosts", kh);
        }
        return db;
    }

    public synchronized void save() {
        cancelDebounce();
        writeJson(dbFile, db());
        // keep known_hosts in sync for RemoteDrive compatibility
        String kh = Json.opt(db(), "knownHosts");
        if (!kh.isEmpty()) writeText(knownHostsFile, kh);
    }

    private final java.util.concurrent.ScheduledExecutorService debounce =
            java.util.concurrent.Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "rdt-saver"); t.setDaemon(true); return t;
            });
    private volatile java.util.concurrent.ScheduledFuture<?> pendingSave;
    private static final long SAVE_DELAY_MS = 800;

    /** High-frequency metadata writes (recent list) land on disk a moment later. */
    public synchronized void saveSoon() {
        cancelDebounce();
        pendingSave = debounce.schedule(this::save, SAVE_DELAY_MS, java.util.concurrent.TimeUnit.MILLISECONDS);
    }
    private void cancelDebounce() {
        if (pendingSave != null) { pendingSave.cancel(false); pendingSave = null; }
    }

    private ArrayList<Object> transferHistory(String key) {
        if (!"downloadHistory".equals(key) && !"uploadHistory".equals(key)) throw new IllegalArgumentException(key);
        LinkedHashMap<String,Object> data = db();
        if (!(data.get(key) instanceof List)) data.put(key, Json.array());
        return Json.asArr(data.get(key));
    }

    public synchronized void addTransferHistory(String key, Object record) {
        ArrayList<Object> history = transferHistory(key);
        history.add(0, record);
        if (history.size() > 200) history.subList(200, history.size()).clear();
        save();
    }

    public synchronized LinkedHashMap<String,Object> transferHistorySnapshot() {
        return Json.object().put("downloadHistory", new ArrayList<>(transferHistory("downloadHistory")))
                .put("uploadHistory", new ArrayList<>(transferHistory("uploadHistory")));
    }

    public synchronized void clearTransferHistory(String key) {
        transferHistory(key).clear();
        save();
    }

    public synchronized LinkedHashMap<String,Object> publicDb(String connectedId, String editServer, boolean notifications) {
        LinkedHashMap<String,Object> visible = new LinkedHashMap<>(db());
        visible.remove("offline");  // Retain legacy data on disk, but never send it to the renderer.
        LinkedHashMap<String,Object> copy = Json.asObj(Json.parse(Json.stringify(visible)));
        for (Object o : Json.asArr(copy.get("servers"))) {
            LinkedHashMap<String,Object> s = Json.asObj(o);
            String key = Json.opt(s, "key");
            s.put("hasKey", !key.isEmpty());
            if (!key.isEmpty()) s.put("keyFingerprint", "SHA256:" + sha256(key));
            s.remove("key"); s.remove("password");
        }
        copy.put("connectedId", connectedId == null ? "" : connectedId);
        copy.put("editServer", editServer == null ? "" : editServer);
        copy.put("notifications", notifications);
        return copy;
    }

    // ---- RemoteDrive compatibility -------------------------------------

    /** Scan the old portable directory without changing either store. The summary contains no connection or credential fields. */
    public synchronized JsonObject previewLegacyMigration() {
        if (legacyDirectory == null) throw new IllegalStateException("未配置外部数据来源");
        return legacyMigration().summary;
    }

    /** Apply only the additions that were previewed. A changed source or plan requires another preview. */
    public synchronized JsonObject applyLegacyMigration(String revision) {
        if (legacyDirectory == null) throw new IllegalStateException("未配置外部数据来源");
        LegacyMigration plan = legacyMigration();
        if (revision.isEmpty() || !revision.equals(plan.summary.get("revision")))
            throw new IllegalStateException("来源或当前配置已变化，请重新预览后再合并。");
        appendConfiguration(plan.servers, plan.favorites, Collections.emptyList());
        return plan.summary;
    }

    /** Persist additions as one DB write; do not update in-memory lists if the write fails. */
    synchronized void appendConfiguration(List<Object> servers, List<Object> favorites, List<Object> templates) {
        if (servers.isEmpty() && favorites.isEmpty() && templates.isEmpty()) return;
        LinkedHashMap<String,Object> current = db();
        LinkedHashMap<String,Object> next = new LinkedHashMap<>(current);
        appendRecords(next, "servers", servers);
        appendRecords(next, "favorites", favorites);
        appendRecords(next, "templates", templates);
        writeJson(dbFile, next);
        for (String key : Arrays.asList("servers", "favorites", "templates")) current.put(key, next.get(key));
        cancelDebounce();
    }

    private static void appendRecords(LinkedHashMap<String,Object> db, String key, List<Object> additions) {
        if (additions.isEmpty()) return;
        ArrayList<Object> records = new ArrayList<>(Json.asArr(db.get(key)));
        records.addAll(additions);
        db.put(key, records);
    }

    private static final class LegacyMigration {
        final JsonObject summary = Json.object();
        final ArrayList<Object> servers = Json.array(), favorites = Json.array();
    }

    private LegacyMigration legacyMigration() {
        LegacyMigration plan = new LegacyMigration();
        JsonObject summary = plan.summary;
        summary.put("source", legacyDirectory == null ? "" : legacyDirectory.toString());
        List<Object> profiles = legacyRows("profiles.json", "profiles", true, summary);
        List<Object> bookmarks = legacyRows("settings.json", "Bookmarks", false, summary);
        Map<String,Object> servers = new HashMap<>(), legacyProfiles = new HashMap<>();
        Set<List<String>> favoritePaths = new HashSet<>();
        for (Object s : Json.asArr(db().get("servers"))) servers.put(Json.opt(s, "id"), s);
        for (Object f : Json.asArr(db().get("favorites"))) {
            String path = remotePath("/", Json.opt(f, "path"));
            if (path != null) favoritePaths.add(Arrays.asList(Json.opt(f, "server"), path));
        }
        int profileDuplicates = 0, profileInvalid = 0, profileConflicts = 0;
        for (Object p : profiles) {
            String id = legacyString(p, "Id").trim();
            String host = legacyString(p, "Host").trim(), user = legacyString(p, "Username").trim();
            long port = Json.num(Json.asObj(p).get("Port"));
            String start = remotePath("/", legacyString(p, "RemotePath"));
            if (id.isEmpty() || host.isEmpty() || user.isEmpty() || port < 1 || port > 65535 || start == null) {
                profileInvalid++;
                continue;
            }
            if (legacyProfiles.putIfAbsent(id, p) != null) { profileDuplicates++; continue; }
            Object current = servers.get(id);
            if (current != null) {
                if (host.equalsIgnoreCase(Json.opt(current, "host")) && user.equals(Json.opt(current, "user"))
                        && port == Json.num(Json.asObj(current).get("port"))) profileDuplicates++;
                else profileConflicts++;
                continue;
            }
            String keyPath = legacyString(p, "KeyPath");
            JsonObject s = Json.object().put("id", id).put("name", legacyString(p, "Name")).put("host", host)
                    .put("port", port).put("user", user).put("mode", "key".equalsIgnoreCase(legacyString(p, "AuthMode")) ? "key" : "password")
                    .put("key", "").put("password", "").put("remember", false).put("rdKeyPath", keyPath)
                    .put("rdRemotePath", start).put("start", start).put("reminderDays", "7,1,0")
                    .put("expires", 0).put("stopExpired", false);
            plan.servers.add(s);
            servers.put(id, s);
        }
        int bookmarkDuplicates = 0, bookmarkInvalid = 0, bookmarkUnlinked = 0;
        for (Object b : bookmarks) {
            String id = legacyString(b, "ProfileId").trim();
            Object profile = legacyProfiles.get(id), server = servers.get(id);
            if (profile == null || server == null || !sameEndpoint(profile, server)) { bookmarkUnlinked++; continue; }
            // Old RelativePath is relative to the portable app's configured mount root, not to / or this app's start folder.
            Object rawPath = Json.asObj(b).get("RelativePath");
            String path = rawPath instanceof String ? remotePath(legacyString(profile, "RemotePath"), ((String) rawPath).replace('\\', '/')) : null;
            if (path == null) { bookmarkInvalid++; continue; }
            if (!favoritePaths.add(Arrays.asList(id, path))) { bookmarkDuplicates++; continue; }
            plan.favorites.add(Json.object().put("server", id).put("path", path)
                    .put("name", legacyString(b, "Name")).put("pinned", false));
        }
        summary.put("profiles", migrationCounts(profiles.size(), plan.servers.size(), profileDuplicates, profileInvalid, profileConflicts));
        summary.put("bookmarks", migrationCounts(bookmarks.size(), plan.favorites.size(), bookmarkDuplicates, bookmarkInvalid, bookmarkUnlinked));
        try {
            String content = Json.stringify(Arrays.asList(summary, plan.servers, plan.favorites));
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256").digest(content.getBytes(StandardCharsets.UTF_8));
            summary.put("revision", Base64.getUrlEncoder().withoutPadding().encodeToString(digest));
        } catch (java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
        return plan;
    }

    private static boolean sameEndpoint(Object legacy, Object current) {
        return legacyString(legacy, "Host").trim().equalsIgnoreCase(Json.opt(current, "host"))
                && legacyString(legacy, "Username").trim().equals(Json.opt(current, "user"))
                && Json.num(Json.asObj(legacy).get("Port")) == Json.num(Json.asObj(current).get("port"));
    }

    private List<Object> legacyRows(String file, String key, boolean arrayAllowed, JsonObject summary) {
        String status;
        if (legacyDirectory == null) { summary.put(file, "missing"); return Collections.emptyList(); }
        try {
            try (InputStream in = Files.newInputStream(legacyDirectory.resolve(file))) {
                int limit = 8 * 1024 * 1024;
                byte[] bytes = in.readNBytes(limit + 1);
                if (bytes.length > limit) { summary.put(file, "unreadable"); return Collections.emptyList(); }
                String text = new String(bytes, StandardCharsets.UTF_8);
                if (text.startsWith("\uFEFF")) text = text.substring(1);
                Object json = Json.parse(text);
                Object rows = arrayAllowed && json instanceof List ? json : Json.asObj(json).get(key);
                if (rows instanceof List) { summary.put(file, "ok"); return Json.asArr(rows); }
                status = "invalid";
            }
        } catch (NoSuchFileException e) { status = "missing"; }
        catch (IOException | SecurityException e) { status = "unreadable"; }
        catch (RuntimeException | StackOverflowError e) { status = "invalid"; }
        summary.put(file, status);
        return Collections.emptyList();
    }

    private static JsonObject migrationCounts(int found, int add, int duplicate, int invalid, int conflict) {
        return Json.object().put("found", found).put("add", add).put("duplicate", duplicate).put("invalid", invalid).put("conflict", conflict);
    }

    private static String legacyString(Object record, String name) {
        Object value = Json.asObj(record).get(name);
        return value instanceof String ? (String) value : "";
    }

    private static String remotePath(String base, String path) {
        if (!path.startsWith("/")) path = base + "/" + path;
        ArrayList<String> parts = new ArrayList<>();
        for (String piece : path.split("/")) {
            if (piece.equals("..") || piece.codePoints().anyMatch(Character::isISOControl)) return null;
            if (!piece.isEmpty() && !piece.equals(".")) parts.add(piece);
        }
        return "/" + String.join("/", parts);
    }

    /** Import RemoteDrive profiles.json into HPC-Pocket server records (idempotent by original id). */
    public int importRemoteDriveProfiles() {
        LinkedHashMap<String,Object> d = db();
        ArrayList<Object> servers = Json.asArr(d.get("servers"));
        Set<String> existing = new HashSet<>();
        for (Object o : servers) existing.add(Json.opt(o, "id"));
        int added = 0;
        for (Object o : Json.asArr(readJson(profilesFile).get("profiles"))) {
            LinkedHashMap<String,Object> p = Json.asObj(o);
            String id = Json.opt(p, "Id");
            if (id.isEmpty() || existing.contains(id)) continue;
            LinkedHashMap<String,Object> s = Json.object();
            s.put("id", id);
            s.put("name", Json.opt(p, "Name"));
            s.put("host", Json.opt(p, "Host"));
            s.put("port", (int) Json.num(p.get("Port")));
            s.put("user", Json.opt(p, "Username"));
            s.put("mode", "key".equals(Json.opt(p, "AuthMode")) ? "key" : "password");
            s.put("key", "");
            s.put("password", "");
            s.put("remember", false);
            s.put("rdKeyPath", Json.opt(p, "KeyPath"));
            s.put("rdRemotePath", Json.opt(p, "RemotePath"));
            s.put("rdCredentialTarget", Json.opt(p, "PasswordCredentialTarget"));
            s.put("start", Json.opt(p, "RemotePath").isEmpty() ? "/" : Json.opt(p, "RemotePath"));
            s.put("reminderDays", "7,1,0");
            s.put("expires", 0);
            s.put("stopExpired", false);
            servers.add(s);
            added++;
        }
        if (added > 0) save();
        return added;
    }

    public synchronized String remoteDriveProfilesJson() {
        ArrayList<Object> out = Json.array();
        for (Object o : Json.asArr(db().get("servers"))) {
            LinkedHashMap<String,Object> s = Json.asObj(o);
            LinkedHashMap<String,Object> p = Json.object();
            String id = Json.opt(s, "id");
            p.put("Id", id);
            p.put("Name", Json.opt(s, "name"));
            p.put("Host", Json.opt(s, "host"));
            p.put("Port", (int) Json.num(s.get("port")));
            p.put("Username", Json.opt(s, "user"));
            String keyPath = Json.opt(s, "keyPath");
            p.put("KeyPath", keyPath.isEmpty() ? Json.opt(s, "rdKeyPath") : keyPath);
            String remotePath = Json.opt(s, "start");
            p.put("RemotePath", remotePath.isEmpty() ? Json.opt(s, "rdRemotePath", "/") : remotePath);
            p.put("Drive", "");
            p.put("ReadOnly", false);
            p.put("AutoMount", false);
            p.put("AutoReconnect", true);
            p.put("TimeoutSeconds", 15);
            p.put("KeepAliveSeconds", 15);
            p.put("SshfsDirectory", "");
            p.put("Origin", "RemoteDrive-Term");
            p.put("AuthMode", "key".equals(Json.opt(s, "mode")) ? "key" : "password");
            p.put("PasswordCredentialTarget", "");
            out.add(p);
        }
        // RemoteDrive uses a bare JSON array for profiles.json.
        return Json.stringify(out);
    }

    /** Merge RemoteDrive settings bookmarks into favorites. */
    public int importRemoteDriveBookmarks() {
        LinkedHashMap<String,Object> st = readJson(settingsFile);
        ArrayList<Object> favorites = Json.asArr(db().get("favorites"));
        Set<String> seen = new HashSet<>();
        for (Object o : favorites) seen.add(Json.opt(o, "server") + "\u0000" + Json.opt(o, "path"));
        int added = 0;
        for (Object o : Json.asArr(st.get("Bookmarks"))) {
            LinkedHashMap<String,Object> b = Json.asObj(o);
            String pid = Json.opt(b, "ProfileId");
            String rel = Json.opt(b, "RelativePath");
            String full = rel.startsWith("/") ? rel : "/" + rel;
            if (pid.isEmpty() || seen.contains(pid + "\u0000" + full)) continue;
            LinkedHashMap<String,Object> f = Json.object();
            f.put("server", pid);
            f.put("path", full);
            f.put("name", Json.opt(b, "Name"));
            f.put("pinned", false);
            favorites.add(f);
            seen.add(pid + "\u0000" + full);
            added++;
        }
        if (added > 0) save();
        return added;
    }

    /** Append a RemoteDrive-compatible history record. */
    public void recordHistory(String profileId, String profileName, String action, boolean success, long durationMs, String detail) {
        ArrayList<Object> h = Json.asArr(readJson(historyFile, "history").get("history"));
        LinkedHashMap<String,Object> r = Json.object();
        r.put("ProfileId", profileId);
        r.put("ProfileName", profileName);
        r.put("Action", action);
        r.put("Success", success);
        r.put("Time", java.time.OffsetDateTime.now().toString());
        r.put("DurationMilliseconds", durationMs);
        r.put("Detail", detail == null ? "" : detail);
        h.add(r);
        while (h.size() > 200) h.remove(0);
        writeText(historyFile, Json.stringify(h));
    }

    public ArrayList<Object> history() { return Json.asArr(readJson(historyFile, "history").get("history")); }
    public void clearHistory() { writeText(historyFile, "[]"); }

    // ---- helpers --------------------------------------------------------
    public LinkedHashMap<String,Object> readJson(Path p) { return readJson(p, "profiles"); }

    /** Read JSON, wrapping a bare array under arrayKey (RemoteDrive uses bare arrays for profiles/history). */
    public LinkedHashMap<String,Object> readJson(Path p, String arrayKey) {
        String t = readText(p);
        if (t.isEmpty()) return Json.object();
        try {
            Object o = Json.parse(t);
            if (o instanceof List) {
                LinkedHashMap<String,Object> w = Json.object();
                w.put(arrayKey, o);
                return w;
            }
            return Json.asObj(o);
        } catch (Exception e) { return Json.object(); }
    }
    public static String readText(Path p) {
        try { return new String(Files.readAllBytes(p), StandardCharsets.UTF_8); }
        catch (IOException e) { return ""; }
    }
    public static void writeText(Path p, String s) {
        try {
            Files.createDirectories(p.getParent());
            Path tmp = p.resolveSibling(p.getFileName() + ".tmp");
            Files.write(tmp, s.getBytes(StandardCharsets.UTF_8));
            Files.move(tmp, p, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) { throw new RuntimeException(e); }
    }
    public static void writeJson(Path p, Object o) { writeText(p, Json.stringify(o)); }

    public static String sha256(String s) {
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            byte[] bytes = java.util.Base64.getDecoder().decode(s);
            return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(md.digest(bytes));
        } catch (Exception e) { return "unavailable"; }
    }
}
