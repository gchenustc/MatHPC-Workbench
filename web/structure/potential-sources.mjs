// Shared by the trusted desktop download bridge and the calculator worker.
// These are data sources only. A model id never expands to an arbitrary URL.
import {matter5Index} from './mattersim5-index.mjs';
import {chgnetIndex} from './potential-chgnet-index.mjs';
import {maceIndex} from './potential-mace-index.mjs';
import {cspIndices} from './potential-csp-index.mjs';
import {dpaIndices} from './potential-dpa-index.mjs';
import {weightsIndex} from './potential-weights-index.mjs';

const archive='https://raw.githubusercontent.com/gchenustc/MatHPC-Workbench/536904f8f1b2de8c153b1d6ff1cc080f067b9a77/web/structure/';
const tuga='https://alexandria.icams.rub.de/data/tff_checkpoints/tuga-ff-v1-';
const orb='https://orbitalmaterials-public-models.s3.us-west-1.amazonaws.com/forcefields/';
const mace='https://github.com/ACEsuit/mace-foundations/releases/download/';
const csp='https://store-cn.aissquare.com/models/47770544-8396-4c4d-9bda-e1490b5387a7/OpenCSP_models.zip';
const dpa='https://huggingface.co/deepmodelingcommunity/';
const d33=dpa+'DPA-3.3-1M/resolve/cc4b3e4dc0206ca02df2f27ab8b1718936c89fe2/DPA-3.3-1M.pt';
const d32=dpa+'DPA-3.2-5M/resolve/dd44d4919907dfa3b9ec7cda2c50f7fea52fda21/DPA-3.2-5M.pt';
const modelScope=name=>'https://modelscope.cn/models/DeepModelingCommunity/'+name+'/resolve/master/'+name+'.pt';
const versions={
  macemp:['MP-0 · small',mace+'mace_mp_0/2023-12-10-mace-128-L0_energy_epoch-249.model','mp.model'],
  macempa:['MPA-0 · medium',mace+'mace_mpa_0/mace-mpa-0-medium.model','mpa.model'],
  maceomat:['OMAT-0 · small',mace+'mace_omat_0/mace-omat-0-small.model','omat.model'],
  macematpes:['MatPES-0 · PBE',mace+'mace_matpes_0/MACE-matpes-pbe-omat-ft.model','matpes.model'],
  csp6:['L6 · OpenCSP',csp,'csp-qa/OpenCSP_models.zip'],
  csp12:['L12 · OpenCSP',csp,'csp-qa/OpenCSP_models.zip'],
  csp24:['L24 · OpenCSP',csp,'csp-qa/OpenCSP_models.zip'],
  dpa33omat:['3.3 · 1M / Omat24',d33,'dpa-qa/dpa33.pt',modelScope('DPA-3.3-1M')],
  dpa33csp:['3.3 · 1M / MPGen_OpenCSP',d33,'dpa-qa/dpa33.pt',modelScope('DPA-3.3-1M')],
  dpa32omat:['3.2 · 5M / OMat24',d32,'dpa-qa/dpa32.pt',modelScope('DPA-3.2-5M')],
  dpa32csp:['3.2 · 5M / MPGen_OpenCSP',d32,'dpa-qa/dpa32.pt',modelScope('DPA-3.2-5M')],
  chgnet:['0.3.0 · MPtrj','https://raw.githubusercontent.com/CederGroupHub/chgnet/8d04abc467630b30cd8349c2fe12eeab10f62171/chgnet/pretrained/0.3.0/chgnet_0.3.0_e29f68s314m37.pth.tar','chgnet.model'],
  nep89:['2025-04-09',archive+'nep89-weights.mjs'],
  mattersim:['1.0.0 · 1M',archive+'mattersim-weights.mjs'],
  ms5:['1.0.0 · 5M','https://raw.githubusercontent.com/microsoft/mattersim/65aab86a76f60bce5802f749ca99d5b0dab81a0c/pretrained_models/mattersim-v1.0.0-5M.pth','ms5.pth'],
  tugamp:['v1 · MP',tuga+'mp.ckpt','mp.ckpt'],
  tuga3d:['v1 · MatPES-3D',tuga+'matpes-3d.ckpt','matpes-3d.ckpt'],
  tuga:['v1 · MatPES-all',tuga+'matpes-all.ckpt','matpes-all.ckpt'],
  orbmpa:['v3 · 2025-04-04',orb+'orb-v3/orb-v3-conservative-inf-mpa-20250404.ckpt','orb.ckpt'],
  orbomat:['v3 · 2025-04-04',orb+'orb-v3/orb-v3-conservative-inf-omat-20250404.ckpt','omat.ckpt'],
  orbmol:['v3 · 2025-08-20',orb+'orb-v3-conservative-omol-20250820.ckpt','mol.ckpt']
};
// The two v2.11.0 data files are the exact bytes of our published conversion,
// including comments and newlines. No module from a download is imported.
const pinned={
  nep89:{bytes:5215554,sha256:'dbc1dbb8f788c03cf1186bee2a43c27693907e2beec03ab94ac5da3fac6b7bbc'},
  mattersim:{bytes:4755513,sha256:'a9e197468c2244feb576d5bbe25cb31ae43f0755b615f1ffbda7185fefc7ab82'},
  ms5:{bytes:matter5Index.bytes,sha256:matter5Index.sha256},
  chgnet:chgnetIndex,
  ...maceIndex,...dpaIndices,...cspIndices,
  ...weightsIndex
};
export const sources=Object.freeze(Object.fromEntries(Object.entries(pinned).map(([id,details])=>{
  const [version,url,fixture,alternate]=versions[id],filename=url.split('/').pop();
  return [id,Object.freeze({id,version,url,...(alternate?{alternate}:{}),filename,fixture:fixture??filename,...details})];
})));
export function sourceFor(id){
  if(!Object.hasOwn(sources,id))throw Object.assign(Error('暂不支持这个模型版本。'),{english:'Unsupported model version.',code:'unsupported'});
  return sources[id];
}
