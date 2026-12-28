package cn.hpc.term;

import com.jcraft.jsch.ChannelSftp;
import com.jcraft.jsch.SftpATTRS;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;

/** Read-only conflict probe and conditional single-file export. Batch calls never opt in. */
final class StructureExport {
    private static final String CHANGED = "导出目标已变化，请重新检查后再确认覆盖。";
    private static final String UNSAFE = "只能覆盖普通文件，不能覆盖目录、符号链接或特殊文件。";
    private static final String NO_RENAME = "此服务器不支持安全的原子替换，请使用新文件名或保存到本机。";
    private static final String NO_LINK = "此服务器不支持安全的不覆盖导出，请改用「保存到本机」。";
    private static final String BAD_PATH = "无效的导出文件名或源路径";
    private static final Object[] LOCKS = new Object[64];
    static {
        for (int i = 0; i < LOCKS.length; i++) LOCKS[i] = new Object();
    }

    final String server;
    private final String source, target, expected, format;
    private final byte[] bytes;
    private final boolean probe, replace, sameSource, sourceConfirmed;
    private final int limit;

    StructureExport(Map<String,Object> request, boolean probe, int limit) throws IOException {
        this.probe = probe;
        this.limit = limit;
        server = string(request,"server");
        source = string(request,"source");
        String name = string(request,"name");
        if (server.isBlank() || !safe(server) || !source.startsWith("/") || !safe(source)
                || source.getBytes(StandardCharsets.UTF_8).length > 4096 || !segment(name)
                || name.getBytes(StandardCharsets.UTF_8).length > 240) throw new IOException(BAD_PATH);
        for (String part : source.substring(1).split("/",-1))
            if (!segment(part)) throw new IOException(BAD_PATH);
        int pos = source.lastIndexOf('/') + 1;
        String sourceName=source.substring(pos);
        boolean sourceAlias=Normalizer.normalize(name,Normalizer.Form.NFC).equalsIgnoreCase(
                Normalizer.normalize(sourceName,Normalizer.Form.NFC));
        sameSource=sourceAlias && name.equals(sourceName);
        if (sourceAlias && !sameSource)
            throw new IOException("不能覆盖源文件，请使用新文件名");
        target = source.substring(0,pos) + name;
        if (target.getBytes(StandardCharsets.UTF_8).length > 4096) throw new IOException(BAD_PATH);
        format=string(request,"format");
        replace = Boolean.TRUE.equals(request.get("replaceConfirmed"));
        sourceConfirmed = Boolean.TRUE.equals(request.get("sourceConfirmed"));
        expected = string(request,"expected");
        if ((request.containsKey("replaceConfirmed") && !(request.get("replaceConfirmed") instanceof Boolean))
                || (request.containsKey("sourceConfirmed") && !(request.get("sourceConfirmed") instanceof Boolean))
                || (!replace && request.containsKey("expected")) || (replace && (probe || !expected.matches("[A-Za-z0-9_-]{43}"))))
            throw new IOException("请先核对目标文件并明确确认覆盖。");
        if ((sourceConfirmed && (!sameSource || !replace || probe)) || (!probe && sameSource && (!replace || !sourceConfirmed)))
            throw new IOException("覆盖打开的源文件需要额外明确确认；未覆盖任何文件。");
        if (replace && (formatFamily(format)==null || !formatFamily(format).equals(fileFamily(name)) ||
                sameSource && !formatFamily(format).equals(fileFamily(sourceName))))
            throw new IOException("只能覆盖与导出结构相同格式的普通文件。");
        String text = probe ? "" : string(request,"text");
        bytes = text.getBytes(StandardCharsets.UTF_8);
        if (!probe && (bytes.length == 0 || bytes.length > limit || text.indexOf('\0') >= 0
                || !StandardCharsets.UTF_8.newEncoder().canEncode(text)))
            throw new IOException("导出内容为空、不是文本或超过 64 MiB");
    }

    private static String string(Map<String,Object> p, String key) {
        return p.get(key) instanceof String ? (String)p.get(key) : "";
    }

    private static boolean safe(String s) {
        return s.codePoints().noneMatch(Character::isISOControl) && StandardCharsets.UTF_8.newEncoder().canEncode(s);
    }

    private static boolean segment(String s) {
        return !s.isBlank() && !s.equals(".") && !s.equals("..") && s.indexOf('/') < 0
                && s.indexOf('\\') < 0 && safe(s) && s.getBytes(StandardCharsets.UTF_8).length <= 255;
    }

    private static String formatFamily(String format) {
        switch (format) {
            case "poscar": return "poscar";
            case "xyz": case "extxyz": return "xyz";
            case "pdb": return "pdb";
            case "cif": return "cif";
            case "lammps-data": return "lammps-data";
            default: return null;
        }
    }

    private static String fileFamily(String name) {
        String lower=name.toLowerCase(Locale.ROOT);
        int dot=lower.lastIndexOf('.');
        String suffix=dot>=0?lower.substring(dot):"";
        switch (suffix) {
            case ".vasp": case ".poscar": case ".contcar": return "poscar";
            case ".xyz": case ".extxyz": return "xyz";
            case ".pdb": case ".ent": return "pdb";
            case ".cif": return "cif";
            case ".data": return "lammps-data";
            case ".xdatcar": case ".lammpstrj": case ".dump": case ".lmp": case ".lammps":
            case ".gz": case ".bz2": case ".xz": case ".zip": case ".zst": case ".7z": return null;
            default:
                return lower.matches("^(?:poscar|contcar)(?:[._-].+)?$")?"poscar":null;
        }
    }

