// Editing is the source of truth. Feedback jobs only receive a detached
// geometry, never modify history, and never fetch a model or save a result.
import {calculatorFrame,checkModel,potentials} from './energy-calculator.mjs';
import {presets} from './energy-plan.mjs';
import {knownVersions} from './potential-files.mjs';
import {calculatorWorker,showPotentialLibrary} from './potential-library.mjs';

export function createFeedback({run=calculatorWorker,show,delay=450}){
  let key,timer,request,generation=0,closed=false;
  function invalidate(){
    generation++;
    clearTimeout(timer);
    request?.abort();
    request=key=null;
  }
  function update(source,model,options={},force=false){
    if(closed)return;
    if(!source||!model){
      invalidate();
      show({phase:source?'empty':'paused'});
      return;
    }
    let frame,settings;
    try{
      frame=calculatorFrame(source);
      settings={...presets.quick,model,...checkModel(frame,model,options)};
    }catch(error){
      invalidate();
      show({phase:'error',error});
      return;
    }
    const signature=JSON.stringify([frame,settings]);
    if(key===signature&&!force)return;
    invalidate();
    key=signature;
    const ticket=generation;
    show({phase:'pending'});
    timer=setTimeout(async()=>{
      if(ticket!==generation)return;
      const abort=new AbortController();
      request=abort;
      show({phase:'running'});
      try{
        const result=await run({frame,settings},{signal:abort.signal});
        if(ticket!==generation)return;
        const prediction=result.series?.[0]?.[0];
        if(prediction?.modelId!==model||prediction.modelDigest!==potentials[model].digest||
          !Number.isFinite(prediction.energy)||!Number.isFinite(prediction.maxForce)||
          !Number.isInteger(prediction.maxIndex)||!frame.atoms[prediction.maxIndex])
          throw Object.assign(Error('结果与当前势或位点不符。'),{english:'Model or site mismatch.'});
        show({phase:'ready',prediction});
      }catch(error){
        if(ticket===generation)show({phase:'error',error});
      }finally{if(request===abort)request=null;}
    },delay);
  }
  return {update,dispose(){closed=true;invalidate();}};
}

