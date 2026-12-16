import {occupancyKind,partialPageSize} from './partial-states.mjs';
import {scanLines} from './md-stream.mjs';
import {parseVasp} from './vasp.mjs';
import {dosGridHeader} from './vasp-dos-grid.mjs';
export {dosGridReport} from './vasp-dos-grid.mjs';

const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const token=value=>numeric.test(value || '') ? Number(value.replace(/[dD]/g,'e')) : NaN;
const numbers=line=>line.trim().split(/\s+/).map(token);
const finite=row=>row.every(Number.isFinite);
const positive=(n,max=100000)=>Number.isSafeInteger(n) && n>0 && n<=max;
const close=(a,b,tol=1e-5)=>Math.abs(a-b)<=tol;
const check=(condition,message)=>{if (!condition) throw Error(message);};
const shells=['s','p','d','f'];
const lm=['s','py','pz','px','dxy','dyz','dz2','dxz','dx2-y2','fy(3x2-y2)','fxyz','fyz2','fz3','fxz2','fz(x2-y2)','fx(x2-3y2)'];
const matchOrbital=(name,selection)=>selection==='tot' || name===selection || selection.length===1 && name[0]===selection;

function* needed(cursor) {
    let line;
    do {
        line=yield;
        if (cursor) cursor.line++;
    } while (line!==null && !line.trim());
    check(line!==null,'文件尚未写完，或记录数量与文件头不符。');
    return line.trim();
}
function* fixedLines(count) {
    const result=[];
    for (let i=0;i<count;i++) {
        const line=yield;
        check(line!==null,'文件头不完整。');
        result.push(line);
    }
    return result;
}

function* doscar({noncollinear}) {
    const header=yield* fixedLines(6);
    const nions=numbers(header[0])[1],fields=numbers(header[5]),[,,n,fermi]=fields;
    check(positive(nions) && positive(n,300000) && Number.isFinite(fermi),'DOSCAR 的原子数、NEDOS 或费米能无效。');
    // Optional blank records count towards file lines, not DOS sample ordinals.
    const cursor={line:header.length},sourceLines=new Uint32Array(n);
    const firstLine=yield* needed(cursor),first=numbers(firstLine);
    let lastLine=firstLine;
    check([3,5].includes(first.length) && finite(first),'DOSCAR 总态密度数据列无效。');
    const spin=first.length===5 ? 2 : 1, energy=new Float64Array(n);
    const density=Array.from({length:spin},()=>new Float64Array(n));
    const integrated=Array.from({length:spin},()=>new Float64Array(n));
    for (let i=0;i<n;i++) {
        if (i) lastLine=yield* needed(cursor);
        const row=i ? numbers(lastLine) : first;
        sourceLines[i]=cursor.line;
        check(row.length===first.length && finite(row) && (!i || row[0]>energy[i-1]),'DOSCAR 数据列不一致，或能量网格未递增。');
        energy[i]=row[0];
        for (let s=0;s<spin;s++) {density[s][i]=row[1+s];integrated[s][i]=row[1+spin+s];}
    }
    let projected,keys=[],components=spin,partialMessage='';
    for (let ion=0;ion<nions;ion++) {
        let line;
        do {line=yield;} while (line!==null && !line.trim());
        if (line===null && ion===0) break;
        try {
            check(line!==null && numbers(line)[2]===n,'原子投影块的能量点数不匹配。');
            const row=numbers(yield* needed());
            if (!ion) {
                const width=row.length-1;
                check(width!==16 || spin!==1 || noncollinear!==undefined,
                    '16 列投影需要 INCAR 中的自旋设置来区分轨道和磁化分量。');
                if (spin===1 && (noncollinear===true || [12,36,64].includes(width))) components=4;
                const count=width/components;
                keys=[1,3,4].includes(count) ? shells.slice(0,count) : [9,16].includes(count) ? lm.slice(0,count) : [];
                check(keys.length && nions*n*keys.length*spin<=16000000,'投影列布局未知，或数据超过工作台容量。');
                projected=new Float32Array(nions*n*keys.length*spin);
            }
            for (let i=0;i<n;i++) {
                const values=i ? numbers(yield* needed()) : row;
                check(values.length===1+keys.length*components && finite(values) && close(values[0],energy[i],2e-4),
                    '投影数据列或能量网格与总 DOS 不一致。');
                const offset=(ion*n+i)*keys.length*spin;
                for (let q=0;q<keys.length;q++) for (let s=0;s<spin;s++)
                    projected[offset+q*spin+s]=values[1+q*components+s];
            }
        } catch (error) {
            projected=undefined;keys=[];partialMessage=error.message;break;
        }
    }
    return {nions,energy,density,integrated,fermi,spin,keys,projected,noncollinear:components===4,partialMessage,
        sourceLines,...dosGridHeader(header[5],fields,firstLine,lastLine)};
}

