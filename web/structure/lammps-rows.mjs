// Compact complete pages only. New records stay in a short mutable tail so a
// canceled incremental scan can discard its new pages without touching the view.
const pageLength=4096;
const indexAccess={
    get(target,property,receiver) {
        if (typeof property==='string' && /^\d+$/.test(property)) return target.at(Number(property));
        return Reflect.get(target,property,receiver);
    }
};

class RowView {
    constructor() {
        // Only numeric subscripts need the proxy. Bind hot loops to the
        // underlying view so each decoded field avoids a property trap.
        // Keep these non-enumerable: fork() only copies the row data.
        for (const key of ['at','entries',Symbol.iterator,'findIndex','filter','view','push']) {
            if (this[key]) Object.defineProperty(this,key,{value:this[key].bind(this)});
        }
        return new Proxy(this,indexAccess);
    }
    at(i) {
        if (i<0) i+=this.length;
        return i>=0 && i<this.length ? this.read(i) : undefined;
    }
    *keys() {for (let i=0;i<this.length;i++) yield i;}
    *entries() {for (let i=0;i<this.length;i++) yield [i,this.read(i)];}
    *[Symbol.iterator]() {for (let i=0;i<this.length;i++) yield this.read(i);}
    findIndex(test) {
        for (let i=0;i<this.length;i++) if (test(this.read(i),i)) return i;
        return -1;
    }
    find(test) {const i=this.findIndex(test);return i<0 ? undefined : this.read(i);}
    some(test) {return this.findIndex(test)>=0;}
    every(test) {return !this.some((row,i)=>!test(row,i));}
    map(fn) {return Array.from(this,fn);}
    filter(test) {
        const result=[];
        for (let i=0;i<this.length;i++) {const row=this.read(i);if (test(row,i)) result.push(row);}
        return result;
    }
    slice(start=0,end=this.length) {
        const clamp=n=>n<0 ? Math.max(0,this.length+n) : Math.min(n,this.length);
        const from=clamp(start);
        return this.view(row=>row,from,Math.max(0,clamp(end)-from));
    }
    view(transform,start=0,length=this.length) {
        const result=new RowView();
        result.length=length;
        result.read=i=>transform(this.read(start+i),start+i);
        return result;
    }
}

class PagedRows extends RowView {
    constructor(columns,rows) {
        super();
        this.width=columns.length;
        this.step=columns.findIndex(c=>c.key==='step');
        this.time=columns.findIndex(c=>c.key==='time');
        this.pages=[];
        this.tail=rows;
        this.length=rows.length;
    }
    fork() {
        return Object.assign(new PagedRows([],[]),this,{pages:this.pages.slice(),tail:this.tail.slice()});
    }
    push(row) {
        if (this.tail.length===pageLength) {
            const stride=this.width+2;
            const data=new Float64Array(stride*pageLength);
            const extras=new Map();
            for (let i=0;i<pageLength;i++) {
                const r=this.tail[i], base=i*stride;
                data[base]=r.line;
                data[base+1]=r.timeTolerance;
                for (let k=0;k<this.width;k++) data[base+2+k]=r.values[k] ?? NaN;
                if (r.breakBefore || r.timeFormatOverrides || r.endLine) {
                    const {values,line,step,time,timeTolerance,...extra}=r;
                    extras.set(i,extra);
                }
            }
            this.pages.push({data,extras});
            this.tail=[];
        }
        this.tail.push(row);
        this.length++;
    }
    read(i) {
        const page=this.pages[Math.floor(i/pageLength)];
        if (!page) return this.tail[i%pageLength];
        const {data,extras}=page, base=i%pageLength*(this.width+2);
        const values=new Array(this.width);
        for (let k=0;k<this.width;k++) {
            const v=data[base+2+k];
            values[k]=Number.isNaN(v) ? null : v;
        }
        return {line:data[base],values,step:values[this.step] ?? null,time:values[this.time] ?? null,
            timeTolerance:data[base+1],...extras.get(i%pageLength)};
    }
}
export function appendThermoRow(segment,row) {
    if (segment.rows.length===pageLength && Array.isArray(segment.rows))
        segment.rows=new PagedRows(segment.columns,segment.rows);
    segment.rows.push(row);
}

// Published snapshots and mapped views have distinct row objects. Store two
// bounds per block, not a second copy of every row or a Map of every step.
const blockSize=256;
const stepRanges=new WeakMap();
function include(blocks,i,value) {
    const block=Math.floor(i/blockSize);
    const range=blocks[block];
    if (!range) blocks[block]={low:value,high:value};
    else if (value<range.low) range.low=value;
    else if (value>range.high) range.high=value;
}

