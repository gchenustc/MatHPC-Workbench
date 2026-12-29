import {coordinateTransform} from './geometry-edit.mjs';
import {dot} from './visual/bonds.mjs';

export const phononFactor=Object.freeze({THz:1,'cm⁻¹':1e10/299792458,meV:4.135667696923859});
const bad=(issue,subject='')=>{throw Object.assign(Error(issue),{issue,subject:String(subject)});};
const number=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const scalar=(s,line)=>{
    if(!number.test(s))bad('number',line);
    const v=Number(s.replace(/[dD]/,'e'));
    if(!Number.isFinite(v)||Math.abs(v)>1e12)bad('number',line);
    return v;
};
const integer=(s,line,max=100000)=>{
    const v=scalar(s,line);if(!Number.isInteger(v)||v<1||v>max)bad('count',line);return v;
};
const words=line=>line.trim().split(/\s+/);
const array=(s,line,length)=>{
    if(s[0]!=='['||s.at(-1)!==']')bad('list',line);
    const list=s.slice(1,-1).trim().replace(/,$/,'').split(',').map(v=>scalar(v.trim(),line));
    if(length && list.length!==length)bad('list',line);
    return list;
};
const noQuotes=s=>s.trim().replace(/^(['"])(.*)\1$/,'$2');
export function phononLabel(raw){
    return noQuotes(raw).replace(/\$/g,'').replace(/\\+Gamma\b|^GAMMA$/gi,'Γ').replace(/\\+Sigma\b/g,'Σ')
        .replace(/\\+Delta\b/g,'Δ').replace(/\\+Lambda\b/g,'Λ').replace(/\\+mathrm/g,'').replace(/[{}]/g,'').slice(0,36);
}
function labelPair(s,line){
    if(s[0]!=='['||s.at(-1)!==']')bad('labels',line);
    const pair=s.slice(1,-1).split(',').map(phononLabel);
    if(pair.length!==2)bad('labels',line);return pair;
}
function* records(text){
    if(typeof text!=='string'||!text.length||text.includes('\0'))bad('source');
    let start=0,line=0;
    while(start<text.length){
        let end=text.indexOf('\n',start);
        if(end<0)end=text.length;
        if(end-start>1048576)bad('long',line+1);
        const raw=text.slice(start,end);
        start=end+1;line++;
        const s=raw.split('#',1)[0].trim();
        if(s)yield {raw,s,line};
    }
}
function validCell(cell){
    if(cell.length!==3)bad('cell');
    try{coordinateTransform(cell);}catch{bad('cell');}
}
function verifyCell(cell,reciprocal){
    validCell(cell);
    if(!reciprocal?.length)return;
    validCell(reciprocal);
    for(const [i,r] of reciprocal.entries())for(const [j,a] of cell.entries()){
        if(Math.abs(dot(a,r)-(i===j?1:0))>3e-6)bad('cellMismatch');
    }
}
function geometry(cell,points,natom,reciprocal){
    if(!cell.length && !points.length)return;
    verifyCell(cell,reciprocal);
    if(points.length!==natom || points.some(p=>!p.element||!p.frac))bad('sites');
    return {cell,points};
}
// Read only the flat, numeric Phonopy output grammar. No YAML tags, aliases or object deserialization.
export function parsePhonopy(text,{geometryOnly=false}={}){
    const cell=[],reciprocal=[],points=[],segments=[],labels=[],qs=[];
    let nq,natom,npath,mesh,section='',phonons=false,q,mode,vector,pairs=0,point,foundVector;
    let modeCount=0,vectorSize=0;
    function endMode(){
        if(!mode)return;
        if(vector && (pairs!==3*natom || !vector.some(x=>x!==0)))bad('vector',qs.length);
        if(foundVector!=null && foundVector!==!!vector)bad('vector',qs.length);
        foundVector=!!vector;
        vector=null;mode=null;
    }
    function endQ(){
        endMode();
        if(q && (!q.modes.length || q.modes.length!==natom*3))bad('bands',qs.length);
    }
    const seen=new Set();
    for(const {s,line} of records(text)){
        if(!phonons){
            const m=/^([\w_-]+)\s*:\s*(.*)$/.exec(s);
            if(m && ['natom','nqpoint','npath','segment_nqpoint','labels','mesh','lattice','reciprocal_lattice','points','atoms','phonon'].includes(m[1])){
                section=m[1];const val=m[2];
                if(seen.has(section))bad('multiple',line);
                seen.add(section);
                if(section==='natom')natom=integer(val,line,10000);
                if(section==='nqpoint')nq=integer(val,line);
                if(section==='npath')npath=integer(val,line);
                if(section==='segment_nqpoint' && val)for(const n of array(val,line))segments.push(n);
                if(section==='mesh')mesh=array(val,line,3);
                if(section==='labels' && val)for(const pair of val.match(/\[[^\][]+\]/g)||[])labels.push(labelPair(pair,line));
                if(section==='phonon'){
                    if(geometryOnly)break;
                    if(!natom)bad('sites');
                    phonons=true;
                }
                continue;
            }
            if(['lattice','reciprocal_lattice'].includes(section) && /^-\s*\[/.test(s))
                (section==='lattice'?cell:reciprocal).push(array(s.slice(1).trim(),line,3));
            if(section==='segment_nqpoint'&&/^-\s/.test(s))segments.push(integer(s.slice(1).trim(),line));
            if(section==='labels'&&/^-\s*\[/.test(s))labels.push(labelPair(s.slice(1).trim(),line));
            if(['points','atoms'].includes(section)){
                if(/^-\s*symbol:/.test(s)){
                    const symbol=noQuotes(s.split(':')[1]).trim();
                    if(!/^[A-Z][a-z]?(?:\d+)?$/.test(symbol))bad('sites',line);
                    point={element:symbol.replace(/\d+$/,'')};points.push(point);
                }else if(point && /^(?:coordinates|position):/.test(s))point.frac=array(s.slice(s.indexOf(':')+1).trim(),line,3);
                else if(point && /^mass:/.test(s))point.mass=scalar(s.slice(5).trim(),line);
            }
            continue;
        }
        if(/^-\s*q-position\s*:/.test(s)){
            endQ();
            if(qs.length>=100000)bad('limit');
            q={q:array(s.slice(s.indexOf(':')+1).trim(),line,3),modes:[]};
            qs.push(q);continue;
        }
        if(/^(?:nqpoint|natom|phonon|lattice|mesh|npath)\s*:/.test(s))bad('multiple',line);
        if(!q)continue;
        if(/^(?:-\s+)?frequency\s*:/.test(s)){
            endMode();
            if(++modeCount>500000)bad('limit');
            mode={frequency:scalar(s.slice(s.indexOf(':')+1).trim(),line)};
            q.modes.push(mode);
        }else if(/^eigenvector\s*:/.test(s)){
            if(!mode || vector)bad('vector',line);
            vectorSize+=6*natom;
            if(vectorSize>16000000)bad('limit');
            mode.vector=vector=new Float64Array(6*natom);pairs=0;
        }else if(vector && /^-\s*(?:-\s*)?\[/.test(s)){
            if(pairs>=3*natom)bad('vector',line);
            vector.set(array(s.slice(s.indexOf('[')),line,2),2*pairs++);
        }else if(/^distance\s*:/.test(s))q.distance=scalar(s.split(':')[1].trim(),line);
        else if(/^weight\s*:/.test(s))q.weight=integer(s.split(':')[1].trim(),line,1e10);
        else if(/^label\s*:/.test(s))q.label=phononLabel(s.slice(s.indexOf(':')+1));
    }
    const structure=geometry(cell,points,natom,reciprocal);
    if(geometryOnly){
        if(!structure || points.some(p=>!(p.mass>0)))bad('noGeometry');
        return {structure,natom,reciprocal};
    }
    endQ();
    if(!qs.length||!natom)bad('source');
    if(nq!=null&&nq!==qs.length)bad('nq',qs.length);
    if(!cell.length && reciprocal.length)validCell(reciprocal);
    const path=qs.some(k=>Number.isFinite(k.distance));
    if(path && !qs.every(k=>Number.isFinite(k.distance)) || (npath||segments.length) && !path)bad('path');
    if(path && !segments.length)segments.push(qs.length);
    if(path && (segments.some(n=>!Number.isInteger(n)||n<1)||segments.reduce((a,b)=>a+b,0)!==qs.length||
        npath!=null && segments.length!==npath || labels.length && labels.length!==segments.length))bad('path');
    if(mesh && (path||mesh.some(n=>!Number.isInteger(n)||n<=0)))bad('path');
    const gaps=[],ticks=[];
    if(path){
        let start=0,offset=0;
        function tick(p,name){
            if(!name)return;
            const value=p.x,last=ticks.at(-1);
            if(last&&Math.abs(last.value-value)<1e-7){if(last.label!==name)last.label+='|'+name;}
            else ticks.push({value,label:name});
        }
        for(const [j,n] of segments.entries()){
            if(j)gaps.push(start);
            const first=qs[start];
            for(let k=0;k<n;k++){
                const p=qs[start+k];
                if(k && p.distance<qs[start+k-1].distance-1e-8)bad('path',start+k+1);
                p.x=offset+(p.distance-first.distance);p.segment=j+1;
                if(!k || k===n-1)tick(p,labels[j]?.[k?1:0]||p.label);
            }
            start+=n;offset=qs[start-1].x;
        }
    }else qs.forEach((p,i)=>{p.x=i+1;p.segment=0;});
    return {kind:path?'band':mesh?'mesh':'qpoints',qs,natom,structure,reciprocal,mesh,ticks,gaps,
        vectors:!!foundVector,massScaled:false,source:'phonopy',complete:nq!=null};
}

export function attachPhononGeometry(original,source){
    if(original.structure || original.source!=='phonopy' || original.natom!==source.natom ||
        !original.reciprocal?.length || !source.structure)bad('cellMismatch');
    verifyCell(source.structure.cell,original.reciprocal);
    return {...original,structure:source.structure,companion:true};
}

export function parsePhononDos(text){
    const x=[],curves=[];
    for(const {s,line} of records(text)){
        const cols=words(s).map(a=>scalar(a,line));
        if(cols.length<2||cols.length>513||x.length && curves.length+1!==cols.length)bad('dos',line);
        if(x.length && cols[0]<=x.at(-1))bad('dos',line);
        if(!x.length)for(let i=1;i<cols.length;i++)curves.push([]);
        x.push(cols[0]);curves.forEach((c,i)=>c.push(cols[i+1]));
        if(x.length>250000||x.length*curves.length>3000000)bad('limit');
    }
    if(x.length<2)bad('dos');
    return {x,curves};
}

// OUTCAR can contain the normalized dynamical eigenvectors and, at NWRITE=3,
// a second table that has already been divided by sqrt(mass).
export function parseVaspPhonon(text){
    let cell=[],cells=0,types=[],counts=[],massList=[],masses=[],nions,run=false;
    let table,current,pending=false;
    const tables=[];
    const finish=()=>{
        if(!current)return;
        if(!current.rows.length || nions && current.rows.length!==nions)bad('truncated',table.modes.length);
        if(!table.positions)table.positions=current.rows.map(r=>r.slice(0,3));
        const pairs=[];
        for(const [i,row] of current.rows.entries()){
            if(!table.positions[i]||table.positions[i].some((v,k)=>Math.abs(v-row[k])>1e-4))bad('sites',i+1);
            for(const v of row.slice(3))pairs.push(v,0);
        }
        current.vector=new Float64Array(pairs);delete current.rows;
        if(!pairs.some(v=>v!==0))bad('vector',table.modes.length);
        current=null;pending=false;
    };
    for(const {s,line} of records(text)){
        if(/^vasp\.\d/i.test(s)){
            if(run||table)bad('multiple',line);
            run=true;
        }
        if(/^Eigenvectors (?:and eigenvalues of the dynamical matrix|after division by SQRT\s*\(\s*mass\s*\))/i.test(s)){
            finish();
            const massScaled=/after division/i.test(s);
            if(tables.length && (tables.length>1||!massScaled||tables[0].massScaled))bad('multiple',line);
            table={massScaled,modes:[]};tables.push(table);
            continue;
        }
        if(!table){
            if(/^direct lattice vectors/i.test(s)){cells=3;cell=[];continue;}
            if(cells){cell.push(words(s).slice(0,3).map(x=>scalar(x,line)));cells--;continue;}
            let match=/\bNIONS\s*=\s*(\d+)/.exec(s);
            if(match)nions=integer(match[1],line,10000);
            match=/\bVRHFIN\s*=\s*([A-Z][a-z]?)\s*:/.exec(s);
            if(match)types.push(match[1]);
            match=/\bions per type\s*=\s*(.+)/i.exec(s);
            if(match)counts=words(match[1]).map(x=>integer(x,line,10000));
            match=/\bPOMASS\s*=\s*([^;]+)/.exec(s);
            if(match){
                const values=words(match[1]).filter(v=>number.test(v)).map(v=>scalar(v,line));
                if(values.length>1)massList=values;
                else if(values.length)masses.push(values[0]);
            }
            continue;
        }
        const head=/^(\d+)\s+f\s*(\/\s*i)?\s*=\s*([^\s]+)\s+THz\b/i.exec(s);
        if(head){
            finish();
            if(+head[1]!==table.modes.length+1 || +head[1]>30000)bad('bands',line);
            current={frequency:(head[2]?-1:1)*Math.abs(scalar(head[3],line)),rows:[]};
            table.modes.push(current);pending=true;
        }else if(current && pending && /^X\s+Y\s+Z\s+dx\s+dy\s+dz/i.test(s))pending=false;
        else if(current){
            const w=words(s);
            if(w.length===6 && w.every(v=>number.test(v))){
                current.rows.push(w.map(v=>scalar(v,line)));
                if(current.rows.length>10000)bad('limit');
                pending=false;
            }else finish();
        }
    }
    finish();
    if(!table?.modes.length)bad('noVasp');
    if(tables.length===2 && (tables[0].modes.length!==table.modes.length ||
        table.modes.some((m,i)=>Math.abs(m.frequency-tables[0].modes[i].frequency)>1e-4)))bad('truncated');
    const natom=nions||table.positions.length;
    if(table.modes.length>natom*3 || table.modes.some(m=>m.vector.length!==natom*6))bad('bands');
    const complete=table.modes.length===natom*3;
    let structure;
    if(cell.length && counts.length && types.length>=counts.length){
        validCell(cell);
        if(counts.reduce((a,b)=>a+b,0)!==natom)bad('sites');
        const {toFractional}=coordinateTransform(cell);
        const weight=massList.length===counts.length?massList:masses;
        const points=counts.flatMap((n,i)=>Array.from({length:n},()=>({element:types[i],mass:weight[i]})));
        for(const [i,p] of points.entries())p.frac=toFractional(table.positions[i]);
        structure={cell,points};
    }
    return {kind:'gamma',source:'vasp',qs:[{q:[0,0,0],x:1,segment:0,modes:table.modes}],ticks:[],gaps:[],
        structure,natom,vectors:true,massScaled:table.massScaled,complete};
}

export function inspectModes(data,threshold=.1,scale=1){
    if(!Number.isFinite(threshold)||threshold<0||!(scale>0 && Number.isFinite(scale)))bad('threshold');
    const imaginary=[];
    let minimum,small=0,negative=0,gamma=0,count=0,affected=0;
    for(const [i,p] of data.qs.entries()){
        const atGamma=p.q.every(v=>Math.abs(v-Math.round(v))<1e-6);
        let flagged=false;
        for(const [j,m] of p.modes.entries()){
            const f=m.frequency*scale;
            count++;
            if(!minimum||f<minimum.frequency)minimum={i,j,frequency:f};
            if(f>=0)continue;
            negative++;
            if(-f<=threshold){small++;continue;}
            if(atGamma)gamma++;
            imaginary.push({i,j,frequency:f,atGamma});flagged=true;
        }
        if(flagged)affected++;
    }
    imaginary.sort((a,b)=>a.frequency-b.frequency);
    return {minimum,imaginary,small,negative,count,gamma,affected};
}

export function phononModesDat(data,{scale=1,threshold=.1,onlyFlagged=false}={}){
    const out=['# '+data.source+' '+data.kind+' | Scale to THz = '+scale+' | Flag below -'+threshold+' THz',
        '# iq\tsegment\tpath_or_index\tqx\tqy\tqz\tweight\tmode\tTHz\tcm^-1\tmeV\tflag'];
    for(const [i,q] of data.qs.entries())for(const [j,m] of q.modes.entries()){
        const f=m.frequency*scale,flag=f< -threshold;
        if(!flag && onlyFlagged)continue;
        out.push([i+1,q.segment,q.x,...q.q,q.weight??'NaN',j+1,f,f*phononFactor['cm⁻¹'],f*phononFactor.meV,+flag].join('\t'));
    }
    return out.join('\n')+'\n';
}
export function phononDosDat(data,unit='THz',scale=1){
    const r=phononFactor[unit]*scale;
    return ['# '+unit+'\t'+data.curves.map((_,j)=>data.labels?.[j]?.replace(/\s+/g,'_')||'DOS_'+(j+1)).join('\t'),...data.x.map((v,i)=>
        [v*r,...data.curves.map(c=>c[i]/r)].join('\t'))].join('\n')+'\n';
}
export function makePhononMode(data,i,j,repetitions=[1,1,1]){
    const q=data.qs[i],mode=q?.modes[j];
    if(!mode?.vector)bad('noVectors');
    if(!data.structure)bad('noGeometry');
    const {points,cell}=data.structure;
    if(!data.massScaled && points.some(p=>!(p.mass>0)))bad('mass');
    if(repetitions.length!==3 || repetitions.some(n=>!Number.isInteger(n)||n<1||n>6) ||
        repetitions.reduce((a,b)=>a*b,points.length)>3000)bad('replicas');
    const {toCartesian}=coordinateTransform(cell);
    const sites=[];let peak=0;
    const size=cell.map((r,k)=>r.map(x=>x*repetitions[k]));
    for(let a=0;a<repetitions[0];a++)for(let b=0;b<repetitions[1];b++)for(let c=0;c<repetitions[2];c++){
        for(const [k,p] of points.entries()){
            const frac=p.frac.map((v,t)=>v+[a,b,c][t]),angle=2*Math.PI*dot(q.q,frac);
            const cs=Math.cos(angle),sn=Math.sin(angle),root=data.massScaled?1:Math.sqrt(p.mass);
            const re=[],im=[];
            for(let t=0;t<3;t++){
                const x=mode.vector[6*k+2*t]/root,y=mode.vector[6*k+2*t+1]/root;
                re.push(cs*x-sn*y);im.push(sn*x+cs*y);
            }
            const rr=dot(re,re),ii=dot(im,im),ri=dot(re,im);
            // Largest singular value of [Re, Im]. One common scale preserves relative motion.
            peak=Math.max(peak,Math.sqrt((rr+ii+Math.hypot(rr-ii,2*ri))/2));
            sites.push({element:p.element,origin:toCartesian(frac),k,re,im});
        }
    }
    if(!(peak>0) || !Number.isFinite(peak))bad('vector');
    function frame(phase=0,amplitude=.25){
        if(!Number.isFinite(phase)||!Number.isFinite(amplitude)||amplitude<0||amplitude>3)bad('amplitude');
        const cs=Math.cos(phase)*amplitude/peak,sn=Math.sin(phase)*amplitude/peak;
        const atoms=sites.map(({element,origin,re,im},index)=>({element,id:index+1,
            position:origin.map((v,k)=>v+re[k]*cs+im[k]*sn)}));
        return {atoms,cell:size,origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true],units:'angstrom'};
    }
    function dat(){
        const lines=['# q = '+q.q.join(' ')+' | mode '+(j+1)+' | displacement at phase t = Re*cos(t) + Im*sin(t)',
            '# replica_site\tprimitive_site\telement\tx_A\ty_A\tz_A\tRe_x\tRe_y\tRe_z\tIm_x\tIm_y\tIm_z'];
        sites.forEach((s,n)=>lines.push([n+1,s.k+1,s.element,...s.origin,...[...s.re,...s.im].map(x=>x/peak)].join('\t')));
        return lines.join('\n')+'\n';
    }
    return {sites,frame,dat,commensurate:q.q.every((x,k)=>Math.abs(x*repetitions[k]-Math.round(x*repetitions[k]))<1e-6)};
}

export function phononGeometry(text){
    const start=/^primitive_cell:\s*$/m.exec(text);
    if(!start)return parsePhonopy(text,{geometryOnly:true});
    const lines=[];let natom=0;
    for(const {s,raw} of records(text.slice(start.index+start[0].length))){
        if(!/^\s/.test(raw))break;
        if(/^-\s*symbol:/.test(s))natom++;
        lines.push(s);
    }
    return parsePhonopy('natom: '+natom+'\n'+lines.join('\n'),{geometryOnly:true});
}

export function phononSpectrum(data,{unit='THz',scale=1,selected=0,threshold=.1}={}){
    const {qs,kind,ticks}=data,r=phononFactor[unit]*scale;
    const path=kind==='band',gamma=kind==='gamma';
    const gaps=new Uint8Array(qs.length);
    for(const i of data.gaps)gaps[i]=1;
    const minY=-threshold*phononFactor[unit],tx=qs.map(q=>q.x),n=qs[0].modes.length;
    const dotSize=qs.length*n>20000?1.35:2.6;
    // Band distances use the file's path coordinate, which has no declared unit.
    const curves=gamma?[{xUnit:'index',unit,x:qs[0].modes.map((_,k)=>k+1),y:qs[0].modes.map(m=>m.frequency*r),
        pointsOnly:true,label:'Γ',color:'#2782ce'}]:Array.from({length:n},(_,j)=>({
        x:tx,y:qs.map(q=>q.modes[j].frequency*r),unit,...(!path?{xUnit:'index'}:{}),gaps,label:'#'+(j+1),hideLegend:true,
        pointsOnly:!path||qs.length===1,radii:!path?new Float32Array(qs.length).fill(dotSize):undefined,
        color:j===selected?'#0eaa9a':'#4487cc',width:j===selected?2.7:1.5
    }));
    return {curves,xTicks:ticks.length?ticks:undefined,hlines:[{value:0},...(minY<0?[{value:minY,color:'#e76a46'}]:[])],
        xlim:!gamma && path && tx.at(-1)>tx[0]?[tx[0],tx.at(-1)]:undefined,
        overlay(ctx,{px,py,l,t,b,r:right}){
            ctx.save();
            const edge=Math.max(t,Math.min(b,py(minY)));
            ctx.fillStyle='rgba(231,96,68,0.10)';ctx.fillRect(l,edge,right-l,b-edge);
            ctx.fillStyle='#dd553c';ctx.strokeStyle='#dd553c';ctx.lineWidth=2;
            for(const c of curves){
                ctx.beginPath();
                for(let k=0;k<c.x.length;k++)if(c.y[k]<minY){
                    const x=px(c.x[k]),y=py(c.y[k]);
                    if(path && k && !gaps[k] && c.y[k-1]<minY){ctx.moveTo(px(c.x[k-1]),py(c.y[k-1]));ctx.lineTo(x,y);}
                    ctx.fillRect(x-dotSize,y-dotSize,2*dotSize,2*dotSize);
                }
                ctx.stroke();
            }
            ctx.restore();
        }};
}