function* eigenval() {
    const header=yield* fixedLines(6), [electrons,nk,nb]=numbers(header[5]);
    check(Number.isFinite(electrons) && electrons>=0 && positive(nk) && positive(nb) && nk*nb<=3000000,
        'EIGENVAL 的 k 点或能带数量无效，或超过工作台容量。');
    let energies,occupations,spin;
    const points=[];
    for (let k=0;k<nk;k++) {
        const point=numbers(yield* needed());
        check(point.length===4 && finite(point),'EIGENVAL 的 k 点坐标或权重不完整。');
        points.push(point);
        for (let b=0;b<nb;b++) {
            const row=numbers(yield* needed());
            if (!energies) {
                spin=row.length===5 ? 2 : row.length===3 ? 1 : 0;
                check(spin,'EIGENVAL 能带列布局未知。');
                energies=Array.from({length:spin},()=>new Float64Array(nk*nb));
                occupations=Array.from({length:spin},()=>new Float32Array(nk*nb));
            }
            check(row.length===1+spin*2 && row[0]===b+1 && finite(row),'EIGENVAL 能带编号或占据数不完整。');
            const i=k*nb+b;
            for (let s=0;s<spin;s++) {energies[s][i]=row[1+s];occupations[s][i]=row[1+spin+s];}
        }
    }
    const nions=numbers(header[0])[1];
    return {electrons,nions:positive(nions) ? nions : undefined,nk,nb,spin,points,energies,occupations};
}

function* outcarFermi() {
    let fermi,mode,lastLine,lineno=0,runs=0;
    while (true) {
        const line=yield;
        if (line===null) break;
        lineno++;
        if (/^\s*vasp\.\d/i.test(line) && runs++) {fermi=mode=lastLine=undefined;}
        const setting=/\bIBRION\s*=\s*(-?\d+)/.exec(line);
        if (setting) mode=Number(setting[1]);
        const value=/^\s*(?:E-fermi|Fermi\s+energy)\s*:\s*(\S*)/i.exec(line);
        if (value) {
            // A damaged last record supersedes the previous value too.
            const parsed=token(value[1]);
            fermi=Number.isFinite(parsed) ? parsed : undefined;
            lastLine=lineno;
        }
    }
    return {fermi,mode,line:lastLine};
}

const normalizedOrbital=name=>({'x2-y2':'dx2-y2','dx2':'dx2-y2','x2':'dx2-y2','z2':'dz2','d3z2-r2':'dz2'})[name.toLowerCase()]||name.toLowerCase();

