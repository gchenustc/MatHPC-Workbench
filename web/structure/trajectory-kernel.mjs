import {tiltedCellSlabs} from './geometry-edit.mjs';
import {scanInput} from './trajectory-scan-input.mjs';

// Bound the scratch space independently of trajectory length and site count.
// Each scan owns an instance. Concurrent scans may share only compiled code.
let compiled;
export async function createDistanceKernel(){
    const {wasmBytes}=await import('./trajectory-kernel-bytes.mjs');
    if(!compiled){
        const bytes=Uint8Array.from(atob(wasmBytes),c=>c.charCodeAt(0));
        compiled=WebAssembly.compile(bytes).catch(error=>{compiled=undefined;throw error;});
    }
    const {exports:lib}=new WebAssembly.Instance(await compiled);
    const capacity=lib.capacity();
    if(capacity!==8192)throw Error('Unexpected trajectory kernel capacity');
    const xyz=new Float64Array(lib.memory.buffer,lib.deltas(),capacity*3);
    const bands=new Uint8Array(lib.memory.buffer,lib.bands(),capacity);
    const rdfCodes=new Uint32Array(lib.memory.buffer,lib.rdf_codes(),capacity);
    return {capacity,xyz,bands,rdfCodes,
        lagSums:n=>Number.isInteger(n) && n>=2 && n<=capacity && !(n&(n-1)) && lib.lag_sums(n)===n,
        localStrain:n=>Number.isInteger(n) && n>=3 && n<=120 ? lib.fit_strain(n) : 0,
        localOrder:(n,cutoff)=>Number.isInteger(n) && n>=1 && n<=120 ? lib.local_order(n,cutoff) : -1,
        tiltedContacts:(n,mask)=>{
            if(!Number.isInteger(n) || n<0 || n>6138 || !Number.isInteger(mask) || mask<1 || mask>7)return null;
            const count=lib.tilted_contacts(n,mask);
            return count<0 ? null : rdfCodes.subarray(0,count);
        },
        contacts:(n,box)=>{
            const count=lib.contact_candidates(n,box[0],box[1],box[2]);
            return count<0 ? null : rdfCodes.subarray(0,count);
        },
        classify:(n,box,inner,outer)=>lib.classify(n,box[0],box[1],box[2],inner,outer)===n,
        motionShifts:(n,mask,radius)=>Number.isInteger(n) && n>0 && n<=capacity-slabWords/3 &&
            Number.isInteger(mask) && mask>=1 && mask<=7 && lib.motion_shifts(n,mask,radius)===n,
        tiltedClassify:(n,mask,inner,outer)=>Number.isInteger(n) && n>0 && n<=capacity-slabWords/3 &&
            Number.isInteger(mask) && mask>=1 && mask<=7 && lib.tilted_classify(n,mask,inner,outer)===n,
        tiltedRdfBins:(rows,cols,diagonal,mask,bins,range,cutoff,guard)=>
            lib.tilted_rdf_bins(rows,cols,diagonal,mask,bins,range,cutoff,guard),
        rdfBins:(rows,cols,diagonal,box,bins,range,cutoff,guard)=>
            lib.rdf_bins(rows,cols,diagonal,box[0],box[1],box[2],bins,range,cutoff,guard)};
}

// A rejected import or an unavailable Wasm runtime only disables acceleration.
// Cancellation still belongs to the caller and must never start a fallback scan.
export async function tryDistanceKernel(load,signal){
    try{
        const kernel=await scanInput(signal,load);
        signal?.throwIfAborted();
        if(Number.isSafeInteger(kernel?.capacity) && kernel.capacity>0 &&
            kernel.bands?.length>=kernel.capacity && kernel.xyz?.length>=3*kernel.capacity &&
            typeof kernel.classify==='function')return kernel;
    }catch{signal?.throwIfAborted();}
}

