// Fields outside the common energy / dynamics form are registered once. Only the
// controls for the selected task are attached and can participate in read().
export function propertyControls({tr,input,num,opt,register,fields,labels}){
  const axes=['x','y','z'].map(a=>[a,a.toUpperCase()]);
  const direction=opt('axis',tr('方向','Axis'),axes,'x');
  opt('axis2',tr('第二方向','Second axis'),axes,'y');
  const shear=['xy','yx','xz','zx','yz','zy'].map(k=>[k,(k[0]+' ← '+k[1]).toUpperCase()]);
  opt('shearAxis',tr('位移 ← 梯度','Shift ← gradient'),shear,'xy');
  num('strainPct',tr('正负应变 (%)','± Strain (%)'),.5,.01,3);
  num('startStrain',tr('起始应变 (%)','Start strain (%)'),0,-40,80);
  num('endStrain',tr('终点应变 (%)','End strain (%)'),10,-40,80);
  const p=opt('pressureSource',tr('压力修正','Pressure correction'),[
    ['measured',tr('按初始内压','From reference stress')],['specified',tr('指定外压','Set pressure')]],'measured');
  num('correctionGPa',tr('修正压力 (GPa)','Pressure (GPa)'),0,-1000,1000,'any',
    tr('只对稳定性矩阵作静水修正，不改变原始晶胞。','Hydrostatic stability correction only. The input cell stays fixed.'));
  num('hydroTolerance',tr('静水残差容限 (GPa)','Stress mismatch (GPa)'),.2,1e-5,100);
  const ions=register('relaxIons',input('checkbox','relaxIons'),tr('各点松弛原子','Relax ions at each point'),
    tr('固定形变后的晶胞，优化内部坐标。默认保留分数坐标。','Optimize internal coordinates in each strained cell. By default, fractional coordinates are fixed.'));
  num('images',tr('图像数（含端点）','Images incl. ends'),7,3,41,1);
  num('spring',tr('弹簧常数 (eV/Å²)','Spring (eV/Å²)'),1,.001,100);
  num('atom',tr('原子行号','Site number'),1,1,100000,1);
  num('separation',tr('中心至端点 (Å)','Half-length (Å)'),.01,.001,.1);
  for(const k of ['','2']){
    num('start'+k,tr('起始位移','From')+(k?' 2':'')+' (Å)',-.5,-20,20);
    num('end'+k,tr('终点位移','To')+(k?' 2':'')+' (Å)',.5,-20,20);
  }
  num('points2',tr('第二方向点数','Points on axis 2'),9,2,101,1);
  num('displacement',tr('位移 (Å)','Displacement (Å)'),.01,.001,.1);
  num('cutoffTHz',tr('低频阈值 (THz)','Soft cutoff (THz)'),.05,0,2);
  num('minTemp',tr('最低温度 (K)','Minimum T (K)'),0,0,5000);
  num('maxTemp',tr('最高温度 (K)','Maximum T (K)'),600,0,5000);
  num('tempPoints',tr('温度点数','Temperatures'),7,2,101,1);
  num('supercell',tr('各轴扩胞倍数','Repeats per axis'),2,2,5,1);
  num('mesh',tr('每轴 q 点数','q points per axis'),3,2,10,1);
  num('bandPoints',tr('每段区间数','Steps per segment'),10,2,50,1);
  num('dosWidth',tr('展宽 (THz)','DOS width (THz)'),.15,.01,5);
  register('allSites',input('checkbox','allSites'),tr('遍历同元素位点','Scan equivalent species'));
  register('element',input('text','element',{value:'H',maxLength:2}),tr('加入元素','Added element'));
  const reservoir=tr('同一模型下每原子的参考能。留空时仅报告能量差和相对排名。','Per-atom reference energy from the same potential. Leave blank to report differences and rankings only.');
  for(const [key,cn,en] of [['muHost','移除原子','Removed site'],['muGuest','加入原子','Added site']]){
    const mu=num(key,tr(cn,en)+' μ (eV)','',-1e6,1e6,'any',reservoir);
    mu.placeholder=tr('可选','Optional');
  }
  const normal=opt('normal',tr('表面法向','Surface normal'),[
    ['a',tr('垂直于 bc 面','Normal to bc')],['b',tr('垂直于 ac 面','Normal to ac')],['c',tr('垂直于 ab 面','Normal to ab')]],'c');
  for(const axis of 'abc')num('f'+axis,tr('分数坐标 ','Fractional ')+axis,.5,0,1);
  num('height',tr('吸附高度 (Å)','Height (Å)'),2,0,20);
  num('heightStart',tr('起始高度 (Å)','Start height (Å)'),1,0,20);
  num('heightEnd',tr('终点高度 (Å)','Final height (Å)'),3,0,20);
  num('faces',tr('等价界面数','Equivalent interfaces'),1,1,2,1);
  return function show(key,basic,more){
    const points=fields.get('points');
    [points.min,points.max]=key==='qha'?[5,11]:key.startsWith('adsorb')?[2,51]:key.startsWith('pes')?[2,101]:['uniaxial','shear'].includes(key)?[3,101]:[3,31];
    fields.get('points2').max=key==='adsorb2d'?51:101;
    const bounded=['neb','cineb','dimer'].includes(key);
    fields.get('maxStep').min=bounded ? .001:.0001;fields.get('maxStep').max=bounded ? .3:1;
    const plane=Array.from('abc').filter(a=>a!==normal.value);
    for(const [i,k] of ['fa','fb'].entries())labels.get(k).firstChild.textContent=tr('分数坐标 ','Fractional ')+(key==='adsorb'?plane[i]:k[1]);
    if(key==='vacancy'||key==='substitution'){
      basic.push('atom','allSites');more.push('muHost');
    }
    if(['interstitial','substitution','adsorb','adsorb2d'].includes(key)){
      basic.push('element');more.push('muGuest');
    }
    if(key==='interstitial')basic.push('fa','fb','fc');
    if(['adsorb','adsorb2d','surface','interface'].includes(key))basic.push('normal');
    if(key==='interface')basic.push('faces');
    if(key==='adsorb')basic.push('fa','fb','heightStart','heightEnd','points');
    if(key==='adsorb2d')basic.push('height','points','points2');
    fields.get('tempPoints').min=key==='qha'?3:2;
    labels.get('axis').firstChild.textContent=key==='dimer'?tr('初始方向','Initial axis'):tr('结构方向','Cartesian axis');
    if(['elastic','uniaxial','shear'].includes(key)){
      if(key==='elastic'){
        basic.push('strainPct','pressureSource');
        if(p.value==='specified')basic.push('correctionGPa');
        more.push('hydroTolerance');
      }else basic.push(key==='uniaxial'?'axis':'shearAxis','startStrain','endStrain','points');
      basic.push('relaxIons');
      if(ions.checked)more.push('steps','tolerance','maxStep');
    }
    if(['neb','cineb','diffusion'].includes(key)){
      basic.push('images');
      if(key!=='diffusion'){basic.push('steps','tolerance');more.push('spring','maxStep');}
    }
    if(key==='dimer'){basic.push('atom','axis','steps','tolerance');more.push('separation','maxStep');}
    if(['pes1d','pes2d'].includes(key)){
      basic.push('atom','axis','start','end','points');
      if(key==='pes2d'){
        if(fields.get('axis2').value===direction.value)
          fields.get('axis2').value=axes.find(([k])=>k!==direction.value)[0];
        basic.push('axis2','start2','end2','points2');
      }
    }
    if(['molecular','gamma','phonons','qha'].includes(key)){
      if(key==='qha')basic.push('minPercent','maxPercent','points','pressureGPa');
      if(['phonons','qha'].includes(key))basic.push('supercell','mesh');
      (key==='qha'?more:basic).push('displacement');
      if(key==='phonons')more.push('bandPoints','dosWidth');
      more.push('minTemp','maxTemp','tempPoints','cutoffTHz');
    }
  };
}
