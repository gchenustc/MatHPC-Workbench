package cn.hpc.term;

import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;

// Offline, transient loopback on port 0. No existing backend, SSH, account,
// update channel, production data path, or actual desktop shortcut is used.
public final class RuntimeEvidenceTest {
    private static void check(boolean ok, String label) {
        if (!ok) throw new AssertionError(label);
    }
    private static String sha(byte[] b) throws Exception {
        return String.format("%064x", new java.math.BigInteger(1, MessageDigest.getInstance("SHA-256").digest(b)));
    }
    private static String get(int port, String path) throws Exception {
        HttpURLConnection request=(HttpURLConnection) new URL("http://127.0.0.1:"+port+path).openConnection(Proxy.NO_PROXY);
        request.setConnectTimeout(3000);
        request.setReadTimeout(3000);
        request.setInstanceFollowRedirects(false);
        try (InputStream body=request.getInputStream()) {
            check(request.getResponseCode()==200,"unexpected HTTP result");
            check("no-store".equals(request.getHeaderField("Cache-Control")),"non-cacheable evidence");
            return new String(body.readAllBytes(),StandardCharsets.UTF_8);
        } finally { request.disconnect(); }
    }
    private static void run() throws Exception {
        Path root=Files.createTempDirectory("mathpc-local-evidence-"),web=root.resolve("web");
        Files.createDirectory(web);
        Path version=root.resolve("VERSION"),page=web.resolve("index.html"),other=web.resolve("other.html");
        String initial="<!doctype html><html><meta charset=\"utf-8\"><title>运行版本</title>\r\n";
        Files.writeString(page,initial);
        Files.writeString(other,initial);
        Files.writeString(version,"1.2.3\n");
        Store store=new Store(root);
        Server server=new Server(new Bridge(store,new Ssh(store)),web,0);
        server.start();
        try {
            int port=server.port();
            String index=get(port,"/");
            String evidence="<meta name=\"mathpc-index-sha256\" content=\""+sha(Files.readAllBytes(page))+"\">";
            check(index.contains(evidence) && initial.equals(index.replace(evidence,"")),"HTML digest must cover the exact template");
            check(get(port,"/index.html").equals(index),"same root alias");
            check(get(port,"/other.html").equals(initial),"unrelated HTML is not rewritten");
            Files.writeString(page,initial+"<body>v2");
            Files.writeString(version,"9.9.9\n");
            check(!get(port,"/").contains(evidence),"new template must have new evidence");
            check(index.contains(evidence),"loaded document stays identifiable");
            Map<?,?> health=(Map<?,?>)Json.parse(get(port,"/health"));
            check("1.2.3".equals(health.get("version")),"running startup version must not follow disk");
            check("remotedrive-term".equals(health.get("app")) && health.get("pid") instanceof Number &&
                health.get("build") instanceof String,"preserve existing health semantics");
            for (Class<?> c:new Class<?>[]{Server.class,Bridge.class}) {
                String key=c==Server.class?"serverSha256":"bridgeSha256";
                try (InputStream code=c.getResourceAsStream(c.getSimpleName()+".class")) {
                    check(sha(code.readAllBytes()).equals(health.get(key)),key);
                }
            }
            System.out.println("PASS runtime evidence: exact HTML bytes, page change, startup version and both Java classes");
        } finally {
            server.stop();
            for (Path p:new Path[]{page,other,version,web,root.resolve("data"),root}) Files.deleteIfExists(p);
        }
    }
    public static void main(String[] args) {
        // Server uses non-daemon HTTP workers. This is a standalone fixture JVM.
        try {run();} catch (Throwable e) {e.printStackTrace();System.exit(1);}
        System.exit(0);
    }
}
