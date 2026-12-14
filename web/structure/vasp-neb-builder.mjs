import {writePoscar} from './vasp.mjs';
import {nearestImageSolver, imagesWithinSolver, sub, norm} from './periodic-distance.mjs';
import {coordinateTransform} from './geometry-edit.mjs';

const cellTolerance=1e-7, displacementTolerance=1e-6;
const valid3=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
const mask=a=>a.movable??[true,true,true];
const fail=(code,detail)=>{throw Object.assign(Error(code),{code,detail});};

export function makeVaspNebPath(initial,final,{images=5,pairing,periodic=[true,true,true],minDistance=.5}={}){
    const n=initial?.atoms?.length;
    if(!Number.isSafeInteger(images)||images<1||images>20||!Number.isSafeInteger(n)||n<1||n!==final?.atoms?.length||
       (images+2)*n*(n-1)/2>1200000)fail('limits');
    if(!Array.isArray(periodic)||periodic.length!==3||periodic.some(v=>typeof v!=='boolean')||
       !Number.isFinite(minDistance)||minDistance<.05||minDistance>2)fail('parameters');
    for(const f of [initial,final]){
        if(f.units!=='angstrom'||!Array.isArray(f.cell)||f.cell.length!==3||!f.cell.every(valid3)||
           !f.pbc?.every(x=>x===true)||f.pbc.length!==3||f.origin?.some(x=>Math.abs(x)>cellTolerance))fail('cell');
    }
    if(initial.cell.some((v,i)=>v.some((x,j)=>Math.abs(x-final.cell[i][j])>cellTolerance)))fail('cell');
    const indices=pairing??Array.from({length:n},(_,i)=>i);
    if(!Array.isArray(indices)||indices.length!==n||new Set(indices).size!==n||
        indices.some(i=>!Number.isSafeInteger(i)||i<0||i>=n))fail('pairs');
    const transform=coordinateTransform(initial.cell);
    const solve=nearestImageSolver(initial.cell,periodic);
    const tie=periodic.some(Boolean)?imagesWithinSolver(initial.cell,periodic):null;
    const physical=nearestImageSolver(initial.cell,[true,true,true]);
    let budget=150000;
    const plan=initial.atoms.map((atom,i)=>{
        const b=final.atoms[indices[i]],ma=mask(atom),mb=mask(b);
        if(!/^[A-Z][a-z]?$/.test(atom.element)||atom.element==='X'||atom.element!==b.element||
            !valid3(atom.position)||!valid3(b.position))fail('pairs',i+1);
        if(ma.length!==3||mb.length!==3||ma.some((s,j)=>typeof s!=='boolean'||s!==mb[j]))fail('constraints',i+1);
        const raw=sub(b.position,atom.position), image=solve(raw);
        if(!image)fail('cell');
        if(tie){
            let neighbors=0;
            tie(raw,image.length+1e-8,()=>{neighbors++;},()=>{if(--budget<0)fail('limits');});
            if(neighbors>1)fail('tie',i+1);
        }
        const fractional=transform.toFractional(image.delta);
        if(ma.some((move,j)=>!move&&Math.abs(fractional[j])>displacementTolerance))fail('fixed-move',i+1);
        return {atom,delta:image.delta,shift:image.shift,destination:indices[i]+1,distance:norm(image.delta)};
    });
    const frames=[], conflicts=[];let minimum=Infinity,conflictCount=0;
    for(let k=0;k<images+2;k++){
        const atoms=plan.map(({atom,delta})=>({id:atom.id,element:atom.element,
            position:atom.position.map((x,j)=>x+delta[j]*k/(images+1)),
            ...(atom.movable && {movable:[...atom.movable]})}));
        for(let j=1;j<n;j++)for(let i=0;i<j;i++){
            const distance=physical(sub(atoms[j].position,atoms[i].position))?.length;
            if(!Number.isFinite(distance))fail('cell');
            minimum=Math.min(minimum,distance);
            if(distance<minDistance){
                conflictCount++;
                if(conflicts.length<20)conflicts.push({image:k,a:i+1,b:j+1,angstrom:distance});
            }
        }
        frames.push({atoms,cell:initial.cell.map(v=>v.slice()),origin:[0,0,0],pbc:[true,true,true],units:'angstrom'});
    }
    return {frames,images,periodic:[...periodic],minDistance,minimum:Number.isFinite(minimum)?minimum:null,conflicts,conflictCount,
        atoms:plan.map(({atom,destination,shift,distance},i)=>({initial:i+1,element:atom.element,final:destination,shift,distance}))};
}

export function vaspNebFiles(plan) {
    if(!plan?.frames?.length||plan.conflictCount)fail('clash');
    const images=plan.frames.map((frame,i)=>({name:String(i).padStart(2,'0')+'/POSCAR',text:writePoscar(frame)}));
    return [...images,{name:'PATH.json',text:JSON.stringify({images:plan.images,periodic:plan.periodic,minDistance:plan.minDistance,
        minimum:plan.minimum,atoms:plan.atoms},null,2)+'\n'},
        {name:'README.txt',text:'Initial linear NEB images only, not an optimized path or an energy barrier.\nIntermediate images: '+plan.images+
        '. IMAGES excludes both endpoints.\nReview matching, constraints and every image. Positions may use a continuous periodic image outside the primary cell.\n'+
        'No INCAR, KPOINTS, POTCAR or scheduler submission was produced. Supply and validate those files independently.\n'+
        'https://vasp.at/wiki/Nudged_elastic_bands\n'}];
}
