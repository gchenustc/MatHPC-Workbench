import {count,number,lines,fail,datFile} from './spectra-core.mjs';
import {nearestImageSolver,imagesWithinSolver,sub,norm,imagePosition} from './visual/bonds.mjs';

export function siteCode({site,shift}){
    return String(site+1)+(shift.some(x=>x!==0)?'@'+shift.join(':'):'');
}
// Wannier90 centre files contain X centres and may also contain the ions.
// Resolve periodic images before comparing distances, including at faces.
export function centerAssignments(text,frame,n){
    const rows=[...lines(text,4096)];
    const length=count(rows[0]?.s,'',1,50000);
    if(rows.length-length<1||rows.length-length>2)fail('wfFile');
    const data=rows.slice(-length).map(({s,line})=>{
        const [element,...v]=s.split(/\s+/);
        if(v.length!==3)fail('wfFile',line);
        return {element,position:v.map(x=>number(x,line))};
    });
    const centers=data.filter(p=>p.element==='X'),atoms=data.filter(p=>p.element!=='X');
    if(centers.length!==n||atoms.length&&atoms.length!==frame.atoms.length)fail('wfFile',n);
    if(n*frame.atoms.length>400000)fail('matrixSize');
    const pbc=[true,true,true],nearest=nearestImageSolver(frame.cell,pbc),nearby=imagesWithinSolver(frame.cell,pbc);
    const local=atom=>sub(atom.position,frame.origin||[0,0,0]);
    for(const [i,a] of atoms.entries()){
        const b=frame.atoms[i];
        if(a.element!==b.element||!(nearest(sub(local(b),a.position))?.length<=.0002))fail('siteOrder',i+1);
    }
    let budget=2e6;
    const spend=()=>{if(--budget<0)fail('matrixSize');};
    const entries=centers.map(({position},wf)=>{
        const sites=frame.atoms.map((atom,site)=>{
            const d=nearest(sub(local(atom),position));if(!d)fail('geometry');
            return {site,element:atom.element,shift:d.shift,length:d.length};
        }).sort((a,b)=>a.length-b.length);
        const best=sites[0];
        const ties=[];
        for(const a of sites){
            if(a.length>best.length+.05)break;
            nearby(sub(local(frame.atoms[a.site]),position),best.length+.05,img=>{
                ties.push({...a,length:img.length,shift:img.shift});
            },spend);
        }
        ties.sort((a,b)=>a.length-b.length);
        if(!ties.length)fail('geometry');
        return {wf:wf+1,position,best,alternative:ties[1]||sites[1],multiple:ties.length>1,count:ties.length};
    });
    return {entries,ions:atoms.length,mapping:entries.map(row=>row.multiple?'?':siteCode(row.best)).join(' ')};
}
export function compareAssignment(frame,check,map){
    let disagreements=0,multiple=0;
    for(const [i,r] of check.entries.entries()){
        const site=map[i],pos=sub(imagePosition(frame,site.site,site.shift),frame.origin||[0,0,0]);
        if(norm(sub(pos,r.position))>r.best.length+.05)disagreements++;
        if(r.multiple)multiple++;
    }
    return {disagreements,multiple};
}
export function assignmentTable(check){
    return datFile(['Nearest periodic sites. Multiple candidates within 0.05 A require manual assignment.'],
        ['WF','x_A','y_A','z_A','first','d1_A','alternative','d2_A','n_within_0.05A'],
        check.entries.map(r=>[r.wf,...r.position,siteCode(r.best),r.best.length,
            r.alternative?siteCode(r.alternative):null,r.alternative?.length,r.count]));
}
