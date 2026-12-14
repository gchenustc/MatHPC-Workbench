package cn.hpc.term;

import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/** Local HTTP server: serves the desktop UI and exposes the JSON-RPC bridge. */
public final class Server {
    private final Bridge bridge;
    private final Path webRoot;
    private final HttpServer http;
    // Capture the served backend at startup, not the possibly replaced class
    // files on disk when a user checks a long-running session.
    private final String serverSha256 = classFingerprint(Server.class);
    private final String bridgeSha256 = classFingerprint(Bridge.class);
    private final CopyOnWriteArrayList<LinkedBlockingQueue<String>> eventClients = new CopyOnWriteArrayList<>();

    public Server(Bridge bridge, Path webRoot, int port) throws IOException {
        this.bridge = bridge;
        this.webRoot = webRoot;
        this.http = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        this.http.createContext("/", this::serveStatic);
        this.http.createContext("/rpc", this::rpc);
        this.http.createContext("/events", this::events);
        // Identity + build stamp. The desktop shell uses this to notice that the running
        // backend is older than the files on disk and replace it instead of reusing it.
        this.http.createContext("/media", this::media);
        this.http.createContext("/native-drag-content", this::nativeDragContent);
        this.http.createContext("/native-drag-range", this::nativeDragRange);
        this.http.createContext("/health", this::health);
        this.http.setExecutor(Executors.newFixedThreadPool(8));
        bridge.onEvent((name, data) -> {
            String msg = "data:" + Json.stringify(Json.object().put("name", name).put("data", data)) + "\n\n";
            for (LinkedBlockingQueue<String> q : eventClients) q.offer(msg);
        });
    }

    private void serveStatic(HttpExchange x) throws IOException {
        String path = x.getRequestURI().getPath();
        if ("/".equals(path)) path = "/index.html";
        Path file = webRoot.resolve(path.substring(1)).normalize();
        if (!file.startsWith(webRoot) || !Files.isRegularFile(file)) {
            byte[] b = "Not Found".getBytes(StandardCharsets.UTF_8);
            x.sendResponseHeaders(404, b.length); x.getResponseBody().write(b); x.close(); return;
        }
        byte[] b = Files.readAllBytes(file);
        String ct = "text/html; charset=utf-8";
        String n = file.getFileName().toString().toLowerCase();
        // ES modules must be served with a JavaScript type, or the browser refuses to
        // execute them (.mjs is not covered by the .js check below).
        if (file.equals(webRoot.resolve("index.html"))) b = identifyIndex(b);
        if (n.endsWith(".js") || n.endsWith(".mjs")) ct = "application/javascript; charset=utf-8";
        if (n.endsWith(".wasm")) ct = "application/wasm";
        else if (n.endsWith(".css")) ct = "text/css; charset=utf-8";
        else if (n.endsWith(".json")) ct = "application/json; charset=utf-8";
        else if (n.endsWith(".png")) ct = "image/png";
        x.getResponseHeaders().set("Content-Type", ct);
        x.getResponseHeaders().set("Cache-Control", "no-store");
        x.sendResponseHeaders(200, b.length);
        x.getResponseBody().write(b); x.close();
    }

