package cn.hpc.term;

import com.jcraft.jsch.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/** SSH/SFTP session wrapper (ported from HPC-Pocket MainActivity). */
public final class Ssh implements AutoCloseable {

    /** Marker returned to the UI when a password-mode login has no password yet. */
    public static final String NEED_PASSWORD = "NEED_PASSWORD";
    private final Store store;
    private Session session;
    private ChannelSftp sftp;
    private volatile String serverId = "";
    private final Map<String,String> tempSecrets;
    private volatile boolean uploadCancelled, downloadCancelled, analysisCancelled;

    public Ssh(Store store) { this(store, new java.util.concurrent.ConcurrentHashMap<>()); }

    private Ssh(Store store, Map<String,String> secrets) {
        this.store = store;
        this.tempSecrets = secrets;
    }

    // A tab owns its transport, decoder, working directory and history. The
    // normal in-memory password cache is shared, never persisted by a tab.
    Ssh terminalConnection() { return new Ssh(store, tempSecrets); }

    public String connectedId() { return serverId; }
    public boolean connected() { return session != null && session.isConnected() && sftp != null && sftp.isConnected(); }
    public void setTempSecret(String id, String pwd) { tempSecrets.put(id, pwd); }
    public boolean hasTempSecret(String id) {
        String v = tempSecrets.get(id);
        return v != null && !v.isEmpty();
    }
    public void cancelUpload() { uploadCancelled = true; }
    public void cancelDownload() { downloadCancelled = true; }
    public void cancelAnalysis() { analysisCancelled = true; }
    public boolean analysisCancelled() { return analysisCancelled; }
    public void resetAnalysis() { analysisCancelled = false; }

    public LinkedHashMap<String,Object> server(String id) {
        for (Object o : Json.asArr(store.db().get("servers"))) {
            LinkedHashMap<String,Object> s = Json.asObj(o);
            if (Json.opt(s, "id").equals(id)) return s;
        }
        throw new IllegalStateException("请先添加服务器");
    }

    public synchronized void disconnect() {
        closePty();
        closeSftp();
        if (session != null) { try { session.disconnect(); } catch (Exception ignored) {} }
        session = null; serverId = "";
    }

    private void closeSftp() {
        if (sftp != null) { try { sftp.disconnect(); } catch (Exception ignored) {} }
        sftp = null;
    }

    public Session newSession(LinkedHashMap<String,Object> c) throws Exception {
        if ("key".equals(Json.opt(c, "mode")) && Json.bool(c.get("stopExpired"))
                && Json.num(c.get("expires")) > 0 && System.currentTimeMillis() >= Json.num(c.get("expires")))
            throw new Exception("此密钥已达到本机停用时间。请更换密钥或修改到期设置。");
        JSch jsch = new JSch();
        String known = Json.opt(store.db(), "knownHosts");
        if (!known.isEmpty()) jsch.setKnownHosts(new ByteArrayInputStream(known.getBytes(StandardCharsets.UTF_8)));
        if ("key".equals(Json.opt(c, "mode"))) {
            String b64 = Json.opt(c, "key");
            if (b64.isEmpty()) {
                // Prefer the user-chosen key file, then the imported RemoteDrive path.
                String path = Json.opt(c, "keyPath");
                if (path.isEmpty()) path = Json.opt(c, "rdKeyPath");
                if (!path.isEmpty() && Files.exists(Paths.get(path))) {
                    b64 = Base64.getEncoder().encodeToString(Files.readAllBytes(Paths.get(path)));
                }
            }
            if (b64.isEmpty()) throw new Exception("请先导入私钥");
            byte[] key = Base64.getDecoder().decode(b64);
            String phrase = Json.opt(c, "keyPassphrase");
            jsch.addIdentity(Json.opt(c, "id"), key, null, phrase.getBytes(StandardCharsets.UTF_8));
            Arrays.fill(key, (byte) 0);
        }
        Session next = jsch.getSession(Json.opt(c, "user"), Json.opt(c, "host"), (int) Json.num(c.get("port")));
        next.setConfig("StrictHostKeyChecking", "ask");
        next.setConfig("PreferredAuthentications", "key".equals(Json.opt(c, "mode"))
                ? "publickey,keyboard-interactive" : "password,keyboard-interactive");
        String pwd = Json.opt(c, "password");
        if (pwd.isEmpty()) pwd = tempSecrets.getOrDefault(Json.opt(c, "id"), "");
        if (pwd.isEmpty()) pwd = tempSecrets.getOrDefault(Json.opt(c, "host") + "@" + Json.opt(c, "user"), "");
        boolean passwordMode = "password".equals(Json.opt(c, "mode"));
        if (passwordMode && !pwd.isEmpty()) {
            next.setPassword(pwd);
            // Let JSch re-supply it if the server asks twice (e.g. expired password flow).
            next.setConfig("PreferredAuthentications", "password,keyboard-interactive");
        }
        next.setUserInfo(new Auth(next, pwd));
        next.setTimeout(25000);
        next.setServerAliveInterval(15000);
        next.setServerAliveCountMax(2);
        try {
            next.connect(20000);
            rememberHost(next.getHostKey());
            return next;
        } catch (Exception e) {
            next.disconnect();
            // No password on hand: tell the UI to collect one instead of surfacing
            // JSch's "Auth cancel for methods ..." message.
            if (passwordMode && pwd.isEmpty()) throw new Exception(NEED_PASSWORD);
            throw e;
        }
    }

