import {scanLines} from './md-stream.mjs';
import {elementSymbol} from './visual/elements.mjs';
import {coordinateTransform} from './geometry-edit.mjs';

const bohr=.529177210903;
const terms=text=>text.trim().split(/\s+/).filter(Boolean);
const finite=Number.isFinite;
const number=token=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[ed][+-]?\d+)?$/i.test(token ?? '') ? Number(token.replace(/[dD]/,'e')) : NaN;

// CP2K writes up to six E13.5 fields. A negative value can occupy the
// leading space. Only split a complete fixed-width grid row, never a header,
// a dataset ID or an arbitrary string of numbers joined by a minus sign.
const packedGridRow=/^(?:[ +\-]\d\.\d{5}[EeDd][+\-]\d{3}){1,6}$/;

export async function readCube({size,read,progress,signal,precise=false}) {
  const title=[], dimensions=[], vectors=[], atoms=[], datasetIds=[];
  let nAtoms,nFields=1,offset,scale,orbitalList=false,orbitalCount,values,used=0;
  await scanLines(size,(at,length)=>{signal?.throwIfAborted();return read(at,length);},(raw,_at,_end,line)=>{
    if (line<=2) {title.push(raw.trim());return;}
    const tokens=line>6 && atoms.length===nAtoms && !orbitalList && raw.length<=78 &&
      raw.length%13===0 && packedGridRow.test(raw) ? raw.match(/.{13}/g).map(field=>field.trim()) : terms(raw);
    if (line<=6) {
      const [n,...fields]=tokens.map(number);
      if (!Number.isSafeInteger(n) || !fields.slice(0,3).every(finite) || fields.length<3 ||
          fields.length>(line===3 ? 4 : 3)) throw Error('CUBE 第 '+line+' 行的原点或网格无效。');
      if (line===3) {
        nAtoms=Math.abs(n);orbitalList=n<0;
        offset=fields.slice(0,3);nFields=fields.length===4 ? fields[3] : 1;
        if (nAtoms>100000 || !Number.isSafeInteger(nFields) || nFields<1 || nFields>32)
          throw Error('CUBE 原子数或每格数据列超出支持范围。');
      } else {
        const factor=n<0 ? 1 : bohr;
        if (precise && Math.abs(n)>50000) throw Error('密度网格最多支持 2400 万点，每轴最多 5 万点。');
        if (!n || scale && factor!==scale) throw Error('CUBE 网格轴的单位标记不一致。');
        scale=factor;dimensions.push(Math.abs(n));vectors.push(fields.map(value=>value*scale));
      }
      return;
    }
    if (atoms.length<nAtoms) {
      const [z,charge,...position]=tokens.map(number);
      if (!Number.isSafeInteger(z) || z<0 || z>118 || !finite(charge) || position.length!==3 || !position.every(finite))
        throw Error('CUBE 第 '+line+' 行的原子坐标无效。');
      atoms.push({id:atoms.length+1,element:elementSymbol(z),...(precise?{z,nuclearCharge:charge}:{}),position:position.map(value=>value*scale)});
      return;
    }
    if (orbitalList) {
      if (orbitalCount===undefined) {
        orbitalCount=number(tokens.shift());
        if (!Number.isSafeInteger(orbitalCount) || orbitalCount<1 || orbitalCount>32 || nFields!==1 && nFields!==orbitalCount)
          throw Error('CUBE 轨道数据集数无效。');
        nFields=orbitalCount;
      }
      while (tokens.length && datasetIds.length<orbitalCount) {
        const id=number(tokens.shift());
        if (!Number.isSafeInteger(id) || datasetIds.includes(id)) throw Error('CUBE 轨道数据集编号无效。');
        datasetIds.push(id);
      }
      if (datasetIds.length<orbitalCount) return;
      orbitalList=false;
    }
    if (!values) {
      const count=dimensions.reduce((product,n)=>product*n,nFields);
      if (!Number.isSafeInteger(count) || count>24_000_000) throw Error('CUBE 单次最多 2400 万个标量，请减小输出网格。');
      values=precise ? new Float64Array(count) : new Float32Array(count);
    }
    for (const token of tokens) {
      const value=number(token);
      if (!finite(Math.fround(value)) || used===values.length) throw Error('CUBE 数据列、网格点数或数值无效。');
      values[used++]=value;
    }
  },progress);
  signal?.throwIfAborted();
  if (!values || used!==values.length || dimensions.length!==3 || atoms.length!==nAtoms)
    throw Error('CUBE 数据不完整，网格值数目与文件头不符。');
  const origin=offset.map(value=>value*scale);
  const cell=vectors.map((vector,axis)=>vector.map(value=>value*dimensions[axis]));
  coordinateTransform(cell);
  return {title:title.join(' · '),dimensions,vectors,origin,atoms,cell,values,nFields,datasetIds};
}

