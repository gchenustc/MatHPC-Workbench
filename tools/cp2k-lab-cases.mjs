// Small synthetic fixtures shared by the input lab tests. No external library data.
import {readFileSync} from 'node:fs';
import {indexCp2kSchema} from '../web/structure/cp2k-project.mjs';
import {parseDraft} from '../web/structure/cp2k-lab-source.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';

export const schema=indexCp2kSchema(JSON.parse(readFileSync(new URL('../web/structure/cp2k-91-schema.json',import.meta.url),'utf8')));
export const main='demo.inp';
export const input=(text,includes={},table=schema)=>parseDraft(main,new Map([[main,text],...Object.entries(includes)]),table);
export const stringOf=map=>map.get(main);
export const fromMap=map=>parseDraft(main,map,schema);
export function rebuild(text) {
  const src=cp2kInitialSource(readCp2kInput(text)),frame=src.getFrame(0);
  const opts=defaultCp2kOptions(frame,'demo',structuredClone(src.cp2kSettings));
  return buildCp2kInput(frame,opts).text;
}
export const water=`&GLOBAL
  PROJECT demo
  RUN_TYPE ENERGY_FORCE
  PRINT_LEVEL MEDIUM
&END GLOBAL
&FORCE_EVAL
  METHOD QUICKSTEP
  &DFT
    BASIS_SET_FILE_NAME "BASIS_MOLOPT"
    POTENTIAL_FILE_NAME "GTH_POTENTIALS"
    CHARGE 0
    MULTIPLICITY 1
    &QS
      METHOD GPW
    &END QS
    &POISSON
      PERIODIC NONE
      PSOLVER MT
    &END POISSON
    &MGRID
      CUTOFF [Ry] 90
      REL_CUTOFF [Ry] 25
    &END MGRID
    &XC
      &XC_FUNCTIONAL PBE
      &END XC_FUNCTIONAL
      &VDW_POTENTIAL
        POTENTIAL_TYPE PAIR_POTENTIAL
        &PAIR_POTENTIAL
          TYPE DFTD3(BJ)
          REFERENCE_FUNCTIONAL PBE
          PARAMETER_FILE_NAME dftd3.dat
        &END PAIR_POTENTIAL
      &END VDW_POTENTIAL
    &END XC
    &SCF
      SCF_GUESS ATOMIC
      EPS_SCF 0.000001
      MAX_SCF 100
      &OT
        MINIMIZER DIIS
        PRECONDITIONER FULL_SINGLE_INVERSE
      &END OT
    &END SCF
  &END DFT
  &SUBSYS
    &CELL
      A [angstrom] 14.0 0 0
      B [angstrom] 0 13.0 0
      C [angstrom] 0 0 12.0
      PERIODIC NONE
    &END CELL
    &COORD
      UNIT ANGSTROM
      O 7.00 6.207 6.0
      H 7.757 6.793 6.0
      H 6.243 6.793 6.0
    &END COORD
    &KIND O
      ELEMENT O
      BASIS_SET DZVP-MOLOPT-SR-GTH-q6
      POTENTIAL GTH-PBE-q6
    &END KIND
    &KIND H
      ELEMENT H
      BASIS_SET DZVP-MOLOPT-SR-GTH-q1
      POTENTIAL GTH-PBE-q1
    &END KIND
  &END SUBSYS
&END FORCE_EVAL
`;
export const md=water.replace('RUN_TYPE ENERGY_FORCE','RUN_TYPE MD')+`&MOTION
  &MD
    ENSEMBLE NVE
    TIMESTEP [fs] 0.5
    TEMPERATURE [K] 300
    STEPS 100
  &END MD
&END MOTION
`;
export const noType=water.replace(/^\s*TYPE DFTD3\(BJ\)\n/m,'');
export const noDispersion=water.replace(/\s*&VDW_POTENTIAL\b[\s\S]+?&END VDW_POTENTIAL/,'');
export const periodic=water.replaceAll('PERIODIC NONE','PERIODIC XYZ').replace('PSOLVER MT','PSOLVER PERIODIC');

// Toy PSF and CHARMM parameters for a three-site mechanical/electrostatic
// interface test only. No force-field accuracy or production use is implied.
export const psf=`PSF

       1 !NTITLE
 REMARKS synthetic three-site water
       3 !NATOM
       1 WAT     1 HOH  O    O     -0.800000       15.9990           0
       2 WAT     1 HOH  H1   H      0.400000        1.0080           0
       3 WAT     1 HOH  H2   H      0.400000        1.0080           0

       2 !NBOND: bonds
       1       2       1       3

       1 !NTHETA: angles
       2       1       3

       0 !NPHI: dihedrals

       0 !NIMPHI: impropers

       0 !NDON: donors

       0 !NACC: acceptors

       0 !NNB

       0       0       0

       1       0 !NGRP
       0       0       0

`;
export const prm=`* synthetic
*

BONDS
O H  450.0  0.96
ANGLES
H O H   55.0 104.52
DIHEDRALS
IMPROPER
NONBONDED
O   0.0 -0.1521 1.7682
H   0.0 -0.0460 0.2245
END
`;