    // Parallel logins can start from the same known_hosts snapshot. Check the
    // accepted peer against the latest list and append just this new key.
    private void rememberHost(HostKey peer) throws Exception {
        synchronized (store) {
            String latest = Json.opt(store.db(), "knownHosts");
            JSch current = new JSch();
            current.setKnownHosts(new ByteArrayInputStream(latest.getBytes(StandardCharsets.UTF_8)));
            int match = current.getHostKeyRepository().check(peer.getHost(), Base64.getDecoder().decode(peer.getKey()));
            if (match == HostKeyRepository.CHANGED) throw new IOException("服务器主机密钥已变化，已中止连接。");
            if (match == HostKeyRepository.OK) return;
            String separator = latest.isEmpty() || latest.endsWith("\n") ? "" : "\n";
            store.db().put("knownHosts", latest + separator + peer.getHost() + " " + peer.getType() + " " + peer.getKey() + "\n");
            store.save();
        }
    }

    /** UserInfo that auto-accepts first-seen hosts but hard-rejects changed fingerprints. */
    private final class Auth implements UserInfo, UIKeyboardInteractive {
        private final Session s;
        private final String secret;   // password for this attempt, may be empty
        Auth(Session s, String secret) { this.s = s; this.secret = secret == null ? "" : secret; }
        public String getPassphrase() { return secret.isEmpty() ? null : secret; }
        public String getPassword() { return secret.isEmpty() ? null : secret; }
        // Returning false here is what produced "Auth cancel": only allow the prompt when
        // we actually hold a password to hand over.
        public boolean promptPassword(String m) { return !secret.isEmpty(); }
        public boolean promptPassphrase(String m) { return !secret.isEmpty(); }
        public boolean promptYesNo(String message) {
            if (message.contains("REMOTE HOST IDENTIFICATION HAS CHANGED")) return false;
            // RemoteDrive policy: first-seen keys are trusted in this portable app; changed keys are hard-rejected.
            return true;
        }
        public void showMessage(String message) { }
        public String[] promptKeyboardInteractive(String d, String n, String instr, String[] prompts, boolean[] echo) {
            String cached = secret.isEmpty()
                    ? tempSecrets.getOrDefault(s.getHost() + "@" + s.getUserName(), "")
                    : secret;
            if (cached.isEmpty()) return null;
            String[] out = new String[prompts.length];
            for (int i = 0; i < prompts.length; i++) out[i] = cached;
            return out;
        }
    }

    private void ensure(String id) throws Exception {
        if (!id.equals(serverId) || session == null || !session.isConnected()) {
            disconnect();
            session = newSession(server(id));
            serverId = id;
        }
        if (sftp != null && sftp.isConnected()) return;
        closeSftp();
        try {
            sftp = (ChannelSftp) session.openChannel("sftp");
            sftp.connect(15000);
        } catch (Exception e) {
            closeSftp();
            throw new IOException("SSH 已认证，但 SFTP 无法启动：" + e.getMessage(), e);
        }
    }

    @FunctionalInterface
    public interface SftpOperation<T> { T apply(ChannelSftp channel) throws Exception; }

    public synchronized <T> T withSftp(String id, SftpOperation<T> operation) throws Exception {
        return runSftp(id, operation, false);
    }

