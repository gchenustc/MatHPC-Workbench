package cn.hpc.term;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Offline fixture: no SSH session, scheduler, filesystem or subprocess. */
public final class RestartCaseTest {
    static final String ROOT="/fixture",DEST="/fixture/resume-001",DETAIL="JobId=12345 JobState=TIMEOUT WorkDir=/fixture StartTime=2026-12-14T11:00:00 EndTime=2026-12-14T12:00:00";
    static final String GEOM="synthetic\n1\n4 0 0\n0 4 0\n0 0 4\nSi O\n1 1\nDirect\n0 0 0\n.5 .5 .5\n";
    static final String INPUT="SYSTEM = fixture\nIBRION = 2\nNSW = 50  # old steps\n";
    static int negatives;
    static byte[] utf(String s){return s.getBytes(StandardCharsets.UTF_8);}
    static void ok(boolean yes){if(!yes)throw new AssertionError();}
    interface Throwing {void call()throws Exception;}
    static void denied(Throwing fn)throws Exception{
        try{fn.call();}catch(IOException e){negatives++;return;}
        throw new AssertionError("Unsafe request succeeded");
    }
    static final class Fake implements RestartCase.Store {
        final Map<String,byte[]> files=new HashMap<>();
        String peer="synthetic-identity";boolean created,race;
        Fake(){
            files.put(ROOT+"/INCAR",utf(INPUT));files.put(ROOT+"/CONTCAR",utf(GEOM));
            files.put(ROOT+"/POTCAR",utf("synthetic-potcar-not-for-ui"));files.put(ROOT+"/KPOINTS",utf("synthetic mesh"));
            files.put(ROOT+"/run.sh",utf("unused-fixture-never-run"));
        }
        public String peer(){return peer;}
        public void directory(String p,boolean secure)throws IOException{
            if(!(secure?created&&DEST.equals(p):ROOT.equals(p)))throw new IOException("wrong directory");
        }
        public boolean exists(String p){return files.containsKey(p)||DEST.equals(p)&&created;}
        public byte[] read(String p,int max)throws IOException{
            byte[] data=files.get(p);
            if(data==null||data.length>max||data.length==0)throw new IOException("missing/large/empty");
            return data.clone();
        }
        public void create(String p)throws IOException{
            if(!DEST.equals(p)||created||race)throw new IOException("exclusive mkdir failed");
            created=true;
        }
        public void publish(String dir,String name,byte[] data)throws IOException{
            directory(dir,true);
            if(files.putIfAbsent(dir+"/"+name,data)!=null)throw new IOException("duplicate");
        }
        public void exact(String dir,Set<String> names)throws IOException{
            directory(dir,true);
            Set<String> found=new HashSet<>();
            for(String path:files.keySet())if(path.startsWith(dir+"/"))found.add(path.substring(dir.length()+1));
            if(!found.equals(names))throw new IOException("directory changed");
        }
    }
    final RestartCase svc=new RestartCase();
    final Fake remote=new Fake();
    final JsonObject p=Json.object().put("server","test").put("op","preview").put("job","12345").put("state","TIMEOUT")
        .put("folder",ROOT).put("destination","resume-001").put("checkpoint","CONTCAR").put("remaining",10).put("tasks",1).put("minutes",60);
    final JsonObject submit=Json.object().put("server","test").put("scheduler","slurm").put("flow",true)
        .put("directory",DEST).put("path",DEST+"/resume.slurm");
    JsonObject preview()throws Exception{return svc.run(remote,p,id->DETAIL,null);}
    void prepare()throws Exception{
        JsonObject plan=preview();ok(!remote.created&&remote.files.size()==5);
        ok(!Json.stringify(plan).contains("synthetic-potcar-not-for-ui"));
        ok(plan.get("incar").equals(INPUT.replace("50","10")));
        ok(plan.get("script").equals(RestartCase.script(1,60)));
        p.put("op","create").put("proof",plan.get("proof")).put("confirmed",true);
        submit.put("hash",plan.get("scriptHash"));
    }
    void create()throws Exception{
        prepare();JsonObject result=preview();
        ok(remote.created&&remote.files.size()==10);
        ok(Arrays.equals(remote.files.get(DEST+"/POSCAR"),utf(GEOM)));
        ok(Arrays.equals(remote.files.get(ROOT+"/INCAR"),utf(INPUT)));
        ok(!remote.files.containsKey(DEST+"/run.sh"));
        p.put("receipt",result.get("receipt"));
    }
    void verify()throws Exception{svc.run(remote,p,id->DETAIL,submit);}
    public static void main(String[] args)throws Exception{
        RestartCaseTest good=new RestartCaseTest();good.create();good.verify();denied(good::verify);
        for(String bad:new String[]{"RUNNING","PENDING","COMPLETING","COMPLETED","CANCELLED+"}){
            RestartCaseTest t=new RestartCaseTest();t.p.put("state",bad);denied(t::preview);
        }
        for(String line:new String[]{DETAIL.replace("TIMEOUT","RUNNING"),DETAIL.replace("12345","12346"),DETAIL+" JobState=TIMEOUT",
            DETAIL.replace("/fixture","/other"),DETAIL.replace("/fixture","/fixture other"),DETAIL.replace("StartTime","Missing")}){
            RestartCaseTest t=new RestartCaseTest();
            denied(()->t.svc.run(t.remote,t.p,id->line,null));ok(!t.remote.created);
        }
        for(String bad:new String[]{"../old","a/b","..","CON","/tmp","a b","a*"}){
            RestartCaseTest t=new RestartCaseTest();t.p.put("destination",bad);denied(t::preview);
        }
        for(String bad:new String[]{INPUT.replace("= 2","= 0"),INPUT+"NSW=99\n",INPUT+"SYSTEM=../old\n",INPUT+"FILE = /tmp/a\n",
            INPUT+"ISTART = 1\n",INPUT+"ICHARG=11\n",INPUT+"NSW=5;NSW=6\n","NSW=5\n"}){
            RestartCaseTest t=new RestartCaseTest();t.remote.files.put(ROOT+"/INCAR",utf(bad));denied(t::preview);
        }
        for(String bad:new String[]{GEOM.replace("Si O","Xx O"),GEOM.replace("1 1","1 2"),GEOM.replace("0 4 0","4 0 0"),
            GEOM.replace("Direct","invalid"),GEOM.replace(".5","NaN"),GEOM+"0 1 2\n",GEOM.replace("1 1","0 0")}){
            denied(()->RestartCase.geometry(utf(bad)));
        }
        for(String key:new String[]{"tasks","minutes","remaining"}){
            RestartCaseTest t=new RestartCaseTest();t.prepare();t.p.put(key,3);denied(t::preview);ok(!t.remote.created);
        }
        RestartCaseTest changed=new RestartCaseTest();changed.prepare();
        changed.remote.files.put(ROOT+"/CONTCAR",utf(GEOM.replace(".5",".4")));denied(changed::preview);ok(!changed.remote.created);
        RestartCaseTest peer=new RestartCaseTest();peer.prepare();peer.remote.peer="different";denied(peer::preview);
        RestartCaseTest unchecked=new RestartCaseTest();unchecked.prepare();unchecked.p.put("confirmed",false);denied(unchecked::preview);
        RestartCaseTest racing=new RestartCaseTest();racing.prepare();racing.remote.race=true;denied(racing::preview);ok(!racing.remote.created);
        RestartCaseTest active=new RestartCaseTest();active.prepare();int[] reads={0};
        denied(()->active.svc.run(active.remote,active.p,id->reads[0]++==0?DETAIL:DETAIL.replace("TIMEOUT","RUNNING"),null));
        ok(!active.remote.created);
        RestartCaseTest partial=new RestartCaseTest();partial.prepare();partial.remote.files.put(DEST+"/POSCAR",utf("other"));
        denied(partial::preview);denied(partial::preview);ok(Arrays.equals(partial.remote.files.get(DEST+"/POSCAR"),utf("other")));
        for(String path:new String[]{DEST+"/resume.slurm",DEST+"/POSCAR",DEST+"/INCAR",DEST+"/POTCAR",DEST+"/extra",ROOT+"/CONTCAR"}){
            RestartCaseTest t=new RestartCaseTest();t.create();
            t.remote.files.put(path,utf("unexpected changes"));denied(t::verify);denied(t::verify);
        }
        RestartCaseTest wrong=new RestartCaseTest();wrong.create();wrong.submit.put("directory",ROOT);denied(wrong::verify);
        System.out.println("PASS: VASP restart single-use gate; "+negatives+" rejection cases, no scheduler or network.");
    }
}