// Scalar period lengths apply only to periodic rows aligned with their axes.
// Nonperiodic directions require no vectors, even for mixed boundaries.
export function distanceBox(cell,axes){
    const sides=[0,0,0];
    let low=Infinity,high=0;
    for(let i=0;i<3;i++)if(axes[i]){
        const v=cell?.[i];
        if(!Array.isArray(v)||v.length!==3||v[(i+1)%3]!==0||v[(i+2)%3]!==0)return;
        const side=Math.abs(v[i]);
        if(!Number.isFinite(v[i])||side<1e-90||side>1e90)return;
        sides[i]=side;low=Math.min(low,side);high=Math.max(high,side);
    }
    if(high<=low*1e6)return sides;
}

// One shared header layout for tilted contacts and RDF tiles. Coordinates
// start at double 24. The reciprocal transform is computed once per frame.
export const slabWords=24;
export function tiltedHeader(cell,axes){
    const mask=(axes[0]?1:0)|(axes[1]?2:0)|(axes[2]?4:0);
    if(!mask)return;
    const slabs=tiltedCellSlabs(cell);
    if(!slabs || slabs.scale<1e-90 || slabs.scale>1e90)return;
    return {mask,scale:slabs.scale,write(xyz){
        xyz.set(slabs.inverse.flat(),0);
        xyz.set(cell.flat(),9);
        xyz.set(slabs.lengths,18);
        xyz[21]=slabs.scale;
    }};
}

// One private kernel per scan. For displacements shorter than half every
// periodic cell height there is at most one image, including in a skew cell.
// A shift is a proposal only: recheck its length against the original data.
export function motionBatch(kernel,cell,axes){
    if(typeof kernel?.motionShifts!=='function' || !(kernel.xyz instanceof Float64Array) ||
        !(kernel.bands instanceof Uint8Array))return;
    const capacity=kernel.capacity-slabWords/3,header=tiltedHeader(cell,axes);
    if(!header || capacity<=0)return;
    const {xyz,bands}=kernel;
    header.write(xyz);
    const maxRow=Math.max(...axes.map((on,j)=>on?xyz[18+j]:0));
    const radius=(.5-1e-8)*header.scale/maxRow,limit=radius*radius;
    if(!(radius>=1e-90 && radius<=1e90))return;
    let ready=false,classified=0;
    function classify(n){
        try{
            bands.fill(255,0,n);
            if(!kernel.motionShifts(n,header.mask,radius))return;
            // A short write, reserved code or translation along a fixed
            // axis invalidates the complete tile before any step is used.
            for(let i=0;i<n;i++){
                const bits=bands[i];
                if(bits===0 || bits===64)continue;
                if(bits>42)return;
                for(let j=0;j<3;j++){
                    const code=(bits>>>(2*j))&3;
                    if(code===3 || (code && !axes[j]))return;
                }
            }
            ready=true;
        }catch{ /* No certified translations for this tile. */ }
    }
    return {
        capacity,
        get classified(){return classified;},
        prepare(atoms,lookup,start,end){
            ready=false;
            for(let j=start,k=slabWords;j<end;j++){
                const atom=atoms[j],point=lookup(atom)?.position;
                if(!Array.isArray(point))return;
                for(let a=0;a<3;a++){
                    if(!Number.isFinite(point[a]))return;
                    xyz[k++]=point[a]-atom.previous[a];
                }
            }
            classify(end-start);
        },
        prepareDeltas(deltas){
            ready=false;
            if(deltas.length>capacity)return;
            let k=slabWords;
            for(const d of deltas){xyz[k++]=d[0];xyz[k++]=d[1];xyz[k++]=d[2];}
            classify(deltas.length);
        },
        step(delta,index){
            if(!ready || bands[index]===64)return;
            let x=delta[0],y=delta[1],z=delta[2];
            for(let bits=bands[index],j=0;bits;bits>>>=2,j++){
                const code=bits&3;
                if(!code)continue;
                const sign=code===1?-1:1;
                x+=sign*cell[j][0];
                y+=sign*cell[j][1];
                z+=sign*cell[j][2];
            }
            if(!(x*x+y*y+z*z<limit))return;
            classified++;
            return bands[index]===0 ? delta : [x,y,z];
        }
    };
}

