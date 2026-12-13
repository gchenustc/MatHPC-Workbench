import {parseVasp} from './vasp.mjs';
import {phononGeometry} from './phonon-data.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {sub,norm,imagePosition,isAngstrom} from './visual/bonds.mjs';
import {bare,fail} from './spectra-core.mjs';
import {bondToken} from './cohp-data.mjs';

export function readResultGeometry(text,name){
    if(/\.ya?ml(?:[-.].+)?$/i.test(bare(name))){
        const {structure:{cell,points}}=phononGeometry(text);
        const {toCartesian}=coordinateTransform(cell);
        return {cell,origin:[0,0,0],pbc:[true,true,true],units:'angstrom',
            atoms:points.map((p,i)=>({id:i+1,element:p.element,position:toCartesian(p.frac)}))};
    }
    return parseVasp(text).getFrame(0);
}
export function validateFrame(frame){
    if(!frame?.atoms?.length||!frame.cell||!isAngstrom(frame))fail('geometry');
    if(frame.atoms.length>40000)fail('largeFrame');
    if(!frame.atoms.every(a=>a.element&&a.position?.length===3&&a.position.every(Number.isFinite)))fail('siteOrder');
    coordinateTransform(frame.cell);
    return frame;
}
// Direct coordinates must agree, including the cell image of every site.
// A minimum-image comparison alone would silently change bond translations.
export function sameGeometry(a,b,eps=1e-5){
    return Boolean(a?.atoms&&b?.atoms&&a.cell&&b.cell&&isAngstrom(a)&&isAngstrom(b)&&
        a.atoms.length===b.atoms.length&&a.cell.every((v,i)=>norm(sub(v,b.cell[i]))<=eps)&&
        a.atoms.every((v,i)=>v.element&&v.element===b.atoms[i].element&&norm(sub(v.position,b.atoms[i].position))<=eps));
}
export function matchBond(rows,bond){
    const exact=rows.filter(b=>b.i===bond.i && b.j===bond.j && b.shift && b.shift.join()===bond.shift?.join());
    if(exact.length===1)return exact[0];
    const token=bondToken(bond);if(!token)return;
    const same=rows.filter(b=>bondToken(b)===token);
    if(same.length===1)return same[0];
}
const blue='#2289cf',orange='#e48233';
export function cohpStroke(item,max,active){
    const mag=Number.isFinite(item.ico)&&max>0?Math.min(1,Math.abs(item.ico)/max):0;
    return {color:!Number.isFinite(item.ico)?'#7b92a7':item.ico>0?orange:blue,
        width:(active?4:1.4)+5.3*Math.sqrt(mag),opacity:active?1:.74};
}
export function cohpScene(frame,items,primary){
    const atoms=frame.atoms.slice(),owners=atoms.map((_,i)=>i);
    const images=new Map(),bonds=[],analysisLines=[],highlights=new Set();
    let maximum=0;
    for(const row of items)if(Number.isFinite(row.ico))maximum=Math.max(maximum,Math.abs(row.ico));
    let selectedBond;
    // Only the requested endpoints are added. This does not build a supercell,
    // rewrite atom IDs, change a workbench selection or guess more bonds.
    for(const item of items){
        const {i,j,shift,length}=item;
        if(!shift)fail('noTranslation',item.id);
        let endpoint=j;
        if(shift.some(Boolean)){
            const key=[j,...shift].join(',');
            if(!images.has(key)){
                images.set(key,atoms.length);
                atoms.push({...frame.atoms[j],position:imagePosition(frame,j,shift)});
                owners.push(j);
            }
            endpoint=images.get(key);
        }
        const delta=sub(atoms[endpoint].position,atoms[i].position);
        const bond={i,j:endpoint,shift:[0,0,0],delta,length,resultId:item.id};
        const active=primary===item.id;
        if(active){highlights.add(i);highlights.add(endpoint);selectedBond=bond;}
        bonds.push(bond);
        analysisLines.push({from:atoms[i].position,to:atoms[endpoint].position,indices:[i,endpoint],
            shift:bond.shift,...cohpStroke(item,maximum,active)});
    }
    return {frame:{...frame,atoms},owners,options:{bonds,selectedBond,analysisLines,selectionHighlight:highlights}};
}
