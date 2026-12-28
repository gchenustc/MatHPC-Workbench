package cn.hpc.term;

import java.io.IOException;
import java.util.*;

/** One independent SSH connection per named terminal. No file-browser session switch can close a tab. */
final class TerminalSessions {
    private static final int MAX_TABS = 8;
    private final Ssh legacy;
    private static final class Slot {
        final String server;
        final Ssh connection;
        Slot(String server, Ssh connection) { this.server = server; this.connection = connection; }
    }
    private final Map<String, Slot> tabs = new HashMap<>();

    TerminalSessions(Ssh legacy) { this.legacy = legacy; }

    Object execute(String action, Map<String,Object> request) throws Exception {
        // Older clients have no tab id. Never fall back to that session for a stale id.
        if (!request.containsKey("terminalId")) return run(legacy, action, request);
        String id = Json.opt(request,"terminalId");
        if (!(request.get("terminalId") instanceof String) || !id.matches("[a-zA-Z0-9_-]{1,80}"))
            throw new IOException("终端标签标识无效。");
        String server = Json.opt(request, "server");
        boolean open = "ptyOpen".equals(action), close = "ptyClose".equals(action);
        Slot slot;
        synchronized (tabs) {
            slot = tabs.get(id);
            if (open) {
                if (slot != null) throw new IOException("终端标签已连接。");
                if (tabs.size() >= MAX_TABS) throw new IOException("最多可同时打开 8 个终端标签。");
                legacy.server(server);
                slot = new Slot(server, legacy.terminalConnection());
                tabs.put(id, slot);
            } else if (slot == null) {
                if (close || "ptyRead".equals(action)) return Json.object().put("alive", false);
                throw new IOException("终端已关闭，请重新连接。");
            }
            if (!slot.server.equals(server)) throw new IOException("终端标签与服务器不匹配。");
            if (close) tabs.remove(id);
        }
        // Never hold the registry lock while a server is connecting or sending data.
        Ssh connection = slot.connection;
        synchronized (connection) {
            if (close) { connection.close(); return Json.object(); }
            synchronized (tabs) {
                if (tabs.get(id) != slot) throw new IOException("终端已关闭，请重新连接。");
            }
            try {
                Object result = run(connection, action, request);
                if (!"ptyRead".equals(action) || connection.ptyReadable()) return result;
                release(id, slot);
                return result;
            } catch (Exception e) {
                if (open) release(id, slot);
                throw e;
            }
        }
    }

    private void release(String id, Slot slot) {
        synchronized (tabs) { tabs.remove(id, slot); }
        slot.connection.close();
    }

    void closeFor(String server) {
        List<Ssh> closing = new ArrayList<>();
        synchronized (tabs) {
            tabs.values().removeIf(slot -> {
                if (server != null && !server.equals(slot.server)) return false;
                closing.add(slot.connection);
                return true;
            });
        }
        closing.forEach(Ssh::close);
    }

    private static Object run(Ssh ssh, String a, Map<String,Object> p) throws Exception {
        switch (a) {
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
            default: throw new IllegalArgumentException(a);
        }
    }
}
