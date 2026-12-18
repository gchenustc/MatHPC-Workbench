import {parseOutcar} from './vasp-output.mjs';
import {nearestImageSolver} from './periodic-distance.mjs';
export const strainBranches=['01-zero','02-minus','03-plus'];
export const strainComponents=['xx','yy','zz','xy','yz','xz'];
const index={xx:[0,0],yy:[1,1],zz:[2,2],xy:[0,1],yz:[1,2],xz:[0,2]};
const finite=Number.isFinite;
export const maxStrainOutcarBytes=32*1048576;
const stressKey=key=>'s'+(key==='xz'?'zx':key);
const tags=['NIONS','NSW','IBRION','ISIF','ENCUT','ISPIN','ISMEAR','SIGMA','EDIFF','NELECT','PSTRESS'];
export function readVaspStrainWorkflow(text){
    const all=[...String(text).matchAll(/^Strain convention: Cartesian (xx|yy|zz|xy|yz|xz), amplitude ±(\d+(?:\.\d+)?)%\.\s+Normal axes use F_ii=1±e; shear uses symmetric F_ij=F_ji=±gamma\/2 \(engineering shear\)\.\s*$/gm)];
    const amplitude=Number(all[0]?.[2])/100;
    if(all.length!==1 || !/^Central small-strain input set,/m.test(String(text)) || !(amplitude>=.0005 && amplitude<=.02)) return null;
    return {axis:all[0][1],amplitude};
}
const deform=(v,[i,j],amount)=>{
    const out=[...v];
    if(i===j)out[i]+=amount*v[i];
    else{out[i]+=amount*.5*v[j];out[j]+=amount*.5*v[i];}
    return out;
};
export async function readVaspStrainOutcar(file,{signal}={}){
    if(!file || file.size<1 || file.size>maxStrainOutcarBytes)throw Object.assign(Error('file-size'),{code:'size'});
    const result=await parseOutcar({size:file.size,signal,read:async (at,n)=>new Uint8Array(await file.slice(at,at+n).arrayBuffer())});
    const run=result.runs[0],row=result.records[0];
    return {run,row,runCount:result.runs.length,records:result.records.length,name:file.name};
}
const matrix=m=>Array.isArray(m) && m.length===3 && m.every(row=>Array.isArray(row)&&row.length===3&&row.every(finite));
const regularMesh=m=>m?.length===3 && m.every(n=>Number.isSafeInteger(n)&&n>0);
const lng=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const same=(a,b)=>a===b || Math.abs(a-b)<=1e-10*Math.max(Math.abs(a),Math.abs(b));
const supported=v=>['5.4.4','6.0.0','6.2.0','6.3.0','6.4.0','6.4.1','6.4.3','6.5.0','6.6.0'].includes(v);
function evaluate(entry,key){
    if(!entry)return ['missing'];
    if(entry.error)return [entry.error];
    const {run,row,runCount,records}=entry,s=run?.settings??{},flags=[];
    if(runCount!==1 || records!==1 || run?.count!==1 || row?.step!==1)flags.push('oneStaticStep');
    if(run?.kind!=='static' || s.NSW!==0 || s.IBRION!==-1 || s.ISIF!==2)flags.push('oneStaticStep');
    if(!run?.finished || run.failed || run.partial || row?.partial || !row?.scfConverged)flags.push('incomplete');
    if(!row?.refs?.stress || !finite(row?.data?.[stressKey(key)]))flags.push('stressMissing');
    if(!supported(run?.version) || !tags.every(t=>finite(s[t])) || s.ISPIN!==1 || s.noncollinear===true || s.soc===true ||
        s.ldau || s.hybrid || s.metaGga || s.PSTRESS!==0 || run.conflictingHeader || s.ENCUT<=0 || s.NIONS<1 || s.NIONS>5000 ||
        !run.functional || !run.potentials?.length || !run.species?.length || !regularMesh(run.kmesh))flags.push('settings');
    if(!matrix(run?.headerLattice)|| !row?.staticPositions || row.staticPositions.length!==3*s.NIONS ||
        !row.staticPositions.every(finite))flags.push('geometryMissing');
    return [...new Set(flags)];
}
export function auditVaspStrain(workflow,entries,component=workflow?.axis){
    const valid=Object.hasOwn(index,workflow?.axis) && finite(workflow.amplitude) && workflow.amplitude>=.0005 && workflow.amplitude<=.02 &&
        strainComponents.includes(component);
    const rows=strainBranches.map((branch,i)=>{
        const entry=entries?.[branch], raw=entry?.row?.data?.[stressKey(component)];
        return {branch,entry,strain:valid?[0,-workflow.amplitude,workflow.amplitude][i]:undefined,
            stress:finite(raw)?-.1*raw:undefined,raw,line:entry?.row?.refs?.stress?.line,
            issues:evaluate(entry,component)};
    });
    const zero=rows[0];
    if(valid && !zero.issues.length){
        const {run:reference,row:base}=zero.entry;
        for(const candidate of rows.slice(1)){
            if(candidate.issues.length)continue;
            const {run,row}=candidate.entry;
            if(run.version!==reference.version || run.functional!==reference.functional ||
                JSON.stringify(run.potentials)!==JSON.stringify(reference.potentials) ||
                JSON.stringify(run.species)!==JSON.stringify(reference.species) ||
                String(run.kmesh)!==String(reference.kmesh) ||
                tags.some(t=>!same(run.settings[t],reference.settings[t]))){
                candidate.issues.push('settingsMismatch');continue;
            }
            const axis=index[workflow.axis],amount=candidate.strain;
            const expected=reference.headerLattice.map(v=>deform(v,axis,amount));
            // VASP prints Cartesian lattice and positions at finite precision.
            // Absolute tolerance is kept below the smallest supported strain
            // in a regular cell; do not accept unresolved branch geometry.
            const separation=Math.max(...expected.map((v,i)=>lng(v,reference.headerLattice[i])));
            const eps=0.00003;
            if(separation<eps*8 || expected.some((v,i)=>lng(v,run.headerLattice[i])>eps)){
                candidate.issues.push('latticeMismatch');continue;
            }
            const nearest=nearestImageSolver(run.headerLattice,[true,true,true]);
            const actual=row.staticPositions;
            for(let j=0;j<actual.length;j+=3){
                const p=deform(Array.from(base.staticPositions.slice(j,j+3)),axis,amount);
                const displacement=p.map((v,k)=>actual[j+k]-v);
                if(Math.hypot(...displacement)<=eps)continue;
                const image=nearest?.(displacement);
                if(!image || image.length>eps){candidate.issues.push('siteMismatch');break;}
            }
        }
    }
    if(!valid || rows.some(r=>r.issues.length))return {rows,component,fit:null,workflowInvalid:!valid};
    const [z,m,p]=rows.map(r=>r.stress),a=workflow.amplitude;
    const intercept=(z+m+p)/3,slope=(p-m)/(2*a);
    const residuals=rows.map(r=>r.stress-(intercept+slope*r.strain));
    if(![intercept,slope,...residuals].every(finite))return {rows,component,fit:null,workflowInvalid:false};
    return {rows,component,workflowInvalid:false,fit:{slope,intercept,residuals,
        left:(z-m)/a,right:(p-z)/a,maxResidual:Math.max(...residuals.map(Math.abs)),
        midpointShift:z-(m+p)/2}};
}