    public synchronized <T> T withSftpRead(String id, SftpOperation<T> operation) throws Exception {
        return runSftp(id, operation, true);
    }

    synchronized <T> T warmSftp(String id, SftpOperation<T> operation) throws Exception {
        if (!serverId.isEmpty() && !id.equals(serverId)) return null;
        return runSftp(id, operation, true);
    }

    private <T> T runSftp(String id, SftpOperation<T> operation, boolean retryRead) throws Exception {
        // JSch shares packet buffers and an input stream within one SFTP channel.
        // Keep the monitor for the whole request and never replay a write.
        for (int attempt = 0; ; attempt++) {
            ensure(id);
            try { return operation.apply(sftp); }
            catch (Exception e) {
                boolean interrupted = !sftp.isConnected() || !session.isConnected() || isSftpTransportError(e);
                if (interrupted) closeSftp();
                if (!interrupted || !retryRead || attempt > 0) throw e;
            }
        }
    }

    static boolean isSftpTransportError(Throwable error) {
        for (Throwable e = error; e != null; e = e.getCause()) {
            if (e instanceof EOFException) return true;
            if (e instanceof SftpException) {
                int id = ((SftpException) e).id;
                if (id == ChannelSftp.SSH_FX_NO_CONNECTION || id == ChannelSftp.SSH_FX_CONNECTION_LOST) return true;
            }
            String message = e.getMessage();
            if (message == null) continue;
            String lower = message.toLowerCase(Locale.ROOT);
            if (lower.contains("inputstream is closed") || lower.contains("pipe closed") ||
                    lower.contains("channel is not opened") || lower.contains("session is down") ||
                    lower.contains("connection reset") || lower.contains("socket closed")) return true;
        }
        return false;
    }

    public synchronized Session session(String id) throws Exception { ensure(id); return session; }

    /** Commands are serialised so concurrent UI actions cannot interleave channels. */
    private final java.util.concurrent.locks.ReentrantLock execLock = new java.util.concurrent.locks.ReentrantLock();
    private static final int MAX_OUT = 4 * 1024 * 1024;

