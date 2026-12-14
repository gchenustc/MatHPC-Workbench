// Molecular thermal corrections, not lattice thermodynamics. Reference:
// https://vaspkit.com/tutorials.html (501/502; no automatic deletion here)
// https://cccbdb.nist.gov/thermox.asp and https://gaussian.com/thermo/
import {atomicWeight} from './atomic-weights.mjs';
import {parseVasp} from './vasp.mjs';

const k=1.380649e-23,h=6.62607015e-34,e=1.602176634e-19,u=1.66053906892e-27;
const kB=k/e,perCm=h*299792458*100/e,jMol=e*6.02214076e23;
export const maxThermalInput=32*1024*1024;
const maxModes=3000;
function fail(code){throw new RangeError(code);}
function scalar(s){
    if(typeof s==='number')return s;
    if(typeof s!=='string'||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(s.trim()))return NaN;
    return Number(s.trim().replace(/[dD]/,'e'));
}
function positive(raw,code,max=1e12,min=1e-12){
    const value=scalar(raw);
    if(!(value>=min&&value<=max))fail(code);
    return value;
}
function integer(raw,code,min=1){
    const value=positive(raw,code,100000,min);
    if(!Number.isSafeInteger(value))fail(code);
    return value;
}

// Read a single OUTCAR sequence. A repeated sequence (e.g. a second
// dynamical matrix) must not silently double the mode count or overwrite it.
export function parseVaspFrequencies(text){
    if(typeof text!=='string'||text.includes('\0')||text.length>maxThermalInput)fail('source');
    const modes=[];
    function append(id,f,imaginary){
        if(!Number.isFinite(f)||Math.abs(f)>1e6||modes.length>=maxModes)fail('frequency');
        if(id!==modes.length+1)fail('sequence');
        modes.push({id,frequency:imaginary?-Math.abs(f):f,imaginary:imaginary||f<0});
    }
    if(/^[ \t]*\d+[ \t]+f[ \t]*(?:\/[ \t]*i[ \t]*)?=/im.test(text)){
        for(const row of text.matchAll(/[^\r\n]+/g)){
            const m=/^\s*(\d+)\s+f\s*(\/\s*i\s*)?=/i.exec(row[0]);
            if(!m)continue;
            const value=/(?:^|\s)(\S+)\s+cm(?:\^?-1|⁻¹)(?=\s|$)/i.exec(row[0].slice(m[0].length));
            if(!value)fail('frequency');
            append(+m[1],scalar(value[1]),Boolean(m[2]));
        }
    }else{
        // No implicit unit inference from other logs, tables or labels.
        const tokens=text.trim().split(/[\s,;，；]+/,maxModes+1);
        for(const token of tokens)append(modes.length+1,scalar(token),false);
    }
    if(!modes.length)fail('frequency');
    return modes;
}

// Symmetric 3x3 Jacobi rotations for the inertia tensor, in u Å².
function principal(A){
    for(let step=0;step<32;step++){
        let a=0,b=1;
        for(const [i,j] of [[0,2],[1,2]])if(Math.abs(A[i][j])>Math.abs(A[a][b]))[a,b]=[i,j];
        if(Math.abs(A[a][b])<1e-14*Math.max(1,A[0][0],A[1][1],A[2][2]))break;
        const theta=0.5*Math.atan2(2*A[a][b],A[b][b]-A[a][a]),c=Math.cos(theta),s=Math.sin(theta);
        const x=A[a][a],y=A[b][b],z=A[a][b],l=3-a-b;
        A[a][a]=c*c*x+s*s*y-2*c*s*z;
        A[b][b]=s*s*x+c*c*y+2*c*s*z;
        A[a][b]=A[b][a]=0;
        const p=A[a][l],q=A[b][l];
        A[a][l]=A[l][a]=c*p-s*q;
        A[b][l]=A[l][b]=s*p+c*q;
    }
    return A.map((r,i)=>r[i]).sort((a,b)=>a-b);
}

