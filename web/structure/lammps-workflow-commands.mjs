// Emit only a validated plan. Pieces of the executable input are selected
// here, never read from user expressions, file contents or pasted snippets.
import {encodeWorkflow,exchanges,gradientCenters,isDynamics,usesPressure,pressureAxes,validateWorkflow,nphColdLimit,nphReferenceRelease} from './lammps-workflow.mjs';
import {velocityCommand} from './lammps-velocity.mjs';
import {fail} from './lammps-values.mjs';

const axes=['x','y','z'];
const thermo='step time dt temp pe ke etotal press vol lx ly lz xy xz yz pxx pyy pzz pxy pxz pyz';
const thermoFor=w=>thermo+(w.freeze?' c_wbMobileTemp':'');
const vector=(axis,value)=>axes.map(a=>a===axis?value:0).join(' ');
const label=i=>'wb_s'+String(i+1).padStart(2,'0');

// Static membership follows the exported ID, even after deformation. Keep
// lines short. Repeated LAMMPS group commands add to the same group.
function groupCommands(ids,name='wbTarget'){
    const lines=[];
    let parts=[];
    for(let i=0;i<ids.length;){
        const a=ids[i++];
        while(i<ids.length&&ids[i]===ids[i-1]+1)i++;
        parts.push(a===ids[i-1]?a:a+':'+ids[i-1]);
        if(parts.length===40||i===ids.length){
            lines.push('group '+name+' id '+parts.join(' '));parts=[];
        }
    }
    return lines;
}

function pressure(s){
    const mode=s.pressureMode,values=[s.p0,s.p1,s.pdamp].join(' ');
    if(['iso','aniso'].includes(mode))return mode+' '+values;
    return pressureAxes(mode).map(a=>a+' '+values).join(' ');
}

