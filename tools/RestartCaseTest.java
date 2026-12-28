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
        final Set<String> reads=new HashSet<>();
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
            reads.add(p);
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
        int count=remote.files.size();
        JsonObject plan=preview();ok(!remote.created&&remote.files.size()==count);
        ok(!Json.stringify(plan).contains("synthetic-potcar-not-for-ui"));
        String original=new String(remote.files.get(ROOT+"/INCAR"),StandardCharsets.UTF_8);
        ok(plan.get("incar").equals(original.replace("NSW = 50","NSW = 10")));
        ok(plan.get("script").equals(RestartCase.script(1,60)));
        p.put("op","create").put("proof",plan.get("proof")).put("confirmed",true);
        submit.put("hash",plan.get("scriptHash"));
    }
    void create(String... seeds)throws Exception{
        int count=remote.files.size();
        byte[] original=remote.files.get(ROOT+"/INCAR").clone();
        prepare();JsonObject result=preview();
        Set<String> expected=new HashSet<>(List.of("POSCAR","POTCAR","INCAR","resume.slurm"));
        if(remote.files.containsKey(ROOT+"/KPOINTS"))expected.add("KPOINTS");
        expected.addAll(List.of(seeds));
        ok(remote.created&&remote.files.size()==count+expected.size());
        remote.exact(DEST,expected);
        ok(Arrays.equals(remote.files.get(DEST+"/POSCAR"),utf(GEOM)));
        ok(Arrays.equals(remote.files.get(ROOT+"/INCAR"),original));
        for(String seed:seeds)ok(Arrays.equals(remote.files.get(DEST+"/"+seed),remote.files.get(ROOT+"/"+seed)));
        ok(!remote.files.containsKey(DEST+"/run.sh"));
        p.put("receipt",result.get("receipt"));
    }
    void verify()throws Exception{svc.run(remote,p,id->DETAIL,submit);}
    static RestartCaseTest fixture(String extra,String... files){
        RestartCaseTest t=new RestartCaseTest();
        t.remote.files.put(ROOT+"/INCAR",utf(INPUT+extra+"\n"));
        for(String name:files)t.remote.files.put(ROOT+"/"+name,utf("synthetic "+name));
        return t;
    }
    void rejectBeforeCopy()throws Exception{
        int count=remote.files.size();
        remote.reads.clear();
        denied(this::preview);
        ok(!remote.created&&remote.files.size()==count&&remote.reads.equals(Set.of(ROOT+"/INCAR")));
    }
    static void relaxationCases()throws Exception{
        for(String extra:new String[]{"ISTART=3","ICHARG=11","ICHARG=12","ISTART=1\nLH5=.TrUe.","ISTART=2\nLH5=t",
            "LSORBIT=T","lnoncollinear=TRUE","LPARD=.t.","METAGGA=MBJ","METAGGA=lmbj","XC=PE MBJ","XC=LMBJ PE",
            "KPOINTS_OPT_MODE=0","KPOINTS_OPT_MODE=2\nLKPOINTS_OPT=F","LKPOINTS_OPT=.TRUE.",
            "LH5=yes","LSORBIT=TRUEISH","LNONCOLLINEAR=0","LPARD=.F","LKPOINTS_OPT=disabled"})
            fixture(extra,"TMPCAR","WAVECAR","CHGCAR","TAUCAR","vaspwave.h5").rejectBeforeCopy();
        fixture("","KPOINTS_OPT").rejectBeforeCopy();
        fixture("","KPOINTS_ELPH").rejectBeforeCopy();
        fixture("LKPOINTS_OPT=F","KPOINTS_ELPH").rejectBeforeCopy();
        RestartCaseTest disabled=fixture("LKPOINTS_OPT=F\nLSORBIT=false\nLPARD=.F.\nLNONCOLLINEAR=.false.\n"+
            "ISTART=2\nLH5=F\nICHARG=0","KPOINTS_OPT","WAVECAR");
        disabled.create("WAVECAR");disabled.verify();
        ok(!disabled.remote.reads.contains(ROOT+"/KPOINTS_OPT"));
        RestartCaseTest wave=fixture("ISTART=1\nICHARG=1","WAVECAR","CHGCAR");
        wave.create("WAVECAR","CHGCAR");wave.verify();
        for(String name:List.of("WAVECAR","CHGCAR")){
            RestartCaseTest t=fixture("ISTART=1\nICHARG=1","WAVECAR","CHGCAR");
            t.create("WAVECAR","CHGCAR");
            t.remote.files.put(ROOT+"/"+name,utf("changed seed"));
            denied(t::verify);
        }
        RestartCaseTest seed=fixture("ISTART=0\nLH5=T\nMETAGGA=SCAN\nICHARG=1","CHGCAR","TAUCAR","vaspwave.h5");
        seed.create("CHGCAR");seed.verify();
        ok(!seed.remote.reads.contains(ROOT+"/TAUCAR")&&!seed.remote.reads.contains(ROOT+"/vaspwave.h5"));
        RestartCaseTest output=fixture("LH5=.TRUE.\nXC=PE # MBJ");
        output.create();output.verify();
        for(String v:new String[]{"3E-1","+.3d0","0.25","1.D-2"}){
            RestartCaseTest t=fixture("KSPACING="+v);t.remote.files.remove(ROOT+"/KPOINTS");
            t.create();t.verify();
        }
        for(String v:new String[]{"0","-0.2","0.3.1","1e","NaN","1d9999","1e-9999","0".repeat(64)+"1"}){
            RestartCaseTest t=fixture("KSPACING="+v);t.remote.files.remove(ROOT+"/KPOINTS");
            t.rejectBeforeCopy();
        }
        for(String name:List.of("INCAR","KPOINTS_OPT","KPOINTS_ELPH")){
            byte[] change=utf(name.equals("INCAR")?INPUT+"LSORBIT=T\n":"new grid");
            RestartCaseTest before=new RestartCaseTest();before.prepare();
            before.remote.files.put(ROOT+"/"+name,change);before.rejectBeforeCopy();
            RestartCaseTest after=new RestartCaseTest();after.create();after.remote.reads.clear();
            after.remote.files.put(ROOT+"/"+name,change);denied(after::verify);
            ok(after.remote.reads.equals(Set.of(ROOT+"/INCAR")));
            if(name.equals("INCAR"))after.remote.files.put(ROOT+"/INCAR",utf(INPUT));
            else after.remote.files.remove(ROOT+"/"+name);
            denied(after::verify); // Even restoring the source cannot replay the receipt.
        }
    }
    public static void main(String[] args)throws Exception{
        relaxationCases();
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
            INPUT+"ISTART = 1\n",INPUT+"ICHARG=1\n",INPUT+"ICHARG=11\n",INPUT+"NSW=5;NSW=6\n","NSW=5\n"}){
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