// Coordinates must represent one intact isolated molecule, not a wrapped cell.
export function gasFromPoscar(text){
    if(typeof text!=='string'||text.length>1024*1024)fail('geometry');
    let atoms;
    try{atoms=parseVasp(text).getFrame(0).atoms;}catch{fail('geometry');}
    if(atoms.length<2||atoms.length>1002||atoms.some(a=>a.movable?.includes(false)))fail('geometry');
    const masses=atoms.map(a=>positive(atomicWeight.get(a.element),'geometry'));
    const mass=masses.reduce((a,b)=>a+b,0);
    const com=[0,1,2].map(j=>atoms.reduce((v,a,i)=>v+a.position[j]*masses[i],0)/mass);
    const tensor=com.map(()=>[0,0,0]);
    atoms.forEach((atom,i)=>{
        const r=atom.position.map((v,j)=>v-com[j]),r2=r.reduce((s,v)=>s+v*v,0);
        for(let a=0;a<3;a++)for(let b=0;b<3;b++)tensor[a][b]+=masses[i]*((a===b?r2:0)-r[a]*r[b]);
    });
    const moments=principal(tensor);
    if(!(moments[2]>1e-8&&Number.isFinite(moments[2])))fail('geometry');
    const linear=moments[0]<moments[2]*1e-7;
    return {atoms:atoms.length,mass,model:linear?'linear':'nonlinear',moments:linear?[(moments[1]+moments[2])/2]:moments};
}

function rigidRotor(options,temperature,count){
    const linear=options.model==='linear';
    const atoms=integer(options.atoms,'atoms',linear?2:3);
    const expected=3*atoms-(linear?5:6);
    if(count!==expected)fail('count');
    const mass=positive(options.mass,'mass'),pressure=positive(options.pressure,'pressure');
    const sigma=integer(options.sigma,'sigma'),multiplicity=integer(options.multiplicity,'multiplicity');
    const moments=Array.isArray(options.moments)?options.moments:String(options.moments).trim().split(/[\s,，;]+/);
    if(moments.length!==(linear?1:3))fail('moments');
    const I=moments.map(v=>positive(v,'moments')).sort((a,b)=>a-b);
    if(!linear&&I[0]+I[1]<I[2]*(1-1e-6))fail('moments');
    const kT=k*temperature;
    const qTrans=(2*Math.PI*mass*u*kT/(h*h))**1.5*kT/(pressure*1e5);
    const ratios=I.map(i=>8*Math.PI**2*i*u*1e-20*kT/(h*h));
    const qRot=(linear?ratios[0]:Math.sqrt(Math.PI*ratios[0]*ratios[1]*ratios[2]))/sigma;
    const rot=linear?1:1.5;
    return {params:{atoms,mass,pressure,sigma,multiplicity,moments:I},cold:ratios[0]<10,
        translation:1.5*kT/e,rotation:rot*kT/e,pV:kT/e,
        sTrans:kB*(Math.log(qTrans)+2.5),sRot:kB*(Math.log(qRot)+rot),sElec:kB*Math.log(multiplicity)};
}

