package cn.hpc.term;

import com.jcraft.jsch.ChannelSftp;
import com.jcraft.jsch.SftpATTRS;
import com.jcraft.jsch.SftpException;
import java.io.*;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Fully in-memory JSch double. No server, credentials, local files or connected channel. */
public final class StructureExportTest {
    private static final String SOURCE="/case/input.xyz", TARGET="/case/out.xyz";
    private static final String PEER="synthetic-account-and-host";
    private static final int REG=0100640, DIR=0040755, LINK=0120777;
    private static byte[] bytes(String s) { return s.getBytes(StandardCharsets.UTF_8); }
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private static final class Item {
        int mode;
        byte[] data;
        int mtime=123;
        Item(int mode,String value) { this.mode=mode; data=bytes(value); }
        SftpATTRS attributes() {
            try {
                // JSch has no public SftpATTRS constructor or file-type setter.
                Constructor<SftpATTRS> ctor=SftpATTRS.class.getDeclaredConstructor();
                ctor.setAccessible(true);
                SftpATTRS result=ctor.newInstance();
                Field field=SftpATTRS.class.getDeclaredField("permissions");
                field.setAccessible(true);field.setInt(result,mode);
                result.setPERMISSIONS(mode);result.setSIZE(data.length);
                result.setACMODTIME(0,mtime);result.setUIDGID(4,5);
                return result;
            } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
        }
    }

    private static final class Memory extends ChannelSftp {
        final Map<String,Item> tree=new HashMap<>();
        String posix="1",hardlink="1";
        boolean failPublish,corruptStage,ignoreDirectoryMode,privateDuringWrite;
        int stages,reads,replaces,links;
        Runnable afterWrite;
        Memory(){
            tree.put("/case",new Item(DIR,""));
            tree.put(SOURCE,new Item(REG,"input"));
            tree.put(TARGET,new Item(REG,"old"));
        }
        String text(String path) { return new String(tree.get(path).data,StandardCharsets.UTF_8); }
        void clean() { clean("input"); }
        void clean(String sourceText) {
            check(tree.keySet().stream().noneMatch(s->s.contains("/.rdt-write-")));
            check(!tree.containsKey(SOURCE) || text(SOURCE).equals(sourceText));
        }
        @Override public String getExtension(String name) {
            if ("posix-rename@openssh.com".equals(name)) return posix;
            if ("hardlink@openssh.com".equals(name)) return hardlink;
            return null;
        }
        @Override public SftpATTRS lstat(String path) throws SftpException {
            Item item=tree.get(path);
            if(item==null)throw new SftpException(SSH_FX_NO_SUCH_FILE,"missing");
            return item.attributes();
        }
        @Override public void mkdir(String path) {
            check(path.startsWith("/case/.rdt-write-"));
            check(tree.putIfAbsent(path,new Item(DIR,""))==null);stages++;
        }
        @Override public InputStream get(String path) {
            reads++;return new ByteArrayInputStream(tree.get(path).data);
        }
        @Override public OutputStream put(String path) {
            check(path.startsWith("/case/.rdt-write-") && path.endsWith("/content"));
            privateDuringWrite=tree.get(path.substring(0,path.lastIndexOf('/'))).mode==0040700;
            return new ByteArrayOutputStream(){
                @Override public void close() {
                    Item item=new Item(0100600,"");item.data=toByteArray();
                    if(corruptStage)item.data[0]^=1;
                    check(tree.putIfAbsent(path,item)==null);
                    if(afterWrite!=null)afterWrite.run();
                }
            };
        }
        @Override public void chmod(int mode,String path) {
            check(path.contains("/.rdt-write-"));
            Item item=tree.get(path);
            if(ignoreDirectoryMode && (item.mode&0170000)==0040000)return;
            item.mode=(item.mode&0170000)|mode;
        }
        @Override public void hardlink(String from,String to) throws SftpException {
            check(from.contains("/.rdt-write-") && !to.equals(SOURCE));
            links++;
            if(tree.putIfAbsent(to,tree.get(from))!=null)throw new SftpException(SSH_FX_FAILURE,"occupied");
        }
        @Override public void rename(String from,String to) throws SftpException {
            check(from.contains("/.rdt-write-") && "1".equals(posix));
            if(failPublish)throw new SftpException(SSH_FX_FAILURE,"not supported");
            replaces++;tree.put(to,tree.remove(from));
        }
        @Override public void rm(String s) { check(s.contains("/.rdt-write-"));tree.remove(s); }
        @Override public void rmdir(String s) { check(s.contains("/.rdt-write-"));tree.remove(s); }
    }