function emitStage(s,{c,workflow:w,create,plan,writeContext,synchronousFlow,release},firstMD){
    const prefix=s.prefix,tag=label(s.index),lines=['','# '+prefix,'label '+tag],cleanup=[],outputs=[];
    const moving=w.freeze?'wbMobile':'all',target=w.loadTarget!=='same'?'wbLoad':w.target==='all'?'all':'wbTarget';
    const add=(...commands)=>lines.push(...commands);
    const scoped=(start,end)=>{add(start);cleanup.push(end);};
    const id=name=>tag+name;
    const fix=(name,style,group=moving)=>scoped('fix '+id(name)+' '+group+' '+style,'unfix '+id(name));
    const compute=(name,style,group=moving)=>scoped('compute '+id(name)+' '+group+' '+style,'uncompute '+id(name));
    const variable=(name,expr)=>scoped('variable '+id(name)+' equal '+expr,'variable '+id(name)+' delete');
    const file=suffix=>{const name=prefix+suffix;outputs.push(name);return name;};
    const sample=(name,columns,title)=>{
        fix(name,'ave/time '+s.sample+' 1 '+s.sample+' '+columns+' file '+file('-'+name+'.dat')+
            ' format " %.16g" title2 "# Step '+title+'"','all');
    };
    const bathSeed=offset=>1+(Number(w.seed)-1+s.index*2+offset)%900000000;
    const k=s.kind;
    const md=isDynamics(k);
    if(firstMD&&w.stages.slice(0,s.index).some(x=>x.kind==='minimize'))add('reset_timestep 0');
    add('thermo '+s.thermo,'thermo_style custom '+thermoFor(w));
    if(!md){
        if(k==='minimize'){
            if(['fire','quickmin'].includes(s.minStyle))add('timestep '+s.dt);
            add('min_style '+s.minStyle);
            if(s.box){
                const [x,y,z]=s.box.targets;
                const target=s.box.mode==='iso'?'iso '+x:'x '+x+' y '+y+' z '+z+' couple none';
                fix('relax','box/relax '+target+' vmax '+s.box.vmax);
                add('thermo_modify press '+id('relax')+'_press');
            }
            add('minimize '+[s.etol,s.ftol,s.maxiter,s.maxeval].join(' '));
            if(s.box)add('thermo_modify press thermo_press',...cleanup.reverse());
        }else add('run 0');
        if(s.snapshot){
            s.dumpColumns=['id','type','x','y','z','ix','iy','iz','fx','fy','fz'];
            if(plan.charge)s.dumpColumns.push('q');
            add('write_dump all custom '+file('.lammpstrj')+' '+s.dumpColumns.join(' ')+
                ' modify sort id pbc yes'+(writeContext?' units yes':'')+' format float %.16g');
        }
    }else{
        add('timestep '+s.dt);
        if(firstMD&&create)add(velocityCommand(w,moving,w.initialTemp,plan.sparseIds));
        const temp='temp '+[s.t0,s.t1,s.tdamp].join(' ');
        let integration='nve';
        if(['nvt','deform','cycle','shear'].includes(k))integration='nvt '+temp;
        if(k==='flow')integration='nvt/sllod '+temp;
        if(k==='deform'&&s.lateral)integration='npt '+temp+' '+pressure({...s,pressureMode:axes.filter(a=>a!==s.axis).join('')});
        // change_box once at the first shear. A prior checkpoint after shear
        // already includes the restricted triclinic shape and tilt factors.
        if((k==='flow'||k==='shear')&&!w.stages.slice(0,s.index).some(x=>x.kind==='shear'))add('change_box all triclinic');
        if(usesPressure(k))integration=k+' '+(k==='npt'?temp+' ':'')+pressure(s);
        if(k==='nph'){
            if(s.usePtemp)integration+=' ptemp '+s.ptemp;
            else if(release>=nphReferenceRelease){
                // thermo_temp isn't initialized before the first run. ke(all)
                // works after a draw or restart. NPH here is unconstrained 3D:
                // all atoms, 3(N-1) DOFs, no SHAKE or frozen group. No extra run.
                const kb={lj:1,real:0.0019872067,metal:8.617343e-5}[c.units];
                add('if "$(2*ke(all)/(3*(count(all)-1)*'+kb+')<'+nphColdLimit+')" then '+
                    '"print \'MatHPC '+prefix+': NPH starts too cold. Check velocities or supply a barostat reference temperature.\'" "quit 1"');
            }
        }
        if(k==='limit')integration='nve/limit '+s.limit;
        fix('int',integration);
        if(s.swap){
            fix('swap','atom/swap '+[s.swapEvery,s.swapAttempts,bathSeed(1),s.t0,'ke yes semi-grand no types',s.swapI,s.swapJ].join(' '));
            sample('swaps','f_'+id('swap')+'[1] f_'+id('swap')+'[2]','Attempts Accepted');
        }

        if(k==='langevin')fix('bath','langevin '+[s.t0,s.t1,s.tdamp,bathSeed(1)].join(' ')+' zero yes');
        if(k==='deform'||k==='cycle'){
            const axis=s.axis,len='l'+axis;
            // Capture L0 at run time, as earlier equilibration can change it.
            variable('ref','$('+len+':%.17g)');
            variable('strain','('+len+'/v_'+id('ref')+'-1.0)');
            variable('stress','-p'+axis+axis);
            const style=k==='cycle'?'wiggle $(v_'+id('ref')+'*'+s.strain/100+':%.17g) '+(s.dt*s.steps/s.cycles):'scale '+(1+s.strain/100);
            fix('load','deform 1 '+axis+' '+style+' remap x units box');
            sample('loadcurve','v_'+id('strain')+' v_'+id('stress'),'EngineeringStrain TensileStress_'+axis+axis);
        }
        if(k==='shear'||k==='flow'){
            const rate=s.strain/100/s.dt/s.steps;
            variable('strain','(step-'+s.start+')*dt*('+rate+')');
            fix('shear','deform '+(k==='flow'&&synchronousFlow?0:1)+' '+s.plane+' erate '+rate+' remap '+(k==='flow'?'v':'x')+' flip yes units box');
            if(k==='flow'){
                // Use the same streaming bias for the kinetic tensor and temperature.
                compute('thermal','temp/deform');
                compute('pflow','pressure '+id('thermal'));
                variable('stress','-c_'+id('pflow')+'['+({xy:4,xz:5,yz:6})[s.plane]+']');
                sample('flowcurve','v_'+id('strain')+' c_'+id('thermal')+' v_'+id('stress'),'ShearStrain ThermalTemp ShearStress_'+s.plane);
            }else{
                variable('stress','-p'+s.plane);
                sample('shearcurve','v_'+id('strain')+' v_'+id('stress'),'ShearStrain ShearStress_'+s.plane);
            }
        }
        if(k==='gradient'){
            // LAMMPS temp/region supplies a spatial bias to fix langevin.
            // Do not put a second integrator or a global bath on these atoms.
            for(const [i,zone] of ['cold','hot'].entries()){
                const a=s.axis,center=gradientCenters[i];
                const left='$('+a+'lo+l'+a+'*'+(center-s.slab/2)+')';
                const right='$('+a+'lo+l'+a+'*'+(center+s.slab/2)+')';
                const bounds=axes.map(axis=>a===axis?left+' '+right:'INF INF').join(' ');
                scoped('region '+id(zone)+' block '+bounds+' units box','region '+id(zone)+' delete');
                compute(zone,'temp/region '+id(zone));
                fix(zone,'langevin '+[s[zone],s[zone],s.tdamp,bathSeed(i+1)].join(' ')+' tally yes');
                add('fix_modify '+id(zone)+' temp '+id(zone));
                variable('n'+zone,'count(all,'+id(zone)+')');
            }
            sample('baths',['c_cold','c_hot','v_ncold','v_nhot','f_cold','f_hot'].map(x=>x.slice(0,2)+id(x.slice(2))).join(' '),
                'T_cold T_hot N_cold N_hot Energy_cold Energy_hot');
        }
        if(s.restrain){
            fix('spring','spring/self '+s.spring,target);
            add('fix_modify '+id('spring')+' energy yes');
        }
        if(s.pull){
            fix('pull','addforce '+vector(s.pullAxis,s.force),target);
            variable('center','xcm('+target+','+s.pullAxis+')');
            sample('pullcurve','v_'+id('center')+' f_'+id('pull')+'['+(axes.indexOf(s.pullAxis)+1)+']',
                'COM_'+s.pullAxis+' ForceBeforePull_'+s.pullAxis);
        }
        if(s.indent){
            const progress='((step-'+s.start+')/'+s.steps+'.0)';
            variable('depth',s.tipDepth+'*'+(s.retract?'(1.0-abs(2.0*'+progress+'-1.0))':progress));
            const center=axes.map(axis=>{
                const tip=axis===s.tipAxis;
                variable('tip'+axis,tip?axis+'hi+'+s.tipRadius+'-v_'+id('depth'):'('+axis+'lo+'+axis+'hi)/2.0');
                return 'v_'+id('tip'+axis);
            });
            fix('tip','indent '+s.tipK+' sphere '+center.join(' ')+' '+s.tipRadius+' side out units box');
            add('fix_modify '+id('tip')+' energy yes');
            sample('indentation','v_'+id('depth')+' f_'+id('tip')+'['+(axes.indexOf(s.tipAxis)+1)+'] f_'+id('tip'),
                'TravelFromHighFace ToolForce_'+s.tipAxis+' InteractionEnergy');
        }
        if(s.field)fix('efield','efield '+vector(s.fieldAxis,s.electric));
        if(s.wall)fix('wall','wall/reflect '+s.wallAxis+'lo EDGE '+s.wallAxis+'hi EDGE units box');
        if(s.momentum)fix('com','momentum '+s.momentumEvery+' linear 1 1 1');
        if(s.constraint){
            const {tolerance,iterations,stats}=s.constraint;
            fix('shake',['shake',tolerance,iterations,stats,'b 1'].join(' '));
        }
        if(s.averages){
            const interval=s.sample*s.block;
            variable('T',w.freeze?'c_wbMobileTemp':'temp');variable('P','press');
            // thermo_style resets thermo_modify. Its extensive energies are
            // already per atom in lj, but remain system totals in real/metal.
            const divisor=c.units==='lj'?'':'/atoms';
            variable('U','pe'+divisor);variable('E','etotal'+divisor);variable('V','vol');
            const refs=['T','P','U','E','V'].map(x=>'v_'+id(x));
            fix('means',['ave/time',s.sample,s.block,interval,...refs,'ave one file',file('-averages.dat')].join(' ')+
                ' format " %.16g" title2 "# Step T_mobile Press PE_per_atom Etot_per_atom Volume"','all');
        }
        if(s.heat){
            const {every,lags,frequency}=s.correlation;
            compute('ke','ke/atom');compute('pe','pe/atom');compute('virial','stress/atom NULL virial');
            compute('heat','heat/flux '+[id('ke'),id('pe'),id('virial')].join(' '));
            const refs=axes.map((a,i)=>{
                variable('J'+a,'c_'+id('heat')+'['+(i+1)+']/vol');
                return 'v_'+id('J'+a);
            });
            fix('flux',['ave/time',every,1,every,...refs,'file',file('-heat-flux.dat')].join(' ')+
                ' format " %.16g" title2 "# Step Jx Jy Jz"');
            fix('corr',['ave/correlate',every,lags,frequency,...refs,'type auto ave one file',file('-heat-correlation.dat')].join(' ')+
                ' title3 "# Index LagSteps Ncount JxJx JyJy JzJz"');
        }
        if(s.stressAcf){
            const {every,lags,frequency}=s.stressCorrelation;
            const refs=['pxy','pxz','pyz'].map(key=>{
                variable(key,key);
                return 'v_'+id(key);
            });
            fix('pressureSeries',['ave/time',every,1,every,...refs,'file',file('-offdiag-pressure.dat')].join(' ')+
                ' format " %.16g" title2 "# Step Pxy Pxz Pyz"');
            fix('pressureCorr',['ave/correlate',every,lags,frequency,...refs,'type auto ave one file',file('-pressure-correlation.dat')].join(' ')+
                ' title3 "# Index LagSteps Ncount PxyPxy PxzPxz PyzPyz"');
        }
        if(s.rdf){
            compute('rdf','rdf '+s.rdfBins+(s.rdfPartial?' '+s.rdfTypeI+' '+s.rdfTypeJ:''));
            fix('rdf','ave/time '+s.sample+' 1 '+s.sample+' c_'+id('rdf')+'[*] mode vector file '+file('-rdf.dat'));
        }
        for(const key of ['msd','vacf'])if(s[key]){
            compute(key,key+(key==='msd'&&s.msdCom?' com yes':''));
            sample(key,[1,2,3,4].map(i=>'c_'+id(key)+'['+i+']').join(' '),key.toUpperCase()+'_x '+key.toUpperCase()+'_y '+key.toUpperCase()+'_z '+key.toUpperCase()+'_total');
        }
        if(s.profile){
            compute('slices','chunk/atom bin/1d '+s.profileAxis+' lower '+1/s.bins+' units reduced nchunk once ids every compress no discard yes');
            fix('profile','ave/chunk '+s.sample+' 1 '+s.sample+' '+id('slices')+' temp density/number density/mass '+
                (k==='flow'||k==='viscosity'?'vx vy vz ':'')+'norm sample file '+
                file('-profile.dat')+' title3 "# Bin Fraction Ncount T NumberDensity MassDensity'+(k==='flow'||k==='viscosity'?' Vx Vy Vz':'')+'"');
        }
        // END_OF_STEP fixes run in definition order. Sample unperturbed
        // profiles first, exchange, then record the updated cumulative transfer.
        if(exchanges(k)){
            const viscous=k==='viscosity';
            fix('exchange',(viscous?'viscosity ':'thermal/conductivity ')+s.exchangeEvery+' '+
                (viscous?s.velocityAxis+' ':'')+s.profileAxis+' '+s.bins+' swap '+s.exchangeCount,'all');
            variable('area',axes.filter(a=>a!==s.profileAxis).map(a=>'l'+a).join('*'));
            sample('transfer','f_'+id('exchange')+' v_'+id('area'),(viscous?'Momentum_'+s.velocityAxis:'Energy')+' CrossSection');
        }
        if(s.dump){
            const cols=['id','type',...({wrapped:['x','y','z','ix','iy','iz'],scaled:['xs','ys','zs','ix','iy','iz'],unwrapped:['xu','yu','zu']})[s.coords]];
            if(s.dumpVelocity)cols.push('vx','vy','vz');
            if(s.dumpForce)cols.push('fx','fy','fz');
            if(c.pair==='reaxff')cols.push('q');
            if(s.dumpEnergy){
                if(!s.heat){compute('pe','pe/atom','all');compute('ke','ke/atom','all');}
                cols.push('c_'+id('pe'),'c_'+id('ke'));
            }
            if(s.dumpStress){
                if(!s.heat)compute('virial','stress/atom NULL virial','all');
                for(let i=1;i<=6;i++)cols.push('c_'+id('virial')+'['+i+']');
            }
            if(s.dumpCentro){compute('csp','centro/atom '+s.centro,'all');cols.push('c_'+id('csp'));}
            if(s.dumpCoord){compute('coord','coord/atom cutoff '+s.coordCut,'all');cols.push('c_'+id('coord'));}
            s.dumpColumns=cols;
            // LAMMPS asks for the next absolute step at setup and after every dump,
            // including the last one. Return to the regular grid after the extra frame.
            const tail=s.dumpLast?s.end%s.dump:0;
            if(tail)variable('nextDump','(floor(step/'+s.dump+')+1)*'+s.dump+
                '-((step>='+(s.end-tail)+')&&(step<'+s.end+'))*'+(s.dump-tail));
            scoped('dump '+tag+' all custom '+s.dump+' '+file('.lammpstrj')+' '+cols.join(' '),'undump '+tag);
            add('dump_modify '+tag+' sort id first yes'+(tail?' every v_'+id('nextDump'):'')+(s.coords==='unwrapped'?'':' pbc yes')+
                (writeContext||s.coords==='scaled'?' units yes':'')+' format float %.16g');
        }
        add('run '+s.steps,...cleanup.reverse());
    }
    if(s.structure)add('write_data '+file('.data')+' nocoeff');
    if(s.checkpoint){
        s.restartFile=file('.restart');
        add('write_restart '+s.restartFile);
    }
    s.outputs=outputs;
    return lines;
}

