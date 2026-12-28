package cn.hpc.term;

import com.jcraft.jsch.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.regex.*;

/** Narrow, one-shot VASP restart. No generic copy, script/template input or shell API. */
final class RestartCase {
    static final int LIMIT=16*1024*1024;
    static final String SCRIPT="resume.slurm";
    private static final Set<String> STOPPED=Set.of("TIMEOUT","FAILED","CANCELLED","PREEMPTED","NODE_FAIL","OUT_OF_MEMORY");
    private static final Pattern POTENTIAL_ONLY=Pattern.compile("(?i)\\bL?MBJ\\b");
    private static final String INVALID="续算核对失败：仅支持已终止的 Slurm 作业、规范目录和简单的 VASP 续算输入。";
    private static final String CHANGED="续算文件、作业或目录已变化。请核对原目录与新目录，不要重复提交。";
    private static void require(boolean ok) throws IOException { if(!ok)throw new IOException(INVALID); }
    private static void same(boolean ok) throws IOException { if(!ok)throw new IOException(CHANGED); }
    interface Store {
        String peer() throws Exception;
        void directory(String path,boolean privateDir) throws Exception;
        boolean exists(String path) throws Exception;
        byte[] read(String path,int limit) throws Exception;
        void create(String path) throws Exception;
        void publish(String dir,String name,byte[] data) throws Exception;
        void exact(String dir,Set<String> files) throws Exception;
    }
    static final class Remote implements Store {
        private final ChannelSftp ch;
        Remote(ChannelSftp ch)throws IOException{
            this.ch=ch;
            if(ch.getExtension("hardlink@openssh.com")==null)throw new IOException("服务器不支持安全的独占发布，仅可预演。");
        }
        public String peer()throws Exception{return TransferChecks.peer(ch);}
        public void directory(String p,boolean privateDir)throws Exception{
            SftpATTRS a=ch.lstat(p);
            same(!a.isLink()&&a.isDir()&&p.equals(ch.realpath(p))&&(!privateDir||(a.getPermissions()&0777)==0700));
        }
        public boolean exists(String p)throws Exception{return Bridge.remoteAttrsIfPresent(ch,p)!=null;}
        public byte[] read(String p,int limit)throws Exception{
            SftpATTRS a=ch.lstat(p);
            same(!a.isLink()&&a.isReg()&&p.equals(ch.realpath(p))&&a.getSize()>0);
            if(a.getSize()>limit)throw new IOException("续算文件过大：INCAR 限 256 KiB，其余单文件限 16 MiB。");
            byte[] data=new byte[(int)a.getSize()];
            try(InputStream in=ch.get(p)){
                same(in.readNBytes(data,0,data.length)==data.length&&in.read()==-1);
            }
            SftpATTRS b=ch.lstat(p);
            same(!b.isLink()&&b.isReg()&&b.getSize()==data.length&&a.getMTime()==b.getMTime()&&p.equals(ch.realpath(p)));
            return data;
        }
        public void create(String p)throws Exception{
            // SFTP mkdir is exclusive. Never adopt or delete an existing/partial folder.
            ch.mkdir(p);directory(p,false);ch.chmod(0700,p);directory(p,true);
        }
        public void publish(String dir,String name,byte[] data)throws Exception{
            directory(dir,true);
            String p=dir+"/"+name;
            try(Bridge.StagedRemoteFile tmp=new Bridge.StagedRemoteFile(ch,p)){
                try(OutputStream out=tmp.open()){out.write(data);}
                tmp.mode(0600);
                directory(dir,true);
                tmp.publishNew(p); // hardlink only; untrusted SFTP rename semantics are not allowed.
            }
            same(Arrays.equals(data,read(p,data.length)));
        }
        public void exact(String dir,Set<String> files)throws Exception{
            directory(dir,true);
            Set<String> found=new HashSet<>();
            ch.ls(dir,e->{
                String name=e.getFilename();
                if(!".".equals(name)&&!"..".equals(name))found.add(name);
                return found.size()>files.size()?ChannelSftp.LsEntrySelector.BREAK:ChannelSftp.LsEntrySelector.CONTINUE;
            });
            same(found.equals(files));
        }
    }
    interface Status {String detail(String job)throws Exception;}
    private static String field(String text,String key)throws IOException{
        Matcher m=Pattern.compile("(?:^|\\s)"+key+"=(\\S+)").matcher(text);
        require(m.find());
        String v=m.group(1);
        // scontrol -o does not always quote spaces. Never accept a path prefix.
        if(key.equals("WorkDir")&&m.end()<text.length())
            require(text.substring(m.end()).matches("\\s+[A-Za-z][A-Za-z0-9_]*=.*"));
        require(!m.find());return v;
    }
    static String evidence(String text,String job,String folder,String state)throws IOException{
        text=text.trim();
        require(!text.contains("\n")&&!text.contains("\r")&&STOPPED.contains(state)
            &&job.equals(field(text,"JobId"))&&folder.equals(field(text,"WorkDir"))&&state.equals(field(text,"JobState")));
        String start=field(text,"StartTime"),end=field(text,"EndTime");
        String stamp="[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}";
        require(start.matches(stamp)&&end.matches(stamp)&&start.compareTo(end)<=0);
        return job+"|"+folder+"|"+state+"|"+start+"|"+end;
    }
    private static int positive(Map<String,Object> p,String key,int max)throws IOException{
        Object v=p.get(key);
        require(v instanceof Number&&v.toString().matches("[1-9][0-9]{0,8}")&&Json.num(v)<=max);
        return (int)Json.num(v);
    }
    private static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
    private static byte[] digest(byte[] data)throws Exception{return MessageDigest.getInstance("SHA-256").digest(data);}
    static String hex(byte[] data)throws Exception{
        StringBuilder s=new StringBuilder();
        for(byte b:digest(data))s.append(Character.forDigit((b>>>4)&15,16)).append(Character.forDigit(b&15,16));
        return s.toString();
    }
    static String script(int tasks,int minutes){
        return "#!/bin/sh\n#SBATCH --nodes=1\n#SBATCH --ntasks="+tasks+"\n#SBATCH --time="+minutes+
            "\n#SBATCH --output=resume-%j.out\nset -eu\nsrun vasp_std\n";
    }
    private static boolean enabled(Map<String,String> fields,String key)throws IOException{
        String value=fields.get(key);
        if(value==null||value.matches("(?i)F|FALSE|\\.F(?:ALSE)?\\."))return false;
        require(value.matches("(?i)T|TRUE|\\.T(?:RUE)?\\."));
        return true;
    }
    static String edit(String text,int remaining,Map<String,String> fields)throws IOException{
        // Reject includes, ambiguous/repeated keys, path-like values and compound directives.
        StringBuilder out=new StringBuilder();
        Pattern line=Pattern.compile("^([ \\t]*([a-zA-Z][a-zA-Z0-9_]*)[ \\t]*=[ \\t]*)([^!#]+?)([ \\t]*(?:[#!].*)?)$");
        require(!text.contains("\r"));
        for(String original:text.split("\n",-1)){
            String s=original.trim();
            if(!s.isEmpty()&&!s.startsWith("!")&&!s.startsWith("#")){
                Matcher m=line.matcher(original);
                require(m.matches());
                String key=m.group(2).toUpperCase(Locale.ROOT),value=m.group(3).trim();
                require(value.matches("[a-zA-Z0-9_+.*:(), \\t-]{1,4096}")&&!value.contains("..")
                    &&fields.putIfAbsent(key,value)==null&&!Set.of("IMAGES","LCLIMB","ML_LMLFF","WANNIER90_WIN").contains(key));
                if(key.equals("NSW")){
                    require(value.matches("[0-9]{1,9}"));
                    original=m.group(1)+remaining+m.group(4);
                }
            }
            out.append(original).append('\n');
        }
        // Only self-consistent relaxations using vasp_std and legacy seed files.
        // The executable version is unknown, so never infer an HDF5 wave restart.
        String start=fields.getOrDefault("ISTART","0");
        require(fields.getOrDefault("IBRION","").matches("[123]")&&fields.containsKey("NSW")&&
            Integer.parseInt(fields.get("NSW"))>0&&start.matches("[012]")&&
            fields.getOrDefault("ICHARG","2").matches("[012]"));
        require(!enabled(fields,"LH5")||start.equals("0"));
        require(!enabled(fields,"LSORBIT")&&!enabled(fields,"LNONCOLLINEAR")&&!enabled(fields,"LPARD"));
        for(String key:List.of("METAGGA","XC"))
            require(!POTENTIAL_ONLY.matcher(fields.getOrDefault(key,"")).find());
        require(!fields.containsKey("KPOINTS_OPT_MODE")&&!enabled(fields,"LKPOINTS_OPT"));
        return out.substring(0,out.length()-1);
    }
    private static String[] tokens(BufferedReader r)throws IOException{
        String line=r.readLine();
        require(line!=null&&line.length()<65536&&!line.trim().isEmpty());
        return line.trim().split("\\s+");
    }
    private static double number(String s)throws IOException{
        require(s.length()<=64&&s.matches("[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eEdD][+-]?[0-9]+)?"));
        double n=Double.parseDouble(s.replace('d','e').replace('D','E'));
        require(Double.isFinite(n));return n;
    }
    private static final String ELEMENTS=" H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og ";
    // Conservative VASP 5 subset. The file is copied byte-for-byte only after
    // validating its structure. Nonzero velocities or restart tails are not MD support.
    static void geometry(byte[] bytes)throws IOException{
        BufferedReader r=new BufferedReader(new StringReader(Bridge.editorText(bytes)));
        require(r.readLine()!=null);
        String[] scale=tokens(r);require(scale.length==1&&number(scale[0])>0);
        double[][] v=new double[3][3];
        for(double[] a:v){
            String[] t=tokens(r);require(t.length==3);
            for(int i=0;i<3;i++)a[i]=number(t[i]);
        }
        double[] a=v[0],b=v[1],c=v[2];
        double vol=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
        require(Double.isFinite(vol)&&Math.abs(vol)>1e-12);
        String[] labels=tokens(r),counts=tokens(r);
        require(labels.length==counts.length&&labels.length<=256);
        int n=0;
        for(int i=0;i<labels.length;i++){
            require(ELEMENTS.contains(" "+labels[i]+" ")&&counts[i].matches("[1-9][0-9]{0,5}"));
            n+=Integer.parseInt(counts[i]);require(n<=100000);
        }
        String mode=tokens(r)[0];
        boolean selective=mode.matches("(?i)s|selective");
        if(selective)mode=tokens(r)[0];
        require(mode.matches("(?i)d|direct|c|cartesian"));
        for(int i=0;i<n;i++){
            String[] row=tokens(r);int width=selective?6:3;
            require(row.length==width||(row.length==width+1&&ELEMENTS.contains(" "+row[width]+" ")));
            for(int j=0;j<3;j++)number(row[j]);
            if(selective)for(int j=3;j<6;j++)require(row[j].matches("[tTfF]"));
        }
        int tail=0;
        for(String line;(line=r.readLine())!=null;){
            if(line.isBlank())continue;
            String[] row=line.trim().split("\\s+");
            require(row.length==3&&++tail<=n);
            for(String value:row)require(number(value)==0);
        }
        require(tail==0||tail==n);
    }
    private static final class Plan {
        final Map<String,byte[]> output=new LinkedHashMap<>();
        final ArrayList<Object> files=Json.array();
        void add(String from,String to,byte[] in,byte[] out)throws Exception{
            require(output.putIfAbsent(to,out)==null);
            files.add(Json.object().put("from",from).put("to",to).put("size",in==null?0:in.length)
                .put("sha256",in==null?"":hex(in)).put("targetSize",out.length).put("targetSha256",hex(out)));
        }
    }
    private final Map<String,String> tickets=new LinkedHashMap<>();
    private synchronized String issue(String proof){
        while(tickets.size()>=32)tickets.remove(tickets.keySet().iterator().next());
        String token=UUID.randomUUID().toString();tickets.put(token,proof);return token;
    }
    private synchronized void consume(String token,String proof)throws IOException{
        same(proof.equals(tickets.remove(token)));
    }
    JsonObject run(Store store,Map<String,Object> p,Status status,Map<String,Object> submit)throws Exception{
        String server=Json.opt(p,"server"),job=Json.opt(p,"job"),state=Json.opt(p,"state");
        String folder=Json.opt(p,"folder"),dest=Json.opt(p,"destination"),path=folder+"/"+dest;
        String op=submit==null?Json.opt(p,"op"):"verify";
        require(Set.of("preview","create","verify").contains(op)&&("verify".equals(op)==(submit!=null)));
        require(!server.isEmpty()&&job.matches("[1-9][0-9]{0,17}")&&STOPPED.contains(state)&&"CONTCAR".equals(p.get("checkpoint")));
        require(folder.length()<3500&&folder.startsWith("/")&&dest.matches("[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}")
            &&!dest.matches("(?i)con|nul|aux|prn|com\\d|lpt\\d"));
        for(String part:folder.substring(1).split("/",-1))require(part.matches("[a-zA-Z0-9_.@-]{1,240}")&&!part.equals(".")&&!part.equals(".."));
        int remaining=positive(p,"remaining",100000000),tasks=positive(p,"tasks",256),minutes=positive(p,"minutes",1440);
        if(submit!=null){
            require(server.equals(submit.get("server"))&&"slurm".equals(submit.get("scheduler"))&&Boolean.TRUE.equals(submit.get("flow"))&&
                path.equals(submit.get("directory"))&&(path+"/"+SCRIPT).equals(submit.get("path"))&&Boolean.TRUE.equals(p.get("confirmed")));
            consume(Json.opt(p,"receipt"),Json.opt(p,"proof"));
        }
        String evidence=evidence(status.detail(job),job,folder,state);
        store.directory(folder,false);
        if(submit==null)same(!store.exists(path));
        Plan plan=new Plan();
        byte[] input=store.read(folder+"/INCAR",262144);
        Map<String,String> fields=new HashMap<>();
        String incar=edit(Bridge.editorText(input),remaining,fields);
        // Optional grids cannot be copied. Explicit LKPOINTS_OPT=false only
        // disables KPOINTS_OPT, so a KPOINTS_ELPH companion needs manual review.
        require(!store.exists(folder+"/KPOINTS_ELPH"));
        if(!fields.containsKey("LKPOINTS_OPT"))require(!store.exists(folder+"/KPOINTS_OPT"));
        List<String> needed=new ArrayList<>(List.of("CONTCAR","POTCAR"));
        if(store.exists(folder+"/KPOINTS"))needed.add("KPOINTS");
        else require(number(fields.getOrDefault("KSPACING",""))>0);
        if(!"0".equals(fields.getOrDefault("ISTART","0")))needed.add("WAVECAR");
        if("1".equals(fields.get("ICHARG")))needed.add("CHGCAR");
        for(String name:needed){
            byte[] data=store.read(folder+"/"+name,LIMIT);
            if(name.equals("CONTCAR"))geometry(data);
            plan.add(name,name.equals("CONTCAR")?"POSCAR":name,data,data);
        }
        plan.add("INCAR","INCAR",input,bytes(incar));
        String script=script(tasks,minutes);
        String hash=Base64.getEncoder().withoutPadding().encodeToString(digest(bytes(script)));
        plan.add("generated",SCRIPT,null,bytes(script));
        String proof=hex(bytes(Json.stringify(List.of(server,store.peer(),evidence,path,remaining,tasks,minutes,plan.files))));
        JsonObject result=Json.object().put("path",path).put("proof",proof).put("files",plan.files)
            .put("incar",incar).put("script",script).put("scriptHash",hash);
        if(op.equals("preview"))return result;
        same(proof.equals(p.get("proof")));
        if(submit==null){
            require(Boolean.TRUE.equals(p.get("confirmed")));
            same(evidence.equals(evidence(status.detail(job),job,folder,state)));
            store.directory(folder,false);
            store.create(path);
            for(Map.Entry<String,byte[]> entry:plan.output.entrySet())store.publish(path,entry.getKey(),entry.getValue());
        }else{
            same(hash.equals(submit.get("hash")));
            for(Map.Entry<String,byte[]> entry:plan.output.entrySet())
                same(Arrays.equals(entry.getValue(),store.read(path+"/"+entry.getKey(),entry.getValue().length)));
        }
        store.exact(path,plan.output.keySet());
        same(evidence.equals(evidence(status.detail(job),job,folder,state)));
        if(submit==null)result.put("receipt",issue(proof));
        return result;
    }
}
