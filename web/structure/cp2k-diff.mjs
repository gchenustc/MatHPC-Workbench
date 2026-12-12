import {parseCp2kInputTree} from './cp2k-input.mjs';
import {cp2kScalarInUnit} from './cp2k-builder.mjs';

const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[dDeE][+-]?\d+)?$/;
const trueValue=/^(?:T|TRUE|YES|ON|1|\.TRUE\.)$/i;
const falseValue=/^(?:F|FALSE|NO|OFF|0|\.FALSE\.)$/i;
const equivalent=(a,b)=>a===b || Number.isFinite(a) && Number.isFinite(b) &&
  Math.abs(a-b)<=Number.EPSILON*8*Math.max(Math.abs(a),Math.abs(b));

function normalized(values,spec) {
  const text=values.join(' ');
  if (spec?.kind==='logical') {
    if (!values.length || trueValue.test(text)) return true;
    if (falseValue.test(text)) return false;
  }
  if (spec?.kind==='keyword') {
    const keyword=text.toUpperCase();
    return spec.path==='FORCE_EVAL' && spec.name==='METHOD' && keyword==='QUICKSTEP' ? 'QS' : keyword;
  }
  if (spec?.kind==='real' || spec?.kind==='integer') {
    const scalar=cp2kScalarInUnit(text,spec.unit);
    if (Number.isFinite(scalar)) return scalar;
  }
  return JSON.stringify(values);
}

function outline(text,schema) {
  const locations=new WeakMap(),{root,warnings}=parseCp2kInputTree(text,{locations});
  if (warnings.length || /\$\w+/.test(text)) throw Error('preprocessor');
  const fields=new Map(),sections=new Map();
  function visit(node,path,ids,labels) {
    const address=JSON.stringify(ids),counts=new Map();
    const next=name=>{
      const i=1+(counts.get(name) || 0);
      counts.set(name,i);return i;
    };
    const parent=labels.join(' / ');
    sections.set(address,locations.get(node));
    const add=(key,values,line,spec,coordinate=false)=>{
      const occurrence=next(key), name=key+(occurrence>1 || coordinate || spec?.repeat ? ' #'+occurrence : '');
      const value=values.join(' ');
      const canonical=coordinate ? JSON.stringify(values.map(v=>numeric.test(v) ? Number(v.replace(/[Dd]/,'e')) : v)) :
        normalized(values,spec);
      fields.set(JSON.stringify([address,key,occurrence]),{address,parent,name,value,canonical,line,spec,coordinate});
    };
    if (node.name && node.name!=='KIND') add('&'+node.name,node.args,locations.get(node));
    const specs=new Map();
    for (const spec of schema.get(path)?.keywords ?? []) {
      for (const key of [spec.name,...spec.aliases]) specs.set(key,spec);
    }
    for (const row of node.rows) {
      const token=row[0].toUpperCase();
      if (node.name==='COORD' && !['SCALED','UNIT'].includes(token) ||
          node.name==='VELOCITY' || !node.name && row.length===4 && row.slice(1).every(v=>numeric.test(v))) {
        add(node.name==='VELOCITY' ? 'VELOCITY' : 'COORD',row,locations.get(row),null,true);
      } else {
        const spec=specs.get(token);
        add(spec?.name ?? token,row.slice(1),locations.get(row),spec);
      }
    }
    if (ids.length>80) throw Error('limit');
    for (const child of node.sections) {
      // KIND labels survive section reordering. Other repeated blocks and
      // repeated keywords use their original occurrence within the parent.
      const label=child.name==='KIND' ? child.args.join(' ').toUpperCase() : '';
      const key=JSON.stringify([child.name,label]),index=next(key);
      const caption=child.name+(label ? ' '+label : '')+(index>1 ? ' #'+index : '');
      visit(child,path ? path+'/'+child.name : child.name,[...ids,[child.name,label,index]],[...labels,caption]);
    }
  }
  visit(root,'',[],[]);
  return {fields,sections};
}

export function cp2kDifferences(before,after,schema) {
  // The original texts remain available for paging when outlining would be
  // too expensive. Never compare only a truncated preview.
  for (const text of [before,after]) {
    if (text.length>2000000) throw Error('limit');
    let last=0,count=0;
    for (const match of text.matchAll(/\r\n|[\r\n]|$/g)) {
      if (++count>30000 || match.index-last>65536) throw Error('limit');
      last=match.index+match[0].length;
    }
  }
  const a=outline(before,schema),b=outline(after,schema);
  const rows=[],counts={changed:0,reset:0,removed:0,added:0};
  for (const id of new Set([...a.fields.keys(),...b.fields.keys()])) {
    const left=a.fields.get(id),right=b.fields.get(id);
    if (left && right && equivalent(left.canonical,right.canonical)) continue;
    const {name,parent,address,coordinate,spec}=left ?? right;
    let type=left && right ? 'changed' : left ? 'removed' : 'added';
    let fallback;
    // Removing the whole parent section does not restore a keyword default.
    if (left && spec?.defaultValue && spec.count===1 && !spec.repeat && b.sections.has(address)) {
      const reference=normalized([spec.defaultValue],spec);
      if (!equivalent(left.canonical,reference) && (!right || equivalent(right.canonical,reference))) {
        type='reset';
        fallback=spec.defaultValue+(spec.unit ? ' '+spec.unit : '');
      }
    }
    counts[type]++;
    rows.push({type,parent,name,coordinate,fallback,
      before:left?.value,after:right?.value,leftLine:left?.line ?? a.sections.get(address),
      rightLine:right?.line ?? b.sections.get(address)});
  }
  const order={changed:0,reset:1,removed:2,added:3};
  rows.sort((x,y)=>Number(x.coordinate)-Number(y.coordinate) || order[x.type]-order[y.type]);
  return {rows,counts};
}
