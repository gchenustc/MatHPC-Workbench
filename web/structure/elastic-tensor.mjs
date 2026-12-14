import {fail,datFile} from './spectra-core.mjs';
import {diagonalize,square} from './lattice-math.mjs';

// Engineering shear strain, stress vector (xx, yy, zz, yz, xz, xy).
// We diagonalize the orthonormal Kelvin representation, so the spectrum is
// invariant under rigid rotations. A stressed crystal needs additional terms.
const D=[1,1,1,Math.SQRT2,Math.SQRT2,Math.SQRT2];
const average=(K,G)=>({K,G,E:9*K*G/(3*K+G),nu:(3*K-2*G)/(2*(3*K+G))});
const sums=A=>[A[0][0]+A[1][1]+A[2][2],A[0][1]+A[0][2]+A[1][2],A[3][3]+A[4][4]+A[5][5]];
export function elasticProperties(input){
    if(input.length!==6||!input.every(r=>r.length===6&&r.every(Number.isFinite)))fail('elasticRow');
    let peak=0,asymmetry=0;
    const C=D.map((_,i)=>D.map((_,j)=>{
        const a=input[i][j],b=input[j][i];
        peak=Math.max(peak,Math.abs(a));asymmetry=Math.max(asymmetry,Math.abs(a-b));
        return .5*(a+b);
    }));
    if(peak>1e9)fail('elasticScale');
    const ratio=peak?asymmetry/peak:0;
    const base={C,asymmetry,ratio};
    // Decline large disagreements rather than hiding them by symmetrizing.
    if(ratio>.01)return {...base,state:'asymmetric'};
    if(peak<1e-12)return {...base,state:'singular',values:Array(6).fill(0)};
    const matrix=square(6);
    for(let i=0;i<6;i++)for(let j=0;j<6;j++)matrix.re[i*6+j]=C[i][j]*D[i]*D[j]/peak;
    const {eigen,values:scaled}=diagonalize(matrix);
    const values=Array.from(scaled,x=>x*peak);
    const min=values[0],max=values.at(-1),epsilon=Math.max(Math.abs(min),Math.abs(max))*1e-9;
    if(min<=epsilon)return {...base,values,state:min < -epsilon?'negative':'singular'};
    const S=D.map((di,i)=>D.map((dj,j)=>di*dj*eigen.reduce((sum,v,k)=>sum+v[2*i]*v[2*j]/values[k],0)));
    const [a,b,c]=sums(C),[u,v,w]=sums(S);
    const voigt=average((a+2*b)/9,(a-b+3*c)/15),reuss=average(1/(u+2*v),15/(4*(u-v)+3*w));
    const hill=average((voigt.K+reuss.K)/2,(voigt.G+reuss.G)/2);
    const anisotropy=5*(voigt.G/reuss.G)+voigt.K/reuss.K-6;
    if(!Number.isFinite(anisotropy)||!(reuss.K>0&&reuss.G>0))fail('elasticScale');
    return {...base,state:'positive',S,values,voigt,reuss,hill,anisotropy:Math.max(0,anisotropy)};
}

