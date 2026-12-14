import {sub} from './periodic-distance.mjs';
import {structurePreflight} from './structure-preflight.mjs';
import {inspectContacts} from './structure-preflight-geometry.mjs';

// Simulate the exact copy sent to the writer. No mutation of the preview:
// ExtXYZ keeps the original origin and PBC; POSCAR uses an explicitly
// confirmed, translated, fully periodic copy.
export function recipeOutput(frame,format) {
    if(format!=='poscar' && format!=='extxyz') throw Error('请选择 ExtXYZ 或 POSCAR。');
    const zero=[0,0,0];
    if(format==='extxyz') return {frame,translation:zero};
    const origin=frame.origin??zero;
    return {translation:origin.map(n=>-n),frame:{...frame,origin:zero,pbc:[true,true,true],
        atoms:frame.atoms.map(a=>({...a,position:sub(a.position,origin)}))}};
}

// Never report a sample minimum as an exact nearest distance. Bound both
// the search radius and each spatial scan, including periodic self-images.
function nearest(frame,check) {
    if(!check.complete) return {complete:false};
    for(const radius of [check.cutoff,1.5,3.5,10]) {
        const scan=radius===check.cutoff ? check : inspectContacts(frame,frame.pbc,radius);
        if(!scan.complete) return {complete:false};
        const pair=scan.contacts[0], self=scan.self;
        if(self && self.distance<radius && (!pair || self.distance<pair.distance))
            return {complete:true,distance:self.distance,indices:[0,0],shift:self.shift};
        if(pair) return {complete:true,...pair};
    }
    return {complete:true,lowerBound:10};
}

// One entry per original sweep position, even if a model was not built.
// Keep compact bilingual evidence for the UI and manifest, not the frames.
export function reviewModelRecipes(run,format='extxyz') {
    if(format!=='poscar' && format!=='extxyz') throw Error('请选择 ExtXYZ 或 POSCAR。');
    return run.variants.map((variant,index)=>{
        const base={model:index+1,value:run.recipe.sweep?.values[index]??null,format};
        if(variant.failure) return {...base,status:'failed',canExport:false,failure:variant.failure};
        const {frame}=recipeOutput(variant.frame,format);
        const slab=variant.steps.find(s=>s.step.op==='slab')?.details;
        const adsorb=variant.steps.find(s=>s.step.op==='adsorb')?.details;
        const check=structurePreflight(frame,{format,basis:run.constraintBasis,precision:12,axis:slab?2:'auto'});
        const closest=nearest(frame,check);
        const skipped=check.issues.filter(i=>['axis-missing','unchecked','incomplete','vacuum-unverified',
            'vacuum-input','outside','spec-missing','spec-unreadable'].includes(i.code)).map(i=>i.code);
        if(!closest.complete) skipped.push('nearest');
        const errors=check.errors.length,warnings=check.warnings.length;
        const status=errors?'blocked':skipped.length?'incomplete':warnings?'warning':'ok';
        return {...base,status,canExport:!errors,atoms:frame.atoms.length,
            fixed:frame.atoms.filter(a=>a.movable?.every(b=>!b)).length,
            ...(slab&&{cut:{offset:slab.termination,planes:slab.planes,top:slab.top,bottom:slab.bottom}}),
            ...(adsorb&&{adsorbateDistance:adsorb.closest}),closest,
            preflight:{errors,warnings,skipped,issues:check.issues,pbc:check.pbc,precision:check.precision,
                contactCutoff:check.cutoff,contactScanComplete:check.complete,contactCount:check.count,
                vacuumAxis:check.axis,minimumGap:check.minVacuum,gap:check.vacuum?.gap,
                speciesOrder:check.order,potentialOrder:check.manifest}};
    });
}
