package cn.hpc.term;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Scheduler evidence only. A missing record is never a successful completion. */
final class JobObservation {
    final String state, result, exit, start, end, source;
    private JobObservation(String state,String result,String exit,String start,String end,String source) {
        this.state=state; this.result=result; this.exit=exit; this.start=start; this.end=end; this.source=source;
    }
    static final JobObservation UNKNOWN=new JobObservation("","","","","","");
    private static final Set<String> ACTIVE=Set.of("RUNNING","PENDING","CONFIGURING","COMPLETING","SUSPENDED","SIGNALING",
        "REQUEUED","REQUEUE_HOLD","REQUEUE_FED","RESIZING","STAGE_OUT","STOPPED","SPECIAL_EXIT");
    static boolean active(String s,boolean pbs) {
        return pbs ? s.matches("[BEHQRSTUW]") : ACTIVE.contains(s);
    }
    static String state(String s) {
        return s.trim().toUpperCase(Locale.ROOT).split("[+\\s]",2)[0];
    }
    private static JobObservation slurm(String raw,String exit,String start,String end,String source){
        String s=state(raw),result="";
        switch(s) {
            case "COMPLETED": result=exit.isEmpty() || exit.equals("0:0")?"completed":"failed";break;
            case "CANCELLED": result="cancelled";break;
            case "FAILED": result="failed";break;
            case "TIMEOUT": case "DEADLINE": result="timeout";break;
            case "OUT_OF_MEMORY":result="memory";break;
            case "NODE_FAIL": case "BOOT_FAIL": case "PREEMPTED": case "REVOKED": result="stopped";break;
            default:if(!ACTIVE.contains(s))return UNKNOWN;
        }
        return new JobObservation(s,result,exit,start,end,source);
    }
    static JobObservation slurmRows(String id,String text,boolean history){
        JobObservation record=UNKNOWN;
        for(String line:text.split("\\r?\\n")){
            String[] f=line.trim().split("\\|",-1);
            if(f.length<(history?5:2) || !id.equals(f[0].trim()))continue;
            if(record!=UNKNOWN)return UNKNOWN;
            String exit=history?f[2].trim():"";
            if(history&&!exit.matches("(?:[0-9]+:[0-9]+)?"))return UNKNOWN;
            record=slurm(f[1],exit,history?f[3].trim():"",history?f[4].trim():"",history?"sacct":"squeue");
        }
        return record;
    }
    private static String field(String text,String name){
        Matcher m=Pattern.compile("(?im)^[\\t ]*"+Pattern.quote(name)+"[\\t ]*=[\\t ]*([^\\r\\n]*)").matcher(text);
        return m.find()?m.group(1).trim():"";
    }
    static JobObservation pbs(String id,String text) {
        Matcher header=Pattern.compile("(?im)^\\s*Job Id:\\s*(\\S+)").matcher(text);
        if(!header.find())return UNKNOWN;
        String actual=header.group(1);
        if(header.find() || !(id.equals(actual) || (!id.contains(".")&&actual.startsWith(id+"."))))return UNKNOWN;
        String s=state(field(text,"job_state")),exit=field(text,"Exit_status"),result="";
        if(!exit.matches("(?:-?[0-9]+)?"))exit="";
        if(s.matches("[FCX]")){
            String note=field(text,"comment").toLowerCase(Locale.ROOT);
            if(note.matches(".*(wall[ -]?time.*(exceed|limit)|exceed.*wall[ -]?time).*"))result="timeout";
            else if(note.matches(".*(cancelled|canceled|deleted by|job deleted).*"))result="cancelled";
            else if(exit.isEmpty())result="ended";
            else result=exit.equals("0")?"completed":"failed";
        }else if(!active(s,true))return UNKNOWN;
        String end=field(text,"obittime");if(end.isEmpty())end=field(text,"mtime");
        return new JobObservation(s,result,exit,field(text,"stime"),end,"qstat");
    }
    static String watchIssue(Exception e) {
        String message=String.valueOf(e.getMessage()).toLowerCase(Locale.ROOT);
        if (message.matches("(?s).*(permission denied|not authori[sz]ed|access denied|unauthori[sz]ed|forbidden|无权|权限不足|拒绝访问).*")) return "permission";
        if (message.matches("(?s).*(unknown job|invalid job id|job not found|no such job|作业不存在).*")) return "missing";
        if (message.matches("(?s).*(disconnect|connection|network|socket|timed? ?out|session is down|not connected|连接|断开|网络|超时).*")) return "offline";
        return "error";
    }
    // Never synthesize an end state or discard the previous values on a failed check.
    static boolean recordWatch(Map<String,Object> w, JobObservation observed, String fault, long now) {
        if (!fault.isEmpty() || observed.state.isEmpty()) {
            w.put("checkIssue",fault.isEmpty()?"missing":fault);
            return false;
        }
        boolean changed=!observed.state.equals(w.get("state")) || !observed.result.equals(Json.opt(w,"outcome"));
        w.put("state",observed.state); w.put("outcome",observed.result); w.put("exit",observed.exit);
        w.put("verifiedAt",now); w.remove("checkIssue");
        return changed;
    }
    LinkedHashMap<String,Object> json(){
        return Json.object().put("state",state).put("outcome",result).put("exit",exit).put("start",start).put("end",end).put("source",source);
    }
}
