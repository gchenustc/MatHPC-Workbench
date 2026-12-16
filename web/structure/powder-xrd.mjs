// Kinematic powder profile: no peak fitting, phase matching or refinement.
// Reciprocal vectors in cycles per Å. A Friedel pair is evaluated once and
// counted twice. Coincident lines are summed, not assumed symmetry equivalent.
import {coordinateTransform} from './geometry-edit.mjs';
import {cross,dot,norm,isAngstrom} from './periodic-distance.mjs';
import {elementStyle} from './visual/elements.mjs';

// Selected neutral-atom coefficients: International Tables C (1992), Table 6.1.1.4.
// Numerical values checked against https://github.com/project-gemmi/gemmi/blob/master/include/gemmi/it92.hpp
// c, a1,b1, ..., a4,b4 for f0(s)=c+Σai exp(-bi s²), s=sin(theta)/lambda.
// https://dictionary.iucr.org/Cromer%E2%80%93Mann_coefficients
const neutral=new Map([
    ['H',[.003038,.493002,10.5109,.322912,26.1257,.140191,3.14236,.04081,57.7997]],
    ['C',[.2156,2.31,20.8439,1.02,10.2075,1.5886,.5687,.865,51.6512]],
    ['N',[-11.529,12.2126,.0057,3.1322,9.8933,2.0125,28.9975,1.1663,.5826]],
    ['O',[.2508,3.0485,13.2771,2.2868,5.7011,1.5463,.3239,.867,32.9089]],
    ['Na',[.676,4.7626,3.285,3.1736,8.8422,1.2674,.3136,1.1128,129.424]],
    ['Al',[1.1151,6.4202,3.0387,1.9002,.7426,1.5936,31.5472,1.9646,85.0886]],
    ['Si',[1.1407,6.2915,2.4386,3.0353,32.3337,1.9891,.6785,1.541,81.6937]],
    ['Cl',[-9.5574,11.4604,.0104,7.1964,1.1662,6.2556,18.5194,1.6455,47.7784]],
    ['Fe',[1.0369,11.7695,4.7611,7.3573,.3072,3.5222,15.3535,2.3045,76.8805]],
    ['Ni',[1.0341,12.8376,3.8785,7.292,.2565,4.4438,12.1763,2.38,66.3421]],
    ['Cu',[1.191,13.338,3.5828,7.1676,.247,5.6158,11.3966,1.6735,64.8126]],
    ['Zn',[1.3041,14.0743,3.2655,7.0318,.2333,5.1652,10.3163,2.41,58.7097]],
    ['Ag',[5.179,19.2808,.6446,16.6885,7.4726,4.8045,24.6605,1.0463,99.8156]],
    ['La',[2.14678,20.578,2.94817,19.599,.244475,11.3727,18.7726,3.28719,133.124]],
    ['Pt',[11.6883,27.0059,1.51293,17.7639,8.81174,15.7131,.424593,5.7837,38.6103]]
]);
const zh=s=>s, rad=Math.PI/180, tau=2*Math.PI;
export const XRD_FILE_LIMIT=2*1024*1024;
const inside=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
function factor(species,s2) {
    const row=species.coefficients;
    if (!row) return species.z;
    let f=row[0];
    for (let i=1;i<9;i+=2) f+=row[i]*Math.exp(-row[i+1]*s2);
    return f;
}