    // ---- Real interactive terminal (PTY) -------------------------------------
    // One long-lived login shell on a PTY. The remote bash owns line editing, so we get
    // genuine Tab completion, history, colour and `~` expansion for free.
    private ChannelShell pty;
    private InputStream ptyIn;
    private OutputStream ptyOut;
    private String ptyServer = "";
    private final StringBuilder ptyBacklog = new StringBuilder();
    private long ptyBacklogSeq = 0;
    private final CharsetDecoder ptyDecoder = StandardCharsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPLACE).onUnmappableCharacter(CodingErrorAction.REPLACE);
    private final ByteBuffer ptyBytes = ByteBuffer.allocate(8192);
    private boolean ptyEof;

    public synchronized boolean ptyAlive() {
        return pty != null && pty.isConnected() && ptyServer.equals(serverId)
                && session != null && session.isConnected();
    }

    public String ptyServerId() { return ptyServer; }

    public synchronized boolean ptyReadable() throws IOException {
        return ptyAlive() || ptyIn != null && !ptyEof && ptyIn.available() > 0;
    }

    public synchronized void openPty(String id, String startDir) throws Exception {
        closePty();
        try {
            connectPtyChannel(id);
        } catch (Exception first) {
            // A stale session makes openChannel fail with "channel is not opened".
            // Drop everything and rebuild the SSH session once before giving up.
            disconnect();
            connectPtyChannel(id);
        }
        // Work out where the shell starts, using a separate exec channel so nothing is
        // echoed into the terminal. `~` expands in the shell's own environment.
        try {
            String home = exec(id, "pwd", 15000).trim();
            if (home.startsWith("/")) setPtyCwd(home);
        } catch (Exception ignored) {}
        if (startDir != null && !startDir.isEmpty()) {
            writePty("cd -- " + shellQuote(startDir) + "\n");
            setPtyCwd(startDir);
        }
    }

    /** Record the cwd after an explicit directory change initiated by the UI. */
    public synchronized void setPtyCwd(String dir) {
        // Once this shell publishes OSC 7, never replace its report with a
        // speculative directory derived from command input.
        if (!ptyReportsCwd && dir != null && (dir.isEmpty() || dir.startsWith("/"))) ptyCwd = dir;
    }
    public synchronized boolean ptyReportsCwd() { return ptyReportsCwd; }

    private void connectPtyChannel(String id) throws Exception {
        Session s = session(id);
        if (!s.isConnected()) throw new Exception("session 已断开");
        ChannelShell ch = (ChannelShell) s.openChannel("shell");
        ch.setPtyType("xterm-256color", 200, 50, 0, 0);
        ch.setPty(true);
        try {
            InputStream in = ch.getInputStream();
            OutputStream out = ch.getOutputStream();
            ch.connect(15000);
            pty = ch; ptyIn = in; ptyOut = out; ptyServer = id;
        } catch (Exception error) {
            ch.disconnect();
            throw error;
        }
    }

    public synchronized void closePty() {
        if (pty != null) { try { pty.disconnect(); } catch (Exception ignored) {} }
        pty = null; ptyIn = null; ptyOut = null; ptyServer = "";
        ptyBacklog.setLength(0); ptyBacklogSeq = 0;
        ptyDecoder.reset(); ptyBytes.clear(); ptyEof = false;
        ptyCwd = ""; ptyReportsCwd = false; pendingOsc = "";
    }

    public synchronized void writePty(String data) throws Exception {
        if (ptyOut == null) throw new Exception("终端未连接");
        ptyOut.write(data.getBytes(StandardCharsets.UTF_8));
        ptyOut.flush();
    }

    public synchronized void writePty(String server, String data) throws Exception {
        if (!ptyAlive() || !ptyServer.equals(server)) throw new Exception("终端未连接，请先打开终端");
        writePty(data);
    }

    public synchronized void resizePty(int cols, int rows) {
        try { if (pty != null) pty.setPtySize(Math.max(20, cols), Math.max(5, rows), 0, 0); } catch (Exception ignored) {}
    }

    /**
     * Drain whatever the remote sent since the last poll. Non-blocking, so an idle
     * shell returns instantly instead of holding the HTTP request open.
     */
    public synchronized String readPty() throws Exception {
        if (ptyIn == null || ptyEof) return "";
        StringBuilder sb = new StringBuilder();
        CharBuffer chars = CharBuffer.allocate(ptyBytes.capacity());
        int available, budget = 256 * 1024;
        while (budget > 0 && (available = ptyIn.available()) > 0) {
            int n = ptyIn.read(ptyBytes.array(), ptyBytes.position(), Math.min(Math.min(ptyBytes.remaining(), available), budget));
            if (n <= 0) break;
            budget -= n;
            ptyBytes.position(ptyBytes.position() + n);
            ptyBytes.flip();
            ptyDecoder.decode(ptyBytes, chars, false);
            sb.append(chars.flip());
            chars.clear();
            ptyBytes.compact();
        }
        if (!ptyAlive() && ptyIn.available() == 0) {
            ptyEof = true;
            ptyBytes.flip();
            ptyDecoder.decode(ptyBytes, chars, true);
            ptyDecoder.flush(chars);
            sb.append(chars.flip());
        }
        if (sb.length() == 0) return "";
        String chunk = sb.toString();
        scanForCwd(chunk);
        ptyBacklog.append(chunk);
        if (ptyBacklog.length() > 400_000) ptyBacklog.delete(0, ptyBacklog.length() - 400_000);
        ptyBacklogSeq += chunk.length();
        return chunk;
    }

    public synchronized long ptySeq() { return ptyBacklogSeq; }

    /** Working directory last advertised by the remote shell via OSC 7. */
    private volatile String ptyCwd = "";
    private boolean ptyReportsCwd;
    private String pendingOsc = "";
    private static final String CWD_OSC = "\u001b]7;";

    public String ptyCwd() { return ptyCwd; }

    /** Extract complete OSC 7 sequences, retaining a bounded unfinished tail between reads. */
    void scanForCwd(String chunk) {
        if (chunk == null || chunk.isEmpty()) return;
        chunk = pendingOsc + chunk;
        pendingOsc = "";
        int i = 0;
        while (true) {
            int start = chunk.indexOf(CWD_OSC, i);
            if (start < 0) {
                for (int n = Math.min(CWD_OSC.length() - 1, chunk.length() - i); n > 0; n--) {
                    if (chunk.regionMatches(chunk.length() - n, CWD_OSC, 0, n)) {
                        pendingOsc = chunk.substring(chunk.length() - n);
                        break;
                    }
                }
                return;
            }
            int bodyStart = start + CWD_OSC.length();
            int bel = chunk.indexOf('\u0007', bodyStart);
            int st = chunk.indexOf("\u001b\\", bodyStart);
            int end = bel < 0 ? st : st < 0 ? bel : Math.min(bel, st);
            int restart = chunk.indexOf(CWD_OSC, bodyStart);
            if (restart >= 0 && (end < 0 || restart < end)) { i = restart; continue; }
            if (end < 0) {
                if (chunk.length() - start <= 16384) pendingOsc = chunk.substring(start);
                return;
            }
            String uri = chunk.substring(bodyStart, end);
            i = end + (end == st ? 2 : 1);
            if (!uri.startsWith("file://")) continue;
            int p = uri.indexOf('/', "file://".length());
            if (p < 0) continue;
            String path = uri.substring(p);
            try { path = java.net.URLDecoder.decode(path.replace("+", "%2B"), StandardCharsets.UTF_8); }
            catch (IllegalArgumentException ignored) {}
            if (path.startsWith("/") && path.indexOf('\0') < 0 && path.indexOf('\n') < 0 && path.indexOf('\r') < 0) {
                ptyCwd = path;
                ptyReportsCwd = true;
            }
        }
    }

    /** Recent terminal history, used to repaint after a page switch. */
    public synchronized String ptyTail(int chars) {
        int len = ptyBacklog.length();
        return len == 0 ? "" : ptyBacklog.substring(Math.max(0, len - chars));
    }

    public String exec(String id, String cmd) throws Exception { return exec(id, cmd, 120000); }

    /**
     * One-shot command (jobs, submission, diagnostics). Reads with a non-blocking loop
     * so a command that never closes its channel still returns.
     */
    public String exec(String id, String cmd, long timeoutMs) throws Exception {
        execLock.lock();
        try {
            Session s = session(id);
            ChannelExec ch = (ChannelExec) s.openChannel("exec");
            ch.setCommand(cmd);
            ch.setInputStream(null);
            ByteArrayOutputStream err = new ByteArrayOutputStream();
            ch.setErrStream(err);
            InputStream in = ch.getInputStream();
            ch.connect(15000);

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            long total = 0;
            boolean truncated = false;
            long deadline = System.currentTimeMillis() + Math.max(1000, timeoutMs);
            while (true) {
                int avail = in.available();
                if (avail > 0) {
                    int n = in.read(buf, 0, Math.min(buf.length, avail));
                    if (n > 0) {
                        total += n;
                        if (total <= MAX_OUT) out.write(buf, 0, n);
                        else {
                            int room = (int) (MAX_OUT - (total - n));
                            if (room > 0) out.write(buf, 0, Math.min(room, n));
                            truncated = true;
                        }
                    }
                    continue;
                }
                if (ch.isClosed()) break;
                if (System.currentTimeMillis() > deadline) {
                    ch.disconnect();
                    throw new Exception("命令执行超时（" + (timeoutMs / 1000) + " 秒），已中断");
                }
                Thread.sleep(8);
            }
            // Exit status is normally already set once the channel closes; poll only briefly.
            long statusDeadline = System.currentTimeMillis() + 250;
            while (ch.getExitStatus() == -1 && System.currentTimeMillis() < statusDeadline) Thread.sleep(5);
            int status = ch.getExitStatus();
            ch.disconnect();

            String es = err.toString("UTF-8").trim();
            String result = out.toString("UTF-8");
            if (truncated) result += "\n... (输出超过 4 MB，已截断)\n";
            // A non-zero status is a failure; if the status never arrived but stderr has content,
            // surface it rather than silently returning empty output.
            if (status > 0) throw new Exception("远程命令失败（状态 " + status + "）：" + es);
            if (es.isEmpty()) return result;
            return result + (result.isEmpty() || result.endsWith("\n") ? "" : "\n") + es;
        } finally {
            execLock.unlock();
        }
    }

    public static String shellQuote(String s) { return "'" + s.replace("'", "'\\''") + "'"; }

    public LinkedHashMap<String,Object> stat(String id, String path) throws Exception {
        return withSftpRead(id, channel -> {
            SftpATTRS a = channel.stat(path);
            LinkedHashMap<String,Object> r = Json.object();
            r.put("dir", a.isDir()); r.put("link", a.isLink()); r.put("size", a.getSize()); r.put("modified", (long) a.getMTime() * 1000);
            return r;
        });
    }

    @Override public void close() { disconnect(); }
}
