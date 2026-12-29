// Native thermo pressure columns, not per-atom stress or arbitrary c_ID vectors.
// https://docs.lammps.org/compute_pressure.html
// https://docs.lammps.org/thermo_style.html
// This is a check of printed values, not a recomputation of the virial or a
// pass/fail criterion: rounding and the chosen pressure compute matter.
import {thermoColumnUnit} from './lammps-thermo.mjs';

const fields = Object.freeze(['pxx','pyy','pzz','pxy','pxz','pyz','press']);
export {fields as pressureFields};
export const pressureLabel = key => key[0].toUpperCase()+key.slice(1);
const isDimension = value => value===2 || value===3;
const finite = value => Number.isFinite(value) ? value : null;

// Use only the mapped keys and units of this run. In particular neither a Pzz
// column nor a zero Pzz establishes dimensionality. Renaming a heading is OK;
// multiple columns claiming the same role are not interchangeable.
function plan(segment,requested) {
    const logged=isDimension(segment.dimension) ? segment.dimension : null;
    const choice=requested ?? logged;
    const unit=thermoColumnUnit('press',segment.units);
    const reason=!isDimension(choice) ? 'dimension-required' :
        logged!==null && choice!==logged ? 'dimension-conflict' : null;
    const dimension=reason ? null : choice;
    const components={};
    for (const key of fields) {
        const index=segment.columns.findIndex(c=>c.key===key);
        const duplicate=index>=0 && segment.columns.findLastIndex(c=>c.key===key)!==index;
        const column=index<0 || duplicate ? null : segment.columns[index];
        const columnUnit=column?.unit ?? null;
        components[key]={
            index:column && !column.unverifiedPressure ? index : null,
            unit:columnUnit,count:0,
            reason:index<0 ? 'missing-column' : duplicate ? 'duplicate-column' :
                column.unverifiedPressure ? 'unverified-column' :
                !unit || !columnUnit ? 'unknown-unit' : columnUnit!==unit ? 'unit-mismatch' : null,
        };
    }
    const diagonal=fields.slice(0,dimension ?? 0);
    return {dimension,unit,components,diagonal,reason};
}

// Add opposite signs first, preserving the residual for a small third term.
// Scale only when needed: summing finite pressures may overflow even though
// their mathematical average must remain inside the original range.
function average({pxx:x,pyy:y,pzz:z},dimension) {
    if (dimension===2) return Number.isFinite(x+y) ? (x+y)/2 : x/2+y/2;
    const small=Math.min(x,y,z), large=Math.max(x,y,z);
    const middle=x>y ? Math.max(y,Math.min(x,z)) : Math.max(x,Math.min(y,z));
    const sum=small+large;
    const error=Math.abs(small)>Math.abs(large) ? (small-sum)+large : (large-sum)+small;
    const total=(sum+middle)+error;
    if (!Number.isFinite(total)) {
        const scale=Math.max(Math.abs(small),Math.abs(large));
        return ((small/scale+large/scale+middle/scale)/3)*scale;
    }
    return total/3;
}

function read(plan,row,index) {
    const {dimension,unit,components,diagonal}=plan;
    const p={index:row ? index : null,line:row?.line ?? null,endLine:row?.endLine ?? row?.line ?? null,
        step:finite(row?.step),time:finite(row?.time),dimension,unit,
        mean:null,diff:null,reason:row ? plan.reason : 'out-of-range'};
    for (const key of fields) {
        const k=components[key].index;
        p[key]=k===null ? null : finite(row?.values[k]);
    }
    if (p.reason) return p;
    for (const key of diagonal) {
        p.reason=components[key].reason ?? (p[key]===null ? 'non-finite' : null);
        if (p.reason) return p;
    }
    p.mean=finite(average(p,dimension));
    p.reason=p.mean===null ? 'overflow' : components.press.reason ?? (p.press===null ? 'non-finite' : null);
    if (!p.reason) {
        p.diff=finite(p.mean-p.press);
        if (p.diff===null) p.reason='overflow';
    }
    return p;
}