// A PROCAR can stand on its own when EIGENVAL was not retained. Only the
// charge table is used. The projection pass still checks every band and ion.
function procarSpectrum(){
    let header,step=-1,band=-1,nions,nk,nb,ion=0,rows=false;
    const points=[],energies=[],occupations=[];
    const complete='PROCAR 的能带、占据数或原子表不完整。';
    function finishBand(){
        if(band>=0)check(ion===nions,complete);
    }
    function finishPoint(){
        finishBand();
        if(step>=0)check(band===nb-1,complete);
    }
    return {
        accept(line){
            const h=/# of k-points:\s*(\d+)\s*# of bands:\s*(\d+)\s*# of ions:\s*(\d+)/i.exec(line);
            if(h){
                const [a,b,c]=h.slice(1).map(Number);
                check(positive(a)&&positive(b)&&positive(c)&&a*b<=3000000,'PROCAR 的文件头或记录数无效。');
                if(header)check(a===nk&&b===nb&&c===nions&&step===nk-1,complete);
                nk=a;nb=b;nions=c;header=true;return;
            }
            if(!header)return;
            const k=/^\s*k-point\s+(\d+)\s*:\s*(.*?)\s+weight\s*=\s*(\S+)/i.exec(line);
            if(k){
                finishPoint();step++;band=-1;ion=0;rows=false;
                const point=[...numbers(k[2].replace(/(\d)-(?=\d)/g,'$1 -')),token(k[3])];
                const idx=step%nk;
                check(step<nk*2 && +k[1]===idx+1 && point.length===4 && finite(point),complete);
                if(step<nk)points.push(point);
                else check(point.every((v,j)=>close(v,points[idx][j],3e-5)),'PROCAR 的两个自旋通道使用了不同的 k 点。');
                if(idx===0){energies.push(new Float64Array(nk*nb));occupations.push(new Float32Array(nk*nb));}
                return;
            }
            if(/^\s*band\s+\d+/i.test(line)){
                finishBand();
                const b=/^\s*band\s+(\d+)\s*#\s*energy\s+(\S+)\s*#\s*occ\.?\s+(\S+)/i.exec(line);
                band++;rows=false;ion=0;
                check(step>=0 && b && +b[1]===band+1 && band<nb && [token(b[2]),token(b[3])].every(Number.isFinite),complete);
                const i=(step%nk)*nb+band;
                energies.at(-1)[i]=token(b[2]);occupations.at(-1)[i]=token(b[3]);return;
            }
            if(ion===nions || band<0)return;
            if(/^\s*ion\s+/i.test(line)){rows=true;return;}
            if(rows && /^\s*\d+\s/.test(line))check(+line.trim().split(/\s+/,1)[0]===++ion,complete);
        },
        finish(){
            finishPoint();check(header&&(step===nk-1||step===2*nk-1),complete);
            return {source:'procar',nions,nk,nb,spin:energies.length,points,energies,occupations};
        }
    };
}

