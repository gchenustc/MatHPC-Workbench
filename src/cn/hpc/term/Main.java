package cn.hpc.term;

import java.nio.file.*;

/** RemoteDrive-Term main entry point. Browser launching is handled by the .bat launcher. */
public final class Main {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(System.getProperty("rdt.home", System.getProperty("user.dir"))).toAbsolutePath().normalize();
        int port = 18763;
        boolean openBrowser = false;   // desktop shell opens its own window
        for (int i = 0; i < args.length; i++) {
            if ("--port".equals(args[i]) && i + 1 < args.length) port = Integer.parseInt(args[i + 1]);
            else if ("--open-browser".equals(args[i])) openBrowser = true;
        }

        try {
            Class.forName("org.bouncycastle.jce.provider.BouncyCastleProvider");
            com.jcraft.jsch.JSch.setConfig("signature.ed25519", "com.jcraft.jsch.bc.SignatureEd25519");
            com.jcraft.jsch.JSch.setConfig("keypairgen.ed25519", "com.jcraft.jsch.bc.KeyPairGenEdDSA");
        } catch (Throwable ignored) {}

        Store store = new Store(root);
        Ssh ssh = new Ssh(store);
        Bridge bridge = new Bridge(store, ssh);
        Path webRoot = root.resolve("web");
        if (!Files.isDirectory(webRoot)) webRoot = Paths.get("web").toAbsolutePath();
        Server server = new Server(bridge, webRoot, port);
        server.start();

        String url = "http://127.0.0.1:" + port + "/";
        System.out.println("============================================================");
        System.out.println("  RemoteDrive-Term 1.0 服务已启动");
        System.out.println("  浏览器地址: " + url);
        System.out.println("  此窗口保持打开即表示服务运行中；关闭它即停止服务。");
        System.out.println("============================================================");
        if (openBrowser) {
            try {
                if (java.awt.Desktop.isDesktopSupported()
                        && java.awt.Desktop.getDesktop().isSupported(java.awt.Desktop.Action.BROWSE)) {
                    java.awt.Desktop.getDesktop().browse(new java.net.URI(url));
                }
            } catch (Exception ignored) {}
        }
        Runtime.getRuntime().addShutdownHook(new Thread(() -> { ssh.close(); server.stop(); }));
    }
}
