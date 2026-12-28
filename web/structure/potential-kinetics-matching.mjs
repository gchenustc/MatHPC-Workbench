// Maximum-weight bijection by shortest augmenting paths (Hungarian method).
// A greedy match can assign the same neighbor to multiple modes.
export function assignment(scores){
  const n=scores.length,u=new Float64Array(n+1),v=new Float64Array(n+1);
  const owner=new Int32Array(n+1),link=new Int32Array(n+1);
  for(let i=1;i<=n;i++){
    owner[0]=i;
    const unused=new Float64Array(n+1).fill(Infinity),seen=new Uint8Array(n+1);
    let j=0;
    do{
      seen[j]=1;
      const a=owner[j];
      let best=Infinity,next=0;
      for(let b=1;b<=n;b++)if(!seen[b]){
        const cost=1-scores[a-1][b-1]-u[a]-v[b];
        if(cost<unused[b]){unused[b]=cost;link[b]=j;}
        if(unused[b]<best){best=unused[b];next=b;}
      }
      if(!Number.isFinite(best))throw new RangeError('Invalid overlap matrix');
      for(let b=0;b<=n;b++){
        if(seen[b]){u[owner[b]]+=best;v[b]-=best;}
        else unused[b]-=best;
      }
      j=next;
    }while(owner[j]);
    do{
      const prior=link[j];owner[j]=owner[prior];j=prior;
    }while(j);
  }
  const pairs=Array(n);
  for(let b=1;b<=n;b++)pairs[owner[b]-1]=b-1;
  return pairs;
}

// Squared modulus, invariant to a mode's arbitrary sign or complex phase.
// Inputs are orthonormal, mass-weighted eigenvectors in identical site order.
export function projection(a,b){
  let re=0,im=0;
  for(let i=0;i<a.real.length;i++){
    const ar=a.real[i],ai=a.imag?.[i]??0,br=b.real[i],bi=b.imag?.[i]??0;
    re+=ar*br+ai*bi;im+=ar*bi-ai*br;
  }
  return Math.min(1,re*re+im*im);
}

function split(sample,tolerance){
  const groups=[];
  sample.modes.sort((a,b)=>a.frequency-b.frequency);
  for(const [i,m] of sample.modes.entries()){
    if(!i||m.frequency-sample.modes[i-1].frequency>tolerance)groups.push({members:[],volume:sample.volume});
    const group=groups.at(-1);
    group.members.push(i);
    m.group=group;
  }
  for(const group of groups){
    const frequencies=group.members.map(i=>sample.modes[i].frequency);
    group.minimum=frequencies[0];
    group.mean=frequencies.reduce((a,b)=>a+b,0)/frequencies.length;
  }
  return groups;
}

function linkSamples(prev,cur,s,notes){
  const score=prev.modes.map(a=>cur.modes.map(b=>projection(a,b)));
  const pairs=assignment(score);
  for(const left of prev.groups){
    const targets=left.members.map(i=>pairs[i]),right=cur.modes[targets[0]].group;
    if(left.members.length!==right.members.length||targets.some(i=>cur.modes[i].group!==right)){
      notes.add('mode_split');continue;
    }
    // ||U†V||²_F equals the sum of squared principal cosines. Each is ≤ 1.
    // Subtracting (rank − 1) gives a basis-invariant lower bound even for
    // the worst direction, so one poor mode cannot hide in a large cluster.
    let total=0;
    for(const i of left.members)for(const j of right.members)total+=score[i][j];
    const bound=Math.max(0,Math.min(1,total-left.members.length+1));
    right.bound=bound;
    if(bound+1e-10<s.minOverlap||bound<=.5+1e-10){
      notes.add('mode_weak');continue;
    }
    left.next=right;right.prev=left;right.id=left.id;
  }
  for(const [i,j] of pairs.entries()){
    const a=prev.modes[i],b=cur.modes[j];
    if(a.group.members.length!==1||b.group.members.length!==1)continue;
    b.overlap=score[i][j];
    if(a.group.next!==b.group)continue;
    b.previous=a.mode;
    if(i!==j){b.changed=1;notes.add('mode_crossing');}
  }
}

// γ = −d ln ν / d ln V. Two neighbors for an interior secant, one at each
// endpoint. No derivative spans an ambiguous or unstable intermediate point.
function slope(group,i,count,cut){
  const a=i?group.prev:group,b=i<count-1?group.next:group;
  if(!a||!b||a.minimum<=cut||b.minimum<=cut||group.minimum<=cut)return null;
  const denominator=Math.log(b.volume/a.volume);
  if(!(denominator>1e-9))return null;
  // Do not label round-off in an unchanged multiplet as a negative slope.
  if(Math.abs(b.mean-a.mean)<=32*Number.EPSILON*Math.max(a.mean,b.mean))return 0;
  return -Math.log(b.mean/a.mean)/denominator;
}

export function track(samples,s,notes){
  let nextId=0;
  for(const [i,sample] of samples.entries()){
    sample.groups=split(sample,s.degenerateTHz);
    if(i)linkSamples(samples[i-1],sample,s,notes);
    for(const g of sample.groups){
      if(g.id===undefined)g.id=++nextId;
      if(g.members.length>1)notes.add('mode_cluster');
    }
  }
  for(const [i,sample] of samples.entries()){
    for(const g of sample.groups)g.gamma=slope(g,i,samples.length,s.cutoffTHz);
  }
}