    private static JsonObject request() {
        return Json.object().put("server","mock").put("source",SOURCE).put("name","out.xyz").put("format","xyz").put("text","铜");
    }
    private static JsonObject sourceRequest() { return request().put("name","input.xyz"); }
    private static StructureExport op(JsonObject params,boolean probe) throws IOException {
        return new StructureExport(params,probe,64);
    }
    private static JsonObject confirmed(String expected) {
        return request().put("replaceConfirmed",true).put("expected",expected);
    }
    private static JsonObject probe(Memory fs) throws Exception {
        JsonObject result=op(request(),true).execute(fs,PEER);
        check(result.get("path").equals(TARGET));
        return result;
    }
    private static String token(Memory fs) throws Exception {
        JsonObject result=probe(fs);
        check(Boolean.TRUE.equals(result.get("exists")) && Boolean.TRUE.equals(result.get("canReplace")));
        check(result.get("size").equals(3L) && result.get("mtime").equals(123L));
        String expected=(String)result.get("expected");
        check(expected.matches("[A-Za-z0-9_-]{43}"));
        return expected;
    }
    private interface Action { void run() throws Exception; }
    private static void rejects(Action fn) throws Exception {
        try { fn.run();throw new AssertionError("unsafe operation accepted"); }
        catch(IOException|SftpException expected) { /* rejected */ }
    }

    private static void validation() throws Exception {
        for(String n:new String[]{"","  ",".","..","INPUT.xyz","a/b","../other","\\other","a\nb","a\0b","字".repeat(81)})
            rejects(()->op(request().put("name",n),true));
        rejects(()->op(request().put("source","/case/café.xyz").put("name","cafe\u0301.xyz"),true));
        for(String s:new String[]{"input.xyz","/case/../a","//case/a","/./a","/case/","/case/\0a","/case/\\a"})
            rejects(()->op(request().put("source",s),false));
        for(String s:new String[]{"","a\0b","x".repeat(65),"\ud800"})
            rejects(()->op(request().put("text",s),false));
        rejects(()->op(request().put("replaceConfirmed",true),false));
        rejects(()->op(request().put("replaceConfirmed","true").put("expected","a".repeat(43)),false));
        rejects(()->op(request().put("expected","a".repeat(43)),false));
        rejects(()->op(confirmed("not-a-token"),false));
        rejects(()->op(confirmed("a".repeat(43)),true));
        rejects(()->op(request().put("sourceConfirmed",true),false));
        rejects(()->op(request().put("format","inp").put("replaceConfirmed",true).put("expected","a".repeat(43)),false));
        System.out.println("PASS paths, source aliases, byte bounds and strict confirmation");
    }

    private static void exclusive() throws Exception {
        Memory fresh=new Memory();
        fresh.tree.remove(TARGET);
        check(Boolean.FALSE.equals(probe(fresh).get("exists")) && fresh.stages==0);
        check(Boolean.FALSE.equals(op(request(),false).execute(fresh,PEER).get("replaced")));
        check(fresh.text(TARGET).equals("铜") && fresh.links==1 && fresh.replaces==0);
        rejects(()->op(request(),false).execute(fresh,PEER));
        fresh.clean();
        Memory race=new Memory();
        race.tree.remove(TARGET);
        race.afterWrite=()->race.tree.put(TARGET,new Item(REG,"other"));
        rejects(()->op(request(),false).execute(race,PEER));
        check(race.text(TARGET).equals("other") && race.replaces==0);race.clean();
        Memory unsupported=new Memory();
        unsupported.tree.remove(TARGET);unsupported.hardlink=null;
        rejects(()->op(request(),false).execute(unsupported,PEER));
        rejects(()->probe(unsupported));
        check(unsupported.stages==0);
        System.out.println("PASS exclusive new target, racing create and unsupported transport");
    }

