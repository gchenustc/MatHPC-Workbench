package cn.hpc.term;

import com.jcraft.jsch.*;
import java.io.*;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static cn.hpc.term.Bridge.sftpLiteral;
import static cn.hpc.term.Bridge.remoteAttrsIfPresent;
import static cn.hpc.term.Bridge.validDownloadName;

/** Opaque, short-lived roots. Only a native directory selection can grant local access. */
final class DirectorySync {
    private static final int LIMIT=20000, MAX_BATCH=2000;
    private static final String STALE="同步对象已变化，请重新比较。", UNSAFE="同步路径含链接、特殊文件或不受支持的名称。";
    private static final String EXPIRED="同步窗口已失效，请重新选择目录。";
    private static final long TTL=TimeUnit.MINUTES.toMillis(30);
    private static final String EMPTY="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    private final Ssh ssh;
    private final Map<String,Root> roots=new HashMap<>();
    private final Map<String,Plan> plans=new HashMap<>();
    private final AtomicReference<Work> current=new AtomicReference<>();
    private final ScheduledExecutorService timer=Executors.newSingleThreadScheduledExecutor(r->{
        Thread t=new Thread(r,"rdt-sync-expiry");t.setDaemon(true);return t;
    });
    DirectorySync(Ssh ssh){
        this.ssh=ssh;
        timer.scheduleWithFixedDelay(this::expire,1,1,TimeUnit.MINUTES);
    }
    private static final class Work implements TransferChecks.Progress {
        final String id;
        volatile boolean cancelled;
        volatile String path="",phase="";
        volatile int done,total;
        volatile long bytes,size;
        Work(String id){this.id=id;}
        public void check()throws IOException{if(cancelled)throw new InterruptedIOException("已停止同步。");}
        public void fallback(){}
        void item(String key,String name,long length)throws IOException{
            path=name;phase=key;size=length;bytes=0;check();
        }
        JsonObject progress(){
            return Json.object().put("phase",phase).put("path",path).put("done",done).put("total",total).put("bytes",bytes).put("size",size);
        }
    }
    private static final class Entry {
        final String kind;
        final long size,modified;
        final int mode;
        Entry(String kind,long size,long modified,int mode){
            this.kind=kind;this.size="file".equals(kind)?size:0;this.modified=modified;this.mode=mode;
        }
        boolean file(){return "file".equals(kind);}
        boolean folder(){return "folder".equals(kind);}
        JsonObject json(String path){return Json.object().put("path",path).put("kind",kind).put("size",size).put("modified",modified);}
        void expect(Object data)throws IOException{
            if(!kind.equals(Json.opt(data,"kind"))||size!=Json.num(Json.asObj(data).get("size"))||
                file()&&modified!=Json.num(Json.asObj(data).get("modified")))throw new IOException(STALE);
        }
        void same(Entry other)throws IOException{
            if(other==null||!kind.equals(other.kind)||size!=other.size||file()&&(modified!=other.modified||mode!=other.mode))throw new IOException(STALE);
        }
        static Entry remote(SftpATTRS a){
            return a==null?null:new Entry(a.isLink()?"link":a.isDir()?"folder":a.isReg()?"file":"special",a.getSize(),
                Integer.toUnsignedLong(a.getMTime())*1000,a.getPermissions()&0777);
        }
        static Entry local(Path p)throws IOException{
            try{
                BasicFileAttributes a=Files.readAttributes(p,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
                return new Entry(a.isSymbolicLink()?"link":a.isDirectory()?"folder":a.isRegularFile()?"file":"special",
                    a.size(),a.lastModifiedTime().toMillis(),-1);
            }catch(NoSuchFileException e){return null;}
        }
    }
    private static String part(String s)throws IOException{
        if(s.isEmpty()||s.length()>255||".".equals(s)||"..".equals(s)||s.matches("(?s).*[\\\\/\\p{Cntrl}].*"))throw new IOException(UNSAFE);
        return s;
    }
    private static String rel(String s)throws IOException{
        if(s.isEmpty())return "";
        String[] parts=s.split("/",-1);
        if(parts.length>64||s.length()>4096)throw new IOException(UNSAFE);
        for(String p:parts)part(p);
        return s;
    }
    private static String join(String a,String b){return a.isEmpty()?b:b.isEmpty()?a:a+"/"+b;}
    private static String parent(String s){int i=s.lastIndexOf('/');return i<0?"":s.substring(0,i);}
    private static final class Root implements AutoCloseable{
        final String id=UUID.randomUUID().toString();
        final Path local;
        final ChannelSftp ch;
        final Session owned;
        final String server,root,location;
        long touched=System.currentTimeMillis();
        Root(Path dir)throws IOException{
            local=dir.toRealPath();root=local.toString();ch=null;owned=null;server="";location="local";
            if(!Files.isDirectory(local,LinkOption.NOFOLLOW_LINKS))throw new IOException(UNSAFE);
        }
        Root(String server,String folder,ChannelSftp channel,Session owned)throws Exception{
            this.server=server;this.owned=owned;ch=channel;local=null;
            root=ch.realpath(folder);
            if(!root.startsWith("/")||!ch.lstat(sftpLiteral(root)).isDir())throw new IOException("请选择实际目录。");
            Session session=ch.getSession();
            location=session.getUserName()+"@"+session.getHost()+":"+session.getPort();
        }
        public void close(){
            if(ch!=null)ch.disconnect();
            if(owned!=null)owned.disconnect();
        }
        String remote(String child){
            return child.isEmpty()?root:("/".equals(root)?"":root)+"/"+child;
        }
        Path path(String child)throws IOException{
            if(child.isEmpty())return local;
            for(String s:child.split("/"))if(!validDownloadName(s)||s.matches("(?i)(?:conin\\$|conout\\$)(?:\\..*)?"))throw new IOException(UNSAFE);
            Path target=local.resolve(child).normalize();
            if(!target.startsWith(local))throw new IOException(UNSAFE);
            return target;
        }
        String identity(String child)throws IOException{
            return ch==null?path(child).toString().toLowerCase(Locale.ROOT):remote(child);
        }
        Entry item(String child)throws Exception{
            if(ch!=null)return Entry.remote(remoteAttrsIfPresent(ch,remote(child)));
            Path p=path(child);
            Entry e=Entry.local(p);
            if(e!=null&&(e.file()||e.folder())&&!p.toRealPath().equals(p))throw new IOException(UNSAFE);
            if(e!=null&&e.file()&&!p.toRealPath().getFileName().toString().equals(p.getFileName().toString()))throw new IOException(UNSAFE);
            return e;
        }
        boolean folders(String child,boolean create)throws Exception{
            if(ch==null){
                if(!local.toRealPath().equals(local)||!Files.isDirectory(local,LinkOption.NOFOLLOW_LINKS))throw new IOException(UNSAFE);
            }else if(!ch.realpath(root).equals(root)||!ch.lstat(sftpLiteral(root)).isDir())throw new IOException(UNSAFE);
            if(child.isEmpty())return true;
            String current="";
            for(String name:rel(child).split("/")){
                current=join(current,name);Entry e=item(current);
                if(e==null&&create){
                    // JSch mkdir takes a literal path, unlike lstat, get or put.
                    if(ch==null)Files.createDirectory(path(current));else ch.mkdir(remote(current));
                    e=item(current);
                    if(e==null)throw new IOException(STALE);
                }
                if(e==null)return false;
                if(!e.folder())throw new IOException(UNSAFE);
            }
            return true;
        }
        Entry guarded(String child)throws Exception{
            if(rel(child).isEmpty())throw new IOException(UNSAFE);
            if(!folders(parent(child),false))return null;
            Entry e=item(child);
            if(e!=null&&!e.file()&&!e.folder())throw new IOException(UNSAFE);
            return e;
        }
        String digest(String child,Entry e,Work op)throws Exception{
            if(e==null||!e.file())throw new IOException(UNSAFE);
            op.check();e.same(guarded(child));
            String hash=e.size==0?EMPTY:ch==null?TransferChecks.local(path(child),e.size,op):TransferChecks.remote(ch,remote(child),e.size,op);
            e.same(guarded(child));op.check();return hash;
        }
        InputStream open(String child)throws Exception{
            return ch==null?Files.newInputStream(path(child),LinkOption.NOFOLLOW_LINKS):ch.get(sftpLiteral(remote(child)));
        }
        void scan(String base,String sub,boolean recursive,ArrayList<Object> rows,Work op)throws Exception{
            op.check();
            String current=rel(join(base,sub));
            if(!folders(current,false))throw new IOException("目录已变化，请刷新。");
            op.path=current;
            List<String> children=new ArrayList<>();
            if(ch!=null){
                ch.ls(sftpLiteral(remote(current)),e->{
                    String name=e.getFilename();
                    if(name.equals(".")||name.equals(".."))return 0;
                    Entry info=Entry.remote(e.getAttrs());
                    boolean safe=true;
                    try{part(name);}catch(IOException ignored){safe=false;}
                    if(!safe)info=new Entry("special",0,0,0);
                    rows.add(info.json(join(sub,name)));
                    if(recursive&&info.folder())children.add(name);
                    return rows.size()>LIMIT||op.cancelled?1:0;
                });
            }else{
                try(DirectoryStream<Path> entries=Files.newDirectoryStream(path(current))){
                    for(Path f:entries){
                        op.check();String name=f.getFileName().toString();Entry e=Entry.local(f);
                        if(e==null)throw new IOException(STALE);
                        if((e.file()||e.folder())&&!f.toRealPath().equals(f))e=new Entry("link",0,0,0);
                        rows.add(e.json(join(sub,name)));
                        if(recursive&&e.folder())children.add(name);
                        if(rows.size()>LIMIT)break;
                    }
                }
            }
            op.check();op.done=rows.size();
            if(rows.size()>LIMIT)throw new IOException("超过 20000 个条目，请进入子目录后比较。");
            for(String s:children)scan(base,join(sub,s),true,rows,op);
        }
    }
    private synchronized void expire(){
        long now=System.currentTimeMillis();
        plans.values().removeIf(p->p.until<now);
        roots.values().removeIf(r->{if(now-r.touched<TTL)return false;r.close();return true;});
    }
    private synchronized JsonObject add(Root r)throws IOException{
        if(roots.size()>=16){r.close();throw new IOException("请先关闭其他同步窗口。");}
        roots.put(r.id,r);
        return Json.object().put("id",r.id).put("root",r.root).put("local",r.local!=null).put("server",r.server);
    }
    synchronized JsonObject local(Path folder)throws IOException{return add(new Root(folder));}
    private JsonObject remote(String server,String path)throws Exception{
        if(server.isEmpty()||path.indexOf('\0')>=0||path.contains("\n")||path.contains("\r"))throw new IOException(UNSAFE);
        Session owned=null;ChannelSftp channel=null;
        try{
            Session session=server.equals(ssh.connectedId())&&ssh.connected()?ssh.session(server):(owned=ssh.newSession(ssh.server(server)));
            channel=(ChannelSftp)session.openChannel("sftp");channel.connect(15000);
            return add(new Root(server,path.isEmpty()?".":path,channel,owned));
        }catch(Exception e){
            if(channel!=null)channel.disconnect();if(owned!=null)owned.disconnect();throw e;
        }
    }
    private Root get(String token)throws IOException{
        Root r=roots.get(token);
        if(r==null||r.ch!=null&&!r.ch.isConnected())throw new IOException(EXPIRED);
        r.touched=System.currentTimeMillis();return r;
    }

