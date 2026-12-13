package cn.hpc.term;

import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.io.IOException;
import java.util.*;

/** Temporary directories only. Optional loopback server supplied by test_sftp_writes.js. */
public final class DirectorySyncTest {
    private static DirectorySync sync;
    private static JsonObject call(String action,JsonObject request)throws Exception{
        return (JsonObject)sync.action("sync"+action,request.put("operation",UUID.randomUUID().toString()));
    }
    private static Map<String,Object> list(String id)throws Exception{
        Map<String,Object> out=new LinkedHashMap<>();
        for(Object e:Json.asArr(call("List",Json.object().put("root",id).put("recursive",true)).get("entries")))
            out.put(Json.opt(e,"path"),e);
        return out;
    }
    private static String prepare(String a,String b,String... files)throws Exception{
        var l=list(a);var r=list(b);var steps=Json.array();
        for(String name:files)steps.add(Json.object().put("path",name).put("left",l.get(name)).put("right",r.get(name)).put("way","right"));
        return Json.opt(call("Preview",Json.object().put("left",a).put("right",b).put("steps",steps)),"plan");
    }
    private static void require(boolean ok){if(!ok)throw new AssertionError();}
    private static void mixed(Path root)throws Exception{
        require(root.getParent().getFileName().toString().startsWith("rdt-sftp-fixture-")&&root.getFileName().toString().equals("mixed-home"));
        try(Ssh ssh=new Ssh(new Store(root))){
            String server="sftp-fixture";
            require(Json.opt(ssh.server(server),"host").equals("127.0.0.1"));
            ssh.setTempSecret(server,new java.io.BufferedReader(new java.io.InputStreamReader(System.in)).readLine());
            sync=new DirectorySync(ssh);
            Path dir=Files.createDirectory(root.resolve("mixed-local"));
            Files.writeString(dir.resolve("new.txt"),"upload\r\n");
            Files.writeString(dir.resolve("both"),"original local");
            Files.write(dir.resolve("empty.dat"),new byte[0]);
            String left=Json.opt(sync.local(dir),"id"),right=Json.opt(call("Open",Json.object().put("server",server).put("path","/left")),"id");
            try{
                String id=prepare(left,right,"new.txt","empty.dat");
                var result=call("Apply",Json.object().put("plan",id));
                require(Json.asArr(result.get("completed")).size()==2);
                require(prepare(left,right,"new.txt","empty.dat").isEmpty());
                id=prepare(right,left,"both","sub/file.dat","empty");
                result=call("Apply",Json.object().put("plan",id));
                require(Json.asArr(result.get("completed")).size()==3);
                require(Files.readString(dir.resolve("both")).equals("source"));
                require(Files.readString(dir.resolve("sub/file.dat")).equals("science"));
                require(Files.isDirectory(dir.resolve("empty")));
                require(prepare(left,right,"sub/file.dat","both").isEmpty());
                try(var stream=Files.walk(dir)){require(stream.noneMatch(p->p.toString().endsWith(".part")));}
            }finally{
                call("Close",Json.object().put("root",left));call("Close",Json.object().put("root",right));
            }
        }
    }
    public static void main(String[] args)throws Exception{
        if(args.length==1){mixed(Path.of(args[0]).toRealPath());return;}
        sync=new DirectorySync(null);
        Path temp=Files.createTempDirectory("mathpc-sync-test-").toRealPath();
        Path a=Files.createDirectory(temp.resolve("a")),b=Files.createDirectory(temp.resolve("b"));
        String left=Json.opt(sync.local(a),"id"),right=Json.opt(sync.local(b),"id");
        try{
            Files.createDirectories(a.resolve("目录"));
            Files.writeString(a.resolve("目录/试验.dat"),"合成测试\n");
            Files.write(a.resolve("empty"),new byte[0]);
            Files.writeString(a.resolve("one"),"new");Files.writeString(b.resolve("one"),"old");
            FileTime t=Files.getLastModifiedTime(b.resolve("one"));
            String plan=prepare(left,right,"one");
            Files.writeString(b.resolve("one"),"XYZ");Files.setLastModifiedTime(b.resolve("one"),t);
            var result=call("Apply",Json.object().put("plan",plan));
            require(Json.asArr(result.get("completed")).isEmpty()&&Files.readString(b.resolve("one")).equals("XYZ"));
            plan=prepare(left,right,"目录","目录/试验.dat","empty","one");
            result=call("Apply",Json.object().put("plan",plan));
            require(Json.asArr(result.get("completed")).size()==4&&Files.readString(b.resolve("one")).equals("new"));
            require(Files.size(b.resolve("empty"))==0&&Files.readString(b.resolve("目录/试验.dat")).equals("合成测试\n"));
            require(prepare(left,right,"one").isEmpty());
            try{prepare(left,right,"../wrong");throw new AssertionError();}catch(IOException expected){}
            try{prepare(left,left,"one");throw new AssertionError();}catch(IOException expected){}
            try{call("Text",Json.object().put("root",right).put("path","one:stream"));throw new AssertionError();}catch(IOException expected){}
            try{call("List",Json.object().put("root",right).put("sub","../a"));throw new AssertionError();}catch(IOException expected){}
            try(var stream=Files.list(b)){require(stream.noneMatch(p->p.toString().endsWith(".part")));}
            System.out.println("PASS native filesystem selection, rooted paths, SHA-256, changed target, atomic publication, Unicode and empty files");
        }finally{
            call("Close",Json.object().put("root",left));call("Close",Json.object().put("root",right));
            for(Path root:new Path[]{a,b}){
                for(String n:new String[]{"目录/试验.dat","目录","one","empty"})Files.deleteIfExists(root.resolve(n));
                Files.deleteIfExists(root);
            }
            Files.deleteIfExists(temp);
        }
    }
}