    private static void replace() throws Exception {
        Memory fs=new Memory();
        String expected=token(fs);
        check(fs.stages==0 && fs.text(TARGET).equals("old"));
        rejects(()->op(confirmed(expected),false).execute(fs,"different-peer"));
        rejects(()->op(confirmed(expected).put("server","other"),false).execute(fs,PEER));
        fs.tree.put("/case/another.xyz",new Item(REG,"old"));
        rejects(()->op(confirmed(expected).put("name","another.xyz"),false).execute(fs,PEER));
        rejects(()->op(confirmed(expected).put("source","/case/another.xyz"),false).execute(fs,PEER));
        check(fs.stages==0);
        fs.hardlink=null;
        JsonObject result=op(confirmed(expected),false).execute(fs,PEER);
        check(Boolean.TRUE.equals(result.get("replaced")) && fs.text(TARGET).equals("铜"));
        check(fs.privateDuringWrite && fs.replaces==1 && fs.links==0 && fs.tree.get(TARGET).mode==REG);
        rejects(()->op(confirmed(expected),false).execute(fs,PEER));
        fs.clean();
        System.out.println("PASS server, account, input and target binding, mode retention and verified atomic replacement");
    }

    private static void sourceReplacement() throws Exception {
        Memory fs=new Memory();
        JsonObject same=sourceRequest();
        JsonObject wrongFormat=op(sourceRequest().put("format","poscar"),true).execute(fs,PEER);
        check(Boolean.TRUE.equals(wrongFormat.get("sameSource")) && Boolean.FALSE.equals(wrongFormat.get("canReplace")) &&
                !wrongFormat.containsKey("expected"));
        JsonObject checked=op(same,true).execute(fs,PEER);
        check(Boolean.TRUE.equals(checked.get("sameSource")) && Boolean.TRUE.equals(checked.get("exists")) &&
                Boolean.TRUE.equals(checked.get("canReplace")) && checked.get("path").equals(SOURCE));
        String expected=(String)checked.get("expected");
        rejects(()->op(same,false).execute(fs,PEER));
        rejects(()->op(sourceRequest().put("replaceConfirmed",true).put("expected",expected),false).execute(fs,PEER));
        rejects(()->op(sourceRequest().put("sourceConfirmed",true),false).execute(fs,PEER));
        check(fs.text(SOURCE).equals("input") && fs.stages==0);fs.clean();
        JsonObject accepted=sourceRequest().put("replaceConfirmed",true).put("expected",expected).put("sourceConfirmed",true);
        JsonObject result=op(accepted,false).execute(fs,PEER);
        check(Boolean.TRUE.equals(result.get("replaced")) && fs.text(SOURCE).equals("铜") && fs.replaces==1);
        fs.clean("铜");

        Memory vanished=new Memory();
        JsonObject vanishedProbe=op(same,true).execute(vanished,PEER);
        String vanishedToken=(String)vanishedProbe.get("expected");
        vanished.afterWrite=()->vanished.tree.remove(SOURCE);
        rejects(()->op(sourceRequest().put("replaceConfirmed",true).put("expected",vanishedToken).put("sourceConfirmed",true),false)
                .execute(vanished,PEER));
        check(!vanished.tree.containsKey(SOURCE) && vanished.replaces==0);
        vanished.clean("input");

        Memory wrongTarget=new Memory();
        wrongTarget.tree.put("/case/out.vasp",new Item(REG,"old"));
        JsonObject wrongTargetProbe=op(request().put("name","out.vasp"),true).execute(wrongTarget,PEER);
        check(Boolean.FALSE.equals(wrongTargetProbe.get("canReplace")) && !wrongTargetProbe.containsKey("expected"));
        rejects(()->op(request().put("name","out.vasp").put("replaceConfirmed",true).put("expected","a".repeat(43)),false)
                .execute(wrongTarget,PEER));
        check(wrongTarget.text("/case/out.vasp").equals("old") && wrongTarget.replaces==0);
        wrongTarget.clean();
        System.out.println("PASS exact source requires explicit extra consent and cannot be recreated after disappearance");
    }

