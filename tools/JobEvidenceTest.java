package cn.hpc.term;

import java.io.IOException;
import java.util.Objects;

/** Offline fixtures for the watch state machine and scheduler submission identity. */
public final class JobEvidenceTest {
    private static void eq(Object expected, Object result){
        if(!Objects.equals(expected,result))throw new AssertionError("Expected "+expected+", got "+result);
    }
    public static void main(String[] args){
        JsonObject w=Json.object().put("state","PENDING");
        JobObservation r=JobObservation.slurmRows("17","17|RUNNING",false);
        eq(false,JobObservation.recordWatch(w,JobObservation.UNKNOWN,"",1000));
        eq("missing",w.get("checkIssue"));eq(null,w.get("verifiedAt"));
        eq(true,JobObservation.recordWatch(w,r,"",2000));
        eq(false,JobObservation.recordWatch(w,r,"",3000));
        eq(null,w.get("checkIssue"));eq(3000L,w.get("verifiedAt"));
        for(String reason:new String[]{"offline","permission","missing","error"}){
            eq(false,JobObservation.recordWatch(w,JobObservation.UNKNOWN,reason,4000));
            eq(reason,w.get("checkIssue"));eq("RUNNING",w.get("state"));eq(3000L,w.get("verifiedAt"));
            eq("",w.get("outcome"));
        }
        eq("permission",JobObservation.watchIssue(new IOException("Permission denied")));
        eq("missing",JobObservation.watchIssue(new IOException("Invalid job id specified")));
        eq("offline",JobObservation.watchIssue(new IOException("Session is down")));
        eq("error",JobObservation.watchIssue(new IOException("backend unavailable")));
        JobObservation end=JobObservation.slurmRows("17","17|COMPLETED|0:0|start|end",true);
        eq(true,JobObservation.recordWatch(w,end,"",5000));eq(null,w.get("checkIssue"));
        eq("0:0",w.get("exit"));eq("completed",w.get("outcome"));eq(5000L,w.get("verifiedAt"));

        String row="17|demo|2026-12-14T10:30:00|/work/a b";
        JobReceipt receipt=JobReceipt.slurm("17",row,"squeue");
        eq("/work/a b",receipt.verified("demo\n1797201000\n").get("directory"));
        eq(1797201000000L,receipt.verified("demo\n1797201000\n").get("submittedAt"));
        eq(true,receipt.verified("other\n1797201000").isEmpty());
        eq(true,receipt.verified("demo\nunavailable").isEmpty());
        eq(null,JobReceipt.slurm("18",row,"squeue"));
        eq(null,JobReceipt.slurm("17",row+"\n"+row,"sacct"));
        eq(null,JobReceipt.slurm("17","17|demo|Unknown|/work/a b","sacct"));
        eq(null,JobReceipt.slurm("17",row.replace("/work","relative"),"sacct"));

        String pbs="Job Id: 17.host\n    job_state = R\n    Job_Owner = demo@host\n"+
            "    ctime = Mon Dec 14 10:30:00 2026\n"+
            "    Variable_List = PBS_O_HOME=/home/demo,\n\tPBS_O_WORKDIR=/work/a b,OTHER=1\n";
        eq("/work/a b",JobReceipt.pbs("17.host",pbs).verified("demo\n1797201000").get("directory"));
        eq(null,JobReceipt.pbs("17.host",pbs.replace("ctime","stime")));
        eq(null,JobReceipt.pbs("17.host",pbs+"    init_work_dir = /different\n"));
        eq(null,JobReceipt.pbs("18.host",pbs));
        eq(null,JobReceipt.pbs("17.host",pbs+pbs));
        System.out.println("PASS watch freshness and faults, Slurm and PBS receipt identity");
    }
}
