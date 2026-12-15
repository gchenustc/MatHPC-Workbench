import {scanLines} from './md-stream.mjs';
import {parseVasp} from './vasp.mjs';

const real=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const integer=/^\d+$/;
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const wrap=x=>x-Math.floor(x);
const clean=value=>String(value ?? '').replace(/[\t\r\n]/g,' ');
const dec=value=>Number.isFinite(value) ? Number(value.toPrecision(13)) : '';

export async function parseLocpot({size,read,progress,noncollinear=false}) {
    if (noncollinear) throw Error('此文件为非共线计算。VASP 5.4.4 的多分量 LOCPOT 需核对格式后才能用于真空对齐。');
    if (!Number.isSafeInteger(size) || size<1 || size>2*1073741824) throw Error('LOCPOT 为空或超过 2 GiB 的读取上限。');
    const header=[],stop=Symbol(),blocks=[];
    let logical=0,atoms,mode=false,remaining,geometry,grid,total,used=0,sums;
    const dimensions=row=>row.length===3 && row.every(value=>integer.test(value) && Number(value)>0);
    function accept(line) {
        const code=line.replace(/[!#].*$/,'').trim();
        const fields=code ? code.split(/\s+/) : [];
        if (!geometry) {
            header.push(line);
            if (header.length>100050) throw Error('LOCPOT 结构头超出工作台容量。');
            if (header.length===1 || !fields.length) return;
            logical++;
            if (logical<5) return;
            if (atoms===undefined) {
                if (logical===5 && !integer.test(fields[0])) return;
                if (!fields.every(value=>integer.test(value))) throw Error('LOCPOT 结构头的原子计数无效。');
                atoms=fields.reduce((sum,value)=>sum+Number(value),0);
                if (!Number.isSafeInteger(atoms) || atoms<1 || atoms>100000) throw Error('LOCPOT 结构原子数无效。');
                return;
            }
            if (!mode) {
                if (/^s/i.test(fields[0])) return;
                if (!/^[dck]/i.test(fields[0])) throw Error('LOCPOT 结构坐标类型无效。');
                mode=true;remaining=atoms;return;
            }
            if (--remaining===0) geometry=parseVasp(header.join('\n')).getFrame(0);
            return;
        }
        if (!fields.length) return;
        if (!sums) {
            if (blocks.length && (!dimensions(fields) || fields.some((value,i)=>Number(value)!==grid[i]))) throw stop;
            if (!dimensions(fields)) throw Error('LOCPOT 缺少三维网格尺寸。');
            if (blocks.length===2) throw Error('检测到多分量 LOCPOT，请核对非共线计算的输出格式。');
            grid=fields.map(Number);
            total=grid.reduce((product,n)=>product*n,1);
            if (grid.some(n=>n>50000) || !Number.isSafeInteger(total) || total>80000000)
                throw Error('LOCPOT 网格超过 8000 万体素的分析上限。');
            sums=grid.map(n=>new Float64Array(n));used=0;return;
        }
        if (used+fields.length>total) throw Error('LOCPOT 网格数据数量与尺寸不符。');
        for (const field of fields) {
            const value=real.test(field) ? Number(field.replace(/[dD]/g,'e')) : NaN;
            if (!Number.isFinite(value)) throw Error('LOCPOT 网格出现无效数值。');
            const i=used%grid[0],j=Math.floor(used/grid[0])%grid[1],k=Math.floor(used/(grid[0]*grid[1]));
            sums[0][i]+=value;sums[1][j]+=value;sums[2][k]+=value;used++;
        }
        if (used===total) {blocks.push(sums);sums=undefined;}
    }
    try {await scanLines(size,read,accept,progress);}
    catch (error) {if (error!==stop) throw error;}
    if (!geometry || !blocks.length || sums) throw Error('LOCPOT 文件在网格写完之前截断。');
    const cell=geometry.cell, normals=cell.map((_,axis)=>cross(cell[(axis+1)%3],cell[(axis+2)%3]));
    const volume=dot(cell[0],normals[0]);
    const positions=geometry.atoms.map(atom=>atom.position),elements=geometry.atoms.map(atom=>atom.element);
    const axes=grid.map((n,axis)=>{
        const length=Math.abs(volume)/Math.hypot(...normals[axis]), divisor=total/n*blocks.length;
        return {length,x:Float64Array.from({length:n},(_,i)=>i*length/n),
            potential:Float64Array.from({length:n},(_,i)=>blocks.reduce((sum,block)=>sum+block[axis][i],0)/divisor),
            spinSpread:blocks.length===2 ? Float64Array.from({length:n},(_,i)=>
                Math.abs(blocks[0][axis][i]-blocks[1][axis][i])/(total/n)) : undefined,
            atoms:positions.map(position=>wrap(dot(position,normals[axis])/volume))};
    });
    return {grid,blocks:blocks.length,axes,structure:{cell,positions,elements}};
}

function plateau(points,tolerance,minWidth,length) {
    let best,lo=0,minimum=[],maximum=[],minAt=0,maxAt=0;
    for (const [hi,point] of points.entries()) {
        while (minimum.length>minAt && points[minimum.at(-1)].v>=point.v) minimum.pop();
        while (maximum.length>maxAt && points[maximum.at(-1)].v<=point.v) maximum.pop();
        minimum.push(hi);maximum.push(hi);
        while (points[maximum[maxAt]].v-points[minimum[minAt]].v>tolerance) {
            if (minimum[minAt]===lo) minAt++;
            if (maximum[maxAt]===lo) maxAt++;
            lo++;
        }
        const width=(point.f-points[lo].f)*length, spread=points[maximum[maxAt]].v-points[minimum[minAt]].v;
        if (hi-lo>=2 && width+1e-9>=minWidth && (!best || width>best.width+1e-8 || Math.abs(width-best.width)<=1e-8 && spread<best.spread))
            best={lo,hi,width,spread};
    }
    if (!best) return undefined;
    const selected=points.slice(best.lo,best.hi+1);
    return {...best,indices:selected.map(point=>point.i),start:selected[0].x,end:selected.at(-1).x,
        level:selected.reduce((sum,point)=>sum+point.v,0)/selected.length};
}

export function vacuumGap(axis) {
    const atoms=[...axis.atoms].sort((a,b)=>a-b);
    let gap;
    for (const [i,start] of atoms.entries()) {
        const end=atoms[i+1] ?? atoms[0]+1, width=end-start;
        if (!gap || width>gap.width) gap={start,width};
    }
    return gap;
}

// The midpoint belongs to the negative side. Allow only round-off in the
// wrapped fractional coordinate so e.g. 0 and 1 period classify identically.
const fractionEps=8*Number.EPSILON;
const halfGap=gap=>gap.width/2-fractionEps;

export function vacuumSurfaces(axis,{tolerance=.05,minWidth=2,gap=vacuumGap(axis)}={}) {
    const {length,x,potential,spinSpread}=axis;
    if (!gap || gap.width*length<2*minWidth+1.6)
        return {reason:'所选法向的最大无原子区间不足以核对两侧真空平台。',gap:gap?.width*length,surfaces:[]};
    const margin=Math.min(.8/length,gap.width/8),mid=halfGap(gap);
    const points=Array.from(x,(distance,i)=>({x:distance,i,v:potential[i],f:wrap(distance/length-gap.start)}))
        .sort((a,b)=>a.f-b.f);
    const sides=[['+ 法向',margin,mid],['− 法向',mid,gap.width-margin]];
    const surfaces=sides.map(([label,lo,hi],i)=>{
        const match=plateau(points.filter(point=>point.f>=lo && point.f<hi),tolerance,minWidth,length);
        const verified=match && !match.indices.some(index=>(spinSpread?.[index] || 0)>tolerance);
        return {label,side:i?'minus':'plus',...(verified ? match : undefined)};
    });
    return {gap:gap.width*length,surfaces,reason:surfaces.some(row=>!Number.isFinite(row.level)) ? '部分表面未找到足够平坦的真空平台。' : ''};
}

export function manualVacuumWindow(axis,range,side,{tolerance=.05,minWidth=2,gap=vacuumGap(axis)}={}) {
    const label=side==='minus' ? '− 法向' : '+ 法向';
    const [lo,hi]=range,base={side,label,manual:true,bounds:[lo,hi]};
    if (![lo,hi].every(Number.isFinite) || lo<0 || hi>axis.length || !(hi>lo))
        return {...base,reason:'请在图表范围内指定递增的上下限。'};
    const {x,potential,spinSpread,length}=axis;
    const indices=[],margin=gap ? Math.min(.8/length,gap.width/8) : 0;
    // Unwrap the complete requested range from the gap start. Testing samples
    // alone can miss a midpoint crossed between a bound and the first grid point.
    const first=gap ? wrap(lo/length-gap.start) : NaN,last=first+(hi-lo)/length;
    const mid=gap ? halfGap(gap) : NaN;
    let sameSide=!!gap && (side==='plus' ? last<=gap.width/2+fractionEps : side==='minus' && first>=mid);
    let inside=!!gap && last<=gap.width+fractionEps;
    let minimum=Infinity,maximum=-Infinity,split=false,sx=0,sy=0,sxx=0,sxy=0,origin;
    for (let i=0;i<x.length;i++) {
        if (x[i]<lo-1e-9) continue;
        if (x[i]>hi+1e-9) break;
        const f=gap ? wrap(x[i]/length-gap.start) : 0,dx=x[i]-lo,y=potential[i];
        origin ??=y;
        const dy=y-origin;
        inside &&=f>=margin && f<=gap.width-margin;
        sameSide &&=side==='plus' ? f<mid : f>=mid;
        split ||= (spinSpread?.[i] || 0)>tolerance;
        indices.push(i);minimum=Math.min(minimum,y);maximum=Math.max(maximum,y);
        sx+=dx;sy+=dy;sxx+=dx*dx;sxy+=dx*dy;
    }
    const n=indices.length,start=x[indices[0]],end=x[indices.at(-1)],width=end-start,spread=maximum-minimum;
    const average=n ? origin+sy/n : undefined,variance=n*sxx-sx*sx;
    const slope=variance>0 ? (n*sxy-sx*sy)/variance : undefined;
    const reason=n<3 || width+1e-8<minWidth ? '实际采样未达到最短平台长度。' :
        !inside ? '选区接近原子层或超出无原子区间。' :
        !sameSide ? '选区不在所选法向对应的半个真空间隙内，请核对表面和选区。' :
        split ? '选区的两自旋势差超出允许值。' :
        spread>tolerance ? '选区峰谷差超出允许值。' : '';
    return {...base,indices,start,end,width,spread,average,slope,reason,level:reason ? undefined : average};
}

export function vacuumDat(result) {
    const {data,axisNumber,surfaces,path,fermi,fermiSource}=result, axis=data.axes[axisNumber];
    const notes=['# LOCPOT='+clean(path)+'; axis='+['a','b','c'][axisNumber]+'; grid='+data.grid.join('x')+'; blocks='+data.blocks,
        '# E_F_eV='+dec(fermi)+'; source='+clean(fermiSource),
        ...surfaces.map(row=>'# vacuum_'+row.side+'_eV='+dec(row.level)+'; work_function_eV='+dec(row.level-fermi)+
            '; start_A='+dec(row.start)+'; end_A='+dec(row.end)+'; width_A='+dec(row.width)+
            '; mode='+(row.manual ? 'manual' : 'auto')+(row.manual ? '; selected_A='+row.bounds.map(dec).join(',')+
                '; average_eV='+dec(row.average)+'; spread_eV='+dec(row.spread)+'; slope_eV_A='+dec(row.slope)+
                (row.reason ? '; status='+clean(row.reason) : '') : '')),
        'distance_A\tplanar_potential_eV\tpotential_minus_fermi_eV\tvacuum_side'];
    const side=new Map(surfaces.flatMap(row=>Number.isFinite(row.level) ? (row.indices || []).map(i=>[i,row.side]) : []));
    for (const [i,x] of axis.x.entries()) notes.push([x,axis.potential[i],dec(axis.potential[i]-fermi),side.get(i) || ''].join('\t'));
    return notes.join('\n')+'\n';
}
