package cn.hpc.term;

import java.util.List;
import java.util.Map;

public final class DirectorySearchTest {
    private static void check(boolean value) { if(!value)throw new AssertionError(); }
    private static void status(DirectorySearch scan,int count,int matches,String reason) {
        Map<String,Object> result=scan.result("/fixture");
        check(result.get("scanned").equals(count));
        check(((List<?>)result.get("entries")).size()==matches);
        check(result.get("reason").equals(reason));
        check(result.get("truncated").equals(!reason.isEmpty()));
    }
    public static void main(String[] args){
        DirectorySearch tail=new DirectorySearch("outCAR",false);
        check(tail.accept(".",true,false) && tail.accept("..",true,false));
        for(int i=0;i<20000;i++)check(tail.accept("log-"+i,false,false));
        check(tail.accept("OUTCAR.final",false,false));
        status(tail,20001,1,"");
        DirectorySearch none=new DirectorySearch("*.dat",false);
        check(none.accept("sample.dat",false,false));
        check(none.accept(".hidden*.dat",false,false));
        status(none,2,0,"");
        DirectorySearch dot=new DirectorySearch("*.dat",true);
        check(dot.accept(".hidden*.dat",false,false));status(dot,1,1,"");
        check(!dot.accept(".hidden*.dat",false,false));status(dot,2,1,"changed");
        DirectorySearch many=new DirectorySearch("结果",true);
        for(int i=0;i<200;i++)check(many.accept("结果"+i,true,false));
        status(many,200,200,"");
        check(!many.accept("结果201",false,false));status(many,201,200,"matches");
        DirectorySearch capped=new DirectorySearch("miss",false);
        for(int i=0;i<100000;i++)check(capped.accept("log"+i,false,false));
        status(capped,100000,0,"");
        check(!capped.accept("miss",false,false));status(capped,100000,0,"scan");
        DirectorySearch bad=new DirectorySearch("log",false);
        check(!bad.accept("../log",false,true));status(bad,0,0,"invalid");
        for(String query:new String[]{"","a/b","a\0b","a".repeat(257)}){
            try { new DirectorySearch(query,true);throw new AssertionError(); }
            catch (IllegalArgumentException expected) { /* rejected */ }
        }
        System.out.println("PASS directory scan: 20,001st hit, literal names, hidden, exact limits, partial and invalid");
    }
}
