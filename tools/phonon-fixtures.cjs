'use strict';
// Synthetic diatomic lattice for independent checks of reduced coordinates, phase, and mass.
const lattice='lattice:\n- [4,0,0]\n- [0,4,0]\n- [0,0,4]\npoints:\n- symbol: H\n  coordinates: [0,0,0]\n  mass: 1\n- symbol: He\n  coordinates: [0.5,0.5,0.5]\n  mass: 4\n';
const recip='reciprocal_lattice:\n- [0.25,0,0]\n- [0,0.25,0]\n- [0,0,0.25]\n';
function data({bands=true,n=17,vectors=true,points=true,turn=false}={}){
    const lines=['nqpoint: '+3*n,'natom: 2'];
    if(bands)lines.push('npath: 3','segment_nqpoint:','- '+n,'- '+n,'- '+n,'labels:',
        "- [ '$\\Gamma$', 'X' ]","- [ 'X', 'M' ]","- [ 'R', '$\\Gamma$' ]");
    lines.push(recip,points?lattice:'','phonon:');
    for(let path=0;path<3;path++)for(let i=0;i<n;i++){
        const x=i/(n-1),v=Math.PI*(path+x),s=Math.sin(v/3);
        const q=[[.5*x,0,0],[.5,.5*x,0],[.5*(1-x),.5*(1-x),.5*(1-x)]][path];
        const f=[-.005+2*s-3*Math.exp(-((x-.42)**2)/.028)*(path===1),2.75*s,3.3*s,5.3+.75*Math.cos(v),7+.4*s,8-.45*s];
        lines.push('- q-position: ['+q+']',bands?'  distance: '+x:'  weight: 2','  band:');
        for(const [j,value] of f.entries()){
            lines.push('  - # '+(j+1),'    frequency: '+value);
            if(vectors){
                lines.push('    eigenvector:');
                for(const a of [0,1]){
                    lines.push('    - # atom '+a);
                    const angle=Math.PI*(.16+.28*x);
                    const h=j<3?Math.cos(angle):-Math.sin(angle),he=j<3?Math.sin(angle):Math.cos(angle);
                    for(let k=0;k<3;k++){
                        const value=turn?(a?'[0,'+he+']':'['+h+',0]'):(a&&j>=3?'[0, 1]':'[1, 0]');
                        lines.push('      - '+(j%3===k?value:'[0, 0]'));
                    }
                }
            }
        }
    }
    return lines.join('\n')+'\n';
}
function dos(){
    const s=['# synthetic vibrational density'];
    for(let i=-40;i<=180;i++){
        const v=i/20;
        s.push(v+' '+[.6,1.3,2.7,3.15,4.7,6,7.35,7.75].reduce((a,x)=>a+Math.exp(-((x-v)**2)/.06),0));
    }
    return s.join('\n');
}
function outcar(scaled=false){
    let s='vasp.5.4.4\n VRHFIN =H: synthetic\n VRHFIN =He: mock\n POMASS = 1.0 4.0\n ions per type = 1 1\n NIONS = 2\n';
    s+='direct lattice vectors reciprocal lattice vectors\n4 0 0 .25 0 0\n0 4 0 0 .25 0\n0 0 4 0 0 .25\n';
    for(let t=0;t<=(scaled?1:0);t++){
        s+=t?'Eigenvectors after division by SQRT(mass)\n':'Eigenvectors and eigenvalues of the dynamical matrix\n';
        for(let i=1;i<=6;i++)s+=i+(i===6?' f/i= ':' f  = ')+(7-i)+'.0 THz 10 2PiTHz ...\n'+
            'X Y Z dx dy dz\n0 0 0 1 0 0\n2 2 2 '+(t?.5:1)+' 0 0\n\n';
    }
    return s;
}
module.exports={data,lattice,recip,dos,outcar};