export function vaspThermal(modes,options={}){
    const {model='adsorbate',excluded=[],reviewed=false,floor50=false}=options;
    if(!['adsorbate','linear','nonlinear'].includes(model)||floor50&&model!=='adsorbate')fail('model');
    const temperature=positive(options.temperature,'temperature',1e5,1e-6),kt=kB*temperature;
    if(!Array.isArray(modes)||!modes.length||modes.length>maxModes||!Array.isArray(excluded))fail('frequency');
    const skip=new Set(excluded);
    if(skip.size!==excluded.length||excluded.some(id=>!Number.isInteger(id)||id<1||id>modes.length))fail('sequence');
    let zpe=0,vibration=0,sVib=0,low=0,imaginary=0;
    const records=modes.map(({id,frequency:f,imaginary:imag},index)=>{
        if(id!==index+1||!Number.isFinite(f)||Math.abs(f)>1e6)fail('frequency');
        if(imag||f<=0)imaginary++;
        else if(f<50)low++;
        if(skip.has(id))return {id,frequency:f,used:null};
        if(imag||f<=0)fail('imaginary');
        const used=floor50?Math.max(50,f):f;
        const energy=perCm*used,x=energy/kt,excitation=energy/Math.expm1(x);
        zpe+=energy/2;
        vibration+=excitation;
        sVib+=kB*(excitation/kt-Math.log(-Math.expm1(-x)));
        return {id,frequency:f,used};
    });
    const count=modes.length-skip.size;
    if(!count)fail('empty');
    const gas=model==='adsorbate'?null:rigidRotor(options,temperature,count);
    if((gas||low||skip.size)&&reviewed!==true)fail('review');
    const {translation=0,rotation=0,pV=0,sTrans=0,sRot=0,sElec=0}=gas||{};
    const U=zpe+vibration+translation+rotation,H=U+pV,S=sVib+sTrans+sRot+sElec,TS=temperature*S,G=H-TS;
    if(![U,H,S,TS,G].every(Number.isFinite))fail('frequency');
    return {model,temperature,gas:gas?.params,cold:gas?.cold??false,records,count,low,imaginary,floor50,
        zpe,vibration,translation,rotation,pV,sVib,sTrans,sRot,sElec,U,H,S,TS,G,SJmol:S*jMol};
}

export function thermalDat(r){
    const lines=['# MatHPC | molecular thermal correction | '+r.model+' | T_K='+r.temperature,
        '# Reference: electronic energy WITHOUT ZPE. Add G_corr once; not a reaction energy.',
        '# H_corr=U_corr+pV; G_corr=H_corr-T*S; ZPE already included in U_corr, H_corr and G_corr.'];
    if(r.gas){
        const p=r.gas;
        lines.push('# Ideal gas, high-T rigid rotor, harmonic vibrations; electronic degeneracy = spin multiplicity.',
            '# p_bar='+p.pressure+' atoms='+p.atoms+' mass_u='+p.mass+' sigma='+p.sigma+' multiplicity='+p.multiplicity,
            '# moments_u_A^2='+p.moments.join(' ')+'; check intact, unconstrained geometry and assignments.');
        if(r.cold)lines.push('# WARNING: T < 10 times largest rotational temperature; classical rotation may be inaccurate.');
    }else lines.push('# Adsorbate: selected vibrations only; pV neglected, H_corr ~ U_corr and G_corr ~ F_corr.',
        '# No separate translation, rotation, electronic or configurational entropy.');
    lines.push('# Modes used='+r.count+'/'+r.records.length+'; imaginary/zero='+r.imaginary+'; below_50_cm^-1='+r.low+
        '; positive_frequency_floor_cm^-1='+(r.floor50?'50':'none'));
    if(r.imaginary)lines.push('# WARNING: imaginary/zero modes excluded manually; a minimum is not established by exclusion.');
    if(r.low)lines.push('# WARNING: low modes are entropy-sensitive; check assignments and approximation.');
    const value=x=>String(+x.toPrecision(12));
    for(const [label,x] of Object.entries({ZPE:r.zpe,U_vib_above_ZPE:r.vibration,U_trans:r.translation,U_rot:r.rotation,
        pV:r.pV,U_corr:r.U,H_corr:r.H,TS:r.TS,G_corr:r.G}))lines.push('# '+label+'_eV = '+value(x));
    for(const [label,x] of Object.entries({S_vib:r.sVib,S_trans:r.sTrans,S_rot:r.sRot,S_elec:r.sElec,S:r.S}))
        lines.push('# '+label+'_eV_per_K = '+value(x));
    lines.push('# S_J_per_mol_K = '+value(r.SJmol),'# index\toriginal_cm^-1\tused_cm^-1\tdecision');
    for(const {id,frequency,used} of r.records)lines.push([id,frequency,used??'NA',used==null?'excluded':used===frequency?'kept':'floored'].join('\t'));
    return lines.join('\n')+'\n';
}