    private static class Step{
        Root from,to;
        Entry source,target;
        String relative,origin,dest,hash="",old="",way;
        JsonObject json(){
            return Json.object().put("path",relative).put("way",way).put("size",source.size)
                .put("sourceHash",hash).put("targetHash",old).put("action",source.folder()?"folder":target==null?"add":hash.equals(old)?"same":"replace");
        }
        void unchanged(Work work)throws Exception{
            Entry existing=to.guarded(dest);
            if(target==null){if(existing!=null)throw new IOException(STALE);}
            else{
                target.same(existing);
                if(!old.equals(to.digest(dest,target,work)))throw new IOException(STALE);
            }
        }
        void transfer(OutputStream output,Work work)throws Exception{
            MessageDigest sha=MessageDigest.getInstance("SHA-256");
            source.same(from.guarded(origin));
            try(InputStream in=from.open(origin)){
                byte[] buffer=new byte[131072];
                long left=source.size;
                while(left>0){
                    work.check();
                    int n=in.read(buffer,0,(int)Math.min(buffer.length,left));
                    if(n<0)throw new IOException(STALE);
                    output.write(buffer,0,n);sha.update(buffer,0,n);left-=n;work.bytes+=n;
                }
                if(in.read()!=-1)throw new IOException(STALE);
            }
            StringBuilder value=new StringBuilder();
            for(byte b:sha.digest())value.append(Character.forDigit((b>>>4)&15,16)).append(Character.forDigit(b&15,16));
            if(!value.toString().equals(hash))throw new IOException(STALE);
            source.same(from.guarded(origin));
            work.check();
        }
        void copy(Work work)throws Exception{
            work.item("copy",relative,source.size);
            source.same(from.guarded(origin));unchanged(work);
            if(source.folder()){
                to.folders(dest,true);return;
            }
            to.folders(parent(dest),true);work.check();
            if(to.ch!=null){
                String path=to.remote(dest);
                try(Bridge.StagedRemoteFile tmp=new Bridge.StagedRemoteFile(to.ch,path)){
                    try(OutputStream out=tmp.open()){transfer(out,work);}
                    work.phase="verify";
                    if(!tmp.verify(source.size,hash,work))throw new IOException(TransferChecks.VERIFY);
                    if(target!=null)tmp.copyPermissions(to.ch.lstat(sftpLiteral(path)));
                    else if(source.mode>=0)tmp.mode(source.mode&0777);
                    tmp.time(source.modified);
                    if(!hash.equals(from.digest(origin,source,work)))throw new IOException(STALE);
                    unchanged(work);work.check();
                    if(target==null)tmp.publishNew(path);else tmp.replace(path);
                }
            }else{
                Path path=to.path(dest),tmp=Files.createTempFile(path.getParent(),".mathpc-sync-",".part");
                try{
                    try(OutputStream out=Files.newOutputStream(tmp,LinkOption.NOFOLLOW_LINKS,StandardOpenOption.TRUNCATE_EXISTING,StandardOpenOption.WRITE)){
                        transfer(out,work);
                    }
                    work.phase="verify";
                    Entry test=Entry.local(tmp);
                    if(test==null||!test.file()||test.size!=source.size||!hash.equals(TransferChecks.local(tmp,source.size,work)))throw new IOException(TransferChecks.VERIFY);
                    if(source.modified>0)Files.setLastModifiedTime(tmp,FileTime.fromMillis(source.modified));
                    if(!hash.equals(from.digest(origin,source,work)))throw new IOException(STALE);
                    unchanged(work);work.check();
                    if(target==null){
                        try{Files.createLink(path,tmp);}
                        catch(FileAlreadyExistsException e){throw new IOException(STALE,e);}
                        catch(UnsupportedOperationException|FileSystemException e){
                            // FAT/exFAT and some shares lack hard links. Same-directory move
                            // without REPLACE_EXISTING still refuses a new competing file.
                            unchanged(work);work.check();Files.move(tmp,path);
                        }
                    }else Files.move(tmp,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
                }finally{Files.deleteIfExists(tmp);}
            }
        }
    }
    private static class Plan{
        final String id=UUID.randomUUID().toString();
        final long until=System.currentTimeMillis()+TimeUnit.MINUTES.toMillis(10);
        final List<Step> steps=new ArrayList<>();
        final String left,right;
        Plan(Root left,Root right){this.left=left.id;this.right=right.id;}
    }
    private static Entry observed(Root side,String path,Object expected)throws Exception{
        Entry e=side.guarded(path);
        if((e==null)!=(expected==null))throw new IOException(STALE);
        if(e!=null)e.expect(expected);
        return e;
    }
    private static void checkPathPair(Root l,String ld,Root r,String rd)throws Exception{
        if(!l.folders(ld,false)||!r.folders(rd,false))throw new IOException(STALE);
        if(!l.location.equals(r.location))return;
        String a=l.identity(ld).replace('\\','/'),b=r.identity(rd).replace('\\','/');
        if(a.equals(b)||a.startsWith(b.endsWith("/")?b:b+"/")||b.startsWith(a.endsWith("/")?a:a+"/"))
            throw new IOException("请选择互不包含的两个目录。");
    }
    private JsonObject prepare(Map<String,Object> p,Work work,boolean dry)throws Exception{
        Root l=get(Json.opt(p,"left")),r=get(Json.opt(p,"right"));
        String ld=rel(Json.opt(p,"leftDir")),rd=rel(Json.opt(p,"rightDir"));
        if(!dry)checkPathPair(l,ld,r,rd);
        List<Object> request=Json.asArr(p.get("steps"));
        if(request.isEmpty()||request.size()>MAX_BATCH)throw new IOException("请每批选择 1–2000 项。");
        Plan plan=new Plan(l,r);
        ArrayList<Object> results=Json.array();
        Set<String> seen=new HashSet<>();
        work.total=request.size();
        for(Object entry:request){
            Map<String,Object> data=Json.asObj(entry);
            Step s=new Step();s.relative=rel(Json.opt(data,"path"));
            if(s.relative.isEmpty()||!seen.add(l.local!=null||r.local!=null?s.relative.toLowerCase(Locale.ROOT):s.relative))throw new IOException(UNSAFE);
            s.way=dry?"right":Json.opt(data,"way");
            boolean forward=s.way.equals("right");
            if(!forward&&!s.way.equals("left"))throw new IOException(UNSAFE);
            s.from=forward?l:r;s.to=forward?r:l;
            s.origin=rel(join(forward?ld:rd,s.relative));s.dest=rel(join(forward?rd:ld,s.relative));
            // Validate all local components before creating even an empty directory.
            if(s.to.local!=null)s.to.path(s.dest);
            work.item("hash",s.relative,0);
            s.source=observed(s.from,s.origin,data.get(forward?"left":"right"));
            s.target=observed(s.to,s.dest,data.get(forward?"right":"left"));
            if(s.source==null||s.target!=null&&(!s.source.file()||!s.target.file())||dry&&s.target==null)throw new IOException(STALE);
            if(s.source.file()){
                s.hash=s.from.digest(s.origin,s.source,work);
                if(s.target!=null)s.old=s.to.digest(s.dest,s.target,work);
                String expected=Json.opt(data,forward?"leftHash":"rightHash"),previous=Json.opt(data,forward?"rightHash":"leftHash");
                if(!expected.isEmpty()&&!expected.equals(s.hash)||!previous.isEmpty()&&!previous.equals(s.old))throw new IOException(STALE);
            }
            results.add(s.json());
            if(s.target==null||!s.hash.equals(s.old))plan.steps.add(s);
            work.done++;
        }
        work.check();
        JsonObject result=Json.object().put("items",results);
        if(!dry&&!plan.steps.isEmpty()){
            if(plans.size()>=32)throw new IOException(EXPIRED);
            plan.steps.sort(Comparator.comparingInt(s->s.source.folder()?s.relative.split("/").length:100));
            plans.put(plan.id,plan);result.put("plan",plan.id);
        }
        return result;
    }
    private JsonObject apply(Map<String,Object> p,Work op)throws Exception{
        Plan plan=plans.remove(Json.opt(p,"plan"));
        if(plan==null||System.currentTimeMillis()>plan.until)throw new IOException(EXPIRED);
        get(plan.left);get(plan.right);op.total=plan.steps.size();
        ArrayList<Object> done=Json.array();
        JsonObject result=Json.object().put("completed",done);
        for(Step s:plan.steps){
            try{
                s.copy(op);done.add(s.json());op.done++;
            }catch(Exception e){
                return result.put("cancelled",op.cancelled).put("stoppedAt",s.relative).put("reason",Bridge.friendly(e));
            }
        }
        return result;
    }
    private static JsonObject text(Root side,String name,Work work)throws Exception{
        Entry file=side.guarded(rel(name));
        if(file==null||!file.file()||file.size>524288)throw new IOException("并排对照仅支持 512 KiB 以内的普通 UTF-8 文本。");
        byte[] bytes;
        try(InputStream stream=side.open(name)){bytes=stream.readNBytes((int)file.size+1);}
        work.check();
        if(bytes.length!=file.size)throw new IOException(STALE);
        file.same(side.guarded(name));
        return Json.object().put("text",Bridge.editorText(bytes));
    }
    Object action(String name,LinkedHashMap<String,Object> p)throws Exception{
        String id=Json.opt(p,"operation");
        if(name.equals("syncProgress")||name.equals("syncCancel")){
            Work active=current.get();
            if(active!=null&&active.id.equals(id)){
                if(name.equals("syncCancel"))active.cancelled=true;
                return active.progress();
            }
            return Json.object();
        }
        synchronized(this){
            expire();
            String token=Json.opt(p,"root");
            if(name.equals("syncClose")){
                Root r=roots.remove(token);
                if(r!=null)r.close();
                plans.values().removeIf(v->v.left.equals(token)||v.right.equals(token));
                return Json.object();
            }
            if(name.equals("syncDiscard")){plans.remove(Json.opt(p,"plan"));return Json.object();}
            if(name.equals("syncOpen"))return remote(Json.opt(p,"server"),Json.opt(p,"path"));
            if(!id.matches("[a-zA-Z0-9-]{10,80}"))throw new IOException(EXPIRED);
            Work work=new Work(id);current.set(work);
            try{
                switch(name){
                    case "syncList":{
                        Root r=get(token);
                        ArrayList<Object> entries=Json.array();work.phase="scan";
                        r.scan(rel(Json.opt(p,"sub")),"",Json.bool(p.get("recursive")),entries,work);
                        return Json.object().put("entries",entries);
                    }
                    case "syncText":return text(get(token),Json.opt(p,"path"),work);
                    case "syncPreview":case "syncDigest":return prepare(p,work,name.equals("syncDigest"));
                    case "syncApply":return apply(p,work);
                    default:throw new IOException(EXPIRED);
                }
            }finally{current.compareAndSet(work,null);}
        }
    }
}
