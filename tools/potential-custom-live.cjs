'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');

module.exports=async driver=>{
  const {cdp,wait,assert,click}=driver;
  const {call,selector,q,exists,show,push,prop,set,fit,library,choose,size}=require('./potential-live-driver.cjs')(driver);
  const {pairExample}=await import('../web/structure/potential-pair.mjs');
  const custom=k=>'.pw-custom[open] [data-rs="'+k+'"]';
  const visible=s=>cdp.eval(exists(s));
  const status=s=>call(s=>document.querySelector(s)?.textContent,s);
  const demo={name:'SiC demo',version:'1.0',scope:'Teaching only',reference:'Synthetic inputs'};
  const params=family=>({...pairExample(family),...demo,cutoff:4.7,pairs:[['Si','Si'],['C','C'],['C','Si']].map(elements=>
    ({elements,...family==='lj'?{epsilon:.12,sigma:1.65}:{depth:.2,alpha:1.6,r0:1.96}}))});
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mat-local-'));
  const files=[];
  async function file(name,data){
    const fname=path.join(dir,name),bytes=typeof data==='string'?data:JSON.stringify(data);
    await fs.writeFile(fname,bytes);files.push(fname);
    const id='local-'+createHash('sha256').update(bytes).digest('hex').slice(0,32);
    return {fname,id};
  }
  const open=async()=>{
    await show(library('customImport'));await click(library('customImport'));await show(custom('customPick'));
  };
  async function add(model,shot){
    await choose(custom('customFile'),model.fname);
    try{await show(custom('customSave'),10000);}catch(e){throw Error(e.message+' '+await status(custom('customStatus')));}
    assert.ok((await status(custom('customSummary'))).includes(model.id.slice(6,14)));
    if(shot)await fit(shot);
    await click(custom('customSave'));
    await show(library('use-'+model.id));
  }
  try{
    const a=await file('a.json',params('lj')),b=await file('b.json',params('morse'));
    const bad=await file('bad.json',{...params('lj'),pairs:params('lj').pairs.slice(0,2)});
    await wait('ready','!!document.querySelector("#homePotential")');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await size(1360,850);await click('#homePotential');await show(selector('demo-nep89'));
    await push('demo-nep89');await push('library');await open();
    await choose(custom('customFile'),bad.fname);
    await wait('missing cross pair','document.querySelector('+q(custom('customStatus'))+').textContent.includes("C-Si")');
    assert.ok(!await visible(custom('customSave')));
    await add(a,'82-custom-pair');
    await open();await choose(custom('customFile'),a.fname);await show(custom('customSummary'));
    assert.ok(!await visible(custom('customSave')));
    await call(()=>document.querySelector('.pw-custom[open]').close());
    await size(390,670);await open();await add(b,'83-custom-phone');await fit('84-custom-revisions');
    await size(1360,850);
    await click(library('details-'+b.id));await show(custom('customSummary'));
    await click('.pw-custom[open] details summary');
    assert.match(await status(custom('customSummary')),/Teaching only/);
    await click(custom('close'));
    await click(library('import-'+b.id));
    await wait('review','document.querySelector('+q(library('modelStatus'))+').textContent.includes("已通过")');
    await click(library('use-'+a.id));await show(selector('calculate'));
    assert.equal(await prop('model'),a.id);
    assert.equal(await prop('calculate','disabled'),false);
    await push('groupPicker');
    const pick=k=>'.pw-model-pick[open] [data-rs="'+k+'"]';
    await show(pick('include-'+b.id));await click(pick('include-'+b.id));await click(pick('applyGroup'));
    await push('calculate');await show(selector('groupResults'),20000);
    const titles=await call(()=>[...document.querySelectorAll('.pw-comp-item')].map(e=>e.innerText));
    assert.equal(titles.length,2,titles.join('\n'));
    for(const {id} of [a,b])assert.ok(titles.some(s=>s.includes(id.slice(6,14))),titles.join('\n'));
    await fit('85-custom-compare');
    await call(()=>document.querySelector('.pw-workbench[open]').close());
    await call(async()=>await window.rdtLocale.setLanguage('en'));
    await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
    await set('model',a.id);await push('library');
    await show(library('remove-'+a.id));await call(()=>{window.confirm=()=>true;});
    await click(library('remove-'+a.id));
    await wait('removed','!document.querySelector('+q(library('remove-'+a.id))+')');
    await click(library('close'));
    await wait('no fallback','document.querySelector('+q(selector('calculate'))+').disabled');
    assert.equal(await prop('model'),a.id);
    await set('model',b.id);await wait('second works','!document.querySelector('+q(selector('calculate'))+').disabled');
    await push('library');await open();
    await click('.pw-custom[open] details summary');
    await size(320,640);await fit('86-custom-template');
    assert.match(await call(()=>document.querySelector('.pw-custom[open]').textContent),/Import a custom/);
    if(process.env.RDT_NEP_ENERGY_FILE){
      const fname=path.resolve(process.env.RDT_NEP_ENERGY_FILE);
      const bytes=await fs.readFile(fname),id='local-'+createHash('sha256').update(bytes).digest('hex').slice(0,32);
      await size(1360,850);
      await click('.pw-custom[open] details summary');
      await add({fname,id},'87-custom-nep');
      await click(library('details-'+id));await show(custom('customSummary'));
      const isV1=bytes.toString('utf8',0,10).startsWith('nep ');
      const label=await status(custom('customSummary'));
      assert.ok(label.includes(isV1?'format_version 1':'NEP4'),label);
      await click(custom('close'));
      const elements=bytes.toString('utf8',0,500).split(/\r?\n/)[0].split(/\s+/).slice(2);
      if(!['Si','C'].every(e=>elements.includes(e))){
        assert.equal(await call(s=>document.querySelector(s).disabled,library('use-'+id)),true);
      }
      await click(library('import-'+id));
      await wait('verify NEP','/passed|verified/i.test(document.querySelector('+q(library('modelStatus'))+').textContent)');
      console.log('Custom NEP import and worker verification OK',id);
      const carbon=bytes.toString('utf8').replace(/\r\n/g,'\n');
      if(createHash('sha256').update(carbon).digest('hex')==='97ae2010f2130aa85efbbc3867df651838a5115d7f2909fe172a61c7a299183b'){
        // Public NEP_CPU fixture with the same carbon network. Only its
        // per-atom energy reference changes. Absolute energies differ by
        // 100 eV for two atoms, the relative energies must be identical.
        const changed=await file('shift.txt',carbon.replace('energy_reference 0\n','energy_reference 50\n'));
        const broken=await file('incomplete.txt',carbon.slice(0,-412));
        await open();
        await choose(custom('customFile'),fname);await show(custom('customSummary'));
        await choose(custom('customFile'),broken.fname);
        await wait('reject truncated NEP','/complete|missing|block/i.test(document.querySelector('+q(custom('customStatus'))+').textContent)');
        assert.ok(!await visible(custom('customSummary'))&&!await visible(custom('customSave')));
        await add(changed);
        await click(library('close'));await push('close');
        await call(async()=>await window.rdtLocale.setLanguage('zh-CN'));
        await click('#homePotential');await show(selector('demo-nep89'));await push('demo-nep89');
        await call(s=>{
          const data=new DataTransfer(),input=document.querySelector(s);
          for(const [k,x] of [.89,.99].entries()){
            const poscar=['Diamond','1','0 1.78 1.78','1.78 0 1.78','1.78 1.78 0','C','2','Cartesian','0 0 0',x+' .89 .89',''].join('\n');
            data.items.add(new File([poscar],(k?'B':'A')+'.vasp'));
          }
          input.files=data.files;input.dispatchEvent(new Event('change'));
        },selector('potentialInput'));
        await wait('two structures','document.querySelector('+q(selector('task'))+').value==="batch"');
        await set('model',id);await push('groupPicker');
        await click(pick('include-'+changed.id));await click(pick('applyGroup'));await push('calculate');
        await show(selector('groupResults'),30000);
        const values=()=>call(()=>[...document.querySelectorAll('.pw-comp-measure strong')].map(n=>Number(n.textContent)));
        const pair=await values();
        assert.equal(pair.length,2);assert.equal(pair[0],pair[1]);assert.ok(pair[0]>0);
        await push('swapPair');assert.deepEqual(await values(),pair.map(v=>-v));await push('swapPair');
        await push('comparisonDetails');await show(selector('pairEnergy-0'));
        const raw=()=>call(()=>[...document.querySelectorAll('.pw-comp-energy')].map(line=>
          [...line.querySelectorAll('b')].map(n=>Number(n.textContent))));
        const original=await raw();
        assert.equal(original.length,2);
        for(const [a,b,d] of original)assert.ok(Math.abs((b-a)*1000-d)<1e-6);
        for(const col of [0,1])assert.ok(Math.abs(original[1][col]-original[0][col]-50)<1e-8);
        assert.ok(Math.abs(original[1][2]-original[0][2])<1e-8);
        await size(1360,980);
        await call(s=>{document.querySelector(s).closest('.rs-main').scrollTop=0;},selector('comparisonDetails'));
        await fit('88-energy-offset');
        await push('swapPair');
        assert.deepEqual(await raw(),original.map(([a,b,d])=>[b,a,-d]));
        await size(390,740);
        await call(s=>document.querySelector(s).scrollIntoView({block:'start'}),selector('comparisonDetails'));
        await fit('89-energy-offset-phone');
        await set('comparisonMetric','initialForceRms');
        assert.ok(await prop('pairEnergy-0','hidden'));
        console.log('Energy breakdown eV/atom and delta meV/atom',original);
        console.log('Same geometry pair after shifting each atomic energy by 50 eV. Delta in meV/atom',pair);
      }
    }
    console.log('Custom pair models OK: invalid pair, save, duplicate, verify, dual worker, reload, delete without fallback, English and narrow layouts');
  }finally{
    for(const f of files)await fs.unlink(f);
    await fs.rmdir(dir);
  }
};
