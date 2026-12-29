// Electronic calculations use VASP's original numeric records in a worker.
import {parseElectronicSource,bandPath,observedGap,fullOccupation,dosChannel} from './vasp-electronic.mjs';
import {number,fail,bare,atomSpec,datFile} from './spectra-core.mjs';
import {validateFrame} from './spectra-geometry.mjs';
import {parseVasp} from './vasp.mjs';
import {decodeText} from './spectra-text.mjs';
import {spectralGrid} from './lattice-spectrum.mjs';
import {product} from './lattice-math.mjs';

const spinName=(spin,i)=>spin===1?'':i===0?'up':'down';
const spinLabel=(label,spin,i)=>label+(spin===1?'':i===0?'-up':'-down');
async function source(io,file,max=180){
    if(!file)fail('selectFile');
    let bytes=io.bytes?await io.bytes(file,max):new TextEncoder().encode(await io.text(file,max));
    if(bytes[0]===0x1f&&bytes[1]===0x8b)bytes=new TextEncoder().encode(await decodeText(bytes,max*1048576));
    const read=async(a,n)=>bytes.subarray(a,a+n);
    return (format,config={})=>parseElectronicSource(format,{size:bytes.byteLength,read,config:{strict:true,...config}});
}
async function structure(io,p){
    if(p.useFrame){
        const frame=validateFrame(io.frame);
        return {frame,cell:{cell:frame.cell,elements:frame.atoms.map(a=>a.element)}};
    }
    const name=p.poscar;
    if(!name)fail('geometry');
    const text=await io.text(name,8),frame=validateFrame(parseVasp(text,/^CONTCAR/i.test(bare(name))?'contcar':'poscar').getFrame(0));
    const read=await source({text:()=>text},name);
    return {frame,cell:await read('structure')};
}
function ionGroup(frame,p){
    const s=p.ionSites?.trim(),symbols=p.elements?.trim().split(/[\s,;]+/).filter(Boolean)||[];
    const indices=atomSpec(s,frame.atoms.length);
    if(symbols.length){
        const unknown=new Set(symbols);
        for(const [i,a] of frame.atoms.entries())if(symbols.includes(a.element)){
            if(!s)indices.add(i);
            unknown.delete(a.element);
        }
        if(unknown.size)fail('elementFilter',[...unknown].join(', '));
        for(const i of indices)if(!symbols.includes(frame.atoms[i].element))indices.delete(i);
        if(!indices.size)fail('noRows');
    }
    return [...indices].sort((a,b)=>a-b).map(v=>v+1);
}
function checkSites(v,frame,spin){
    if(!v.nions||v.nions!==frame.atoms.length)fail('siteOrder',v.nions??'?');
    if(spin&&v.spin!==spin)fail('spin');
}
const repeated=v=>new Set(v).size!==v.length;
function checkOrbitals(keys){
    if(!keys?.length||keys.length>40||repeated(keys))fail('orbital');
    for(const label of keys)if(!/^[a-z0-9_()+^-]{1,32}$/i.test(label))fail('orbital',label);
}
function dosFromFile(dos,ions,projected,detail){
    const {spin}=dos,channels=[];
    const add=(key,values)=>values.forEach((v,i)=>channels.push({label:spinLabel(key,spin,i),spin:spinName(spin,i),values:v}));
    if(dos.partialMessage)throw Error(dos.partialMessage);
    if(projected){
        if(!dos.projected)fail('missingProjection','DOSCAR');
        checkOrbitals(dos.keys);
        const names=detail==='shell'?[...new Set(dos.keys.map(k=>k[0]))]:dos.keys;
        for(const key of [...names,'tot'])add(key,dosChannel(dos,{kind:'projected',ions,orbital:key}));
    }else add('DOS',dos.density);
    return {type:'dos',x:dos.energy,integral:false,dosUnit:'states/eV',channels,warnings:[],integrated:projected?null:dos.integrated,projected};
}
async function procarBands(read,bands,ions,config){
    if(!read)return [];
    const {projection,index}=await read('procar-index',{bands,ions,orbital:'tot',verifyOccupations:true,verifyWeights:config.task==='gaussian',spinor:config.soc,compactLimit:48*1048576});
    checkOrbitals(index.names);
    const labels=config.detail==='shell'?[...new Set(index.names.filter(s=>s!=='tot').map(s=>s[0]))]:index.names.filter(s=>s!=='tot');
    const names=config.orbital&&config.orbital!=='all'?[config.orbital]:labels.concat('tot');
    if(names.length*bands.nb*bands.nk*bands.spin>16000000||!index.values&&names.length>6)fail('projectionSize');
    const result=[];
    for(const name of names){
        const r=name==='tot'?projection:await read('procar-select',{index,ions,orbital:name});
        result.push({name,weights:r.weights});
    }
    return result;
}
export function electronicBands(bands,path,projections){
    if(path.kind!=='line')fail('pathMismatch');
    const {nb,nk,spin,energies}=bands;
    if(nb*spin>12000)fail('plotLimit');
    const series=[];
    for(let b=0;b<nb;b++)for(let s=0;s<spin;s++){
        const values=a=>Float64Array.from({length:nk},(_,k)=>a[s][k*nb+b]);
        series.push({id:b+1,spin:spinName(spin,s),x:path.positions,gaps:path.gaps,energy:values(energies),
            weights:projections.length?projections.map(o=>values(o.weights)):undefined});
    }
    return {type:'band',nb,nk,bands:series,orbitalNames:projections.map(o=>o.name),warnings:[],
        projected:!!projections.length,ticks:path.ticks.map(p=>({value:p.x,label:p.label}))};
}
export function meshWeights(bands,path){
    if(!path?.mesh||path.kind!=='grid'||path.mesh.length!==3||!path.shift)fail('kWeights');
    const points=product(path.mesh);
    if(!Number.isSafeInteger(points)||points<1||points>1e9)fail('kWeights');
    const occupied=new Set();
    let total=0;
    for(const row of bands.points){
        const w=row[3];
        if(!Number.isFinite(w)||w<0)fail('kWeights');
        if(w===0)continue;
        const coord=path.mesh.map((m,i)=>{
            const k=row[i]*m-path.shift[i]-(path.center!=='Γ'&&m%2===0?.5:0);
            if(!Number.isFinite(k)||Math.abs(k-Math.round(k))>Math.min(1e-3,1e-7*m+1e-5))fail('kWeights');
            return (Math.round(k)%m+m)%m;
        }).join();
        if(occupied.has(coord))fail('kWeights');
        occupied.add(coord);total+=w;
    }
    if(!(total>0)||!Number.isFinite(total))fail('kWeights');
    let sum=0;
    const weights=bands.points.map(row=>{
        const exact=row[3]*points/total,m=Math.round(exact);
        if((row[3]>0&&!m)||Math.abs(m-exact)>Math.min(.01,2e-7*points+1e-6))fail('kWeights');
        sum+=m;
        return m/points;
    });
    if(sum!==points)fail('kWeights');
    return weights;
}
export function electronicDos(bands,path,projections,p,progress=()=>{}){
    const grid=spectralGrid(p),fermi=number(p.fermi),weights=meshWeights(bands,path);
    const {spin,nb,nk}=bands,deg=spin===1&&!p.noncollinear?2:1;
    const inputs=projections.length?projections:[{name:'DOS'}],channels=[],integrated=[];
    if(nk*nb*spin*inputs.length*grid.span>350000000||grid.x.length*inputs.length*spin>3200000)fail('matrixSize');
    for(const o of inputs)for(let s=0;s<spin;s++){
        const c=grid.channel();
        for(let k=0;k<nk;k++){
            if(!weights[k])continue;
            for(let b=0;b<nb;b++){
                const i=k*nb+b;
                grid.line(bands.energies[s][i]-fermi);
                grid.add(c,deg*weights[k]*(o.weights?o.weights[s][i]:1));
            }
        }
        grid.finish(c);
        channels.push({label:spinLabel(o.name,spin,s),spin:spinName(spin,s),values:c.y});
        integrated.push(c.integral);progress(channels.length/(inputs.length*spin));
    }
    return {type:'dos',x:Float64Array.from(grid.x,e=>e+fermi),integral:false,dosUnit:'states/eV',projected:!!projections.length,channels,integrated,
        warnings:[],mesh:path.mesh,skipped:weights.filter(x=>!x).length,spinWeight:deg,sigma:grid.width,delta:grid.step,zero:grid.zero};
}
export function integralDat(d,ef,notes){
    return datFile([...notes,'Cumulative states per cell, signed spin channels as stored. EF = '+ef+' eV'],
        ['E_eV','E-EF_eV',...d.channels.map(c=>'I_'+c.label)],
        (function*(){for(const [i,x] of d.x.entries())yield [x,x-ef,...d.integrated.map(c=>c[i])];})());
}
export function gapDat(gap,points,ef,notes){
    if(!gap.gap)fail('noRows');
    const rows=[['VBM',gap.vIndex],['CBM',gap.cIndex],['direct_V',gap.direct?.valence],['direct_C',gap.direct?.conduction]].filter(r=>r[1]);
    return datFile([...notes,'Observed gap on sampled k points = '+gap.gap+' eV, '+gap.kind,
        'Minimum vertical separation = '+(gap.direct?.gap??'NaN')+' eV. This includes all spins.'],
        ['edge','k_index','u','v','w','band','spin_channel','E_eV','E-EF_eV','occupation'],
        rows.map(([name,d])=>[name,d.k,...points[d.k-1].slice(0,3),d.band,d.spin+1,d.energy,d.energy-ef,d.occupation]));
}