// Verified stable baseline for restoring ATIME and ATIMESTEP as well as dt.
// https://github.com/lammps/lammps/blob/stable_23Jun2022/src/read_restart.cpp
export const resumeClockRelease=20220623;

// Run immediately after read_restart, before altering dt or opening outputs.
// Older or unspecified targets provide only {end}, without a clock.
export function resumeChecks(stage,atomCount,laterFiles,fileProbe){
    const checks=['if "$(step) != '+stage.end+' || $(atoms) != '+atomCount+'" then '+
        '"print \'MatHPC checkpoint mismatch. Expected step '+stage.end+' and '+atomCount+
        ' atoms, found step $(step) and $(atoms) atoms.\'" "quit 1"'];
    if(stage.timing){
        const {endTime}=stage.timing,{dt}=stage;
        // Allow round-off over the short stage sequence. Scale each tolerance
        // independently so a long elapsed time cannot hide a tiny dt mismatch.
        const mismatch=(key,value)=>'$(abs('+key+'-'+value+')) > '+(32*Number.EPSILON*value);
        checks.push('if "'+mismatch('time',endTime)+' || '+mismatch('dt',dt)+'" then '+
            '"print \'MatHPC checkpoint clock mismatch. Expected time '+endTime+' and dt '+dt+
            ', found time $(time) and dt $(dt).\'" "quit 1"');
    }
    // Only literal, generator-owned, whitespace-free basenames are probed.
    if(fileProbe)for(const file of laterFiles)checks.push(
        'if "$(is_file('+file+'))" then "print \'MatHPC output exists. Move '+file+' to a backup before resuming.\'" "quit 1"');
    return checks;
}