    private static void guards() throws Exception {
        for(int mode:new int[]{LINK,DIR,0010600}) {
            Memory fs=new Memory();fs.tree.get(TARGET).mode=mode;
            JsonObject result=probe(fs);
            check(Boolean.FALSE.equals(result.get("canReplace")) && !result.containsKey("expected"));
            rejects(()->op(confirmed("a".repeat(43)),false).execute(fs,PEER));
            check(fs.reads==0 && fs.stages==0);
        }
        for(String path:new String[]{"/case",SOURCE}) {
            Memory fs=new Memory();fs.tree.get(path).mode=LINK;
            rejects(()->probe(fs));rejects(()->op(request(),false).execute(fs,PEER));
            check(fs.stages==0);
        }
        for(String v:new String[]{null,"0","2"}) {
            Memory fs=new Memory();String expected=token(fs);
            fs.posix=v;
            check(Boolean.FALSE.equals(probe(fs).get("canReplace")));
            rejects(()->op(confirmed(expected),false).execute(fs,PEER));
            check(fs.stages==0);
        }
        Memory broad=new Memory();
        String token=token(broad);broad.ignoreDirectoryMode=true;
        rejects(()->op(confirmed(token),false).execute(broad,PEER));
        check(broad.replaces==0 && broad.text(TARGET).equals("old"));broad.clean();
        Memory big=new Memory();big.tree.get(TARGET).data=new byte[65];
        check(Boolean.FALSE.equals(probe(big).get("canReplace")) && big.reads==0);
        System.out.println("PASS private staging, links, nonregular files, size limit and OpenSSH capability checks");
    }

    private static void races() throws Exception {
        for(int i=0;i<8;i++){
            Memory fs=new Memory();String expected=token(fs);
            if(i==0)fs.tree.put(TARGET,new Item(REG,"new")); // same size, same mtime
            if(i==1)fs.afterWrite=()->fs.tree.put(TARGET,new Item(REG,"new"));
            if(i==2)fs.afterWrite=()->fs.tree.remove(TARGET);
            if(i==3)fs.afterWrite=()->fs.tree.get(TARGET).mode=LINK;
            if(i==4)fs.afterWrite=()->fs.tree.get(TARGET).mtime++;
            if(i==5)fs.afterWrite=()->fs.tree.get(TARGET).mode=0100600;
            if(i==6)fs.corruptStage=true;
            if(i==7)fs.failPublish=true;
            rejects(()->op(confirmed(expected),false).execute(fs,PEER));
            check(fs.replaces==0 && fs.links==0);
            if(i!=2)check(fs.text(TARGET).equals(i<=1?"new":"old"));
            else check(!fs.tree.containsKey(TARGET));
            fs.clean();
        }
        Memory fs=new Memory();String expected=token(fs);
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            Callable<Boolean> publish=()->{
                try {op(confirmed(expected),false).execute(fs,PEER);return true;}
                catch(IOException conflict) {return false;}
            };
            Future<Boolean> one=pool.submit(publish),two=pool.submit(publish);
            check(one.get()!=two.get() && fs.replaces==1);
        } finally {pool.shutdownNow();}
        fs.clean();
        System.out.println("PASS changes during staging, stale identity, damaged staging, publish failure and concurrent saves");
    }

    public static void main(String[] args) throws Exception {
        validation();exclusive();replace();sourceReplacement();guards();races();
    }
}
