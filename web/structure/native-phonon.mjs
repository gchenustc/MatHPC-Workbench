import {forceFileType,fail,number,count} from './spectra-core.mjs';
import {latticeFrame,latticeMapping,parseDisplacementYaml} from './lattice-geometry.mjs';
import {planDisplacements,displacementArchive,displacedFrame,displacementTable,forceSources,staticForces} from './harmonic-displacements.mjs';
import {harmonicModel,harmonicMesh,harmonicPath,readBorn} from './harmonic-native.mjs';
import {writeForceConstants,writeForceSets} from './harmonic-forces.mjs';
import {harmonicThermal,vibrationalDos,thermalYaml} from './harmonic-thermal.mjs';
import {parsePhonopy,phononModesDat,phononDosDat} from './phonon-data.mjs';
import {readResultGeometry} from './spectra-geometry.mjs';
import {readPath,pathText} from './material-kpath.mjs';
import {qhaSources,readVolumeSet,solveQha} from './qha-native.mjs';

export function customPath(raw,samples=41){
    const blocks=raw.trim().split('|');
    if(!raw.trim()||blocks.length>120)fail('kpath');
    const segments=[];
    for(const block of blocks){
        const list=block.trim().split(/[\n;]+/).map(row=>{
            const v=row.trim().split(/[\s,]+/);
            const label=v.length===4?v.shift():'';
            if(v.length!==3||label.length>24||/[#!\x00-\x1f]/.test(label))fail('kpath');
            const k=v.map(c=>{
                const [a,b,...rest]=c.split('/');
                if(rest.length)fail('kpath');
                const val=number(a)/(b===undefined?1:number(b));
                if(!(Math.abs(val)<=30))fail('kpath');
                return val;
            });
            return {label,k};
        });
        if(list.length<2)fail('kpath');
        for(let k=1;k<list.length;k++){
            if(list[k].k.every((x,i)=>Math.abs(x-list[k-1].k[i])<1e-10))fail('kpath');
            segments.push({a:list[k-1],b:list[k]});
        }
    }
    if(segments.length>500)fail('kpath');
    return {segments,samples:count(samples,'',2,1001)};
}
async function collect(io,geom){
    if(!geom.disp.length||geom.disp.length>2048||geom.disp.length*geom.supercell.points.length>2500000)fail('displacements');
    const files=forceSources(await io.forceNames(geom.disp.length),geom.disp.length);
    const records=[];
    let signature,steps=0,residual=0;
    for(const [i,name] of files.entries()){
        io.progress(i/files.length*.68,name);
        const row=staticForces(await io.text(name,224),geom,i);
        signature??=row.signature;
        if(signature!==row.signature)fail('forceSignature',name);
        steps=Math.max(steps,row.scf);residual=Math.max(residual,row.residual);
        delete row.signature;records.push(row);
    }
    return {text:writeForceSets(records),steps,residual};
}
export async function nativePhonon(p,io,solve){
    if(p.task==='displace'){
        const frame=p.useFrame?io.frame:readResultGeometry(await io.text(p.poscar,24),p.poscar);
        const plan=planDisplacements(frame,p),geom=plan.geom;
        const archive=displacementArchive(plan,p);
        return {type:'displacements',geom,frame:displacedFrame(geom,-1),order:plan.order,flags:plan.flags,
            archive,table:displacementTable(geom),source:p.useFrame?'MatHPC':p.poscar};
    }
    if(p.task==='qha'){
        const pairs=qhaSources(io.names),files={'e-v.dat':await io.text('e-v.dat',2)};
        let total=0;
        for(const [i,{name,geometry}] of pairs.entries()){
            io.progress(i/pairs.length,'V '+(i+1)+' / '+pairs.length);
            files[name]=await io.text(name,8);files[geometry]=await io.text(geometry,8);
            total+=files[name].length+files[geometry].length;
            if(total>96*1048576)fail('size');
        }
        const set=readVolumeSet(files),thermal=solveQha(set,p.pressure,p.eos);
        return {type:'thermal',thermal,source:'QHA · '+thermal.meta.pressure+' GPa',volumeSet:set.rows,
            frame:set.rows[Math.floor(set.rows.length/2)].frame};
    }
    let data,source,diagnostics,archive=[],frame;
    if(p.task==='mesh-file'){
        data=parsePhonopy(await io.text(p.meshFile,160));
        source=p.meshFile;
        if(data.structure)frame=latticeFrame(data.structure);
    }else{
        const geom=parseDisplacementYaml(await io.text(p.yaml,40));
        latticeMapping(geom);
        frame=latticeFrame(geom.primitive);
        const collectMode=p.task==='collect',settings={...p},bundle=collectMode?await collect(io,geom):null;
        settings.input=collectMode?'sets':forceFileType(p.force)||p.input;
        if(!['sets','constants'].includes(settings.input))fail('selectFile','FORCE_SETS / FORCE_CONSTANTS');
        const model=harmonicModel(geom,bundle?.text??await io.text(p.force,144),settings);
        source=(collectMode?'vasprun.xml × '+geom.disp.length:p.force)+' · '+p.yaml;
        diagnostics={...model.diagnostics,primitive:geom.primitive.points.length,supercell:geom.supercell.points.length,
            source,drift:settings.input==='sets'&&settings.drift,symmetry:settings.input==='sets'&&settings.symmetry};
        if(bundle){
            diagnostics.maxScf=bundle.steps;diagnostics.residual=bundle.residual;
            archive.push({name:'FORCE_SETS',text:bundle.text});
        }
        archive.push({name:'FORCE_CONSTANTS',text:writeForceConstants(geom,model.fc)});
        const progress=f=>io.progress(collectMode?.68+f*.31:f*.85);
        if(p.task==='path'||collectMode&&p.product==='path'){
            const path=p.pathFile?readPath(await io.text(p.pathFile,1)):customPath(p.path,p.samples);
            const born=p.born?readBorn(await io.text(p.born,1),geom.primitive.points.length):null;
            if(born)diagnostics.born=born.sum;
            const samples=count(p.samples,'',2,1001);
            data=harmonicPath(model,path,{samples,born,vectors:true,solve},progress);
            archive.push({name:'path.conf',text:pathText(path,true,samples)},{name:'modes.dat',text:phononModesDat(data)});
            return {type:'modes',source,frame,diagnostics,archive,data};
        }
        data=harmonicMesh(model,{...p,solve},progress);
    }
    const thermal=harmonicThermal(data,p,f=>io.progress(.85+f*.14));
    const dos=vibrationalDos(data,p);
    archive.push({name:'thermal_properties.yaml',text:thermalYaml(thermal)},
        {name:'total_dos.dat',text:phononDosDat({...dos,curves:dos.curves.slice(0,1)})});
    if(dos.curves.length>1)archive.push({name:'projected_dos.dat',text:phononDosDat({...dos,curves:dos.curves.slice(1)})});
    return {type:'thermal',source,diagnostics,archive,data,dos,thermal,frame};
}