function normalized(v){
    if(v.length!==3||!v.every(Number.isFinite))fail('elasticVector');
    const norm=Math.hypot(...v);
    if(!(norm>0&&Number.isFinite(norm)))fail('elasticVector');
    return v.map(x=>x/norm);
}
const dot=(v,w)=>v.reduce((s,n,i)=>s+n*w[i],0);
const bilinear=(u,S,v)=>S.reduce((s,row,i)=>s+u[i]*dot(row,v),0);
const uniaxial=([a,b,c])=>[a*a,b*b,c*c,b*c,a*c,a*b];
export function directionElastic(S,axis,transverse){
    const n=normalized(axis),m=normalized(transverse);
    if(Math.abs(dot(n,m))>1e-8)fail('elasticVector');
    const v=uniaxial(n),w=uniaxial(m);
    const [a,b,c]=n,[x,y,z]=m;
    const shear=[2*a*x,2*b*y,2*c*z,b*z+c*y,a*z+c*x,a*y+b*x];
    const E=1/bilinear(v,S,v),G=1/bilinear(shear,S,shear),nu=-bilinear(w,S,v)*E;
    const beta=1000*bilinear(v,S,[1,1,1,0,0,0]);
    return {n,m,E,G,nu,beta};
}
export const sectionPlanes=['XY','XZ','YZ'];
export function elasticSection(S,plane,angle){
    if(!sectionPlanes.includes(plane)||!Number.isFinite(angle))fail('elasticVector');
    const a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
    const axes=(x,y)=>Array.from('XYZ',d=>d===plane[0]?x:d===plane[1]?y:0);
    return {plane,angle,...directionElastic(S,axes(c,s),axes(-s,c))};
}
export function elasticSections(S){
    return sectionPlanes.map(plane=>Array.from({length:181},(_,i)=>elasticSection(S,plane,i)));
}
const order='XX YY ZZ YZ XZ XY';
export function elasticDat(source,block,type,sections,point){
    const r=block.result;
    const notes=['MatHPC Workbench · 3D elastic stiffness · '+source,
        'Run '+block.run+' | '+block.kind+' | line '+block.line+' | '+block.unit+
        ' | input columns '+block.columns.join(' ')+' | rows '+block.rows.join(' '),
        'Engineering strain, Voigt order '+order+' | status '+r.state+' | no initial stress correction',
        'max abs(Cij-Cji) = '+r.asymmetry+' GPa | relative to largest entry = '+r.ratio];
    if(type==='raw')return datFile(notes,order.split(' ').map(v=>'C_'+v+'_GPa'),block.matrix);
    notes.push('Symmetric part of C. Kelvin eigenvalues (GPa) '+(r.values?.join(' ')||'n/a'));
    if(type==='stiffness'&&r.state!=='asymmetric')return datFile(notes,order.split(' ').map(v=>'C_'+v+'_GPa'),r.C);
    if(!r.S)fail('elasticScale');
    if(type==='compliance')return datFile(notes,order.split(' ').map(v=>'S_'+v+'_GPa^-1'),r.S);
    if(type==='summary')return datFile([...notes,'Universal anisotropy index = '+r.anisotropy],
        ['scheme','K_GPa','G_GPa','E_GPa','Poisson'],['voigt','reuss','hill'].map(key=>[key[0].toUpperCase()+key.slice(1),r[key].K,r[key].G,r[key].E,r[key].nu]));
    if(type==='point'&&point.crystal){
        const {cell,load,cross}=point.crystal;
        notes.push('Direct [uvw] = u*a + v*b + w*c | axes confirmed by user | cell '+cell.kind+
            ' | '+(cell.source||source)+(cell.line?' | OUTCAR lattice line '+cell.line:''),
            ...cell.vectors.map((v,i)=>'abc'[i]+'_A = '+v.join(' ')),
            'n_uvw = '+load.join(' ')+' | m_uvw = '+cross.join(' '));
        if(point.crystal.nRaw&&point.crystal.mRaw)notes.push('n_cartesian_A = '+point.crystal.nRaw.join(' ')+
            ' | m_cartesian_A = '+point.crystal.mRaw.join(' '));
    }
    if(type==='point')return datFile([...notes,'Cartesian loading n and transverse m'],
        ['nx','ny','nz','mx','my','mz','E_GPa','G_GPa','nu','beta_TPa^-1'],[[...point.n,...point.m,point.E,point.G,point.nu,point.beta]]);
    if(type!=='angles')fail('limits');
    return datFile([...notes,'Cartesian angles from first to second axis. Transverse lies in the plane at angle + 90 degrees.'],
        ['angle_deg',...sectionPlanes.flatMap(n=>['E_GPa','G_GPa','nu','beta_TPa^-1'].map(q=>n+'_'+q))],
        sections[0].map(({angle},i)=>[angle,...sections.flatMap(group=>{
            const p=group[i];return [p.E,p.G,p.nu,p.beta];
        })]));
}