// Only reject pairs the bounded filter proves too far apart. Replay the
// surviving original indices in input order: downstream ring traversal and
// changes between frames must see exactly the same periodic multigraph.
export function contactBatch(kernel,cell,axes,atoms,visit,onSingle,metrics){
    const n=atoms.length;
    if(n<64 || typeof kernel?.contacts!=='function' || !(kernel.xyz instanceof Float64Array) ||
        kernel.xyz.length<4)return;
    const {xyz}=kernel,box=distanceBox(cell,axes);
    const start=box?0:slabWords;
    let mask;
    if(!box){
        if(typeof kernel.tiltedContacts!=='function' || xyz.length<start+4)return;
        const header=tiltedHeader(cell,axes);
        if(!header)return;
        mask=header.mask;
        header.write(xyz);
    }
    // Diagonal codes use positive Cartesian periods. Tilted codes use
    // signed lattice shifts directly. Apply rows in the enumeration order.
    function single(i,j,bits){
        const a=atoms[i].position,b=atoms[j].position;
        const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],shift=[0,0,0];
        for(let k=0;bits;k++,bits>>>=2){
            const code=bits&3;
            if(!code)continue;
            const sign=code===1?-1:1;
            if(box){
                shift[k]=cell[k][k]<0?-sign:sign;
                d[k]+=box[k]*sign;
            }else{
                shift[k]=sign;
                for(let a=0;a<3;a++)d[a]+=sign*cell[k][a];
            }
        }
        onSingle(i,j,d,shift);
    }
    const size=Math.min(6144-start/4,Math.floor((xyz.length-start)/4));
    const ids=new Uint32Array(2*size);
    const forbidden=(axes[0]?0:3)|(axes[1]?0:12)|(axes[2]?0:48);
    let count=0;
    function flush(){
        if(!count)return;
        let survivors=null;
        if(kernel){
            try{
                const found=box?kernel.contacts(count,box):kernel.tiltedContacts(count,mask);
                if(found instanceof Uint32Array && found.length<=count){
                    let previous=-1;
                    for(const code of found){
                        const index=code&8191, shift=code>>>14;
                        if(index<=previous || index>=count || shift>42 || (shift&forbidden) || (shift && !(code&8192)) ||
                            (shift&3)===3 || (shift&12)===12 || (shift&48)===48)throw RangeError('Invalid contact record');
                        previous=index;
                    }
                    survivors=found;
                }
            }catch{ /* A trap or malformed block must never lose an edge. */ }
            if(!survivors)kernel=null;
        }
        if(survivors && metrics){
            metrics.tested+=count;
            metrics.rejected+=count-survivors.length;
        }
        const length=survivors?.length??count;
        for(let k=0;k<length;k++){
            const code=survivors?survivors[k]:k;
            const id=2*(code&8191),i=ids[id],j=ids[id+1];
            if(code&8192){
                if(metrics)metrics.single++;
                single(i,j,code>>>14);
            }else visit(i,j);
        }
        count=0;
    }
    function push(i,j,limit){
        if(!kernel)return visit(i,j,limit);
        const a=atoms[i].position,b=atoms[j].position,p=start+4*count;
        ids[2*count]=i;ids[2*count+1]=j;
        xyz[p]=b[0]-a[0];xyz[p+1]=b[1]-a[1];xyz[p+2]=b[2]-a[2];xyz[p+3]=limit;
        if(++count===size)flush();
    }
    return {push,flush};
}

// A tilted cell uses a reciprocal-basis header in the same private buffer
// as the packed displacements. Never count those words as candidate sites.
export function distanceMetric(cell,axes,radius) {
    const box=distanceBox(cell,axes);
    if(box)return {box,scale:Math.max(...box),offset:0};
    const header=tiltedHeader(cell,axes);
    if(header && radius/header.scale>=1e-9 && radius/header.scale<=3)
        return {header,scale:header.scale,offset:slabWords};
}

