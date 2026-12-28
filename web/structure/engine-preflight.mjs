import {cp2kLibraryPlan} from './cp2k-library.mjs';
import {cp2kDependencies} from './cp2k-workflows.mjs';

export const engineChecks={
    cp2k:{flag:'--check',names:['input.inp']},
    lammps:{flag:'-skiprun',names:['in.workbench','structure.data']},
    vasp:{flag:'--dry-run',names:['INCAR','POSCAR','KPOINTS']}
};

export function preflightRequest(engine,files,{executable='auto',library=''}={}){
    const spec=Object.hasOwn(engineChecks,engine)&&engineChecks[engine];
    if(!spec||!Array.isArray(files))throw Error('files');
    const stage={};
    for(const name of spec.names){
        const match=files.filter(f=>f?.name===name);
        if(match.length!==1||typeof match[0].text!=='string'||!match[0].text.trim())throw Error('files');
        stage[name]=match[0].text.replace(/\r\n/g,'\n');
    }
    executable=executable.trim()||'auto';
    if(engine==='cp2k'){
        const text=stage['input.inp'];
        return {labTask:'preflight',mode:'wsl',directory:'/tmp',executable,dataDirectory:library.trim(),
            text,dependencies:cp2kDependencies(text),libraryChecks:cp2kLibraryPlan(text).checks};
    }
    return {engine,executable,files:stage,...(engine==='vasp'?{potcar:library.trim()}:{})};
}

export function cp2kPreflightResult(request,response){
    if(!response?.check||response.error||response.target!=='wsl')return {state:'unavailable',detail:response?.error};
    const {check,version,libraries,dependencies}=response;
    if(check.timeout)return {state:'timeout',version};
    if(check.code!==0||!/SUCCESS,\s+the input could be parsed correctly/i.test(check.text))
        return {state:'failed',code:check.code,version,detail:check.text?.slice(-1200)};
    const issues=[];
    request.dependencies.forEach(({value},i)=>{
        const dep=dependencies?.[i];
        if(dep?.name!==value||dep.state!=='ok')issues.push(value);
    });
    request.libraryChecks.forEach(({element,name},i)=>{
        const list=libraries?.[i]??[],entries=list.flatMap(f=>f.entries??[]);
        if(list.some(f=>f.state!=='ok')||entries.length!==1||entries[0]?.state!=='ok')issues.push(element+' · '+name);
    });
    return {state:issues.length?'library':'ok',code:0,version,detail:issues.join('\n'),
        checked:request.dependencies.length+request.libraryChecks.length};
}
