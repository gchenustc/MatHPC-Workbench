package cn.hpc.term;

import java.io.IOException;
import java.util.ArrayList;

/** No real shell or scheduler: all commands stay in memory. */
public final class SlurmHistoryTest {
    private static final String CORE="demo\n17|demo|TIMEOUT|0:15|2026-12-14T10:30:00|2026-12-14T11:30:00|01:00:00|1|16";
    private static final String ROW=CORE+"|TimeLimit|/work/a b|/work/a b/job.out";
    private static void ok(boolean check){if(!check)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        ok(SlurmHistory.expired("slurm_load_jobs error: Invalid job id specified"));
        ok(!SlurmHistory.expired("permission denied")&&!SlurmHistory.expired("connection reset"));
        ArrayList<String> commands=new ArrayList<>();
        JsonObject result=SlurmHistory.lookup("17",cmd->{commands.add(cmd);return ROW+"\n";});
        ok(commands.size()==1&&commands.get(0).contains("sacct -X -D -n -P -u \"$(id -un)\" -j '17'"));
        ok("sacct".equals(result.get("source")));
        Object h=result.get("accounting");
        ok("TIMEOUT".equals(Json.opt(h,"state"))&&"TimeLimit".equals(Json.opt(h,"reason"))&&"0:15".equals(Json.opt(h,"exit")));
        ok("/work/a b/job.out".equals(Json.opt(h,"out")));
        for(String bad:new String[]{ROW.replace("17|demo","17|other"),ROW.replace("17|","17.batch|"),ROW.replace("17|","18|"),
            ROW.replace("TIMEOUT","RUNNING"),ROW.replace("0:15","bad"),ROW+"\n"+ROW.substring(5),ROW+"|additional"})
            ok(SlurmHistory.parse("17",bad,3)==null);
        for(String path:new String[]{"relative","/tmp/../job","/tmp/job+","/tmp/%j","/tmp//log","/tmp/$JOB","/tmp/./log"}){
            Object rec=SlurmHistory.parse("17",CORE+"|None|"+path+"|"+path,3).get("accounting");
            ok(Json.opt(rec,"work").isEmpty()&&Json.opt(rec,"out").isEmpty());
        }
        commands.clear();
        Object old=SlurmHistory.lookup("17",cmd->{
            commands.add(cmd);if(cmd.contains("StdOut"))throw new IOException("Invalid field requested: StdOut");
            return CORE+"|None|/work";
        }).get("accounting");
        ok(commands.size()==2&&Json.opt(old,"out").isEmpty()&&"/work".equals(Json.opt(old,"work")));
        try{SlurmHistory.lookup("17;echo",cmd->{throw new AssertionError();});throw new AssertionError();}
        catch(IOException expected){}
        try{SlurmHistory.lookup("17",cmd->CORE.replace("TIMEOUT","PENDING"));throw new AssertionError();}
        catch(IOException expected){}
        System.out.println("PASS Slurm accounting identity, terminal states, optional fields and historical paths");
    }
}
