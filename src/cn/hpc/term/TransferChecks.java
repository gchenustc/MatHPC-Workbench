package cn.hpc.term;

import com.jcraft.jsch.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.ByteBuffer;
import java.nio.file.attribute.UserDefinedFileAttributeView;
import java.security.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.*;

/** Hash the exact prefix, with an SFTP-only fallback on restricted accounts. */
final class TransferChecks {
    private TransferChecks() {}
    static final String MISMATCH = "已传部分与源文件的 SHA-256 不符，请清除临时文件后重新传输";
    static final String CHANGED = "源文件已变化，不能续传。请清除临时文件后重新传输";
    static final String UNSAFE = "临时文件已替换或不是普通文件，已停止操作";
    static final String VERIFY = "完整文件的 SHA-256 不符，未写入目标文件";
    private static final Pattern SHA = Pattern.compile("(?m)^([0-9a-f]{64})  -\\r?$");

    interface Progress {
        void check() throws IOException;
        void fallback();
    }

    private static MessageDigest sha256(){
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    private static String hex(byte[] data) {
        StringBuilder s=new StringBuilder(2*data.length);
        for (byte b:data) s.append(Character.forDigit((b>>>4)&15,16)).append(Character.forDigit(b&15,16));
        return s.toString();
    }
    static String identity(Path file) throws IOException {
        BasicFileAttributes stat=Files.readAttributes(file,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
        if (!stat.isRegularFile() || stat.isSymbolicLink()) throw new IOException(UNSAFE);
        Path origin;
        try { origin=file.toRealPath(); }
        catch (AccessDeniedException restrictedParent) {
            // Windows permits opening a file without listing all its ancestors.
            // Use only the already absolute, normalized source or staging path.
            // The marker/file key and full content checks remain mandatory.
            if (!file.isAbsolute() || !file.normalize().equals(file)) throw restrictedParent;
            origin=file;
        }
        String key=origin+"\0"+stat.fileKey()+"\0"+stat.creationTime();
        return hex(sha256().digest(key.getBytes(StandardCharsets.UTF_8)));
    }
    static String peer(ChannelSftp channel) throws JSchException {
        Session s=channel.getSession();
        String key=s.getHost()+"\0"+s.getPort()+"\0"+s.getUserName()+"\0"+s.getHostKey().getKey();
        return hex(sha256().digest(key.getBytes(StandardCharsets.UTF_8)));
    }
    static void samePeer(ChannelSftp remote,TransferJournal.Entry entry) throws Exception {
        if (!peer(remote).equals(entry.peer)) throw new IOException("服务器或账号已变更，请核对原连接");
    }
    private static final String TAG="MatHPC.Resume";
    private static UserDefinedFileAttributeView marker(Path file) {
        return Files.getFileAttributeView(file,UserDefinedFileAttributeView.class,LinkOption.NOFOLLOW_LINKS);
    }
    static boolean mark(Path file,String token) {
        // Windows may reuse a previous file's creation time at the same name.
        // Bind the checkpoint to this specific partial file, not just its path.
        try {
            UserDefinedFileAttributeView attr=marker(file);
            if (attr!=null) {
                byte[] bytes=token.getBytes(StandardCharsets.US_ASCII);
                return attr.write(TAG,ByteBuffer.wrap(bytes))==bytes.length;
            }
        } catch (IOException | UnsupportedOperationException ignored) {}
        return false;
    }
    static void unmark(TransferJournal.Entry entry) throws IOException {
        Path file=entry.downloadPart();
        sameFile(file,entry);
        if (entry.marked) marker(file).delete(TAG);
    }
    static void sameFile(Path file,TransferJournal.Entry entry) throws IOException {
        if (!identity(file).equals(entry.identity)) throw new IOException(entry.upload?CHANGED:UNSAFE);
        if (entry.marked && !entry.upload) {
            UserDefinedFileAttributeView attr=marker(file);
            ByteBuffer bytes=ByteBuffer.allocate(32);
            try {
                if (attr==null || attr.size(TAG)!=32 || attr.read(TAG,bytes)!=32 ||
                        !entry.token.equals(new String(bytes.array(),StandardCharsets.US_ASCII))) throw new IOException(UNSAFE);
            } catch (IOException | UnsupportedOperationException e) { throw new IOException(UNSAFE,e); }
        }
    }
    static String local(Path file,long n,Progress progress) throws IOException {
        try (InputStream in=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS)) {
            return prefix(in,n,progress);
        }
    }
    private static String prefix(InputStream in,long n,Progress progress) throws IOException {
        MessageDigest md=sha256();
        byte[] buffer=new byte[256*1024];
        while (n>0) {
            progress.check();
            int count=in.read(buffer,0,(int)Math.min(n,buffer.length));
            if (count<0) throw new EOFException(CHANGED);
            md.update(buffer,0,count);
            n-=count;
        }
        progress.check();
        return hex(md.digest());
    }
    static String remote(ChannelSftp channel,String path,long n,Progress progress) throws Exception {
        progress.check();
        String value=remoteDigest(channel.getSession(),path,n,progress);
        progress.check();
        if (value!=null) return value;
        // Keep support for SFTP-only hosts. Read in bounded chunks without
        // keeping a second local copy or sending credentials to a command.
        progress.fallback();
        try (InputStream in=channel.get(Bridge.sftpLiteral(path))) {
            return prefix(in,n,progress);
        }
    }
    private static String remoteDigest(Session session,String path,long n,Progress progress) throws Exception {
        ChannelExec channel=null;
        try {
            channel=(ChannelExec)session.openChannel("exec");
            channel.setCommand("bash -o pipefail -c 'head -c \"$1\" < \"$2\" | sha256sum' rdt-transfer-digest "+
                    n+" "+Ssh.shellQuote(path));
            channel.setInputStream(null);
            channel.setErrStream(OutputStream.nullOutputStream());
            InputStream in=channel.getInputStream();
            channel.connect(15000);
            long start=System.nanoTime();
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            byte[] buffer=new byte[512];
            while(true) {
                progress.check();
                if (System.nanoTime()-start>TimeUnit.MINUTES.toNanos(30)) return null;
                int available=in.available();
                if (available>0) {
                    int count=in.read(buffer,0,Math.min(available,buffer.length));
                    if (count<0) break;
                    if (out.size()+count>16384) return null;
                    out.write(buffer,0,count);
                } else if (channel.isClosed()) break;
                else Thread.sleep(40);
            }
            if (channel.getExitStatus()!=0) return null;
            Matcher matcher=SHA.matcher(out.toString(StandardCharsets.US_ASCII));
            if (!matcher.find()) return null;
            String result=matcher.group(1);
            return matcher.find()?null:result;
        } catch (JSchException | IOException e) {
            progress.check();
            if (!session.isConnected()) throw e;
            return null;
        } finally { if (channel!=null) channel.disconnect(); }
    }
}
