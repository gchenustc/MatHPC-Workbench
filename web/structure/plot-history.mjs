// Plot edits replace columns and uncertainties; the numeric arrays themselves
// are immutable. Share those arrays, even for NaNs, gaps and weighted points.
function samples(curves,cached){
    const unique=new Set();
    function add(a){
        if(ArrayBuffer.isView(a))unique.add(a.buffer);
        else if(Array.isArray(a))unique.add(a);
    }
    for(const c of [...curves,...cached]){
        add(c.x);add(c.y);add(c.gaps);add(c.radii);
        for(const axis of ['x','y']){
            const e=c.errors?.[axis];
            if(e){add(e.minus);add(e.plus);}
        }
    }
    return unique;
}

function sameSeries(saved,current){
    return saved.length===current.length&&saved.every((curve,i)=>{
        const keys=Object.keys(curve),other=current[i];
        return keys.length===Object.keys(other).length&&
            keys.every(k=>Object.hasOwn(other,k)&&Object.is(curve[k],other[k]));
    });
}

// Only plain control drafts go through JSON. No views, data columns, access
// confirmations, files or style-library operations belong to an undo entry.
export function plotHistory({limit=24,maxBytes=64*1024*1024,copyCurve=c=>({...c})}={}){
    const entries=[];
    let cursor=-1,group,time;
    const bytes=a=>Array.isArray(a)?a.length*8:a.byteLength;
    function trim(){
        // Bound extra sample storage even when undoing a large import. Count
        // views of one backing store once and never visit individual samples.
        const seen=new Set();
        let total=0,smallest=Infinity;
        for(let i=entries.length-1;i>=0;i--){
            let size=0;
            for(const a of entries[i].samples){
                size+=bytes(a);
                if(!seen.has(a)){seen.add(a);total+=bytes(a);}
            }
            smallest=Math.min(smallest,size);
            if(entries.length-1-i>limit||total-smallest>maxBytes){
                entries.splice(0,i+1);
                break;
            }
        }
        cursor=entries.length-1;
    }
    function record({state,curves,cached=[]},key,now=Date.now()){
        const json=JSON.stringify(state),current=entries[cursor];
        if(current&&current.json===json&&sameSeries(current.curves,curves)&&sameSeries(current.cached,cached))return false;
        const merge=cursor>0&&key!=null&&key===group&&now>=time&&now-time<=700;
        entries.splice(merge?cursor:cursor+1);
        // An export can outlive a merged edit or an undo branch. Its token
        // identifies the snapshot without keeping that snapshot's data alive.
        entries.push({revision:Symbol(),json,curves:curves.map(copyCurve),cached:cached.map(copyCurve),samples:samples(curves,cached)});
        group=key;time=now;
        trim();
        return true;
    }
    function move(delta){
        const target=entries[cursor+delta];
        if(!target)return;
        cursor+=delta;group=undefined;
        return {state:JSON.parse(target.json),curves:target.curves.map(copyCurve),cached:target.cached.map(copyCurve)};
    }
    return {record,undo:()=>move(-1),redo:()=>move(1),
        get revision(){return entries[cursor]?.revision;},
        get canUndo(){return cursor>0;},get canRedo(){return cursor+1<entries.length;},
        endGroup(){group=undefined;},clear(){entries.length=0;cursor=-1;group=undefined;}};
}
