import {calculate} from './energy-calculator.mjs';
import {sourceFor} from './potential-sources.mjs';
import {setCandidate} from './potential-files.mjs';

// Fixed smoke checks on asymmetric geometries. These pin the local inference
// path after a download, not its accuracy relative to an electronic solver.
// Values are [energy, Fx0, Fy0, Fz0, compression-positive pressure or null].
export const checks=Object.freeze({
  nep89:[-15.5215348,.0484116,1.7154146,-.1965471,-8.187072],
  mattersim:[-14.9801327,.0578251,1.613783,-.1860308,-2.055065],
  ms5:[-14.9868024,.0557955,1.5693956,-.1807073,-2.0067794],
  tuga3d:[-14.9827368,.0441261,1.3121145,-.1479122,-2.8362824],
  tugamp:[-14.9792731,.0578469,1.5954556,-.1811986,-1.9190961],
  tuga:[-14.9950445,.0573134,1.6300345,-.1843428,-1.9596718],
  orbmpa:[-15.0008239,.0495814,1.4887009,-.1706545,-2.239446],
  orbomat:[-14.991044,.0574336,1.6037153,-.1856541,-1.993264],
  macemp:[-15.022194036,.038939599,1.414003029,-.151452535,-2.643724694],
  macempa:[-14.981825218,.045964097,1.521478252,-.174659507,-1.163936593],
  maceomat:[-14.947308273,.053494161,1.558803072,-.179351131,-5.772109456],
  macematpes:[-14.983182154,.055874333,1.555092478,-.177488025,-3.695376568],
  csp6:[-279.430559409,.049053036,1.643329692,-.188367027,-3.925253547],
  csp12:[-279.430171248,.065627176,1.668519520,-.191890219,-.998162706],
  csp24:[-279.434921920,.056757527,1.511260439,-.174868280,-1.723930063],
  dpa33omat:[-14.989621520,.058174340,1.470736637,-.170495374,-2.284636738],
  dpa33csp:[-279.389934778,.054960505,1.473263390,-.170664940,-2.174635202],
  dpa32omat:[-15.017883420,.060579559,1.607006363,-.184365639,-1.355575506],
  dpa32csp:[-279.429665685,.061167106,1.655123916,-.189482455,-.801486000],
  chgnet:[-15.00735378,.009477675,.837182701,-.072378919,-3.154069106],
  orbmol:[-2079.8543739,.2496842,.9226268,.0983607,null]
});

export function checkFrame(id){
  const molecule=id==='orbmol';
  const cell=molecule?null:[[0,2.2,2.2],[2.2,0,2.2],[2.2,2.2,0]];
  const positions=molecule?[[.2,.3,0],[1.17,.29,0],[-.02,1.25,.1]]:[[0,0,0],[1.1,1.19,1.09]];
  const atoms=(molecule?['O','H','H']:['Si','C']).map((element,i)=>({element,position:positions[i]}));
  return {units:'angstrom',pbc:Array(3).fill(!molecule),atoms,cell};
}

export async function checkPotential(id,blob,progress){
  const source=sourceFor(id);
  if(blob)setCandidate(id,blob);
  const result=await calculate(checkFrame(id),{model:id,progress});
  const values=[result.energy,...result.forces[0],result.pressure],expected=checks[id];
  const moments=id==='chgnet'&&(!result.magmoms||[.005204931,.020272292].some((v,i)=>Math.abs(result.magmoms[i]-v)>.0003));
  if(moments||!expected||values.some((v,i)=>v===null||expected[i]===null?v!==expected[i]:!Number.isFinite(v)||Math.abs(v-expected[i])>(i===4?.004:.0003)))
    throw Object.assign(Error('本机试算未通过，请检查势文件和计算内核。'),{code:'selftest',english:'Local calculation check failed. Check the potential file and runtime.'});
  return {id,bytes:source.bytes,sha256:source.sha256};
}