/** Zero-based ordinal within the selected run; never use step as a row key. */
export function pressureAt(segment,index,{dimension}={}) {
    const row=Number.isSafeInteger(index) && index>=0 && index<segment.rows.length ? segment.rows[index] : null;
    return read(plan(segment,dimension),row,index);
}

function* records(segment,layout) {
    for (const [index,row] of segment.rows.entries()) yield read(layout,row,index);
}

/** Full-resolution export, including records with missing values. */
export function pressureRows(segment,{dimension}={}) {
    return records(segment,plan(segment,dimension));
}

// Keep the in-memory plot and the DAT writer on the same full-resolution
// records. A missing observation is NaN in memory and prints as "NaN" in DAT.
export function pressureReportTable(segment,summary,principal=false) {
    const {dimension,unit,components,total}=summary;
    const clean=s=>String(s??'unknown').replace(/[\t\r\n]/g,' ');
    const value=n=>Number.isFinite(n)?n:NaN;
    const signals=principal?(dimension===2?['P1','P2','span']:['P1','P2','P3','span']):
        [...fields.map(pressureLabel),'mean','delta'];
    const labels=['record_index','source_line','source_end_line','Step','Time',...signals,'reason'];
    const pressureUnits=principal?signals.map(()=>clean(unit)):
        [...fields.map(k=>clean(components[k].unit)),clean(unit),clean(unit)];
    const time=segment.columns.find(col=>col.key==='time')?.unit;
    const units=['index','line','line','step',clean(time),...pressureUnits,'code'];
    function* rows(){
        const readRows=principal?principalPressureRows:pressureRows;
        for(const p of readRows(segment,{dimension})){
            const row=[p.index+1,p.line,p.endLine,value(p.step),value(p.time)];
            if(principal){
                for(let i=0;i<signals.length-1;i++)row.push(value(p.values?.[i]));
                row.push(value(p.span),p.reason??'ok');
            }else{
                for(const key of fields)row.push(value(p[key]));
                row.push(value(p.mean),value(p.diff),p.reason??'compared');
            }
            yield row;
        }
    }
    return {kind:principal?'principal':'check',labels,units,total,rows};
}

/** One pass over the original rows, including compact pages. Only retain the
 * first point at maximum |mean - Press|; a zero difference is valid. Component
 * counts are raw finite observations, not necessarily comparable pressures. */
export function pressureSummary(segment,{dimension}={}) {
    return summarize(segment,dimension,false);
}

/** The interactive pressure card needs both summaries for the same rows. */
export function pressureOverview(segment,{dimension}={}) {
    return summarize(segment,dimension,true);
}

function summarize(segment,dimension,withPrincipal) {
    const layout=plan(segment,dimension);
    const {unit,components}=layout;
    const summary={dimension:layout.dimension,unit,total:segment.rows.length,valid:0,compared:0,
        components,reasons:{},maxAbsDiff:null};
    if (withPrincipal) summary.principal=emptyPrincipalSummary(layout,summary.total);
    // Dimension and Pxx are the first checks on every record. Later columns
    // cannot override them, but their raw finite counts are still useful.
    const unavailable=layout.reason ?? components.pxx.reason;
    if (unavailable && summary.total) {
        summary.reasons[unavailable]=summary.total;
        if (withPrincipal) summary.principal.reasons[unavailable]=summary.total;
        const observed=Object.values(components).filter(c=>c.index!==null);
        if (observed.length) for (const row of segment.rows) {
            for (const c of observed) if (Number.isFinite(row.values[c.index])) c.count++;
        }
    } else for (const p of records(segment,layout)) {
        if (withPrincipal) addPrincipal(summary.principal,principal(layout,p));
        for (const key of fields) if (p[key]!==null) components[key].count++;
        if (p.mean!==null) summary.valid++;
        if (p.reason) summary.reasons[p.reason]=(summary.reasons[p.reason] ?? 0)+1;
        if (p.diff!==null) {
            summary.compared++;
            if (!summary.maxAbsDiff || Math.abs(p.diff)>Math.abs(summary.maxAbsDiff.diff))
                summary.maxAbsDiff=p;
        }
    }
    for (const c of Object.values(components)) {
        if (!c.reason && c.count<summary.total) c.reason='non-finite';
    }
    return summary;
}

