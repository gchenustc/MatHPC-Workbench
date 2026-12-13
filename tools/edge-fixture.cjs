'use strict';
const base=require('./electronic_fixture.js');
// Two directions meet at Gamma. The curvature masses are analytically known.
const n=17,points=[...Array.from({length:n},(_,i)=>[.5-.5*i/(n-1),0,0]),
    ...Array.from({length:n},(_,i)=>[0,.5*i/(n-1),0])];
const header=['2 2 1 1','1 1 1 1 1','1','CAR','Si O'];
const bands=points.map(([a,b])=>{
    const t=Math.hypot(a,b)/.5,d=(a+b)*2*Math.PI/8,kin=3.809982116*d*d;
    return [-2.6+.28*Math.cos(5*t),.1-kin/(a?.83:1.42),1.7+kin/(a?.34:.69),4.5+.47*Math.sin(4*t)];
});
const lines=rows=>[...rows,''].join('\n');
const EIGENVAL=lines([...header,'4 '+points.length+' 4',
    ...points.flatMap((v,i)=>['',v.join(' ')+' 0',...bands[i].map((e,j)=>[j+1,e,j<2?2:0].join(' '))])]);
const DOSCAR=lines([...header,'6 -5 221 0.9 1',...Array.from({length:221},(_,i)=>{
    const x=(i-100)/20,y=[-3,-2.7,-1.8,-1.2,-.46,2.1,2.42,3.3,4.1,4.7].reduce((s,m,j)=>s+(j%3+1)*Math.exp(-((x-m)**2)/.11),0);
    return [x,y,i].join(' ');
})]);
const PROCAR=lines(['PROCAR lm decomposed','# of k-points: '+points.length+' # of bands: 4 # of ions: 2',
    ...points.flatMap((v,i)=>[' k-point '+(i+1)+' : '+v.join(' ')+' weight = 0',
        ...bands[i].flatMap((e,j)=>{
            const r=.4+.36*Math.cos(.48*i+j);
            return [' band '+(j+1)+' # energy '+e+' # occ. '+(j<2?2:0),
                ' ion s p d tot',' 1 0.05 '+r+' 0 '+(r+.05),' 2 0 0.05 '+(.8-r)+' '+(.85-r),' tot 0.05 '+(r+.05)+' '+(.8-r)+' 0.9'];
        })])]);
const KPOINTS=lines(['Orthogonal paths',String(n),'Line-mode','Reciprocal','0.5 0 0 ! X','0 0 0 ! Gamma','','0 0 0 ! Gamma','0 .5 0 ! Y']);
module.exports={EIGENVAL,DOSCAR,PROCAR,KPOINTS,POSCAR:base.poscar,INCAR:'IBRION=-1\nISPIN=1\nLORBIT=10\n'};