function projectionColumns(names,orbital) {
    const columns=names.flatMap((name,i)=>(orbital==='tot' ? name==='tot' : name!=='tot' && matchOrbital(name,orbital)) ? [i] : []);
    check(columns.length,'PROCAR 未输出所选轨道。');
    return columns;
}
function projectionValues(row,columns) {
    return columns.map(i=>{
        const weight=token(row[i+1]);
        check(Number.isFinite(weight) && weight>=0,'PROCAR 轨道权重无法读取。');
        return weight;
    });
}
function projectionParser({bands,ions,orbital,indexed=false,verifyOccupations=false,verifyWeights=false,spinor=false,compactLimit=32*1048576}) {
    let factors=spinor||bands.spin===2?[1]:[1,2,.5];
    const {nk,nb,spin,points,energies}=bands;
    const weights=Array.from({length:spin},()=>new Float32Array(nk*nb)), selectedIons=new Set(ions);
    let record,allColumns,header,columns,indices,nions,step=-1,band=-1,expected=0,value=0,passed=0,table=0;
    return {
        accept(line,start,end) {
            if (!header) {
                const found=/# of k-points:\s*(\d+)\s*# of bands:\s*(\d+)\s*# of ions:\s*(\d+)/i.exec(line);
                if (found) {
                    const [k,b,n]=found.slice(1).map(Number);
                    check(k===nk && b===nb && positive(n) && (!bands.nions || bands.nions===n) &&
                        ions.every(i=>positive(i,n)),'PROCAR 的 k 点、能带或原子数量不匹配。');
                    header=true;nions=n;
                }
                return;
            }
            const k=/^\s*k-point\s+(\d+)\s*:\s*(.*?)\s+weight\s*=/i.exec(line);
            if (k) {
                step++;band=-1;columns=0;
                const index=step%nk, xyz=numbers(k[2].replace(/(\d)-(?=\d)/g,'$1 -'));
                if(verifyWeights){
                    const w=token(/\bweight\s*=\s*(\S+)/i.exec(line)?.[1]);
                    if(!Number.isFinite(w)||Math.abs(w-points[index][3])>Math.max(1e-6,Math.abs(w)*1e-5))
                        throw Object.assign(Error('kWeights'),{problem:'kWeights'});
                }
                check(step<nk*spin && Number(k[1])===index+1 && xyz.length===3 &&
                    xyz.every((x,j)=>close(x,points[index][j],3e-5)),'PROCAR 的 k 点坐标或自旋顺序与 EIGENVAL 不匹配。');
                return;
            }
            const b=/^\s*band\s+(\d+)\s*#\s*energy\s+(\S+)/i.exec(line);
            if (b) {
                band++;columns=0;expected=0;value=0;table=step*nb+band;
                check(step>=0 && Number(b[1])===band+1 && band<nb &&
                    close(token(b[2]),energies[Math.floor(step/nk)][(step%nk)*nb+band],0.002),
                    'PROCAR 与 EIGENVAL 的能量或能带编号不匹配。');
                if(verifyOccupations){
                    const match=/\bocc\.?\s+(\S+)/i.exec(line);
                    if(match){
                        const actual=token(match[1]),expected=bands.occupations[Math.floor(step/nk)][(step%nk)*nb+band];
                        factors=factors.filter(x=>Math.abs(x*expected-actual)<=.005);
                        if(!factors.length)throw Object.assign(Error('occupationMismatch'),{problem:'occupationMismatch'});
                    }
                }
                return;
            }
            if (band<0 || expected>nions) return;
            const row=line.trim().split(/\s+/);
            if (!columns && row[0]==='ion') {
                columns=row.length;expected=1;
                const names=row.slice(1).map(normalizedOrbital);
                indices=projectionColumns(names,orbital);
                if (indexed && !record) {
                    const length=spin*nk*nb, count=length*nions*names.length;
                    record={nk,nb,spin,nions,names};
                    if (count*4<=compactLimit) {
                        record.values=new Float32Array(count);allColumns=names.map((_,i)=>i);
                    }
                    else {
                        record.starts=new Uint32Array(length);
                        record.ends=new Uint32Array(length);
                        record.widths=new Uint32Array(length);
                    }
                }
                if (record) check(names.join(' ')===record.names.join(' '),'PROCAR 的轨道列在投影块间变化。');
                return;
            }
            if (!columns || !/^\d+$/.test(row[0])) return;
            check(Number(row[0])===expected && row.length===columns,'PROCAR 的原子投影行不完整。');
            const include=!selectedIons.size || selectedIons.has(expected);
            if (record?.values) {
                const values=projectionValues(row,allColumns);
                record.values.set(values,(table*nions+expected-1)*values.length);
                if (include) for (const i of indices) value+=values[i];
            } else {
                if (include) for (const weight of projectionValues(row,indices)) value+=weight;
                if (record) {
                    if (expected===1) {record.starts[table]=start;record.widths[table]=end-start;}
                    else if (start!==record.starts[table]+(expected-1)*record.widths[table] || end-start!==record.widths[table])
                        record.widths[table]=0;
                    if (expected===nions) record.ends[table]=end;
                }
            }
            if (++expected>nions) {
                weights[Math.floor(step/nk)][(step%nk)*nb+band]=value;
                passed++;
            }
        },
        finish() {
            check(header && passed===spin*nk*nb,'PROCAR 输出不完整。');
            const projection={weights,nions,orbital,ions};
            return indexed ? {projection,index:record} : projection;
        }
    };
}

function* projectionRanges(index,ions) {
    for (const [table,start] of index.starts.entries()) {
        const length=index.widths[table];
        if (!ions.length || !length) {yield {table,start,end:index.ends[table],first:1,last:index.nions};continue;}
        for (let i=0;i<ions.length;) {
            const first=ions[i++];
            let last=first;
            while (ions[i]===last+1) last=ions[i++];
            yield {table,start:start+(first-1)*length,end:start+last*length,first,last};
        }
    }
}

