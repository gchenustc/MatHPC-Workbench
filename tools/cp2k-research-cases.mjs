// Synthetic CP2K and validation fixtures for both DOM and Node checks.
export function log(x=260,y=45,e=-1) {
  return [
    'DFT| Spin restricted Kohn-Sham (RKS) calculation RKS','DFT| Multiplicity 1',
    'DFT| Charge 0','FUNCTIONAL| PBE:','QS| Method: GPW',
    'QS| Density cutoff [a.u.]: '+(x/2).toFixed(1),'QS| Relative density cutoff [a.u.]: '+(y/2).toFixed(1),
    '1. Atomic kind: He Number of atoms: 1','Orbital Basis Set DZVP','GTH Potential information for GTH-PBE-q2',
    'eps_scf: 1.00E-06','CELL| Vector a [angstrom]: 8 0 0','CELL| Vector b [angstrom]: 0 8 0',
    'CELL| Vector c [angstrom]: 0 0 8','MODULE QUICKSTEP: ATOMIC COORDINATES IN ANGSTROM',
    '1 1 He 2 4.00 4.00 4.00 2.0 4.00','','SCF run converged in 2 steps',
    'ENERGY| E [hartree] '+e,'PROGRAM ENDED AT 10:00'].join('\n');
}
export const dump=['ITEM: UNITS','metal','ITEM: TIMESTEP',0,'ITEM: NUMBER OF ATOMS',3,'ITEM: BOX BOUNDS pp pp pp',
  '0 8','0 8','0 8','ITEM: ATOMS id type x y z fx fy fz','3 1 4 4 1 0 0 4','1 1 .1 1 1 1 0 0','2 2 7.1 1 1 0 2 0',''].join('\n');
export const pressure='WB_PRESSURE WBL0001 lj metal virial 1000 2000 3000 4000 6000 5000\n';
export function outcar(job){
  const cell=job.frame.cell.map(a=>a.join(' ')+' 0 0 0');
  const sites=job.order.map(i=>[...job.frame.atoms[i].position,...[[1,0,0],[0,2,0],[0,0,1]][i]].join(' '));
  return ['vasp.5.4.4 synthetic','SYSTEM = '+job.id,'ISIF = 2','NSW = 0','VRHFIN =H: s1','VRHFIN =O: p4','TITEL = PAW H','TITEL = PAW O',
    'ions per type = 2 1','ENCUT = 520.0 eV 38 Ry 6 a.u. 8.0 8.0 8.0','ISPIN = 1','EDIFF = 1e-6','ISMEAR = 0; SIGMA = 0.05',
    'NELECT = 8','GGA = --','LREAL = F','PREC = accura','NKPTS = 1','k-points in reciprocal lattice and weights: Regular mesh','0 0 0 1',
    'direct lattice vectors reciprocal lattice vectors',...cell,'aborting loop because EDIFF is reached','in kB 1 2 3 4 5 6',
    'POSITION TOTAL-FORCE (eV/Angst)','------',...sites,'------','free energy TOTEN = -7.5 eV','Elapsed time (sec): 1.5'].join('\n');
}
export function cp2kRecord(f,job){
  return ['GLOBAL| Project name '+job.id,'GLOBAL| Run type ENERGY_FORCE','DFT| Multiplicity 1','DFT| Charge 0','DFT| Number of spin states 1',
    'FUNCTIONAL| PBE:','QS| Method: GPW','QS| Density cutoff [a.u.]: 45.0','QS| Relative density cutoff [a.u.]: 12.5','eps_scf: 1.00E-06',
    ...['O','H'].flatMap((k,i)=>[(i+1)+'. Atomic kind: '+k+' Number of atoms: '+(i+1),
      'Orbital Basis Set DZVP-MOLOPT-SR-GTH-q'+(i?1:6),'GTH Potential information for GTH-PBE-q'+(i?1:6)]),
    ...f.cell.map((a,i)=>'CELL| Vector '+'abc'[i]+' [angstrom]: '+a.join(' ')),'MODULE QUICKSTEP: ATOMIC COORDINATES IN ANGSTROM',
    ...f.atoms.map((a,i)=>[i+1,i?2:1,a.element,i?1:8,...a.position,1,1].join(' ')),
    'SCF run converged in 7 steps','ENERGY| E [hartree] -1','FORCES| Atomic forces [hartree/bohr]',
    'FORCES| Atom x y z |f|','FORCES| 1 1 0 0 1','FORCES| 2 0 0 0 0','FORCES| 3 -1 0 0 1','FORCES| Sum 0 0 0',
    'STRESS| Analytical stress tensor [bar]','STRESS| x y z','STRESS| x 10000 0 0','STRESS| y 0 0 0','STRESS| z 0 0 0',
    'STRESS| 1/3 Trace 3333.3333','PROGRAM ENDED AT 10:00'].join('\n');
}