function structure(frame,tr) {
    if (!isAngstrom(frame) || !frame.cell || ![0,1,2].every(i=>frame.pbc?.[i]===true &&
        (!frame.pbcKnown ? !frame.lammps : frame.pbcKnown[i]===true)))
        throw Error(tr('需要 Å 单位、三维周期边界已确认的晶胞。','Use an Å cell with confirmed periodicity in all three directions.'));
    if (!Array.isArray(frame.atoms) || !inside(frame.atoms.length,1,2048))
        throw Error(tr('仅支持 1 至 2,048 个原子条目。','Use 1 to 2,048 atom entries.'));
    const {toFractional}=coordinateTransform(frame.cell,frame.origin??[0,0,0]);
    const [a,b,c]=frame.cell, volume=dot(a,cross(b,c));
    if (!Number.isFinite(volume) || Math.abs(volume)<1e-8 || frame.cell.some(v=>norm(v)>1e4))
        throw Error(tr('晶胞体积或尺度无效。','Invalid cell scale or volume.'));
    const reciprocal=[cross(b,c),cross(c,a),cross(a,b)].map(row=>row.map(n=>n/volume));
    const types=new Map(),sites=[];
    let partial=false;
    for (const atom of frame.atoms) {
        const {z,symbol}=elementStyle(atom.element);
        if (!z || symbol!==atom.element) throw Error(tr('需为每个原子指定元素。','Resolve every atom to a chemical element first.'));
        if (!types.has(symbol)) types.set(symbol,{symbol,z,coefficients:neutral.get(symbol),points:[]});
        const occupancy=atom.occupancy===undefined ? 1 : atom.occupancy;
        if (!Number.isFinite(occupancy) || occupancy<=0 || occupancy>1)
            throw Error(tr('占位率须在 (0, 1] 内。','Occupancy must be in (0, 1].'));
        const f=toFractional(atom.position).map(n=>{
            if (Math.abs(n)>1e6) throw Error(tr('原子坐标超出范围。','Coordinate exceeds range.'));
            return n-Math.floor(n);
        });
        const same=sites.find(s=>s.f.every((n,i)=>Math.abs(n-f[i]-Math.round(n-f[i]))<1e-8));
        if (same) {
            same.total+=occupancy;
            if (same.total>1+1e-10) throw Error(tr('存在跨周期重复原子或位点总占位率大于 1。',
                'Duplicate periodic sites or total occupancy above 1.'));
        } else sites.push({f,total:occupancy});
        if (occupancy!==1) partial=true;
        types.get(symbol).points.push([...f,occupancy]);
    }
    return {reciprocal,types:[...types.values()],partial};
}

function squaredAmplitude(types,h,k,l,s2) {
    let re=0,im=0,scale=0;
    for (const species of types) {
        const f=factor(species,s2);
        for (const [x,y,z,occ] of species.points) {
            const phase=tau*(h*x+k*y+l*z), weight=occ*f;
            re+=weight*Math.cos(phase);
            im+=weight*Math.sin(phase);
            scale+=Math.abs(weight);
        }
    }
    const squared=re*re+im*im;
    return squared<=1e-18*scale*scale ? 0 : squared;
}
const negatives=arr=>Number(arr[0]<0)+Number(arr[1]<0)+Number(arr[2]<0);
const order=(a,b)=>negatives(a)-negatives(b) || b[0]-a[0] || b[1]-a[1] || b[2]-a[2];
const invert=hkl=>hkl.map(n=>n===0 ? 0 : -n);

export function simulatePowderXrd(frame,{wavelength=1.5406,min=10,max=90,fwhm=.15,step=.02,tr=zh}={}) {
    // Decimal endpoints such as 127.2 and 128.2 can differ by just under 1 in binary.
    // Allow only roundoff at the upper endpoint's scale, not a fraction of a scan step.
    if (!inside(wavelength,.5,3) || !inside(min,0,178) || !inside(max,1,179) || max-min<1-Number.EPSILON*max)
        throw Error(tr('波长 0.5–3 Å，2θ 为 0–179°，跨度至少 1°。','Use λ = 0.5–3 Å and a 2θ window of at least 1° within 0–179°.'));
    if (!inside(fwhm,.02,5) || !inside(step,.001,.2) || step>fwhm/2 || (max-min)/step>20000+1e-7)
        throw Error(tr('半高宽 0.02–5°，步长 0.001–0.2° 且不超过半高宽的一半，最多 20,001 点。',
            'Use 0.02–5° FWHM and 0.001–0.2° steps, at most half the width and 20,001 points.'));
    const {types,reciprocal,partial}=structure(frame,tr);
    const gMax=2*Math.sin(max*rad/2)/wavelength, gMin=2*Math.sin(min*rad/2)/wavelength;
    // |h| = |a·g| <= |a| gMax, etc. Bounds remain valid for a skew cell.
    const bounds=frame.cell.map(row=>Math.floor(norm(row)*gMax+1e-9));
    const cost=bounds.reduce((n,x)=>n*(2*x+1),1);
    const limit=()=>{throw Error(tr('预计反射数过多，请换用较小晶胞或减小 2θ 上限。',
        'Too many candidate reflections. Use a smaller cell or reduce the upper angle.'));};
    if (cost>360000 || cost*frame.atoms.length>12000000) limit();
    const [p,q,r]=bounds,[a,b,c]=reciprocal, lines=[];
    for (let h=0;h<=p;h++) for (let k=h ? -q : 0;k<=q;k++) for (let l=h || k ? -r : 1;l<=r;l++) {
        const g=Math.hypot(h*a[0]+k*b[0]+l*c[0],h*a[1]+k*b[1]+l*c[1],h*a[2]+k*b[2]+l*c[2]);
        if (!g || g<gMin-1e-12 || g>gMax+1e-12) continue;
        const f2=squaredAmplitude(types,h,k,l,g*g/4);
        if (!f2) continue;
        const sinTheta=g*wavelength/2, theta=Math.asin(sinTheta);
        const lp=(1+Math.cos(2*theta)**2)/(sinTheta**2*Math.cos(theta));
        if (lines.length>=32000 || !Number.isFinite(lp)) limit();
        lines.push({hkl:[h,k||0,l||0],twoTheta:2*theta/rad,d:1/g,weight:2*f2*lp});
    }
    const peaks=[];
    for (const line of lines.sort((u,v)=>u.twoTheta-v.twoTheta)) {
        let peak=peaks.at(-1);
        if (!peak || line.twoTheta-peak.twoTheta>1e-7) {
            if (peaks.length>=3000) limit();
            peak={twoTheta:line.twoTheta,d:line.d,hkls:[],weight:0};
            peaks.push(peak);
        }
        peak.weight+=line.weight;
        peak.hkls.push(line.hkl,invert(line.hkl));
    }
    const highest=Math.max(0,...peaks.map(p=>p.weight));
    const intervals=Math.floor((max-min)/step+1e-8);
    const profile=Array.from({length:intervals+1},(_,i)=>[min+i*step,0]);
    if (peaks.length*Math.min(profile.length,Math.ceil(6*fwhm/step)+1)>5000000) limit();
    for (const peak of peaks) {
        peak.hkl=peak.hkls.sort(order)[0];
        peak.multiplicity=peak.hkls.length;
        peak.intensity=100*peak.weight/highest;
        const low=Math.max(0,Math.ceil((peak.twoTheta-3*fwhm-min)/step));
        const high=Math.min(intervals,Math.floor((peak.twoTheta+3*fwhm-min)/step));
        for (let i=low;i<=high;i++) {
            const t=(profile[i][0]-peak.twoTheta)/fwhm;
            profile[i][1]+=peak.intensity*Math.exp(-4*Math.LN2*t*t);
        }
    }
    const peakY=Math.max(...profile.map(p=>p[1]));
    if (peakY>0) for (const point of profile) point[1]=100*point[1]/peakY;
    const fallback=types.filter(s=>!s.coefficients).map(s=>s.symbol);
    return {wavelength,min,max,fwhm,step,peaks,profile,fallback,partial};
}

