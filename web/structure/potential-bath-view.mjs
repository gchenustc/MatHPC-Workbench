const volumeTasks=new Set(['thermalGrid','thermalElastic','thermalOrder','thermalPhase','coexistenceLine']);

// Only these tasks use the same pair of volume proposal fields. An arbitrary
// study's "interval" can also mean stride between samples or exchanges.
export function samplingBath(key,spec){
  if(key==='pimd')return 'centroid';
  if(spec.group==='enhanced')return 'enhanced';
  return key==='ensembleRun'||spec.bathControls===true||volumeTasks.has(key)?'standard':null;
}

// Use the same short, live label in the basic and research dynamics panels.
// Only active controls contribute. In particular MC has no pressure time.
export function bathSummary(ui,details,id){
  const {tr,ref,el}=ui;
  const summary=ref(el('summary'),id);
  let mode='standard';
  function paint(){
    const find=key=>details.querySelector('[data-rs="'+key+'"],[data-rs="research-'+key+'"]');
    const active=key=>{
      const input=find(key);
      if(!mode||!input||input.closest('.rs-field')?.hidden)return null;
      return input.value||'—';
    };
    const temperature=active('tauFs'),pressure=active('tauPFs');
    const interval=active(mode==='enhanced'?'interval':'barostatInterval');
    const width=active(mode==='enhanced'?'volumePercent':'volumeStep'),items=[];
    if(temperature!==null)items.push([mode==='centroid'?tr('质心摩擦','Centroid friction'):tr('温浴','Thermostat'),temperature+' fs']);
    if(pressure!==null)items.push([tr('压浴','Barostat'),pressure+' fs']);
    else if(interval!==null&&width!==null){
      const every=tr('每 '+interval+' 步',Number(interval)===1?'every step':'every '+interval+' steps');
      const span=Number(width)>0&&Number(width)<=5?'±'+width+'%':'—';
      items.push([tr('压浴 MC','MC'),every+' · '+span]);
    }
    if(!items.length){summary.textContent=tr('高级设置','Advanced');return;}
    const fragment=ui.win.document.createDocumentFragment();
    for(const [name,value] of items){
      const part=el('span','pw-bath-value');
      part.append(name+' ',el('b','',value));if(fragment.childNodes.length)fragment.append(' ');fragment.append(part);
    }
    summary.replaceChildren(fragment);
  }
  details.addEventListener('input',paint);
  details.prepend(summary);
  return (next='standard')=>{mode=next;paint();};
}
