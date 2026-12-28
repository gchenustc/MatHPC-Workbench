'use strict';
module.exports=({cdp,wait,assert,screenshot,click})=>{
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  const size=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const selector=(key)=>'dialog.pw-workbench[open] [data-rs="'+key+'"]';
  const q=s=>JSON.stringify(s),exists=s=>'!!document.querySelector('+q(s)+')?.getClientRects().length';
  const show=(s,t=30000)=>wait('visible '+s,exists(s),t);
  const push=key=>click(selector(key)),prop=(key,p='value')=>call((s,p)=>document.querySelector(s)?.[p],selector(key),p);
  const set=async(k,v)=>{
    if(k==='task'){
      const {tasks}=await import('../web/structure/potential-tasks.mjs');
      const group=tasks[v]?.[0];
      if(!group)throw Error('Unknown task '+v);
      const current=await call((s,g)=>[...document.querySelector(s).options].find(o=>o.dataset.group===g)?.value,selector(k),group);
      if(!current)return assign(k,v); // compact editor only
      if(await prop('task')!==current)await assign(k,current);
      if(await prop('task')===v)return;
      if(group!=='dynamics'){
        await push('chooseMethod');
        const target='dialog.pw-task-picker[open] [data-rs="taskChoice-'+v+'"]';
        await show(target);await click(target);
        assert.equal(await prop('task'),v,'task selection in '+group);
        return;
      }
      if(['ramp','load'].includes(v)){
        // Old saved job IDs remain discoverable by search.
        await push('browseMethods');
        const dialog='dialog.pw-method-dialog[open] ';
        await show(dialog+'[data-rs=methodQuery]');
        await call((s,v)=>{const x=document.querySelector(s);x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));},dialog+'[data-rs=methodQuery]',v);
        await show(dialog+'[data-rs=method-'+v+']');await click(dialog+'[data-rs=method-'+v+']');
        assert.equal(await prop('task'),v,'legacy task by search');
        return;
      }
      const key=v==='ensembleRun'?'md':['anneal','quench'].includes(v)?'protocol':v;
      if(await prop('task')!==key){
        await push('chooseDynamics');
        const target='dialog.pw-md-picker[open] [data-rs="mdTask-'+key+'"]';
        await show(target);await click(target);
      }
      if(key==='protocol'&&await prop('task')!==v)await assign('stageTemplate',v);
      if(v==='ensembleRun'&&await prop('task')!==v)await push('mdSampling');
      else if(v==='md'&&await prop('task')!=='md')await push('mdBasic');
      assert.equal(await prop('task'),v,'dynamics selection');
      return;
    }
    return assign(k,v);
  };
  const assign=(k,v)=>call((s,v)=>{
    const x=document.querySelector(s);
    if(!x?.getClientRects().length||x.disabled)throw Error('Invisible '+s);
    x.value=v;if(x.value!==String(v))throw Error('Unknown '+s+' '+v);
    for(const type of ['input','change'])x.dispatchEvent(new Event(type,{bubbles:true}));
  },selector(k),v);
  const fit=async(name)=>{
    const over=await call(async()=>{
      await document.fonts.ready;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return [...document.querySelectorAll('.pw[open],.pw[open] :is(.rs-main,.pw-card,.pw-form,.pw-page,.pw-stage,.pw-pair,.pw-bar,.pw-nav,.pw-info-line)')]
       .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]);
    });
    assert.deepEqual(over,[],name+' layout '+JSON.stringify(over));
    if(name)await screenshot(name);
  };
  const library=k=>'.pw-library[open] [data-rs="'+k+'"]';
  const choose=async(selector,file)=>{
    const {root}=await cdp.send('DOM.getDocument',{depth:0});
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert.ok(nodeId);
    await cdp.send('DOM.setFileInputFiles',{nodeId,files:[file]});
  };
  const upload=async(id,file)=>{
    await click(library('import-'+id));
    await choose(library('modelImport'),file);
    try{await show(library('use-'+id),90000);}
    catch(e){throw Error(e.message+' '+await call(s=>document.querySelector(s).textContent,library('modelStatus')));}
  };
  return {call,size,selector,q,exists,show,push,prop,set,fit,library,choose,upload};
};
