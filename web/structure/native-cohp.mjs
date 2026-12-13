import {fail,number,atomSpec,groupPair,bare} from './spectra-core.mjs';
import {readHamiltonian,eigenHamiltonian,readSiteMap} from './wannier-hamiltonian.mjs';
import {centerAssignments,compareAssignment} from './wannier-centers.mjs';
import {spectralGrid} from './lattice-spectrum.mjs';
import {grid3,meshPoints,product} from './lattice-math.mjs';
import {norm,sub,imagePosition} from './visual/bonds.mjs';
import {validateFrame,readResultGeometry} from './spectra-geometry.mjs';

function contacts(frame,models,mapping,settings){
    const limit=number(settings.maxLength??3.2);
    if(!(limit>0&&limit<1e4))fail('limits');
    const sites=atomSpec(settings.bondSites,frame.atoms.length);
    const keys=new Map(),rows=[],hoppings=models.map(()=>[]);
    let index=0;
    for(const [spin,model] of models.entries()){
        const n=model.n;
        for(const [b,block] of model.blocks.entries()){
            for(let u=0;u<n;u++)for(let v=0;v<n;v++){
                const ri=block.re[u*n+v],ii=block.im[u*n+v];
                if(!ri&&!ii)continue;
                const a=mapping[u],z=mapping[v],i=a.site,j=z.site;
                if(i>j||sites.size&&!sites.has(i)&&!sites.has(j))continue;
                const shift=block.R.map((x,k)=>x+z.shift[k]-a.shift[k]);
                // Exclude all on-site terms. For self-images retain exactly
                // one translation of each ±R pair per reference cell.
                if(i===j&&!(shift.find(x=>x!==0)>0))continue;
                const length=norm(sub(imagePosition(frame,j,shift),frame.atoms[i].position));
                if(!Number.isFinite(length)||length<1e-7)fail('geometry');
                if(length>limit+1e-8)continue;
                const key=[i,j,...shift].join();
                let row=keys.get(key);
                if(!row){
                    const a=frame.atoms[i].element,b=frame.atoms[j].element;
                    row={i,j,a,b,length,shift,kind:groupPair(a,b),multiplicity:1,id:rows.length+1,index:index++,orbitals:[],orbital:''};
                    keys.set(key,row);rows.push(row);
                }
                let part;
                if(settings.orbitalResolved){
                    const name='WF'+(u+1)+' → WF'+(v+1);
                    part=row.orbitals.find(r=>r.orbital===name);
                    if(!part){part={orbital:name,index:index++};row.orbitals.push(part);}
                }
                if(index>8000||hoppings[spin].length>180000)fail('matrixSize');
                hoppings[spin].push({b:2*b,u:2*u,v:2*v,re:ri,im:ii,pair:row.index,part:part?.index});
            }
        }
    }
    if(!rows.length)fail('noHopping');
    return {rows,hoppings,size:index};
}
export function computeCohp(frame,models,p,progress=()=>{}){
    validateFrame(frame);
    if(frame.pbc?.some(x=>!x))fail('geometry');
    const n=models[0].n,spins=models.length;
    if(spins>2||models.some(m=>m.n!==n))fail('wfSpin');
    if(p.fermi==null||p.fermi==='')fail('fermi');
    const fermi=number(p.fermi),mesh=grid3(p.mesh),nk=product(mesh);
    const mapping=readSiteMap(p.mapping,n,frame);
    const {rows,hoppings,size}=contacts(frame,models,mapping,p);
    const grid=spectralGrid(p),{x,zero,span}=grid;
    if(!['paired','single','split'].includes(p.spin)||spins!==(p.spin==='split'?2:1))fail('wfSpin');
    const spinWeight=p.spin==='paired'?2:1;
    if(size*x.length*spins>5000000||nk>120000||
        models.some((m,i)=>nk*(n*n*(n+m.blocks.length)+n*(hoppings[i].length+size*span))>6e8))fail('matrixSize');
    const arrays=Array.from({length:size},(_,index)=>({index,channels:models.map(()=>grid.channel())}));
    const weights=new Float64Array(size);
    const edges=[];
    for(const [s,model] of models.entries()){
        const terms=hoppings[s];
        let point=0,min=Infinity,max=-Infinity;
        // No k and -k merging here. A complex Hamiltonian need not obey
        // time reversal. The unselected terms remain in the eigensystem.
        for(const {q} of meshPoints(mesh)){
            const {values,eigen,phases}=eigenHamiltonian(model,q);
            min=Math.min(min,values[0]);max=Math.max(max,values[n-1]);
            for(let k=0;k<n;k++){
                const c=eigen[k];
                weights.fill(0);
                for(const {u,v,b,re,im,pair,part} of terms){
                    const hr=re*phases[b]-im*phases[b+1],hi=im*phases[b]+re*phases[b+1];
                    const cr=c[u]*c[v]+c[u+1]*c[v+1],ci=c[u]*c[v+1]-c[u+1]*c[v];
                    // Undirected contribution includes μν(R) and νμ(−R).
                    const value=2*(hr*cr-hi*ci)*spinWeight/nk;
                    weights[pair]+=value;
                    if(part!=null)weights[part]+=value;
                }
                grid.line(values[k]-fermi);
                for(let i=0;i<size;i++)grid.add(arrays[i].channels[s],weights[i]);
            }
            if(++point%8===0)progress((s+point/nk)/spins);
        }
        edges.push([min,max]);
    }
    for(const row of arrays)row.channels.forEach(grid.finish);
    for(const row of rows){
        row.values=arrays[row.index].channels.map(c=>c.integral[zero]);
        row.ico=row.values.reduce((a,b)=>a+b,0);
    }
    const list={items:rows,spins,legacy:false};
    const data={items:rows,arrays,spins,fermi,zero,x,columns:size,computed:true};
    const meta={n,mesh,nk,fermi,spinWeight,edges,sigma:grid.width,delta:grid.step,maxLength:number(p.maxLength??3.2),
        blocks:models.map(m=>m.blocks.length),shifts:models.map(m=>m.status),mapping:p.mapping,
        mismatch:Math.max(...models.map(m=>m.mismatch))};
    return {list,data,meta};
}
export async function nativeCohp(p,io){
    const frame=validateFrame(p.useFrame?io.frame:readResultGeometry(await io.text(p.poscar,24),p.poscar));
    const inputs=p.spin==='split'?[p.hr,p.down]:[p.hr];
    if(inputs.some(n=>!n))fail('selectFile');
    if(new Set(inputs).size!==inputs.length)fail('wfSpin');
    const models=[],sources=[];
    for(const name of inputs){
        const key=bare(name).replace(/_hr\.dat$/i,'_wsvec.dat');
        const matches=key!==bare(name)?io.names.filter(x=>bare(x)===key):[];
        if(matches.length>1)fail('duplicate',key);
        const hr=await io.text(name,140),ws=matches.length?await io.text(matches[0],144):undefined;
        const model=readHamiltonian(hr,ws);models.push(model);sources.push(name,...matches);
    }
    const check=p.centres?centerAssignments(await io.text(p.centres,4),frame,models[0].n):null;
    if(p.task==='centers'){
        if(!check)fail('wfFile');
        return {type:'centers',frame,check,source:p.centres,geometryName:p.useFrame?'MatHPC':p.poscar};
    }
    const {list,data,meta}=computeCohp(frame,models,p,io.progress);
    if(check)meta.assignment=compareAssignment(frame,check,readSiteMap(p.mapping,models[0].n,frame));
    const provenance=['MatHPC | Orthogonal localized Hamiltonian COHP | +/- hopping directions summed once per reference cell',
        'EF = '+meta.fermi+' eV | Gamma mesh '+meta.mesh.join('x')+' | sigma '+meta.sigma+' eV | spin multiplicity per channel '+meta.spinWeight,
        'WF sites (one based) '+p.mapping,'Site reference '+(p.useFrame?'working copy':p.poscar)+' | cutoff '+meta.maxLength+' A',
        'Wigner-Seitz treatment '+meta.shifts.join(', ')+' | H(R) mismatch '+meta.mismatch+' eV',...sources];
    return {type:'bonding',frame,source:inputs.join(' + '),geometryName:p.useFrame?'MatHPC':p.poscar,list,data,meta,provenance};
}
