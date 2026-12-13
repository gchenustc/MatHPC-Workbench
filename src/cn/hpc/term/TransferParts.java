package cn.hpc.term;

import com.jcraft.jsch.*;
import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.UUID;

import static cn.hpc.term.TransferChecks.*;
import static cn.hpc.term.Bridge.sftpLiteral;

/** Only the generated private staging name may be appended to or removed. */
final class TransferParts {
    private TransferParts() {}
    static final class OneShot extends IOException {
        final String expected;
        OneShot(String hash) {
            super("此磁盘不支持文件标记，本次下载仍会校验，但中断后须重新下载");
            this.expected=hash;
        }
    }
    private static SftpATTRS attrs(ChannelSftp ch,String path) throws SftpException {
        try { return ch.lstat(sftpLiteral(path)); }
        catch (SftpException e) {
            if (e.id==ChannelSftp.SSH_FX_NO_SUCH_FILE) return null;
            throw e;
        }
    }
    private static long stamp(Path path,long total) throws IOException {
        BasicFileAttributes stat=Files.readAttributes(path,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
        if (!stat.isRegularFile() || stat.size()!=total) throw new IOException(CHANGED);
        return stat.lastModifiedTime().toMillis();
    }
    private static long stamp(ChannelSftp ch,String path,long total) throws Exception {
        SftpATTRS a=attrs(ch,path);
        if (a==null || !a.isReg() || a.getSize()!=total) throw new IOException(CHANGED);
        return a.getMTime();
    }
    static TransferJournal.Entry create(TransferJournal journal,ChannelSftp ch,Progress progress,String id,
                                        String server,String path,Path local,long total,long start,boolean history) throws Exception {
        boolean up=id.startsWith("upload-");
        String token=UUID.randomUUID().toString().replace("-","");
        String peer=peer(ch);
        long mtime=up?stamp(local,total):stamp(ch,path,total);
        String hash=up?local(local,total,progress):remote(ch,path,total,progress);
        if (mtime!=(up?stamp(local,total):stamp(ch,path,total))) throw new IOException(CHANGED);
        progress.check();
        Path file=up?local:Files.createFile(local.resolveSibling(".rdt-download-"+token+".part"));
        String created=null;
        try {
            TransferJournal.Entry record=new TransferJournal.Entry(id,server,path,local.toString(),token,peer,hash,
                    identity(file),total,mtime,start,history);
            record.validate();
            if (!up) {
                record.marked=mark(file,token);
                if (!record.marked && Files.readAttributes(file,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS).fileKey()==null)
                    throw new OneShot(hash);
            }
            if (up) {
                String dir=sftpLiteral(record.uploadDir());
                ch.mkdir(record.uploadDir());
                created=dir;
                SftpATTRS info=attrs(ch,record.uploadDir());
                if (info==null || !info.isDir()) throw new IOException(UNSAFE);
                if ((info.getPermissions() & 077)!=0) {
                    ch.chmod(0700,dir);
                    checkDirectory(ch,record);
                }
            }
            journal.save(record);
            return record;
        } catch (Exception e) {
            if (created!=null) try { ch.rmdir(created); } catch (Exception ignored) {}
            if (!up) Files.deleteIfExists(file);
            throw e;
        }
    }

    static void unchanged(ChannelSftp ch,TransferJournal.Entry record) throws Exception {
        samePeer(ch,record);
        if (record.upload) {
            Path file=Paths.get(record.local);
            sameFile(file,record);
            if (stamp(file,record.total)!=record.mtime) throw new IOException(CHANGED);
        } else if (stamp(ch,record.remote,record.total)!=record.mtime) throw new IOException(CHANGED);
    }

    private static boolean checkDirectory(ChannelSftp ch,TransferJournal.Entry record) throws Exception {
        SftpATTRS dir=attrs(ch,record.uploadDir());
        if (dir==null) return false;
        if (!dir.isDir() || dir.isLink() || (dir.getPermissions() & 077)!=0) throw new IOException(UNSAFE);
        return true;
    }

    private static long uploadSize(ChannelSftp ch,TransferJournal.Entry record) throws Exception {
        if (!checkDirectory(ch,record)) throw new IOException(UNSAFE);
        SftpATTRS file=attrs(ch,record.uploadPart());
        if (file==null) return 0;
        if (!file.isReg() || file.isLink() || file.getSize()<0) throw new IOException(UNSAFE);
        return file.getSize();
    }

    static long size(ChannelSftp ch,TransferJournal.Entry record) throws Exception {
        if (record.upload) {
            samePeer(ch,record);
            return uploadSize(ch,record);
        }
        Path file=record.downloadPart();
        sameFile(file,record);
        return Files.size(file);
    }

    static long verifyPrefix(ChannelSftp ch,TransferJournal.Entry e,Progress progress) throws Exception {
        unchanged(ch,e);
        String hash=e.upload?local(Paths.get(e.local),e.total,progress):remote(ch,e.remote,e.total,progress);
        if (!e.hash.equals(hash)) throw new IOException(CHANGED);
        long offset=size(ch,e);
        if (offset>e.total || offset<0) throw new IOException(MISMATCH);
        if (offset>0 && offset<e.total) {
            String local=local(e.upload?Paths.get(e.local):e.downloadPart(),offset,progress);
            String remote=remote(ch,e.upload?e.uploadPart():e.remote,offset,progress);
            if (!local.equals(remote)) throw new IOException(MISMATCH);
        }
        progress.check();
        unchanged(ch,e);
        if (offset!=size(ch,e)) throw new IOException(MISMATCH);
        return offset;
    }

    static void verifyAll(ChannelSftp ch,TransferJournal.Entry e,Progress progress) throws Exception {
        unchanged(ch,e);
        if (size(ch,e)!=e.total) throw new IOException(VERIFY);
        String hash=e.upload?remote(ch,e.uploadPart(),e.total,progress):local(e.downloadPart(),e.total,progress);
        if (!e.hash.equals(hash) || size(ch,e)!=e.total) throw new IOException(VERIFY);
        unchanged(ch,e);
        progress.check();
    }

    static InputStream input(ChannelSftp ch,TransferJournal.Entry e,long offset) throws Exception {
        if (!e.upload) return ch.get(sftpLiteral(e.remote),null,offset);
        FileChannel file=FileChannel.open(Paths.get(e.local),StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS);
        try {
            file.position(offset);
            return java.nio.channels.Channels.newInputStream(file);
        } catch (Exception ex) { file.close(); throw ex; }
    }
    static OutputStream output(ChannelSftp ch,TransferJournal.Entry e,long offset) throws Exception {
        if (size(ch,e)!=offset) throw new IOException(MISMATCH);
        if (e.upload) return ch.put(sftpLiteral(e.uploadPart()),ChannelSftp.APPEND);
        return Files.newOutputStream(e.downloadPart(),StandardOpenOption.APPEND,LinkOption.NOFOLLOW_LINKS);
    }

    static void remove(TransferJournal journal,ChannelSftp ch,TransferJournal.Entry e) throws Exception {
        if (e.upload) {
            samePeer(ch,e);
            if (checkDirectory(ch,e)) {
                SftpATTRS part=attrs(ch,e.uploadPart());
                if (part!=null) {
                    if (!part.isReg() || part.isLink()) throw new IOException(UNSAFE);
                    ch.rm(sftpLiteral(e.uploadPart()));
                }
                // Never recurse. If anyone has put another file here it stays intact.
                ch.rmdir(sftpLiteral(e.uploadDir()));
            }
        } else {
            Path file=e.downloadPart();
            if (!Files.notExists(file,LinkOption.NOFOLLOW_LINKS)) {
                sameFile(file,e);
                Files.delete(file);
            }
        }
        journal.remove(e);
    }
}