// Symmetric Jacobi rotations avoid acos near repeated roots. Compute each
// tangent from *local* scales: even a diagonal tensor spanning many orders of
// magnitude should retain its smallest principal pressure. The shear vector
// is indexed by the opposite axis (yz, xz, xy); 2D uses only the xy rotation.
function principalValues(d,shear) {
    const n=d.length;
    for (let sweep=0;sweep<10;sweep++) {
        let changed=false;
        for (let k=2;k>=0;k--) {
            const off=shear[k];
            if (!off) continue;
            changed=true;
            const i=(k+1)%3, j=(k+2)%3;
            const delta=d[j]-d[i];
            const half=Number.isFinite(delta) ? delta/2 : d[j]/2-d[i]/2;
            const scale=Math.max(Math.abs(half),Math.abs(off));
            const x=half/scale, y=off/scale;
            const t=(x<0 ? -y : y)/(Math.abs(x)+Math.hypot(x,y));
            d[i]-=t*off;
            d[j]+=t*off;
            if (n===2) return d.sort((a,b)=>a-b);
            const c=1/Math.sqrt(1+t*t), s=t*c;
            const ik=shear[j], jk=shear[i];
            shear[k]=0;
            shear[j]=c*ik-s*jk;
            shear[i]=s*ik+c*jk;
        }
        if (!changed) break;
    }
    return d.sort((a,b)=>a-b);
}

const tensor2=['pxx','pyy','pxy'];
const tensor3=['pxx','pyy','pzz','pxy','pxz','pyz'];
function principal(layout,p) {
    // Reuse pressureAt's provenance and column mapping, not its scalar test:
    // Press is optional and can be missing, duplicated or non-finite.
    const {dimension,unit,line,endLine,step,time}=p;
    const point={index:p.index,line,endLine,step,time,dimension,unit,values:null,span:null,
        reason:p.index===null ? 'out-of-range' : layout.reason};
    if (point.reason) return point;
    for (const key of dimension===2 ? tensor2 : tensor3) {
        point.reason=layout.components[key].reason ?? (p[key]===null ? 'non-finite' : null);
        if (point.reason) return point;
    }
    const values=dimension===2 ? principalValues([p.pxx,p.pyy],[,,p.pxy]) :
        principalValues([p.pxx,p.pyy,p.pzz],[p.pyz,p.pxz,p.pxy]);
    const span=values.at(-1)-values[0];
    if (!Number.isFinite(span) || !values.every(Number.isFinite)) point.reason='overflow';
    else {point.values=values;point.span=span;}
    return point;
}

/** Ascending signed eigenvalues in the native pressure unit. No shear defaults. */
export function principalPressureAt(segment,index,{dimension}={}) {
    const row=Number.isSafeInteger(index) && index>=0 && index<segment.rows.length ? segment.rows[index] : null;
    const layout=plan(segment,dimension);
    return principal(layout,read(layout,row,index));
}

/** Stream every row, including reasons for unavailable values, without downsampling. */
export function* principalPressureRows(segment,{dimension}={}) {
    const layout=plan(segment,dimension);
    for (const p of records(segment,layout)) yield principal(layout,p);
}

function emptyPrincipalSummary({dimension,unit},total) {
    return {dimension,unit,total,valid:0,reasons:{},maxSpan:null};
}

function addPrincipal(summary,p) {
    if (p.reason) summary.reasons[p.reason]=(summary.reasons[p.reason] ?? 0)+1;
    else {
        summary.valid++;
        if (!summary.maxSpan || p.span>summary.maxSpan.span) summary.maxSpan=p;
    }
}

export function principalPressureSummary(segment,{dimension}={}) {
    const layout=plan(segment,dimension);
    const summary=emptyPrincipalSummary(layout,segment.rows.length);
    for (const p of records(segment,layout)) addPrincipal(summary,principal(layout,p));
    return summary;
}