    private void checkSource(ChannelSftp ch) throws Exception {
        for (int slash = source.indexOf('/',1); slash > 0; slash = source.indexOf('/',slash+1)) {
            SftpATTRS parent = ch.lstat(Bridge.sftpLiteral(source.substring(0,slash)));
            if (!parent.isDir() || parent.isLink())
                throw new IOException("导出目录含符号链接或已变化，请重新打开实际目录中的源文件。");
        }
        SftpATTRS src = ch.lstat(Bridge.sftpLiteral(source));
        if (!src.isReg() || src.isLink()) throw new IOException("远程源文件不再是普通文件");
    }

    private String refusal(ChannelSftp ch, SftpATTRS attrs) {
        if (attrs.isLink() || !attrs.isReg()) return UNSAFE;
        if (!"1".equals(ch.getExtension("posix-rename@openssh.com"))) return NO_RENAME;
        if (attrs.getSize() < 0 || attrs.getSize() > limit) return "无法核验超过 64 MiB 的文件，请使用新文件名。";
        return "";
    }

    private static String metadata(SftpATTRS a) {
        return a.getSize()+":"+a.getMTime()+":"+a.getPermissions()+":"+a.getUId()+":"+a.getGId();
    }

    // Bounded, exact-length SFTP read. No shell, server command, or local copy.
    private static byte[] digest(ChannelSftp ch, String path, long size) throws Exception {
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        try (InputStream stream = ch.get(Bridge.sftpLiteral(path))) {
            byte[] block = new byte[64 * 1024];
            for (long remaining = size; remaining > 0;) {
                int n = stream.read(block,0,(int)Math.min(remaining,block.length));
                if (n <= 0) throw new IOException(CHANGED);
                hash.update(block,0,n);
                remaining -= n;
            }
            if (stream.read() >= 0) throw new IOException(CHANGED);
        }
        return hash.digest();
    }

    private String identity(ChannelSftp ch, String peer, SftpATTRS attrs) throws Exception {
        if (peer == null || peer.isEmpty()) throw new IOException("无法核实远程服务器身份。");
        String info = metadata(attrs);
        byte[] content = digest(ch,target,attrs.getSize());
        SftpATTRS after = Bridge.remoteAttrsIfPresent(ch,target);
        if (after == null || !after.isReg() || !info.equals(metadata(after))) throw new IOException(CHANGED);
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        hash.update((peer+"\0"+server+"\0"+source+"\0"+target+"\0"+info+"\0").getBytes(StandardCharsets.UTF_8));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(hash.digest(content));
    }

    private JsonObject inspect(ChannelSftp ch, String peer) throws Exception {
        SftpATTRS attrs = Bridge.remoteAttrsIfPresent(ch,target);
        JsonObject result = Json.object().put("path",target).put("exists",attrs != null).put("sameSource",sameSource);
        if (attrs == null) {
            if (!"1".equals(ch.getExtension("hardlink@openssh.com"))) throw new IOException(NO_LINK);
            return result;
        }
        String reason = refusal(ch,attrs);
        if (reason.isEmpty() && (formatFamily(format)==null || !formatFamily(format).equals(fileFamily(target.substring(target.lastIndexOf('/')+1))) ||
                sameSource && !formatFamily(format).equals(fileFamily(source.substring(source.lastIndexOf('/')+1)))))
            reason="只能覆盖与导出结构相同格式的普通文件。";
        result.put("size",attrs.getSize()).put("mtime",(long)attrs.getMTime()).put("canReplace",reason.isEmpty());
        if (!reason.isEmpty()) return result.put("reason",reason);
        return result.put("expected",identity(ch,peer,attrs));
    }

    private SftpATTRS confirmed(ChannelSftp ch, String peer) throws Exception {
        SftpATTRS attrs = Bridge.remoteAttrsIfPresent(ch,target);
        if (attrs == null) throw new IOException(CHANGED);
        String reason = refusal(ch,attrs);
        if (!reason.isEmpty()) throw new IOException(reason);
        if (!expected.equals(identity(ch,peer,attrs))) throw new IOException(CHANGED);
        return attrs;
    }

    JsonObject execute(ChannelSftp ch, String peer) throws Exception {
        // Serialize our own exports to this path. SFTP has no cross-client compare-and-swap;
        // a foreign writer can still race between the final check and POSIX rename.
        synchronized (LOCKS[target.hashCode() & (LOCKS.length-1)]) {
            checkSource(ch);
            if (probe) return inspect(ch,peer);
            SftpATTRS previous = null;
            if (replace) previous = confirmed(ch,peer);
            else {
                if (!"1".equals(ch.getExtension("hardlink@openssh.com"))) throw new IOException(NO_LINK);
                if (Bridge.remoteAttrsIfPresent(ch,target) != null) throw new IOException("存在同名文件，请重新选择文件名或确认覆盖。");
            }
            try (Bridge.StagedRemoteFile staged = new Bridge.StagedRemoteFile(ch,target)) {
                if (replace) staged.restrictDirectory();
                try (OutputStream out = staged.open()) { out.write(bytes); }
                if (replace) {
                    SftpATTRS tmp = ch.lstat(Bridge.sftpLiteral(staged.stagedPath()));
                    if (!tmp.isReg() || tmp.getSize() != bytes.length || !MessageDigest.isEqual(
                            MessageDigest.getInstance("SHA-256").digest(bytes),digest(ch,staged.stagedPath(),bytes.length)))
                        throw new IOException("临时文件校验失败，未覆盖原文件。");
                    staged.copyPermissions(previous);
                }
                checkSource(ch);
                if (replace) {
                    confirmed(ch,peer);
                    staged.replace(target);
                } else {
                    // OpenSSH hard-link creation is exclusive even if a competing writer won.
                    staged.publishNew(target);
                }
            }
            return Json.object().put("path",target).put("size",bytes.length).put("replaced",replace);
        }
    }
}