export function sameCubeGrid(first,second) {
  return first.dimensions.every((n,i)=>n===second.dimensions[i]) &&
    [first.origin,...first.vectors].every((vector,i)=>vector.every((value,j)=>Math.abs(value-[second.origin,...second.vectors][i][j])<=1e-6));
}

export function differenceCube(first,second,third) {
  if (![first,second,third].every(cube=>cube.nFields===1 && sameCubeGrid(first,cube)))
    throw Error('差分要求三个单标量 CUBE 的原点、轴矢量和网格点数一致。');
  const values=first.values.map((value,i)=>value-second.values[i]-third.values[i]);
  if (values.some(value=>!finite(value))) throw Error('差分中存在超范围网格值。');
  return {...first,title:'差分 A − B − C',values};
}

export function cubePoint(cube,indices) {
  return cube.origin.map((value,j)=>indices.reduce((sum,n,i)=>sum+n*cube.vectors[i][j],value));
}

export function cubeValue(cube,i,j,k,field) {
  const [,ny,nz]=cube.dimensions;
  return cube.values[((i*ny+j)*nz+k)*cube.nFields+field];
}

export function cubeRange(cube,field) {
  let min=Infinity,max=-Infinity;
  for (let i=field;i<cube.values.length;i+=cube.nFields) {
    min=Math.min(min,cube.values[i]);max=Math.max(max,cube.values[i]);
  }
  return [min,max];
}

const corners=[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]];
const tetrahedra=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];

export function cubeSurface(cube,field,levels,{limit=12000,resolution=44,colorGrid}={}) {
  const dims=cube.dimensions.map(n=>n-1);
  for (let stride=Math.max(1,Math.ceil(Math.max(...dims)/resolution));;stride++) {
    const faces=[];
    let full=false;
    for (let i=0;i<dims[0] && !full;i+=stride) for (let j=0;j<dims[1] && !full;j+=stride)
      for (let k=0;k<dims[2] && !full;k+=stride) {
        const nodes=corners.map(bits=>bits.map((bit,axis)=>Math.min([i,j,k][axis]+bit*stride,dims[axis])));
        const values=nodes.map(([a,b,c])=>cubeValue(cube,a,b,c,field));
        const low=Math.min(...values),high=Math.max(...values);
        let colors;
        for (const {value,color,opacity} of levels) {
          if (value<=low || value>high) continue;
          if (colorGrid && !colors) colors=nodes.map(([a,b,c])=>cubeValue(colorGrid,a,b,c,0));
          const cross=(a,b)=>{
            const f=(value-values[a])/(values[b]-values[a]);
            return {position:cubePoint(cube,nodes[a].map((n,axis)=>n+f*(nodes[b][axis]-n))),
              scalar:colors ? colors[a]+f*(colors[b]-colors[a]) : 0};
          };
          const face=vertices=>({points:vertices.map(vertex=>vertex.position),color,opacity,value,
            ...(colorGrid && {scalar:vertices.reduce((sum,vertex)=>sum+vertex.scalar,0)/3})});
          for (const tet of tetrahedra) {
            let above=tet.filter(n=>values[n]>=value), below=tet.filter(n=>values[n]<value);
            if (!above.length || !below.length) continue;
            if (above.length>below.length) [above,below]=[below,above];
            if (above.length===1) faces.push(face(below.map(n=>cross(above[0],n))));
            else {
              const [a,b]=above,[c,d]=below;
              const p=cross(a,c),q=cross(a,d),r=cross(b,d),s=cross(b,c);
              faces.push(face([p,q,r]),face([p,r,s]));
            }
          }
          if (faces.length>limit) {full=true;break;}
        }
      }
    if (!full) return {faces,stride};
    if (stride>=Math.max(...dims)) throw Error('等值面片数上限太低。');
  }
}

export function cubeSlice(cube,field,axis,index) {
  const [u,v]=[0,1,2].filter(i=>i!==axis);
  const width=cube.dimensions[u],height=cube.dimensions[v],values=cube.values instanceof Float64Array?new Float64Array(width*height):new Float32Array(width*height);
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const xyz=[];xyz[axis]=index;xyz[u]=x;xyz[v]=y;
    values[y*width+x]=cubeValue(cube,...xyz,field);
  }
  return {u,v,width,height,values};
}