export function compileWorkflow(context){
    const {c,workflow:w,boundary,plan,styles,coeffs,external,setup,groups,data,manyBody,
        checkBuild,warnings}=context;
    const {steps,duration,target,load,stages,warnings:notes}=validateWorkflow(context);
    const {requiredPackages,minimumVersion,writeContext,synchronousFlow,fileProbe}=checkBuild(context.release);
    const resumeClock=context.release>=resumeClockRelease;
    context.synchronousFlow=synchronousFlow;
    context.writeContext=writeContext;
    warnings.push(...notes);
    const common=[...setup];
    if(writeContext)common.push('info system out log');
    if(w.freeze)common.push('compute wbMobileTemp wbMobile temp','fix wbHold wbTarget setforce 0 0 0');
    const lines=['# MatHPC Workbench | LAMMPS workflow','units '+c.units,'boundary '+boundary.join(' '),
        'atom_style '+plan.style,...styles,'read_data structure.data',...coeffs,...groupCommands(target.ids),
        ...groupCommands(load?.ids||[],'wbLoad')];
    if(w.freeze)lines.push('group wbMobile subtract all wbTarget','velocity wbTarget set 0 0 0 units box');
    lines.push(...common);
    const first=stages.findIndex(s=>isDynamics(s.kind));
    const resumes=[],logFiles=['log.lammps'],instructions=[];
    for(const s of stages){
        s.line=lines.length+2;
        lines.push(...emitStage(s,context,s.index===first));
    }
    // Collect every later stage's output before writing a resume script.
    for(const s of stages){
        if(s.checkpoint&&s.index+1<stages.length){
            // read_restart restores atom group assignments and LJ/bond coeffs.
            // Jump after the old stage. The prior fixes have been removed.
            const after=s.prefix.split('-')[0],name='in.after-'+after,log='log.after-'+after;
            s.resume=name;s.resumeFileProbe=fileProbe;s.resumeClock=resumeClock;logFiles.push(log);
            resumes.push({name,text:['# Resume at the next stage in the same clean project directory',
                'read_restart '+s.restartFile,
                ...resumeChecks(resumeClock?s:{end:s.end},plan.rows.length,stages.slice(s.index+1).flatMap(next=>next.outputs),fileProbe),
                ...(manyBody?[...styles,...coeffs]:[]),...common,
                'jump in.workbench '+label(s.index+1),''].join('\n')});
            instructions.push('From '+s.restartFile+' run lmp -log '+log+' -in '+name);
        }
    }
    const flat=stages.flatMap(s=>s.outputs);
    const reserved=new Set([...flat,...logFiles,...resumes.map(f=>f.name),'workflow.json'].map(x=>x.toLowerCase()));
    if(external.some(x=>reserved.has(x.toLowerCase())))
        fail('workflowConflict','potential','势文件与组合流程的文件重名。请更换文件名。','Rename a potential to avoid overwriting a workflow file.');
    const script=lines.join('\n')+'\n';
    const checklist=['MatHPC Workbench | LAMMPS workflow','Run in a clean directory: lmp -in in.workbench',
        'Units: '+c.units+' | atom_style: '+plan.style+' | pair_style: '+c.pair,
        'Release (user input): '+(String(c.version).trim()||'unverified'),
        ...(minimumVersion?['Minimum release for this data layout: '+minimumVersion]:[]),
        'Required optional packages: '+(requiredPackages.join(', ')||'none'),
        'Supply separately: '+(external.join(', ')||'none'),
        'Check lmp -help, potential units, cutoffs, timing and model applicability before running.',
        'workflow.json contains stage settings only. Recheck the group, species, units, boundary and force field on reuse.',
        'Total MD steps: '+steps+' | Duration: '+duration+' '+({real:'fs',metal:'ps',lj:'tau'})[c.units],
        'Target group: '+target.size+' atoms | Mobile: '+target.mobile,
        ...(load?['Separate load group: '+load.size+' atoms (initial membership).']:[]),
        ...(stages.some(s=>s.indent)?['Indentation: positive inward travel from the high box face (includes vacuum), signed force on tool, energy.']:[]),
        ...(stages.some(s=>s.swap)?['Swap counts are cumulative per stage. Check accepted / attempted. Swap stages are not diffusion trajectories.']:[]),
        ...(stages.some(s=>exchanges(s.kind))?[
            'Reverse NEMD: transfer.dat contains cumulative energy or momentum since the fix started, and the cross section.',
            'Profiles sample just before the exchange. Transfer on that step includes the exchange.',
            'Flux = steady transfer slope per unit time / (2 * area) for two periodic paths. Inspect counts and both profile arms.',
            'Omit exchange layers. Test linear response and bin size. For viscosity use the selected velocity component, not the raw bin T.'
        ]:[]),
        ...(stages.some(s=>s.kind==='flow')?['SLLOD: inspect the initial streaming velocity on your build. Compare bin velocities to the prescribed gradient before averaging flowcurve.']:[]),
        ...(stages.some(s=>s.pull)?['Pull curve: unwrapped center of mass and total group force before addforce, along the selected axis.']:[]),
        'Trajectory columns include all atoms. Statistical outputs use mobile atoms. Thermo pressure is global.',
        ...(w.freeze?['Temp is global. Use c_wbMobileTemp for mobile atoms. The clamped atoms contribute zero kinetic energy.']:[]),
        ...(stages.some(s=>s.averages)?['Block averages: mobile T, global pressure, energies per atom (all atoms), box volume.']:[]),
        ...stages.filter(s=>s.kind==='nph'&&s.usePtemp).map(s=>s.prefix+' ptemp '+s.ptemp+
            ' '+(c.units==='lj'?'(reduced)':'K')+' sets barostat inertia only. No velocity reset or temperature control.'),
        ...(stages.some(s=>s.kind==='nph'&&!s.usePtemp)?['NPH uses the stage entrance temperature for barostat inertia. Check for cold starts below 1e-6 in the selected units.']:[]),
        ...stages.filter(s=>s.correlation).map(s=>s.prefix+' heat flux ['+s.correlation.unit+'], maximum lag '+s.correlation.lag+
            ' '+({real:'fs',metal:'ps',lj:'tau'})[c.units]+'. First full block at absolute step '+s.correlation.first+
            '. Raw correlations only. Check Ncount at each lag before use.'),
        ...stages.filter(s=>s.stressCorrelation).map(s=>s.prefix+' global Pxy Pxz Pyz ['+s.stressCorrelation.unit+'], ACF [pressure^2], maximum lag '+
            s.stressCorrelation.lag+' '+({real:'fs',metal:'ps',lj:'tau'})[c.units]+'. First full block at absolute step '+s.stressCorrelation.first+
            '. Raw products, no mean subtraction. Check lag counts, equilibrium, units and convergence before integrating. No viscosity estimate.'),
        'Sampling aligns to absolute steps. Dump includes the initial frame. Use final data for exact end positions.',
        ...stages.filter(s=>s.dumpLast&&s.dump&&s.end%s.dump).map(s=>
            s.prefix+' includes a final frame at step '+s.end+'. The last interval is shorter. Use actual dump steps for time analysis.'),
        'MSD and VACF use one origin at the start of each stage. Temperatures in profiles include streaming motion.',
        'Per-atom virial columns are stress times volume without kinetic terms. Do not read them as local pressures.',
        '',...stages.map(s=>s.prefix+' | '+(isDynamics(s.kind)?'MD '+s.start+'..'+s.end+' | dt '+s.dt:'static')+' | '+(s.outputs.join(', ')||'log only')),
        ...(instructions.length?['','Optional resumes on the same LAMMPS build. Back up later outputs before re-running.',
            'Keep in.workbench and matching restart together. Do not mix different runs.',
            'The next stage starts with new integration fixes. Verify the unit style and run identity separately.',
            resumeClock?'Resumes check the step, atom count, elapsed time and dt in native units.':
                'Resumes check only the step and atom count. For unknown or pre-23Jun2022 builds verify time and dt manually.',
            fileProbe?'Resumes stop if a later stage output is already readable. The command-line log opens before these checks.':
                'No later-output checks for an unknown release or a build older than 8Apr2021. Use a fresh directory.',
            'Use a new log name for every attempt. Never run two jobs in the same working directory.',...instructions]:[]),
        '',...warnings.map(w=>w.en),'','Type | Element | Mass',...groups.map(g=>[g.id,g.symbol??'?',g.mass].join(' | ')),''].join('\n');
    const files=[{name:'in.workbench',text:script},{name:'structure.data',text:data},...resumes,
        {name:'workflow.json',text:encodeWorkflow(w,c.units)},{name:'CHECKLIST.txt',text:checklist}];
    return {files,script,data,groups,style:plan.style,requiredPackages,minimumVersion,external,warnings,logFiles,
        outputSchedule:{workflow:{stages,steps,duration,mobile:target.mobile,groupSize:target.size,loadSize:load?.size??target.size,outputs:flat},thermoColumns:thermoFor(w).split(' ')}};
}