async function selectIndexedProjection({index,ions,orbital,read,progress}) {
    const {nk,nb,spin,nions,names,values}=index, perSpin=nk*nb;
    check(ions.every(i=>positive(i,nions)),'PROCAR 的原子编号超出范围。');
    const selected=[...new Set(ions)].sort((a,b)=>a-b);
    const columns=projectionColumns(names,orbital), weights=Array.from({length:spin},()=>new Float32Array(perSpin));
    const count=perSpin*spin;
    const totals=new Float64Array(count);
    if (values) {
        for (let table=0;table<count;table++) {
            const sumIon=(ion)=>{
                const start=(table*nions+ion-1)*names.length;
                for (const column of columns) totals[table]+=values[start+column];
            };
            if (selected.length) selected.forEach(sumIon);
            else for (let ion=1;ion<=nions;ion++) sumIon(ion);
        }
    } else {
        const filter=new Set(selected), slices=projectionRanges(index,selected);
        let next=slices.next(),processed=0;
        while (!next.done) {
            const ranges=[next.value], at=next.value.start;
            let end=next.value.end;
            next=slices.next();
            while (!next.done && next.value.start-end<=65536 && next.value.end-at<=1048576) {
                ranges.push(next.value);end=next.value.end;next=slices.next();
            }
            let i=0,ion=ranges[0].first;
            await scanLines(end-at,(offset,length)=>read(at+offset,length),(line,start)=>{
                const range=ranges[i];
                if (!range || at+start<range.start) return;
                check(at+start<range.end,'PROCAR 索引对应的投影行不完整。');
                // A variable-width table can contain blank lines. Check each numbered row.
                const row=line.trim().split(/\s+/);
                if (!row[0]) return;
                check(Number(row[0])===ion && row.length===names.length+1,'PROCAR 索引对应的投影行不匹配。');
                if (!filter.size || filter.has(ion)) for (const value of projectionValues(row,columns)) totals[range.table]+=value;
                if (++ion>range.last) ion=ranges[++i]?.first;
            });
            check(i===ranges.length,'PROCAR 索引对应的投影行不完整。');
            processed=ranges.at(-1).table+1;progress?.(processed,count);
        }
    }
    for (let s=0;s<spin;s++) weights[s].set(totals.subarray(s*perSpin,(s+1)*perSpin));
    return {weights,nions,orbital,ions};
}