export function bandCapacity(kernel,metric) {
    if(!kernel || !metric)return 0;
    if(metric.header && (typeof kernel.tiltedClassify!=='function' ||
        !(kernel.xyz instanceof Float64Array)))return 0;
    return Math.max(0,kernel.capacity-metric.offset/3);
}

// 0 outside, 1 inside, 2 between. 3 always requests exact evaluation.
// A malformed coordinate cannot turn into a legitimate zero via coercion.
export function classifyChunk(kernel,sites,start,n,center,metric,inner,outer){
    const {xyz}=kernel,{header,offset}=metric;
    if(header)header.write(xyz);
    for(let i=0,j=offset;i<n;i++){
        const p=sites[start+i].position;
        if(!Array.isArray(p)||p.length!==3||!Number.isFinite(p[0])||!Number.isFinite(p[1])||!Number.isFinite(p[2]))
            return false;
        xyz[j++]=p[0]-center[0];
        xyz[j++]=p[1]-center[1];
        xyz[j++]=p[2]-center[2];
    }
    return classifyPacked(kernel,n,metric,inner,outer);
}

function classifyPacked(kernel,n,{header,box},inner,outer){
    const {bands}=kernel;
    bands.fill(255,0,n); // Detect a short write even when a previous chunk succeeded.
    const ok=header ? kernel.tiltedClassify(n,header.mask,inner,outer) : kernel.classify(n,box,inner,outer);
    if(!ok)return false;
    // Validate the whole chunk before mutating any residence or event state.
    for(let j=0;j<n;j++)if(!Number.isInteger(bands[j]) || bands[j]<0 || bands[j]>3)return false;
    return true;
}

// A strict inside decision counts one contact only when no other periodic
// image can contribute. Skew cells certify this per pair in tilted_classify.
// For a diagonal box the diameter must fit along every periodic direction.
// Ambiguity, a cutoff tie or a failed tile goes back to all-image enumeration.
export function coordinationPairBatch(kernel,metric,atoms,limit,magnitude,exact,hit,metrics) {
    const capacity=Math.min(8192,bandCapacity(kernel,metric));
    if (!(capacity>0) || !(kernel.xyz instanceof Float64Array) || !(kernel.bands instanceof Uint8Array)) return;
    const {box,header,offset,scale}=metric;
    const guard=Math.max(2e-12*limit,128*Number.EPSILON*Math.max(magnitude,scale));
    if (!(guard<limit/2 && limit-guard>=1e-90 && limit+guard<=1e90)) return;
    const single=!box || box.every(side=>!side || side>2*(limit+guard));
    const ids=new Uint32Array(2*capacity), xyz=kernel.xyz;
    let count=0;
    function flush() {
        if (!count) return;
        let bands;
        try {
            if (header) header.write(xyz);
            if (classifyPacked(kernel,count,metric,limit-guard,limit+guard)) bands=kernel.bands;
        } catch { /* A trap replays the entire tile below. */ }
        if (!bands) kernel=undefined;
        for (let k=0;k<count;k++) {
            const band=bands?.[k], i=ids[2*k], j=ids[2*k+1];
            if (band===0) metrics.classified++;
            else if (single && band===1) {
                metrics.classified++;
                hit(i,j,1);
            } else exact(i,j);
        }
        count=0;
    }
    function push(i,j) {
        if (!kernel) return exact(i,j);
        const a=atoms[i].position,b=atoms[j].position,p=offset+3*count;
        ids[2*count]=i; ids[2*count+1]=j;
        xyz[p]=a[0]-b[0]; xyz[p+1]=a[1]-b[1]; xyz[p+2]=a[2]-b[2];
        if (++count===capacity) flush();
    }
    return {push,flush};
}