    private void rpc(HttpExchange x) throws IOException {
        x.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        if ("OPTIONS".equals(x.getRequestMethod())) { x.sendResponseHeaders(204, -1); x.close(); return; }
        String body = new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        try {
            LinkedHashMap<String,Object> req = Json.asObj(Json.parse(body));
            String id = Json.opt(req, "id"), action = Json.opt(req, "action"), json = Json.opt(req, "json");
            CompletableFuture<Object> future = new CompletableFuture<>();
            bridge.call(id, action, json, (rid, value, error) -> {
                if (error != null) future.complete(Json.object().put("error", error));
                else future.complete(Json.object().put("value", value == null ? Json.object() : value));
            });
            Object result = future.get(120, TimeUnit.SECONDS);
            byte[] b = Json.stringify(result).getBytes(StandardCharsets.UTF_8);
            x.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
            x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b);
        } catch (Exception e) {
            byte[] b = Json.stringify(Json.object().put("error", Bridge.friendly(e instanceof ExecutionException ? (Exception) e.getCause() : e))).getBytes(StandardCharsets.UTF_8);
            x.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
            x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b);
        }
        x.close();
    }

    private void events(HttpExchange x) throws IOException {
        x.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
        x.getResponseHeaders().set("Cache-Control", "no-cache");
        x.getResponseHeaders().set("Connection", "keep-alive");
        x.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        x.sendResponseHeaders(200, 0);
        OutputStream os = x.getResponseBody();
        os.write(": connected\n\n".getBytes(StandardCharsets.UTF_8)); os.flush();
        LinkedBlockingQueue<String> q = new LinkedBlockingQueue<>();
        eventClients.add(q);
        try {
            while (!Thread.currentThread().isInterrupted()) {
                String s = q.poll(1, TimeUnit.SECONDS);
                if (s != null) { os.write(s.getBytes(StandardCharsets.UTF_8)); os.flush(); }
                else os.write(": ping\n\n".getBytes(StandardCharsets.UTF_8));
                os.flush();
            }
        } catch (Exception ignored) {
        } finally { eventClients.remove(q); try { os.close(); } catch (Exception ignored) {} }
    }

    private static String sha256(byte[] bytes) {
        try {
            byte[] hash = java.security.MessageDigest.getInstance("SHA-256").digest(bytes);
            StringBuilder text = new StringBuilder(64);
            for (byte b : hash) text.append(Integer.toHexString(256 + (b & 255)), 1, 3);
            return text.toString();
        } catch (java.security.NoSuchAlgorithmException e) { return ""; }
    }

    private static String classFingerprint(Class<?> type) {
        try (InputStream in = type.getResourceAsStream(type.getSimpleName() + ".class")) {
            if (in == null) return "";
            int max = 4 * 1024 * 1024;
            byte[] bytes = in.readNBytes(max + 1);
            return bytes.length > max || bytes.length == 0 ? "" : sha256(bytes);
        } catch (IOException | RuntimeException e) { return ""; }
    }

    // Identify the exact index template served to THIS page. A later fetch of
    // index.html would only describe the disk, hiding in-place replacements.
    private static byte[] identifyIndex(byte[] bytes) {
        String marker = "<meta charset=\"utf-8\">";
        String html = new String(bytes, StandardCharsets.UTF_8);
        int pos = html.indexOf(marker);
        if (pos < 0 || pos > 512) return bytes;
        pos += marker.length();
        return (html.substring(0, pos) + "<meta name=\"mathpc-index-sha256\" content=\""
                + sha256(bytes) + "\">" + html.substring(pos)).getBytes(StandardCharsets.UTF_8);
    }

    private void health(HttpExchange x) throws IOException {
        byte[] b = Json.stringify(Json.object()
                .put("app", "remotedrive-term")
                .put("build", buildStamp(webRoot))
                .put("version", bridge.startupVersion())
                .put("serverSha256", serverSha256)
                .put("bridgeSha256", bridgeSha256)
                .put("pid", ProcessHandle.current().pid())).getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        x.getResponseHeaders().set("Cache-Control", "no-store");
        x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b); x.close();
    }

    /**
     * Fingerprint of the code this process is running. It covers the compiled classes and
     * the web assets, so replacing either makes a stale backend detectable.
     */
    public static String buildStamp(Path webRoot) {
        long newest = 0;
        int files = 0;
        for (Path p : new Path[]{webRoot.resolve("index.html"), codeLocation()}) {
            try {
                if (p == null || !Files.exists(p)) continue;
                if (Files.isDirectory(p)) {
                    // Classes sit at build/cn/hpc/term/*.class, four levels below the root.
                    // A shallow walk silently skipped every .class, so redeploying a class
                    // produced an identical stamp and stale backends looked up to date.
                    try (java.util.stream.Stream<Path> s = Files.walk(p, 16)) {
                        for (Path f : (Iterable<Path>) s.filter(Files::isRegularFile)::iterator) {
                            newest = Math.max(newest, Files.getLastModifiedTime(f).toMillis());
                            files++;
                        }
                    }
                } else {
                    newest = Math.max(newest, Files.getLastModifiedTime(p).toMillis());
                    files++;
                }
            } catch (IOException ignored) {}
        }
        return files + "-" + newest;
    }

    /** Directory holding our own .class files, or null when it cannot be determined. */
    private static Path codeLocation() {
        try {
            java.security.CodeSource cs = Server.class.getProtectionDomain().getCodeSource();
            if (cs == null || cs.getLocation() == null) return null;
            return Paths.get(cs.getLocation().toURI());
        } catch (Exception e) { return null; }
    }

    /**
     * Serves a previewable remote file (image or PDF) to the page. Chromium's built-in PDF
     * viewer refuses data: URLs — it shows an empty frame — so the bytes have to come from
     * a real HTTP response with the right content type and range support.
     *   /media?server=<id>&path=<remote>
     */
    private void media(HttpExchange x) throws IOException {
        java.net.URI uri = x.getRequestURI();
        Map<String,String> q = new HashMap<>();
        if (uri.getRawQuery() != null) {
            for (String pair : uri.getRawQuery().split("&")) {
                int i = pair.indexOf('=');
                if (i > 0) q.put(java.net.URLDecoder.decode(pair.substring(0, i), StandardCharsets.UTF_8),
                        java.net.URLDecoder.decode(pair.substring(i + 1), StandardCharsets.UTF_8));
            }
        }
        String srv = q.getOrDefault("server", ""), path = q.getOrDefault("path", "");
        byte[] body;
        String name = path.toLowerCase();
        String type = name.endsWith(".pdf") ? "application/pdf"
                : name.endsWith(".png") ? "image/png"
                : name.endsWith(".webp") ? "image/webp"
                : name.endsWith(".gif") ? "image/gif"
                : name.endsWith(".bmp") ? "image/bmp"
                : name.endsWith(".jpg") || name.endsWith(".jpeg") ? "image/jpeg" : "";
        try {
            if (srv.isEmpty() || path.isEmpty()) throw new IllegalArgumentException("参数不完整");
            if (type.isEmpty()) throw new IllegalArgumentException("不支持该类型");
            body = bridge.previewBytes(srv, path);
        } catch (Exception e) {
            byte[] msg = Bridge.friendly(e).getBytes(StandardCharsets.UTF_8);
            x.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
            x.sendResponseHeaders(404, msg.length);
            x.getResponseBody().write(msg);
            x.close();
            return;
        }
        x.getResponseHeaders().set("Content-Type", type);
        // inline + a filename make Chromium view it instead of downloading.
        x.getResponseHeaders().set("Content-Disposition", "inline; filename=\"preview\"");
        x.getResponseHeaders().set("Cache-Control", "no-store");
        x.getResponseHeaders().set("Accept-Ranges", "none");
        x.sendResponseHeaders(200, body.length);
        try (OutputStream os = x.getResponseBody()) { os.write(body); }
        x.close();
    }

    private final Semaphore nativeDragSlots = new Semaphore(2);
    private static boolean nativeDragAuthorized(HttpExchange x, String path) {
        String key = System.getenv("RDT_NATIVE_DRAG_KEY");
        String supplied = x.getRequestHeaders().getFirst("X-RDT-Native-Drag-Key");
        return path.equals(x.getRequestURI().getPath()) && key != null && !key.isEmpty() && supplied != null
                && java.security.MessageDigest.isEqual(key.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8));
    }

    private static Map<String,String> nativeDragQuery(HttpExchange x) {
        Map<String,String> params = new HashMap<>();
        String query = x.getRequestURI().getRawQuery();
        if (query != null) for (String pair : query.split("&")) {
            int i = pair.indexOf('=');
            if (i > 0) params.put(URLDecoder.decode(pair.substring(0, i), StandardCharsets.UTF_8),
                    URLDecoder.decode(pair.substring(i + 1), StandardCharsets.UTF_8));
        }
        return params;
    }

    private static final java.util.regex.Pattern DRAG_RANGE = java.util.regex.Pattern.compile("bytes=([0-9]{1,16})-([0-9]{1,16})");

    private void nativeDragRange(HttpExchange x) throws IOException {
        try {
            if (!nativeDragAuthorized(x, "/native-drag-range")) { x.sendResponseHeaders(404, -1); return; }
            boolean head = "HEAD".equals(x.getRequestMethod());
            if (!head && !"GET".equals(x.getRequestMethod())) { x.sendResponseHeaders(405, -1); return; }
            if (!nativeDragSlots.tryAcquire()) { x.sendResponseHeaders(429, -1); return; }
            try {
                x.getResponseHeaders().set("Cache-Control", "no-store");
                long size, start = 0, end = -1;
                int mtime;
                Map<String,String> query;
                try {
                    query = nativeDragQuery(x);
                    size = Long.parseLong(query.getOrDefault("size", ""));
                    mtime = Integer.parseInt(query.getOrDefault("mtime", ""));
                } catch (IllegalArgumentException e) { x.sendResponseHeaders(400, -1); return; }
                if (head) {
                    if (size != 0 || x.getRequestHeaders().containsKey("Range")) { x.sendResponseHeaders(416, -1); return; }
                } else {
                    var range = DRAG_RANGE.matcher(x.getRequestHeaders().getFirst("Range") == null ? "" : x.getRequestHeaders().getFirst("Range"));
                    if (!range.matches()) { x.sendResponseHeaders(416, -1); return; }
                    start = Long.parseLong(range.group(1));
                    end = Long.parseLong(range.group(2));
                    if (end < start || end >= size || end - start >= Bridge.NATIVE_DRAG_RANGE_LIMIT) {
                        x.sendResponseHeaders(416, -1);
                        return;
                    }
                }
                byte[] bytes;
                try {
                    bytes = bridge.nativeDragRange(query.getOrDefault("server", ""), query.getOrDefault("path", ""),
                            size, mtime, start, (int) (end - start + 1));
                } catch (Exception e) { x.sendResponseHeaders(409, -1); return; }
                x.getResponseHeaders().set("Content-Type", "application/octet-stream");
                if (head) {
                    x.getResponseHeaders().set("Content-Length", "0");
                    x.sendResponseHeaders(200, -1);
                } else {
                    x.getResponseHeaders().set("Content-Range", "bytes " + start + "-" + end + "/" + size);
                    x.sendResponseHeaders(206, bytes.length);
                    x.getResponseBody().write(bytes);
                }
            } finally { nativeDragSlots.release(); }
        } finally { x.close(); }
    }

    private void nativeDragContent(HttpExchange x) throws IOException {
        try {
            if (!nativeDragAuthorized(x, "/native-drag-content")) {
                x.sendResponseHeaders(404, -1);
                return;
            }
            x.getResponseHeaders().set("Cache-Control", "no-store");
            if ("HEAD".equals(x.getRequestMethod())) { x.sendResponseHeaders(204, -1); return; }
            if (!"GET".equals(x.getRequestMethod())) { x.sendResponseHeaders(405, -1); return; }
            if (!nativeDragSlots.tryAcquire()) { x.sendResponseHeaders(429, -1); return; }
            boolean[] started = {false};
            try {
                Map<String,String> q = nativeDragQuery(x);
                bridge.nativeDragContent(q.getOrDefault("server", ""), q.getOrDefault("path", ""), size -> {
                    x.getResponseHeaders().set("Content-Type", "application/octet-stream");
                    x.getResponseHeaders().set("X-RDT-File-Size", Long.toString(size));
                    try { x.sendResponseHeaders(200, size == 0 ? -1 : size); started[0] = true; }
                    catch (IOException e) { throw new UncheckedIOException(e); }
                    return x.getResponseBody();
                });
            } catch (Exception e) {
                if (!started[0]) {
                    byte[] message = Bridge.friendly(e).getBytes(StandardCharsets.UTF_8);
                    x.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
                    x.sendResponseHeaders(400, message.length);
                    x.getResponseBody().write(message);
                }
            } finally { nativeDragSlots.release(); }
        } finally { x.close(); }
    }

    public void start() { http.start(); }
    public int port() { return http.getAddress().getPort(); }
    public void stop() { http.stop(0); }
}