export async function parseElectronicSource(format,{size,read,progress,config={}}) {
    if (format==='procar-select') return selectIndexedProjection({...config,read,progress});
    if (format==='dos-fermi') {
        check(Number.isSafeInteger(size) && size>0,'DOSCAR 文件为空。');
        const header=new TextDecoder().decode(await read(0,Math.min(65536,size))).split(/\r\n|\n|\r/);
        const nions=numbers(header[0] || '')[1], [,,n,fermi]=numbers(header[5] || '');
        check(positive(nions) && positive(n,300000) && Number.isFinite(fermi),'DOSCAR 的文件头没有可用的费米能。');
        const first=numbers(header.slice(6).find(line=>line.trim()) || '');
        return {fermi,nions,spin:first.length===5 ? 2 : first.length===3 ? 1 : undefined};
    }
    const limit=(format.startsWith('procar') ? 1024 : ['dos','band','fermi'].includes(format) ? 256 : 8)*1048576;
    check(Number.isSafeInteger(size) && size>0 && size<=limit,'文件为空或超过电子结构读取上限（'+Math.round(limit/1048576)+' MiB）。');
    let value,done=false;
    const plain=['structure','kpoints','incar'].includes(format), lines=[];
    const iterator=({dos:doscar,band:eigenval,fermi:outcarFermi})[format]?.(config);
    iterator?.next();
    const project=format==='procar-band'?procarSpectrum():
        ['procar','procar-index'].includes(format) ? projectionParser({...config,indexed:format==='procar-index'}) : null;
    if (!plain && !iterator && !project) throw Error('未知电子结构文件类型。');
    function feed(line,start,end) {
        if (done) {
            if(config.strict&&line?.trim())throw Object.assign(Error('trailing'),{problem:'trailing'});
            return;
        }
        if (plain) lines.push(line);
        else if (project) project.accept(line,start,end);
        else {
            const state=iterator.next(line);
            if (state.done) {done=true;value=state.value;}
        }
    }
    await scanLines(size,read,feed,progress);
    if (project) return project.finish();
    if (!plain) {
        if (!done) feed(null);
        return value;
    }
    const text=lines.join('\n');
    if (format==='structure') {
        const frame=parseVasp(text,config.contcar ? 'contcar' : 'poscar').getFrame(0);
        return {cell:frame.cell,elements:frame.atoms.map(a=>a.element),positions:frame.atoms.map(a=>a.position),
            scale:poscarScale(lines,frame.cell)};
    }
    if (format==='incar') {
        const input=lines.map(line=>line.split(/[!#]/)[0]).join('\n');
        const setting=name=>token([...input.matchAll(new RegExp('\\b'+name+'\\s*=\\s*([^\\s;]+)','gi'))].at(-1)?.[1]);
        const enabled=name=>/^\.?T(?:RUE)?\.?$/i.test([...input.matchAll(new RegExp('\\b'+name+'\\s*=\\s*([^\\s;]+)','gi'))].at(-1)?.[1]||'');
        const soc=enabled('LSORBIT');
        return {mode:setting('IBRION'),spin:setting('ISPIN') || 1,icharg:setting('ICHARG'),
            smear:setting('ISMEAR'),sigma:setting('SIGMA'),idipol:setting('IDIPOL'),lvhar:enabled('LVHAR'),lvtot:enabled('LVTOT'),soc,
            noncollinear:soc || enabled('LNONCOLLINEAR')};
    }
    return parseKpoints(lines);
}

const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
function reciprocal(cell) {
    if (!cell) return null;
    const [a,b,c]=cell, d=dot(a,cross(b,c));
    if (!Number.isFinite(d) || Math.abs(d)<1e-14) return null;
    return [cross(b,c),cross(c,a),cross(a,b)].map(axis=>axis.map(x=>2*Math.PI*x/d));
}
const cart=(xyz,cell)=>cell[0].map((_,i)=>xyz.reduce((sum,x,k)=>sum+x*cell[k][i],0));
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
function poscarScale(lines,cell) {
    const [factor,...extra]=numbers(lines[1] || '');
    if (extra.length) return undefined;
    if (factor>0) return factor;
    if (factor<0) {
        const [a,b,c]=lines.slice(2,5).map(numbers);
        const volume=Math.abs(dot(a,cross(b,c)));
        if (volume>0) return Math.cbrt(Math.abs(dot(cell[0],cross(cell[1],cell[2])))/volume);
    }
}
function parseKpoints(lines) {
    if (!/^\s*l/i.test(lines[2] || '')) {
        const count=Number(lines[1]?.trim());
        if (count!==0) return {kind:'explicit'};
        const method=lines[2]?.trim().toLowerCase()[0], mesh=numbers((lines[3] || '').split(/[!#]/)[0]);
        const shift=lines[4]?.trim() ? numbers(lines[4].split(/[!#]/)[0]) : [0,0,0];
        return mesh.length===3 && mesh.every(n=>positive(n)) && shift.length===3 && finite(shift) && ['g','m'].includes(method)
            ? {kind:'grid',mesh,shift,center:method==='g' ? 'Γ' : 'Monkhorst-Pack'} : {kind:'grid'};
    }
    const count=Number(lines[1]?.trim()), coordinates=lines[3]?.trim().toLowerCase()[0];
    check(positive(count) && count>=2 && ['r','c','k'].includes(coordinates),'KPOINTS 的线模式、点数或坐标格式无效。');
    const ends=lines.slice(4).filter(line=>line.trim() && !/^\s*[!#]/.test(line)).map(line=>{
        const match=/^\s*(\S+)\s+(\S+)\s+([^\s!#]+)\s*(.*?)\s*$/.exec(line);
        const point=match?.slice(1,4).map(token);
        check(point && finite(point),'KPOINTS 高对称路径坐标无法读取。');
        const label=match[4].replace(/^[+-]?\d+(?:\.\d*)?(?:[eEdD][+-]?\d+)?(?:\s+|$)/,'').replace(/^[!#]\s*/,'').replace(/\\?gamma|Γ|γ/i,'Γ');
        return {point,label:label.slice(0,40)};
    });
    check(ends.length>=2 && ends.length%2===0,'KPOINTS 的线段端点必须成对。');
    return {kind:'line',coordinates,count,ends};
}

export function bandPath(bands,path,structure) {
    const base={positions:Float64Array.from(bands.points,(_,i)=>i+1),gaps:bands.points.map(()=>true),ticks:[],
        axis:'k 点序号',kind:path?.kind==='grid' ? 'grid' : 'unknown',warning:'显示采样点，不连接未核对的路径。'};
    if (path?.kind!=='line') return base;
    if (!Number.isSafeInteger(path.count) || path.count<2 || !Array.isArray(path.ends) ||
        path.ends.length%2 || path.count*path.ends.length/2!==bands.points.length ||
        bands.nions && structure?.elements && structure.elements.length!==bands.nions)
        return {...base,warning:'KPOINTS、结构与 EIGENVAL 的记录数不匹配，已按采样点显示。'};
    const basis=reciprocal(structure?.cell);
    if (!basis) return {...base,warning:'需要可核对的 POSCAR 或 CONTCAR 来计算倒空间距离。'};
    const scale=2*Math.PI/structure?.scale;
    if (path.coordinates!=='r' && !Number.isFinite(scale)) return {...base,warning:'笛卡尔 KPOINTS 需要可识别的 POSCAR 缩放系数。'};
    const expected=[];
    for (let s=0;s<path.ends.length;s+=2) {
        const [a,b]=path.ends.slice(s,s+2);
        for (let i=0;i<path.count;i++) {
            const p=a.point.map((x,j)=>x+(b.point[j]-x)*i/(path.count-1));
            expected.push({position:path.coordinates==='r' ? cart(p,basis) : p.map(x=>x*scale),split:i===0,
                label:i===0 ? a.label : i===path.count-1 ? b.label : ''});
        }
    }
    const actual=bands.points.map(row=>cart(row.slice(0,3),basis));
    if (actual.length!==expected.length || actual.some((point,i)=>dist(point,expected[i].position)>8e-5))
        return {...base,warning:'KPOINTS 路径点与 EIGENVAL 坐标或数量不匹配，已按采样点显示。'};
    const positions=new Float64Array(actual.length),ticks=[];
    for (const [i,item] of expected.entries()) {
        if (i) positions[i]=positions[i-1]+(item.split ? 0 : dist(actual[i],actual[i-1]));
        if (!item.label) continue;
        const last=ticks.at(-1);
        if (last && close(last.x,positions[i])) {
            if (!last.label.split('|').includes(item.label)) last.label+='|'+item.label;
        } else ticks.push({x:positions[i],label:item.label});
    }
    const directions=[];
    for(let k=0;k<actual.length;k+=path.count){
        const last=k+path.count-1,delta=actual[last].map((v,i)=>v-actual[k][i]);
        const length=Math.hypot(...delta);
        directions.push({first:k+1,last:last+1,unit:length>1e-12?delta.map(x=>x/length):null,
            labels:[expected[k].label,expected[last].label]});
    }
    return {positions,ticks,directions,gaps:expected.map(row=>row.split),axis:'k 路径 (Å⁻¹)',kind:'line',warning:''};
}

// Some scalar EIGENVAL writers report occupations per spin state (one
// instead of two for a filled band). Only adopt that convention when the
// independently stated electron count agrees with the weighted occupancies.
export function fullOccupation(bands,noncollinear=false,weightedOnly=false){
    if(bands.spin===2||noncollinear)return 1;
    if(!(bands.electrons>0)||bands.source==='procar')return 2;
    const occ=bands.occupations[0];
    let total=0,weight=0,unit=0,all=true;
    for(let k=0;k<bands.nk;k++){
        const w=bands.points[k][3];
        if(!Number.isFinite(w)||w<0)return 2;
        if(weightedOnly&&w===0)continue;
        let charge=0;
        for(let i=k*bands.nb;i<(k+1)*bands.nb;i++){
            if(occ[i]>1.005||occ[i]<-.005)return 2;
            if(occ[i]>=.995)unit++;
            charge+=occ[i];
        }
        if(Math.abs(2*charge-bands.electrons)>1e-3)all=false;
        weight+=w;total+=w*charge;
    }
    if(!unit)return 2;
    const verified=weight>0?Math.abs(2*total/weight-bands.electrons)<=Math.max(.0005,2e-6*bands.nb):all;
    return verified?1:2;
}
export function observedGap(bands,path,{noncollinear=false,weightedOnly=false}={}) {
    const scope=path.kind==='line' ? '所绘 k 路径' : path.kind==='grid' ? '所采 k 点网格' : 'EIGENVAL 采样点';
    const full=fullOccupation(bands,noncollinear,weightedOnly), partialStarts=[];
    let valence,conduction,direct,partial,partialCount=0;
    for (let k=0;k<bands.nk;k++) {
        if(weightedOnly&&bands.points[k][3]===0)continue;
        let atValence,atConduction;
        for (let spin=0;spin<bands.spin;spin++) for (let b=0;b<bands.nb;b++) {
            const i=k*bands.nb+b, e=bands.energies[spin][i], occupation=bands.occupations[spin][i];
            const kind=occupancyKind(occupation,full);
            if (kind==='full') {
                if (!atValence || e>atValence.energy) atValence={energy:e,k:k+1,band:b+1,spin,occupation};
            } else if (kind==='empty') {
                if (!atConduction || e<atConduction.energy) atConduction={energy:e,k:k+1,band:b+1,spin,occupation};
            } else {
                if(partialCount%partialPageSize===0)partialStarts.push((k*bands.spin+spin)*bands.nb+b);
                partialCount++;
                partial ??= {energy:e,k:k+1,band:b+1,spin,occupation};
            }
        }
        if (atValence && (!valence || atValence.energy>valence.energy)) valence=atValence;
        if (atConduction && (!conduction || atConduction.energy<conduction.energy)) conduction=atConduction;
        if (atValence && atConduction) {
            const gap=atConduction.energy-atValence.energy;
            if (!direct || gap<direct.gap) direct={gap,valence:atValence,conduction:atConduction};
        }
    }
    if (partial) return {scope,partial,partialCount,partialStarts:Uint32Array.from(partialStarts),full,weightedOnly,
        status:'存在部分占据，无法仅凭这些数据可靠划分带边。'};
    if (!valence || !conduction) return {scope,status:'采样中缺少可区分的价带顶或导带底。'};
    const gap=conduction.energy-valence.energy;
    if (gap<=1e-5) return {scope,status:'已占据和空态能量未显示正的分隔。'};
    const sameK=bands.points[valence.k-1].slice(0,3).every((x,i)=>{
        const delta=x-bands.points[conduction.k-1][i];
        return Math.abs(delta-Math.round(delta))<=1e-5;
    });
    return {scope,gap,vbm:valence.energy,cbm:conduction.energy,vIndex:valence,cIndex:conduction,direct,
        kind:sameK || (direct && direct.gap-gap<=1e-5) ? 'direct' : 'indirect'};
}
export function dosChannel(dos,{kind,ions,orbital='tot'}) {
    if (kind==='total') return dos.density;
    if (kind==='integral') return dos.integrated;
    const {nions,energy,keys,spin,projected}=dos;
    check(projected,'DOSCAR 没有可用的投影数据。');
    const columns=keys.flatMap((key,i)=>matchOrbital(key,orbital) ? [i] : []);
    const selected=ions.length ? ions : Array.from({length:nions},(_,i)=>i+1);
    check(columns.length && selected.every(i=>positive(i,nions)),'所选原子或轨道在 DOSCAR 中不可用。');
    return Array.from({length:spin},(_,s)=>Float64Array.from(energy,(_,i)=>{
        let value=0;
        for (const ion of selected) for (const column of columns)
            value+=projected[((ion-1)*energy.length+i)*keys.length*spin+column*spin+s];
        return value;
    }));
}