const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
// Plain two-column data and unitless angle headers are in degrees. A declared
// unit must agree with both the plot and exp_2theta_deg in the TSV export.
function experimentHeader(line,tr,comment=false) {
    const angle=line.match(/^(?:2[ _-]?(?:theta|θ|th)|angle|two[ _-]?theta|x)(?=\s|[,;[(_°/])/i);
    const axis=angle || line.match(/^(?:theta|θ|q|d(?:[ _-]?spacing)?)(?=\s|[,;[(_°/])/i);
    if (!axis) return false;
    // A delimited comment can name the signal independently (e.g. I_obs or counts/s).
    // In prose without a delimiter, require a recognizable intensity label.
    const pair=(comment && line.match(/^([^,;\t]+)[,;\t]\s*[\p{L}_][^\s,;]*(?:\s*(?:\([^,;\t]*\)|\[[^,;\t]*\]))?$/u))
        || line.match(/^([^,;\t]+?)(?: *[,;\t]\s*| +)(?:(?:measured|raw|normalized|total) +)?(?:i(?:ntensity|_(?:obs|raw|meas|calc)|\/i0)?|counts?(?:\/s| +per +second| +rate)?|cps|y|signal)(?:\s*(?:\([^,;\t]*\)|\[[^,;\t]*\]|\/\s*[^\s,;]+))?$/i);
    if (!pair) return false;
    // Accept common axis / unit notation, including when the signal is
    // itself labeled "I / a.u.". A recognized axis still governs the units.
    const suffix=pair[1].slice(axis[0].length).trim().replace(/^(?:_|\/)\s*(?=\S)/,'');
    // Omitted units mean degrees only on a 2θ axis, never on θ, q or d.
    if (!suffix && angle) return true;
    // Distinguish commented headings from prose such as "# angle calibrated, counts".
    if (comment && suffix && !/^(?:(?:\(\s*[^\s()]+\s*\)|\[\s*[^\s[\]]+\s*\])(?:\s*(?:\([^()]+\)|\[[^\[\]]+\]))?|m?rad(?:ians?)?|°|deg\.?|degrees?|度|(?:1\/)?(?:Å|A|nm)(?:\^?-1|⁻¹)?)$/i.test(suffix)) return false;
    const unit=suffix.replace(/^\((.*)\)$|^\[(.*)\]$/,'$1$2').trim();
    if (!angle || !/^(?:°|deg\.?|degrees?|度)$/i.test(unit)) {
        const labels=['实验谱的 2θ 角度必须以度（°）表示。请先换算角度并更新表头。',
            'Experimental 2θ must be in degrees (°). Convert the angles and update the header first.'];
        throw Object.assign(Error(tr(...labels)),{labels});
    }
    return true;
}
export function parseXrdExperiment(text,{tr=zh}={}) {
    if (typeof text!=='string' || text.length>XRD_FILE_LIMIT || new TextEncoder().encode(text).length>XRD_FILE_LIMIT)
        throw Error(tr('实验谱文件限制为 2 MiB。','Experimental file limit: 2 MiB.'));
    const points=[];
    let direction=0,header=false,rows=0;
    for (const line of text.replace(/^\uFEFF/,'').split(/\r\n?|\n/)) {
        if (++rows>60000 || line.length>1024) throw Error(tr('文件行数或单行长度超限。','Too many lines or a line exceeds 1,024 characters.'));
        const clean=line.trim();
        if (!clean) continue;
        if (/^[#!%]/.test(clean)) {
            if (!points.length) experimentHeader(clean.replace(/^[#!%]+\s*/,''),tr,true);
            continue;
        }
        if (!header && !points.length && experimentHeader(clean,tr)) {header=true;continue;}
        const columns=clean.split(/[,;\t]/.test(clean) ? /[,;\t]/ : /\s+/).map(c=>c.trim());
        const x=Number(columns[0]),y=Number(columns[1]);
        if (columns.length!==2 || !columns.every(v=>decimal.test(v)) || !inside(x,0,180) || !inside(y,-1e30,1e30))
            throw Error(tr('第 '+rows+' 行无效；请提供两列数值：2θ (°)、强度。','Invalid row '+rows+'. Expected two numeric columns: 2θ (°), intensity.'));
        if (points.length) {
            const sign=Math.sign(x-points.at(-1)[0]);
            if (!sign || direction && sign!==direction)
                throw Error(tr('实验 2θ 必须单调且不可重复。','Experimental 2θ must be strictly monotonic.'));
            direction=sign;
        }
        if (points.length>=50000) throw Error(tr('实验谱最多 50,000 点。','Maximum 50,000 experimental samples.'));
        points.push([x,y]);
    }
    if (points.length<2 || !points.some(p=>p[1]>0)) throw Error(tr('至少提供两个实验点，并包含正强度。','Provide at least two samples, including a positive intensity.'));
    return direction<0 ? points.reverse() : points;
}

export function xrdOverlay(experimental,calculation,tr=zh) {
    const subset=experimental.filter(([x])=>x>=calculation.min && x<=calculation.max);
    const high=subset.reduce((a,[,v])=>Math.max(a,v),0);
    if (subset.length<2 || high<=0 || subset.some(([,y])=>!Number.isFinite(100*(y/high))))
        throw Error(tr('所选角度范围内至少需要两个实验点且含正强度。','The plotted range requires at least two experimental points with a positive maximum.'));
    return subset.map(([x,y])=>[x,100*(y/high)]);
}

export function xrdData(result,kind='peaks',experimental=[]) {
    const lines=['# Powder XRD; wavelength_A='+result.wavelength+'; 2theta_range_deg='+result.min+':'+result.max+
        '; Gaussian_FWHM_deg='+result.fwhm+'; step_deg='+result.step,
        '# Kinematic |F|^2; unpolarized Lorentz-polarization; both Friedel mates included. Neutral IT92, Z fallback: '+(result.fallback.join(',')||'none'),
        '# Fixed occupancies. No texture, anomalous scattering, thermal motion, background or K-alpha doublet. Not a refinement.'];
    if (kind==='peaks') {
        lines.push('2theta_deg\td_A\th\tk\tl\tmultiplicity\tI_rel\tcoincident_hkl');
        for (const p of result.peaks) lines.push([p.twoTheta,p.d,...p.hkl,p.multiplicity,p.intensity,
            p.hkls.map(h=>'('+h.join(' ')+')').join('; ')].join('\t'));
    } else if (kind==='profile') {
        lines.push('# Each trace retains its own angular grid; experimental data are not re-sampled.',
            'sim_2theta_deg\tsim_I_rel\texp_2theta_deg\texp_I_raw');
        for (let i=0;i<Math.max(result.profile.length,experimental.length);i++)
            lines.push([...(result.profile[i]??['','']),...(experimental[i]??['',''])].join('\t'));
    } else throw Error('Unknown XRD export.');
    return lines.join('\n')+'\n';
}
