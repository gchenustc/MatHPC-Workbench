import {biasAxes} from './potential-bias-units.mjs';

const axisKeys=[
  new Set(['sites1','sigma','walls','lower','upper','wallK','first','last','spring','windows','windows1']),
  new Set(['sites2','sigma2','first2','last2','spring2','windows2'])
];
const bounds=new Set(['first','last','first2','last2','lower','upper']);

// Items belong to one cached method. Preserve raw text (including blank
// numeric inputs) separately for each axis and coordinate. Shared descriptor
// radii, MD settings and analysis options stay common to the whole method.
export function syncBiasDrafts(key,values,items,tr){
  for(const [i,kind] of biasAxes(key,values).entries()){
    for(const item of items){
      const {node,f}=item;
      if(!axisKeys[i].has(f.key))continue;
      if(!item.draft){
        item.draft={kind,saved:new Map()};
        continue;
      }
      const draft=item.draft;
      if(draft.kind===kind)continue;
      const prop=node.type==='checkbox'?'checked':'value';
      draft.saved.set(draft.kind,node[prop]);
      draft.kind=kind;
      const atomRows=f.key==='sites1'||f.key==='sites2';
      if(atomRows)node.placeholder=kind==='difference'?'1 2 3':'1 2';
      if(bounds.has(f.key))node.placeholder=tr('按体系填写','Set for this system');
      const blank=bounds.has(f.key)||atomRows&&kind==='difference';
      node[prop]=draft.saved.has(kind)?draft.saved.get(kind):blank?'':f.value;
      // Update visibility now, including a restored first-axis walls toggle.
      values[f.key]=node.type==='number'?node.valueAsNumber:node[prop];
    }
  }
}
