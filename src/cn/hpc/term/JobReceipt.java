package cn.hpc.term;

import java.util.*;
import java.util.regex.*;

/** Read-only identity fields for a lost workflow receipt. A live ID alone is insufficient. */
final class JobReceipt {
    final String user, directory, submitted, source;
    private JobReceipt(String user, String directory, String submitted, String source) {
        this.user=user; this.directory=directory; this.submitted=submitted; this.source=source;
    }
    private static JobReceipt proof(String user, String folder, String submitted, String source) {
        if (user.isEmpty() || !folder.startsWith("/") || folder.length()>3500 ||
                folder.matches("(?s).*[\\x00-\\x1f].*") ||
                !submitted.matches("(?:\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}|[A-Za-z]{3} [A-Za-z]{3} +\\d{1,2} \\d{2}:\\d{2}:\\d{2} \\d{4})")) return null;
        return new JobReceipt(user,folder,submitted,source);
    }
    static JobReceipt slurm(String id,String text,String source) {
        JobReceipt result=null;
        for (String line:text.split("\\r?\\n")) {
            if (line.trim().isEmpty()) continue;
            String[] f=line.split("\\|",4);
            if (f.length!=4 || !id.equals(f[0].trim()) || result!=null) return null;
            result=proof(f[1].trim(),f[3],f[2].trim(),source);
            if (result==null) return null;
        }
        return result;
    }
    private static String one(String text,String pattern) {
        Matcher m=Pattern.compile(pattern,Pattern.MULTILINE).matcher(text);
        if(!m.find())return "";
        String value=m.group(1);
        return m.find()?"":value;
    }
    static JobReceipt pbs(String id,String text) {
        if(JobObservation.pbs(id,text).state.isEmpty())return null;
        // Do not use stime: a valid job may have queued for hours before starting.
        String flat=text.replace("\r","").replaceAll("\\n\\t(?![\\w.-]+\\s+=\\s+)","");
        String user=one(flat,"^[ \\t]*Job_Owner[ \\t]*=[ \\t]*([^@\\s]+)@[^\\n]+$");
        String submitted=one(flat,"^[ \\t]*ctime[ \\t]*=[ \\t]*([^\\n]+)$").trim();
        String dir=one(flat,"^[ \\t]*init_work_dir[ \\t]*=[ \\t]*([^\\n]+)$");
        String vars=one(flat,"^[ \\t]*Variable_List[ \\t]*=[ \\t]*([^\\n]+)$");
        String initial=one(vars,"(?:^|,)PBS_O_WORKDIR=([^,\\n]+)");
        if(initial.contains("\\") || (!dir.isEmpty()&&!initial.isEmpty()&&!dir.equals(initial)))return null;
        return proof(user,dir.isEmpty()?initial:dir,submitted,"qstat");
    }
    JsonObject verified(String identityAndEpoch) {
        String[] fields=identityAndEpoch.trim().split("\\r?\\n");
        if(fields.length!=2 || !fields[0].equals(user) || !fields[1].matches("[0-9]{10}"))return Json.object();
        return Json.object().put("directory",directory).put("submittedAt",Long.parseLong(fields[1])*1000L).put("source",source);
    }
}
