// One model can have several visible polylines after a gap or clock
// reset. Each polyline from overlayData is sorted independently. Index
// only the lines, so the cursor does not copy any frame or data columns.
export function traceNavigation(curves){
  const ids=[],groups=new Map(),parts=[];
  for(const [i,c] of curves.entries()){
    if(!c.x.length)continue;
    if(!groups.has(c.member)){
      ids.push(c.member);groups.set(c.member,[]);
    }
    const group=groups.get(c.member);
    parts[i]=group.length;
    group.push(i);
  }
  const at=(i,j,anchor,crossed=false)=>{
    const c=curves[i];
    if(!c||!Number.isFinite(c.x[j])||!Number.isFinite(c.y[j]))return;
    return {i,j,c,x:c.x[j],y:c.y[j],anchor,crossed};
  };
  function closest(member,anchor){
    let best,dist=Infinity;
    for(const i of groups.get(member)){
      const c=curves[i];
      if(member===anchor.member){
        const original=c.refs.indexOf(anchor.index);
        if(original>=0&&c.x[original]===anchor.x)return at(i,original,anchor);
      }
      let lo=0,hi=c.x.length;
      while(lo<hi){
        const mid=Math.floor((lo+hi)/2);
        if(c.x[mid]<anchor.x)lo=mid+1;
        else hi=mid;
      }
      for(const j of [lo-1,lo]){
        if(j<0||j>=c.x.length)continue;
        const d=Math.abs(c.x[j]-anchor.x);
        // When two saved abscissas are equally close, prefer the smaller.
        if(!best||d<dist||d===dist&&c.x[j]<best.x){
          best=at(i,j,anchor);dist=d;
        }
      }
    }
    return best;
  }
  return (key,focus)=>{
    if(!ids.length)return;
    const start=focus??at(groups.get(ids[0])[0],0);
    if(!start)return;
    const {i,j,c}=start,member=c.member;
    if(key==='ArrowUp'||key==='ArrowDown'){
      const to=(ids.indexOf(member)+(key==='ArrowUp'?-1:1)+ids.length)%ids.length;
      // Anchor the whole vertical traversal to the original x. Chaining
      // nearest neighbours would drift as sampling rates change.
      return closest(ids[to],start.anchor??{member,index:c.refs[j],x:c.x[j]});
    }
    if(key==='Enter')return start;
    const delta=key==='ArrowRight'?1:-1;
    if(j+delta>=0&&j+delta<c.x.length)return at(i,j+delta);
    const next=groups.get(member)[parts[i]+delta];
    if(next==null)return start;
    return at(next,delta===1?0:curves[next].x.length-1,undefined,true);
  };
}
