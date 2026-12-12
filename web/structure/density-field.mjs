import {scanLines} from './md-stream.mjs';
import {parseVasp} from './vasp.mjs';
import {readCube,sameCubeGrid} from './cube-field.mjs';
import {elementSymbol} from './visual/elements.mjs';

const bohr=.529177210903;
const symbols=Array.from({length:119},(_,z)=>elementSymbol(z));
const knownElements=new Set(symbols.slice(1));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const volume=cell=>Math.abs(dot(cell[0],cross(cell[1],cell[2])));
const real=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const uint=/^\d+$/;
const error=code=>{throw Error(code);};
export const isChargeFile=name=>/^(?:CHGCAR|CHG)(?:[._-].+)?$/i.test(String(name).split('/').at(-1)) &&
    !/\.(?:gz|xz|bz2|zst|zip|cub|cube)$/i.test(name);
export const isVolumeFile=name=>isChargeFile(name) || /\.(?:cube|cub)$/i.test(name);

// VASP's first grid is the total density times cell volume. Its a index
// varies fastest. Our CUBE renderer expects c fastest and positions in Å.
// Augmentation and magnetization blocks must never enter the scalar field.
export async function readChgcar({size,read,progress,signal}){
    if(!Number.isSafeInteger(size) || size<1 || size>2*1073741824)error('CHGCAR 为空或超过 2 GiB。');
    const header=[],endGrid=Symbol();
    let logical=0,atoms,mode=false,remaining,frame,dimensions,used=0,values,vol;
    function accept(line,at){
        const code=line.replace(/[!#].*$/,'').trim();
        const fields=code?code.split(/\s+/):[];
        if(!frame){
            if(at>32*1024*1024 || header.length>100100)error('CHGCAR 结构头超出容量。');
            header.push(line);
            if(header.length===1 || !fields.length)return;
            if(++logical<5)return;
            if(atoms===undefined){
                if(logical===5 && !uint.test(fields[0]))return;
                atoms=fields.reduce((n,s)=>n+Number(s),0);
                if(!fields.every(s=>uint.test(s)) || !Number.isSafeInteger(atoms) || atoms<1 || atoms>100000)
                    error('CHGCAR 原子计数无效。');
                return;
            }
            if(!mode){
                if(/^s/i.test(fields[0]))return;
                if(!/^[dck]/i.test(fields[0]))error('CHGCAR 坐标类型无效。');
                mode=true;remaining=atoms;return;
            }
            if(--remaining===0){
                frame=parseVasp(header.join('\n')+'\n').getFrame(0);
                header.length=0;
                vol=volume(frame.cell);
                if(!(vol>0 && Number.isFinite(vol)))error('CHGCAR 晶胞体积无效。');
            }
            return;
        }
        if(!fields.length)return;
        if(!values){
            if(fields.length!==3 || !fields.every(t=>uint.test(t) && +t>0))error('CHGCAR 缺少三维网格尺寸。');
            dimensions=fields.map(Number);
            const count=dimensions.reduce((a,n)=>a*n,1);
            if(dimensions.some(n=>n>50000) || !Number.isSafeInteger(count) || count>24000000)
                error('密度网格最多支持 2400 万点，每轴最多 5 万点。');
            values=new Float64Array(count);return;
        }
        const [nx,ny,nz]=dimensions;
        if(used+fields.length>values.length)error('CHGCAR 网格数据多于声明值。');
        for(const token of fields){
            const number=real.test(token)?Number(token.replace(/[dD]/,'e'))/vol:NaN;
            if(!Number.isFinite(number))error('CHGCAR 网格出现无效数值。');
            const x=used%nx,y=Math.floor(used/nx)%ny,z=Math.floor(used/(nx*ny));
            values[(x*ny+y)*nz+z]=number;
            used++;
        }
        if(used===values.length)throw endGrid;
    }
    try{await scanLines(size,async(at,n)=>{signal?.throwIfAborted();return read(at,n);},accept,progress);}
    catch(e){if(e!==endGrid)throw e;}
    signal?.throwIfAborted();
    if(!values || used!==values.length)error('CHGCAR 首个总密度网格不完整。');
    const cell=frame.cell,vectors=cell.map((v,i)=>v.map(n=>n/dimensions[i]));
    return {kind:'chgcar',title:'CHGCAR',dimensions,vectors,origin:[0,0,0],cell,atoms:frame.atoms,
        nFields:1,datasetIds:[],values,unit:'angstrom'};
}

export async function readScalarField(args){
    if(args.kind==='chgcar')return readChgcar(args);
    const cube=await readCube({...args,precise:true});
    return {...cube,kind:'cube'};
}

const nextTask=()=>new Promise(r=>setTimeout(r,0));
function scalar(data,unit){
    if(data?.nFields!==1 || data.datasetIds?.length || data.values.length!==data.dimensions.reduce((a,n)=>a*n,1))
        error('差分只接受单列总电子密度。请勿选择轨道数据集或自旋分量。');
    const u=data.unit || unit;
    if(!['bohr','angstrom'].includes(u))error('请确认每份 CUBE 文件的密度单位。');
    if(data.kind==='cube' && /(?:\b(?:electron density difference|molecular orbital|spin[\s_-]*density|ELF|electrostatic potential|V_HARTREE|RDG|IGMH)\b)/i.test(data.title))
        error('该 CUBE 标记为轨道、自旋或其他物理场，不能当作总电子密度相减。');
    return u==='bohr'?1/bohr**3:1;
}
function checkGrid(a,b){
    if(!sameCubeGrid(a,b) || a.cell.some((v,i)=>v.some((n,j)=>Math.abs(n-b.cell[i][j])>2e-5+2e-6*Math.abs(n))))
        error('网格不匹配。请核对点数、晶胞、原点和轴顺序，差分不会自动插值。');
}
// Process one fragment at a time so A is the only source retained alongside
// the difference. The user must confirm that these are number densities.
export async function densityDifference(first,fragments,{units=[],signal,progress}={}){
    if(![1,2].includes(fragments.length))error('请选择一个或两个待减密度文件。');
    const n=first.values.length,mult=scalar(first,units[0]);
    if(n>24000000)error('密度网格最多支持 2400 万点，每轴最多 5 万点。');
    const values=new Float64Array(n),contributions=[];
    const voxel=volume(first.cell)/n;
    if(!(voxel>0 && Number.isFinite(voxel)))error('差分网格体积无效。');
    const totals=new Map();
    let identified=true;
    async function apply(data,index){
        signal?.throwIfAborted();
        checkGrid(first,data);
        const scale=index===0?mult:scalar(data,units[index]),sign=index===0?1:-1;
        let sum=0,compensation=0;
        for(const atom of data.atoms){
            if(!atom.element || !knownElements.has(atom.element))identified=false;
            totals.set(atom.element,(totals.get(atom.element)||0)+sign);
        }
        for(let start=0;start<n;start+=262144){
            signal?.throwIfAborted();
            const end=Math.min(n,start+262144);
            for(let i=start;i<end;i++){
                const x=data.values[i]*scale;
                const y=x-compensation,t=sum+y;compensation=(t-sum)-y;sum=t;
                values[i]+=sign*x;
                if(!Number.isFinite(values[i]))error('差分中存在超范围网格值。');
            }
            progress?.(index,end/n);
            if(end<n)await nextTask();
        }
        if(!Number.isFinite(sum*voxel))error('积分数值超出范围。');
        contributions.push({electrons:sum*voxel,atoms:data.atoms.length,format:data.kind,unit:data.unit || units[index]});
    }
    await apply(first,0);
    for(const [i,fragment] of fragments.entries()){
        signal?.throwIfAborted();
        await apply(typeof fragment==='function'?await fragment():fragment,i+1);
    }
    return {...first,kind:'difference',unit:'angstrom',values,contributions,
        composition:identified?[...totals.values()].every(n=>n===0):null,
        title:fragments.length===2?'Δn = A − B − C':'Δn = A − B'};
}

export function planeProfile(data,axis,unit){
    if(![0,1,2].includes(axis))throw Error('Invalid profile axis');
    const multiplier=scalar(data,unit);
    const [nx,ny,nz]=data.dimensions,n=data.dimensions[axis];
    const area=Math.hypot(...cross(data.cell[(axis+1)%3],data.cell[(axis+2)%3]));
    const dv=volume(data.cell)/data.values.length,dx=dv*data.values.length/(area*n);
    if(!(dx>0 && Number.isFinite(dx)))error('差分网格体积无效。');
    const mean=new Float64Array(n),x=new Float64Array(n),cumulative=new Float64Array(n);
    let positive=0,negative=0,index=0;
    for(let i=0;i<nx;i++)for(let j=0;j<ny;j++)for(let k=0;k<nz;k++){
        const value=data.values[index++]*multiplier;
        if(value>=0)positive+=value;else negative+=value;
        mean[axis===0?i:axis===1?j:k]+=value;
    }
    let total=0;
    for(let i=0;i<n;i++){
        total+=mean[i]*dv;cumulative[i]=total;mean[i]*=n/data.values.length;x[i]=i*dx;
    }
    return {x,mean,cumulative,dx,area,axis,positive:positive*dv,negative:negative*dv,total};
}

export function densityDat(data,profile,names=[]){
    const {axis,area,dx,x,mean,cumulative,total,positive,negative}=profile;
    const label='abc'[axis];
    const numbers=v=>v.map(n=>Number(n).toPrecision(13)).join('\t');
    const rows=['# MatHPC | '+data.title+' | normal to constant-'+label+' planes | distance from grid origin',
        '# grid '+data.dimensions.join(' ')+' | area_A2 '+area+' | thickness_A '+dx,
        '# net_electrons '+total+' | positive '+positive+' | negative '+negative,
        ...data.contributions.map((c,i)=>'# '+String.fromCharCode(65+i)+' '+String(names[i]||'').split(/[\\/]/).at(-1).replace(/[\r\n\t]/g,' ')+
            ' | unit '+(c.unit==='bohr'?'bohr^-3':'A^-3')+' | electrons '+c.electrons),
        '# layer\tdistance_A\tdelta_n_A^-3\tcumulative_electrons'];
    for(let i=0;i<x.length;i++)rows.push((i+1)+'\t'+numbers([x[i],mean[i],cumulative[i]]));
    return rows.join('\n')+'\n';
}

// CUBE uses bohr for coordinates and bohr^-3 for electron density. This
// visualization export contains neither PAW occupancies nor restart metadata.
export async function densityCube(data,{signal,progress}={}){
    if(data.kind!=='difference' || data.unit!=='angstrom')error('请先计算差分。');
    const vector=v=>v.map(x=>(x/bohr).toFixed(10)).join(' ');
    const lines=['MatHPC electron density difference (bohr^-3)','OUTER LOOP: X, MIDDLE LOOP: Y, INNER LOOP: Z',
        data.atoms.length+' '+vector(data.origin),...data.vectors.map((v,i)=>data.dimensions[i]+' '+vector(v))];
    for(const atom of data.atoms){
        const z=atom.z??symbols.indexOf(atom.element);
        if(!(z>=1 && z<=118 || atom.z===0))error('请先补全元素，才能导出差分 CUBE。');
        lines.push(z+' '+(atom.nuclearCharge??z)+' '+vector(atom.position));
    }
    let parts=[lines.join('\n')+'\n'],length=parts[0].length;
    const nz=data.dimensions[2];
    for(let start=0;start<data.values.length;start+=65536){
        signal?.throwIfAborted();
        let chunk='';
        for(let i=start;i<Math.min(start+65536,data.values.length);i++){
            const value=data.values[i]*(bohr**3);
            chunk+=(value<0?' ':'  ')+value.toExponential(9);
            if((i+1)%nz===0 || i%nz%6===5)chunk+='\n';
        }
        length+=chunk.length;
        if(length>64*1024*1024)error('差分 CUBE 超过 64 MiB，请导出平面平均数据或缩小网格。');
        parts.push(chunk);progress?.(Math.min(start+65536,data.values.length),data.values.length);
        await nextTask();
    }
    return parts.join('');
}