const renderNumber=x=>Number(x.toPrecision(7)).toString();
export function mountFeedback({doc,el,button,host,getFrame,selectAtom,english}){
  let off=false,last,refreshId=0,library,preferred,previous;
  const tr=(zh,en)=>english()?en:zh;
  const panel=el('section','swb-feedback');
  panel.setAttribute('data-rdt-verbatim','');
  const head=el('div','swb-feedback-head'),select=el('select','swb-feedback-model');
  const center=button('',openCenter,'swb-feedback-center');
  const more=el('details','swb-feedback-more'),legend=el('summary');
  const choice=el('div','swb-feedback-options');
  const spin=el('div','swb-feedback-spin');
  const num=(min,max,value)=>{
    const input=el('input');Object.assign(input,{type:'number',min,max,step:1,value});
    input.addEventListener('input',()=>update());
    return input;
  };
  const charge=num(-50,50,0),multiplicity=num(1,100,1);
  const chargeName=el('span'),spinName=el('span');
  for(const [name,input] of [[chargeName,charge],[spinName,multiplicity]]){
    const label=el('label');label.append(name,input);spin.append(label);
  }
  const help=el('p','swb-hint'),retry=button('',()=>update(true));
  const output=el('div','swb-feedback-output');
  output.setAttribute('role','status');
  head.append(select,center);choice.append(retry);more.append(legend,help,choice);
  panel.append(head,spin,output,more);host.append(panel);
  const feedback=createFeedback({show:s=>{last=s;render();}});
  const options=()=>potentials[select.value]?.molecular?
    {charge:charge.valueAsNumber,multiplicity:multiplicity.valueAsNumber}:{};
  function update(force=false){
    if(off)return;
    spin.hidden=!potentials[select.value]?.molecular;
    const source=getFrame(),choice=options();
    const state=[source,select.value,choice.charge,choice.multiplicity];
    if(!force&&previous?.every((v,i)=>Object.is(v,state[i])))return;
    previous=state;
    feedback.update(source,select.value,choice,force);
  }
  function render(){
    if(!last||off)return;
    const {phase,error,prediction:p}=last;
    panel.dataset.phase=phase;
    output.replaceChildren();
    output.classList.toggle('rd-caution',phase==='error');
    if(!p){
      output.textContent=phase==='empty'?tr('请从势函数中心选用已安装的模型。','Choose an installed model in the library.'):
        phase==='paused'?tr('已暂停，返回编辑副本后恢复。','Paused until you return to the working copy.'):
        phase==='pending'?tr('等待编辑完成…','Waiting for edits…'):
        phase==='running'?tr('正在本机试算…','Calculating locally…'):
        (english()?error?.english:error?.message)||tr('无法试算，请核对模型。','Check the model and try again.');
      return;
    }
    const pair=(label,value)=>{
      const block=el('div');block.append(el('span','',label),el('strong','',value));return block;
    };
    const numbers=el('div','swb-feedback-metrics');
    const atom=p.frame.atoms[p.maxIndex];
    const locate=button(atom.element+' #'+(p.maxIndex+1),()=>{if(last?.prediction===p)selectAtom(p.maxIndex);},'swb-feedback-locate');
    locate.title=tr('选中受力最大的原子','Select the atom with the largest force');
    const force=pair(tr('最大力 · eV/Å','Peak force · eV/Å'),renderNumber(p.maxForce));
    force.append(locate);
    numbers.append(pair(tr('总势能 · eV','Potential · eV'),renderNumber(p.energy)),force);
    output.append(numbers);
    const notes={
      close:tr('原子过近','Close contact'),isolated:tr('缺少近邻','Missing neighbors'),
      dense:tr('近邻密集','Dense neighborhood'),extreme:tr('极高压力','Extreme pressure'),
      nonbulk:tr('非全周期','Open boundaries')
    };
    if(p.warnings.length)output.append(el('small','rd-caution',p.warnings.map(k=>notes[k]||k).join(' · ')));
  }
  function translate(){
    select.setAttribute('aria-label',tr('试算势函数','Live potential'));
    if(select.options[0]?.value==='')select.options[0].textContent=tr('选择本机模型','Select a local model');
    center.textContent=tr('势库','Library');
    retry.textContent=tr('重新试算','Recalculate');
    legend.textContent=tr('试算说明','About these values');
    chargeName.textContent=tr('电荷 · e','Charge · e');spinName.textContent=tr('多重度','Multiplicity');
    help.textContent=tr('仅计算已应用的编辑。最大力含受约束方向，点击原子序号定位。不同势的能量零点可能不同。','Only applied edits count. Forces include constrained directions. Select the site number to locate it. Energy zeros may differ across models.');
    render();
  }
  async function refresh(){
    const id=++refreshId;
    try{
      const current=await knownVersions();
      if(off||id!==refreshId)return;
      const models=Object.values(potentials).filter(m=>current.has(m.id));
      select.replaceChildren(el('option'),...models.map(m=>Object.assign(el('option','',m.name),{value:m.id})));
      select.options[0].value='';
      if(preferred&&current.has(preferred))select.value=preferred;
      else if(preferred==null&&current.has('nep89'))select.value='nep89';
      else if(preferred==null&&models.length===1)select.value=models[0].id;
      preferred=select.value;
      translate();update(true);
    }catch(error){
      if(!off&&id===refreshId){
        previous=null;feedback.update(null);last={phase:'error',error};render();
      }
    }
  }
  function openCenter(){
    library=showPotentialLibrary({doc,selected:select.value,frame:getFrame(),settings:{mode:'single'},
      onSelect:id=>{preferred=id;}});
    library.addEventListener('close',()=>{if(!off)void refresh();},{once:true});
  }
  select.addEventListener('change',()=>{preferred=select.value;update();});
  doc.defaultView.addEventListener('rdt-language-change',translate);
  translate();void refresh();
  return {update,dispose(){
    off=true;feedback.dispose();library?.close();panel.remove();
    doc.defaultView.removeEventListener('rdt-language-change',translate);
  }};
}
