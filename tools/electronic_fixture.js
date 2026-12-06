const lines=rows=>[...rows,''].join('\n');
const points=[[0,0,0],[.25,0,0],[.5,0,0],[0,.5,0],[0,.25,0],[0,0,0]];
const spectrum=(k,b)=>b===1 ? [-2+k*.06,-1.8+k*.04,1,1] : [1.1+k*.08,1.4+k*.04,0,0];
const header=['2 2 1 2','1 1 1 1 1','1','CAR','Si O'];
const eigenval=lines([...header,'4 6 2',...points.flatMap((row,k)=>['',row.join(' ')+' 0',...([1,2].map(b=>b+' '+spectrum(k,b).join(' ')))])]);
const dos=lines([...header,'4 -4 5 0.8 1',
    ...[-4,-2,0,2,4].map((e,i)=>[e,i/4,(4-i)/4,i/2,i/2].join(' ')),
    ...[1,2].flatMap(atom=>['4 -4 5 0.8 1',...[-4,-2,0,2,4].map((e,i)=>[e,1,2,atom+i,atom+1+i,3,4].join(' '))])]);
const procar=lines(['PROCAR lm decomposed','# of k-points: 6 # of bands: 2 # of ions: 2',
    ...[0,1].flatMap(s=>points.flatMap((row,k)=>[
        ' k-point '+(k+1)+' : '+row.join(' ')+' weight = 0',
        ...[1,2].flatMap(b=>[' band '+b+' # energy '+spectrum(k,b)[s]+' # occ. '+spectrum(k,b)[2+s],
            ' ion s p d tot',' 1 0.100 0.200 0.300 0.600',' 2 0.050 0.090 0.110 0.250',' tot 0.150 0.290 0.410 0.850'])
    ]))]);
const kpoints=lines(['Si O path','3','Line-mode','Reciprocal',
    '0 0 0 ! Gamma','0.5 0 0 ! X','','0 0.5 0 ! Y','0 0 0 ! Γ']);
const poscar=lines(['Si O','1','8 0 0','0 8 0','0 0 8','Si O','1 1','Direct','0 0 0','0.5 0.5 0.5']);
const incar=lines(['IBRION = -1','ISPIN = 2','LORBIT = 10']);
const outcar=lines(['vasp.5.4.4','IBRION = -1',' E-fermi : 0.9500 XC(G=0): -0.5']);
const slabPoscar=lines(['Si O slab','1','8 0 0','0 8 0','0 0 20','Si O','1 1','Direct','0 0 .35','0.5 0.5 .65']);
function vacuumFixture(transform=value=>value) {
    const scalar=Array.from({length:80},(_,k)=>{
        const z=k*.25, base=z>=14 ? 5.2 : z<6.25 ? 4.8 : -.9+.2*Math.sin(z);
        return [.02,.04,.06,.08].map((delta,i)=>transform(base+delta,k,i)).join(' ');
    });
    return lines(['2 2 80',...scalar]);
}
const locpot=slabPoscar+'\n'+vacuumFixture();
const staticRun=(cutoff,energy)=>lines(['vasp.5.4.4',' NIONS = 2 IBRION = -1 NSW = 0 ISIF = 2 NELM = 60',
    ' ENCUT = '+cutoff+' EDIFF = 1e-6 ISMEAR = 0 SIGMA = 0.05 ISPIN = 1',
    ' VRHFIN =Si: s2p2',' VRHFIN =O: s2p4',' ions per type = 1 1',
    ' --- Iteration 1( 1) ---',' --- aborting loop because EDIFF is reached ---',
    ' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
    ' free  energy TOTEN = '+(energy-.01)+' eV',' energy without entropy = '+energy+' energy(sigma->0) = '+energy,
    ' LOOP+: cpu time 1',' General timing and accounting informations for this job:']);
module.exports={eigenval,dos,procar,kpoints,poscar,incar,outcar,slabPoscar,vacuumFixture,locpot,staticRun};