export function uniqueThermoStep(rows,step) {
    if (!Number.isSafeInteger(step)) return -1;
    const index=stepRanges.get(rows);
    const blocks=index?.length===rows.length ? index.blocks : null;
    let hit=-1;
    for (let start=0;start<rows.length;start+=blockSize) {
        const range=blocks?.[start/blockSize];
        if (blocks && (!range || step<range.low || step>range.high)) continue;
        const end=Math.min(start+blockSize,rows.length);
        for(let i=start;i<end;i++) {
            if (rows[i].step!==step) continue;
            if (hit>=0) return -1;
            hit=i;
        }
    }
    return hit;
}

// Source line numbers are always ordered, even across gaps and restarts.
export function thermoLineIndex(rows,line) {
    if (!Number.isSafeInteger(line)) return -1;
    let lo=0,hi=rows.length;
    while (lo<hi) {
        const mid=Math.floor((lo+hi)/2),n=rows[mid].line;
        if (n===line) return mid;
        if (n<line) lo=mid+1;
        else hi=mid;
    }
    return -1;
}

// Keep the full-resolution cursor independent of display thinning. The
// endpoints are actual plotted samples, so the nearest endpoint gives an
// upper bound even for a nonmonotonic axis or a long gap in the data.
export function thermoPlot(rows,x,y,width) {
    const across=(row,i)=>x==='index' ? i+1 : row[x];
    const bins=Math.max(512,Math.ceil(width*2));
    const ranges=[],steps=[],compact=rows.length>=bins*4;
    function nearest(target) {
        if (!Number.isFinite(target)) return -1;
        let limit=Infinity, distance=Infinity, best=-1;
        for (const range of ranges) if (range)
            limit=Math.min(limit,Math.abs(range.low-target),Math.abs(range.high-target));
        for (let start=0;start<rows.length;start+=blockSize) {
            const range=ranges[start/blockSize];
            if (compact && (!range || range.low-target>limit || target-range.high>limit)) continue;
            const end=Math.min(start+blockSize,rows.length);
            for (let i=start;i<end;i++) {
                const row=rows[i],coord=across(row,i);
                if (!Number.isFinite(coord) || !Number.isFinite(row.values[y])) continue;
                const d=Math.abs(coord-target);
                if (d<=limit && d<distance) {distance=d;best=i;limit=d;}
                if (d===0) return i;
            }
        }
        return best;
    }
    if (!compact) {
        // Paged views decode a new object per access. The painter uses row
        // identity to disambiguate records with the same simulation time.
        const points=Array.isArray(rows) ? rows : Array.from(rows);
        return {rows:points,nearest,selection:i=>({rows:points,activeRow:points[i]})};
    }
    const result=[];
    let bucket=-1,first,min,max,last,previous,split=false;
    function flush() {
        if (!first) return;
        for (const item of [...new Set([first,min,max,last])].sort((a,b)=>a.ordinal-b.ordinal)) result.push(item);
        first=null;
    }
    // Equal-sized groups also cover irregular output intervals and missing
    // time columns. Each uninterrupted group keeps both ends and both extrema.
    for (const [i,row] of rows.entries()) {
        if (Number.isSafeInteger(row.step)) include(steps,i,row.step);
        const coord=across(row,i);
        if (!Number.isFinite(coord) || !Number.isFinite(row.values[y])) {
            flush();split=true;continue;
        }
        include(ranges,i,coord);
        const next=Math.floor(i*bins/rows.length);
        const boundary=split || row.breakBefore || coord<previous;
        if (boundary || next!==bucket) flush();
        bucket=next;previous=coord;split=false;
        const point={ordinal:i,[x]:coord,values:row.values,breakBefore:boundary};
        if (!first) first=min=max=point;
        if (row.values[y]<min.values[y]) min=point;
        if (row.values[y]>max.values[y]) max=point;
        last=point;
    }
    flush();
    stepRanges.set(rows,{length:rows.length,blocks:steps});
    function selection(i) {
        let lo=0,hi=result.length;
        while (lo<hi) {
            const mid=Math.floor((lo+hi)/2);
            if (result[mid].ordinal<i) lo=mid+1;
            else hi=mid;
        }
        if (result[lo]?.ordinal===i) return {rows:result,activeRow:result[lo]};
        const row=rows[i],coord=across(row,i);
        if (!Number.isFinite(coord) || !Number.isFinite(row.values[y])) return {rows:result,activeRow:row};
        // A valid point omitted by thinning lies inside a continuous bucket.
        // Insert it for this draw only, leaving the reusable curve intact.
        const activeRow={ordinal:i,[x]:coord,values:row.values};
        const visible=result.slice();
        visible.splice(lo,0,activeRow);
        return {rows:visible,activeRow};
    }
    return {rows:result,nearest,selection};
}

export function thermoEnvelope(rows,x,y,width) {
    return thermoPlot(rows,x,y,width).rows;
}
