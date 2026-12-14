package cn.hpc.term;

import java.io.IOException;
import java.util.Locale;

/** Read-only Slurm accounting. This is not live evidence for cancellation or restart. */
final class SlurmHistory {
    interface Query {String read(String command) throws Exception;}
    private static final String CORE="JobID%160,User%160,State%64,ExitCode,Start,End,Elapsed,AllocNodes,AllocCPUS";
    private static final String[] OPTIONAL={"Reason%256","WorkDir%4096","StdOut%4096"};

    static boolean expired(String message) {
        String s=String.valueOf(message).toLowerCase(Locale.ROOT);
        return s.contains("invalid job id") || s.contains("job not found") || s.contains("unknown job") ||
            s.contains("job id not found") || s.contains("no such job");
    }
    static JsonObject lookup(String job,Query query)throws Exception{
        if(!job.matches("[0-9]+(?:_[0-9]+)?")||job.length()>160)throw new IOException("作业号格式无效");
        String command="id -un && SLURM_TIME_FORMAT='%Y-%m-%dT%H:%M:%S' sacct -X -D -n -P -u \"$(id -un)\" -j "+
            Ssh.shellQuote(job)+" -o "+CORE;
        // Older installations may not expose StdOut or even WorkDir. Never guess a default path.
        for(int n=OPTIONAL.length;n>=0;n--){
            String fields="";
            for(int i=0;i<n;i++)fields+=","+OPTIONAL[i];
            String result;
            try {result=query.read(command+fields);}
            catch(Exception e){
                String message=String.valueOf(e.getMessage()).toLowerCase(Locale.ROOT);
                if(n>0&&(message.contains("invalid field")||message.contains("unknown field")||message.contains("unrecognized field")))continue;
                throw e;
            }
            JsonObject verified=parse(job,result,n);
            if(verified!=null)return verified;
            break;
        }
        throw new IOException("实时作业已过期，未找到唯一可核实的当前账号 Slurm 终态记录。");
    }
    private static String path(String s){
        if(!s.startsWith("/")||s.endsWith("/")||s.endsWith("+")||s.length()>3500||!s.equals(s.trim())||
                s.matches("(?s).*[\\x00-\\x1f\\x7f%*$?\\\\].*"))return "";
        for(String part:s.substring(1).split("/",-1))if(part.isEmpty()||part.equals(".")||part.equals(".."))return "";
        return s;
    }
    // Parse the login name and exactly one allocation. Reject steps, duplicate IDs, partial or foreign rows.
    static JsonObject parse(String job,String response,int optional){
        String[] lines=response.split("\\r?\\n");
        if(lines.length!=2||lines[0].trim().isEmpty()||optional<0||optional>3)return null;
        String[] f=lines[1].split("\\|",-1);
        if(f.length!=9+optional||!job.equals(f[0])||!lines[0].equals(f[1]))return null;
        JobObservation observed=JobObservation.slurmRows(job,job+"|"+f[2]+"|"+f[3]+"|"+f[4]+"|"+f[5],true);
        if(observed.result.isEmpty()||!f[2].matches("[A-Z_]+(?: by [0-9]+)?"))return null;
        String reason=optional>=1?f[9].trim():"";
        if(reason.equalsIgnoreCase("None")||reason.equals("(null)"))reason="";
        JsonObject history=Json.object().put("job",job).put("state",observed.state).put("outcome",observed.result)
            .put("exit",observed.exit).put("start",observed.start).put("end",observed.end).put("elapsed",f[6])
            .put("nodes",f[7]).put("cores",f[8]).put("reason",reason)
            .put("work",optional>=2?path(f[10]):"").put("out",optional>=3?path(f[11]):"");
        return Json.object().put("source","sacct").put("accounting",history).put("text",lines[1]);
    }
}