export async function nativeElectronic(p,io){
    if(p.task==='kpath'){
        const {frame}=await structure(io,p);
        return (await import('./kpath-calculate.mjs')).reciprocalPlan(frame,p,io);
    }
    const {frame,cell}=await structure(io,p);
    const geometryName=p.useFrame?'MatHPC':p.poscar;
    const input=p.incar?await (await source(io,p.incar,4))('incar'):null;
    if(input?.mode===0)fail('mdElectronic');
    const soc=p.spinType==='auto'||!p.spinType?input?.noncollinear:p.spinType==='spinor';
    if(input&&soc!==input.noncollinear)fail('spin');
    const expected=soc?1:input?.spin;
    const projected=p.task==='doscar'?p.siteDos:!!p.procar;
    const ions=projected?ionGroup(frame,p):[];
    const warnings=[];
    if(!input&&p.spinType==='auto')warnings.push('unknownSpin');
    const geometryNote='Reference '+geometryName+' | '+frame.atoms.length+' ions';
    const reference=p.task==='doscar'?'dos':p.reference;
    let fermi,dos,refName;
    if(reference==='manual'){fermi=number(p.fermi);refName='manual';}
    else if(reference==='outcar'){
        const out=await (await source(io,p.refOutcar,220))('fermi');
        if(out.mode===0)fail('mdElectronic');
        if(!Number.isFinite(out.fermi))fail('fermi');
        fermi=out.fermi;refName=p.refOutcar+' #'+out.line;
    }else if(reference==='dos'){
        const full=p.task==='doscar'||p.task==='bands'&&p.linkDos;
        dos=await (await source(io,p.doscar,220))(full?'dos':'dos-fermi',{noncollinear:soc});
        checkSites(dos,frame,expected);
        fermi=dos.fermi;refName=p.doscar;
        if(full&&!projected&&dos.partialMessage)throw Error(dos.partialMessage);
    }else fail('fermi');
    const provenance=['MatHPC Workbench | VASP electronic analysis',geometryNote,'EF = '+fermi+' eV from '+refName,
        'Spinor '+(soc===undefined?'unverified':String(soc))+(p.incar?' | '+p.incar:'')];
    if(projected){
        provenance.push('Projected charge only | source '+(p.procar||p.doscar));
        if(ions.length)for(let i=0;i<ions.length;i+=48)provenance.push('Included sites '+ions.slice(i,i+48).join(' '));
        else provenance.push('Sites: all');
        warnings.push('projection');
    }
    const model={type:'electronic',frame,geometryName,fermi,refName,ions,provenance,warnings,projected};
    if(p.task==='doscar'){
        const data=dosFromFile(dos,ions,projected,p.detail);
        if(dos.noncollinear)warnings.push('spinor');
        return {...model,source:p.doscar,data,spin:dos.spin};
    }
    const path=await (await source(io,p.kpoints,8))('kpoints');
    if(p.task==='gaussian'&&!path.mesh)fail('kWeights');
    const readPro=p.procar?await source(io,p.procar,220):null;
    if(!p.eigenval&&!readPro)fail('selectFile');
    io.progress(.18,p.eigenval||p.procar);
    const bands=p.eigenval?await (await source(io,p.eigenval,220))('band'):await readPro('procar-band');
    checkSites(bands,frame,expected);
    if(dos&&dos.spin!==bands.spin||soc&&bands.spin>1)fail('spin');
    if(p.task==='gaussian'&&bands.spin===1&&soc===undefined)fail('confirmSpin');
    const axis=bandPath(bands,path,cell);
    if(p.task==='bands'&&axis.kind!=='line')fail('pathMismatch');
    io.progress(.38,p.procar);
    const projections=await procarBands(readPro,bands,ions,{...p,soc});
    const data=p.task==='bands'?electronicBands(bands,axis,projections):
        electronicDos(bands,path,projections,{...p,fermi,noncollinear:soc},f=>io.progress(.5+f*.48));
    if(data.mesh)provenance.push('Mesh '+data.mesh.join('x')+' | skipped zero-weight points '+data.skipped+
        ' | factor '+data.spinWeight+' | Gaussian sigma '+data.sigma+' eV | grid step '+data.delta+' eV');
    // Hybrid runs can append a zero-weight band path to a uniform grid.
    // Use the same k points for this gap and its plotted, weighted DOS.
    const weightedOnly=p.task==='gaussian';
    const gap=observedGap(bands,axis,{noncollinear:soc,weightedOnly});
    if(!soc&&bands.spin===1&&fullOccupation(bands,false,weightedOnly)===1){
        warnings.push('occupation1');
        provenance.push('Single-channel EIGENVAL uses per-spin occupations, checked against electron count. DOS state degeneracy unchanged.');
    }
    provenance.push('Eigenvalues '+(p.eigenval||p.procar)+' | k points '+p.kpoints+' | spins '+bands.spin);
    if(soc)warnings.push('spinor');
    if(p.task==='bands')warnings.push('scfReference');
    const result={...model,source:p.eigenval||p.procar,data,gap,points:bands.points,spin:bands.spin};
    // In partial cases the worker transfers the original typed buffers to
    // support exact, paged state lookup. Never infer occupations from DOS.
    if(gap.partialCount)result.partialBands=bands;
    if(p.linkDos&&dos&&p.task==='bands'){
        result.linked=dosFromFile(dos,[],false);
        result.dosName=p.doscar;
    }
    return result;
}
