import {withUnitEquivalent} from './lammps-input-units.mjs';
import {decodeWorkflow,encodeWorkflow,exchanges,extras,isDynamics,kinds,makeStage,newWorkflow,presets,planWorkflowRepairs,repairedWorkflow,
    sampling,stageLimit,usesBath,usesPressure} from './lammps-workflow.mjs';

const axes=['x','y','z'].map(a=>[a,a.toUpperCase()]);
const pad=i=>String(i+1).padStart(2,'0');
const nice=x=>Number.isFinite(x)?String(+x.toPrecision(6)):'—';
const integerKeys=new Set(['exchangeCount','exchangeEvery','swapEvery','swapAttempts','swapI','swapJ','cycles','steps','maxiter','maxeval','dump','sample','thermo','seed','rdfBins','momentumEvery','rdfTypeI','rdfTypeJ','block','heatEvery','heatLagCount','heatFrequency','stressEvery','stressLagCount','stressFrequency','shakeIterations','shakeStats']);

export function mountWorkflow({ui,units,scales,selectedCount,onEdit,onReveal,onPreview}){
    const {el,btn,ref,tr,input,select,field}=ui;
    const root=ref(el('div','lw-root'),'lw-root');
    const p=(zh,en)=>el('p','lw-note',tr(zh,en));
    function box(cls,...nodes){const div=el('div','lw-'+cls);div.append(...nodes);return div;}
    const grid=(...nodes)=>box('grid',...nodes);
    const stack=(...nodes)=>box('stack',...nodes);
    const action=(key,zh,en,fn,style='plain')=>btn(tr(zh,en),'lw-'+key,fn,style);
    const choices=obj=>Object.entries(obj).map(([id,words])=>[id,tr(...words)]);
    const drafts=new Map();
    const problemList=ref(box('problems'),'lw-problems');
    problemList.hidden=true;
    const review=action('review','','',()=>problemList.querySelector('summary,button')?.focus());
    review.hidden=true;
    let current,stageNodes=[],total,openSections=new Set(),recipeText='',importError='',lastIssues=[];
    const stage=()=>current.value.stages[current.index];
    function activate(){
        if(!drafts.has(units()))drafts.set(units(),{value:newWorkflow(units()),index:0,preset:'relax',add:'nve',history:[]});
        const next=drafts.get(units());
        if(next!==current){current=next;recipeText='';importError='';lastIssues=[];}
    }
    const controls=new Map();
    let typing=null,undoButton,outputLabel;
    function remember(node=null){
        if(node&&typing===node)return;
        typing=node;
        if(undoButton)undoButton.disabled=false;
        current.history.push({value:structuredClone(current.value),index:current.index});
        if(current.history.length>20)current.history.shift();
    }
    function focus(key,scroll=true){
        const node=controls.get(key)||root.querySelector('[data-rs="lw-'+key+'"]');
        if(!node)return;
        for(let parent=node.parentElement;parent&&parent!==root;parent=parent.parentElement)
            if(parent.tagName==='DETAILS')parent.open=true;
        node.focus({preventScroll:true});
        if(scroll)node.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function structural(change,key){
        remember();change();
        draw();onEdit();focus(key||'stage-'+current.index);
    }
    function editValue(obj,key,value,redraw){
        const node=controls.get(key);
        remember(node.type==='number'||node.type==='text'?node:null);
        obj[key]=value;
        if(redraw)draw();
        else updateTimeline();
        onEdit();
        if(redraw)focus(key,false);
    }
    function control(obj,key,title,options){
        let node;
        const id='lw-'+key;
        if(options)node=select(id,options,obj[key]);
        else if(typeof obj[key]==='boolean')node=input('checkbox',id,{checked:obj[key]});
        else if(['types','loadTypes'].includes(key))node=input('text',id,{value:obj[key],maxLength:4096,spellcheck:false});
        else node=input('number',id,{value:obj[key],step:integerKeys.has(key)?1:'any'});
        const toggle=node.type==='checkbox';
        const handle=()=>{
            if(key==='kind'){
                structural(()=>{
                    const s=makeStage(node.value,units());
                    if(isDynamics(s.kind)&&isDynamics(obj.kind)){
                        for(const name of ['dt','steps','thermo','dump','coords','sample','t0','t1','tdamp','p0','p1','pdamp',
                            'shake','shakeTolerance','shakeIterations','shakeStats','averages','block','heat','heatEvery',
                            'heatLagCount','heatFrequency','stressAcf','stressEvery','stressLagCount','stressFrequency','rdfPartial','rdfTypeI','rdfTypeJ','msdCom','pressureMode','structure','checkpoint','rdf','rdfBins','msd','vacf','profile','profileAxis','bins',
                            'swap','swapEvery','swapAttempts','swapI','swapJ',
                            'indent','tipAxis','tipRadius','tipDepth','tipK','retract',
                            'pull','pullAxis','force','field','electric','fieldAxis','restrain','spring','momentum','momentumEvery','wall','wallAxis',...extras])
                            s[name]=obj[name];
                    }
                    if(!isDynamics(s.kind)&&!isDynamics(obj.kind)){
                        s.thermo=obj.thermo;s.snapshot=obj.snapshot;s.structure=obj.structure;
                    }
                    current.value.stages[current.index]=s;
                },'kind');return;
            }
            const redraw=toggle||['velocity','target','loadTarget','minStyle','boxMode'].includes(key);
            editValue(obj,key,toggle?node.checked:node.value,redraw);
        };
        node.addEventListener(options?'change':'input',handle);
        node.addEventListener('blur',()=>{if(typing===node)typing=null;});
        controls.set(key,node);
        const wrapper=field(title,node);
        if(['dt','minDt','tdamp','pdamp','p0','p1','boxTarget','boxTargetY','boxTargetZ'].includes(key))
            withUnitEquivalent(wrapper,node,units,['dt','minDt','tdamp','pdamp'].includes(key)?'time':'pressure');
        return wrapper;
    }
    const details=(key,title,...nodes)=>{
        const d=ref(el('details','lw-fold'),'lw-'+key),summary=el('summary','',title);
        d.append(summary,stack(...nodes));d.open=openSections.has(key);
        d.ontoggle=()=>{if(root.contains(d)){if(d.open)openSections.add(key);else openSections.delete(key);}};
        return d;
    };
    function groups(w,u){
        const global=(key,zh,en,options)=>control(w,key,tr(zh,en),options),dynamic=w.stages.some(s=>isDynamics(s.kind));
        const entries=[];
        if(dynamic){
            entries.push(global('velocity','首个动力学段的速度','First MD velocities',[
                ['auto',tr('有则保留，无则创建','Keep existing or initialize')],['keep',tr('只使用完整源速度','Require source velocities')],
                ['create',tr('重新赋速一次','Reinitialize once')]]));
            const values=[];
            if(w.velocity!=='keep')values.push(global('initialTemp','初温 ('+u.temp+')','Initial T ('+u.temp+')'));
            if(w.velocity!=='keep'||w.stages.some(s=>s.swap||['langevin','gradient'].includes(s.kind)))values.push(global('seed','随机种子','Random seed'));
            if(values.length)entries.push(grid(...values));
            entries.push(p('初温只用于创建速度。后续阶段继承位置和速度，各热浴使用独立种子。','Initial T applies only when creating velocities. Later stages inherit positions and velocities. Baths use separate seeds.'));
        }
        entries.push(global('target','固定或施力的原子组','Group for clamps and forces',[
            ['all',tr('全部原子','All atoms')],['selection',tr('工作台选区','Workbench selection')+' · '+selectedCount],
            ['types',tr('按类型编号','By type ID')],['layer',tr('初始晶胞分层','Initial fractional layer')]]));
        if(w.target==='types')entries.push(global('types','类型编号 · 空格分隔','Type IDs · space separated'));
        if(w.target==='layer')entries.push(grid(global('layerAxis','晶胞方向','Cell direction',[['x','a'],['y','b'],['z','c']]),
            global('lower','下界（含）','Lower (inclusive)'),global('upper','上界（不含）','Upper (exclusive)')));
        entries.push(global('freeze','全程固定原子组','Freeze group throughout'),
            p('按输入帧确定成员，后续不重新分组。固定会清零该组速度与力，仅对其余原子积分。','Membership is fixed at input. Frozen atoms have zero velocity and force. Only mobile atoms are integrated.'));
        entries.push(global('loadTarget','外力与弹簧的加载组','Load group for forces and springs',[
            ['same',tr('沿用上方原子组','Same as above')],['selection',tr('工作台选区','Workbench selection')+' · '+selectedCount],
            ['types',tr('按类型编号','By type ID')],['layer',tr('初始晶胞分层','Initial fractional layer')]]));
        if(w.loadTarget==='types')entries.push(global('loadTypes','加载类型编号','Load type IDs'));
        if(w.loadTarget==='layer')entries.push(grid(global('loadAxis','加载组方向','Layer direction',[['x','a'],['y','b'],['z','c']]),
            global('loadLower','下界（含）','Lower (inclusive)'),global('loadUpper','上界（不含）','Upper (exclusive)')));
        if(w.loadTarget!=='same')entries.push(p('在阶段中启用外力或弹簧后生效。加载组须与固定组分离。',
            'Applied when a stage uses force or spring loading. Clamped and loaded atoms must be distinct.'));
        return details('groups',tr('初始速度与原子组','Initial velocities & groups')+' · '+(w.freeze?tr('已固定','clamped'):
            ({all:tr('全体','all'),types:tr('类型','types'),selection:tr('选区','selection'),layer:tr('分层','layer')})[w.target]||'—'),...entries);
    }
    function updateTimeline(){
        let sum=0,steps=0;
        const w=current.value;
        for(const [i,s] of w.stages.entries()){
            const node=stageNodes[i];
            const num=Number(s.steps);
            const valid=Number.isSafeInteger(num)&&num>0&&num<=2147483647;
            const t=valid&&Number(s.dt)>0?num*Number(s.dt):NaN;
            const md=isDynamics(s.kind);
            if(md){sum+=t;steps+=valid?num:NaN;}
            node.querySelector('small').textContent=md?nice(t)+' '+scales().time+(s.checkpoint?tr(' · 重启点',' · restart'):''):
                s.kind==='minimize'?tr('最多 ','max ')+s.maxiter:tr('静态','static');
        }
        total.textContent=w.stages.length+tr(' 段 · ',' stages · ')+(Number.isFinite(steps)?steps:'—')+
            tr(' 步 · ',' steps · ')+nice(sum)+' '+scales().time;
        const s=stage(),damping=root.querySelector('[data-rs=lw-damping]');
        if(damping)damping.disabled=!(Number(s.dt)>0&&Number(s.dt)*1000<=1e30);
        if(outputLabel)outputLabel.textContent=outputTitle(s);
    }
    function timeline(w){
        const head=box('line',el('strong','',tr('模拟顺序','Sequence')),total=ref(el('span','lw-duration'),'lw-duration'));
        const tiles=box('sequence');
        tiles.setAttribute('role','group');tiles.setAttribute('aria-label',tr('选择阶段','Choose stage'));
        stageNodes=w.stages.map((s,i)=>{
            const tile=action('stage-'+i,'','',()=>{
                current.index=i;draw();showIssues(lastIssues);focus('stage-'+i);onPreview(i,false);
            });
            tile.classList.add('lw-stage');
            tile.setAttribute('aria-pressed',String(i===current.index));
            tile.append(el('b','',pad(i)),el('span','',tr(...kinds[s.kind])),el('small'));
            tiles.append(tile);return tile;
        });
        updateTimeline();
        const addMenu=select('lw-insert-kind',choices(kinds),current.add);
        addMenu.onchange=()=>{current.add=addMenu.value;};
        const add=action('insert','插入','Insert',()=>structural(()=>{
            const next=makeStage(current.add,units()),prev=stage();
            if(usesBath(prev.kind)&&usesBath(next.kind))next.t0=next.t1=prev.t1;
            if(usesPressure(prev.kind)&&usesPressure(next.kind))next.p0=next.p1=prev.p1;
            w.stages.splice(++current.index,0,next);
        }));
        const clone=action('duplicate','复制','Duplicate',()=>structural(()=>{
            const next={...stage()};w.stages.splice(++current.index,0,next);
        }));
        add.disabled=clone.disabled=w.stages.length>=stageLimit;
        const move=by=>structural(()=>{
            const s=stage();w.stages.splice(current.index,1);current.index+=by;w.stages.splice(current.index,0,s);
        });
        const up=action('earlier','前移','Earlier',()=>move(-1)),down=action('later','后移','Later',()=>move(1));
        up.disabled=!current.index;down.disabled=current.index===w.stages.length-1;
        const remove=action('remove','删除','Remove',()=>structural(()=>{
            w.stages.splice(current.index,1);current.index=Math.min(current.index,w.stages.length-1);
        }));
        remove.disabled=w.stages.length===1;
        const insert=box('line',field(tr('在选中段后添加','Add after selection'),addMenu),add);
        return stack(head,tiles,insert,box('actions',up,down,clone,remove));
    }
    function inspector(s,u){
        const k=s.kind,md=isDynamics(k),f=(key,zh,en,opts)=>control(s,key,tr(zh,en),opts);
        const unit=(key,zh,en,suffix)=>f(key,zh+' ('+suffix+')',en+' ('+suffix+')');
        const title=box('line',el('strong','',tr('第 ','Stage ')+pad(current.index)+tr(' 段','')),
            action('preview','定位脚本','View commands',()=>onPreview(current.index,true)));
        const nodes=[title,f('kind','阶段模块','Stage module',choices(kinds))];
        if(k==='minimize'){
            nodes.push(grid(f('minStyle','最小化器','Minimizer',['cg','sd','fire','quickmin'].map(x=>[x,x])),
                f('thermo','热力学间隔','Thermo interval')),
                grid(f('etol','能量阈值（相对）','Relative energy tolerance'),unit('ftol','力阈值','Force tolerance',u.force)),
                grid(f('maxiter','迭代上限','Iterations'),f('maxeval','力计算上限','Force evaluations')));
            if(['fire','quickmin'].includes(s.minStyle))nodes.push(unit('dt','步长','Time step',u.time));
            const boxNodes=[f('boxRelax','同时优化晶胞','Relax the cell')];
            if(s.boxRelax){
                boxNodes.push(grid(f('boxMode','控压模式','Pressure mode',[
                    ['iso',tr('等比例','Isotropic')],['axes',tr('三轴独立','Separate axes')]]),
                    f('boxVmax','体积步限 vmax','Volume limit vmax')));
                boxNodes.push(s.boxMode==='iso'?unit('boxTarget','目标压力','Target pressure',u.pressure):
                    grid(...['boxTarget','boxTargetY','boxTargetZ'].map((name,i)=>unit(name,'压力 '+'XYZ'[i],'P '+'XYZ'[i],u.pressure))));
                boxNodes.push(p('仅适用三维周期正交晶胞和 CG 或 SD 方法。检查残余应力和停止条件。','Use a periodic orthogonal cell and CG or SD. Check residual stress and the stopping condition.'));
            }
            nodes.push(details('cell',tr('晶胞松弛','Cell relaxation')+(s.boxRelax?' · '+s.boxMode:''),...boxNodes));
        }else if(!md)nodes.push(f('thermo','热力学间隔','Thermo interval'),
            p('只计算当前构型的能量、压力和力，不推进物理时间。','Calculate energy, pressure and forces on the current geometry without advancing time.'));
        if(!md)nodes.push(f('snapshot','保存受力快照 · 坐标、镜像与力','Save snapshot with positions, images and forces'));
        if(md){
            nodes.push(grid(f('steps','步数','Steps'),unit('dt','步长','Time step',u.time),f('thermo','热力学间隔','Thermo interval')));
            if(exchanges(k)){
                nodes.push(grid(f('exchangeEvery','交换间隔（步）','Exchange interval (steps)'),f('exchangeCount','每次交换对数','Pairs per exchange')));
                if(k==='viscosity')nodes.push(f('velocityAxis','交换的速度分量','Velocity component',axes));
                nodes.push(p('在下方输出设置里选择分层方向和层数。定胞 NVE 中先采剖面，再让底层和中层交换。transfer 记录交换后的累计转移量和截面积。',
                    'Choose the bin axis and count in outputs. In fixed-cell NVE, sample the profile before bottom and middle bins exchange. Read cumulative transfer and area after the exchange.'));
            }
            if(k==='limit')nodes.push(unit('limit','单步最大位移','Max displacement per step',u.length),
                p('用于预处理重叠较大的初态，限制速度时能量不守恒。','For initial relaxation. Limiting the velocity breaks energy conservation.'));
            if(usesBath(k))nodes.push(grid(unit('t0','起始温度','Start T',u.temp),unit('t1','结束温度','End T',u.temp),unit('tdamp','控温阻尼','T damping',u.time)));
            if(usesPressure(k)){
                nodes.push(f('pressureMode','控压方向','Pressure axes',[
                    ['iso',tr('等比例 · XYZ','Isotropic · XYZ')],['aniso',tr('独立 · XYZ','Independent · XYZ')],...axes,
                    ['xy',tr('独立 · XY','Independent · XY')],['xz',tr('独立 · XZ','Independent · XZ')],['yz',tr('独立 · YZ','Independent · YZ')]]),
                    grid(unit('p0','起始压力','Start P',u.pressure),unit('p1','结束压力','End P',u.pressure),unit('pdamp','控压阻尼','P damping',u.time)));
            }
            if(k==='deform')nodes.push(grid(f('axis','加载轴','Load axis',axes),unit('strain','工程应变','Engineering strain','%')),
                p('正值拉伸，负值压缩。每段以自身初始盒长为基准，写出形变曲线。','Positive extends, negative compresses. Each load curve references that stage’s starting length.'),
                f('lateral','独立调节两条横向轴的压力','Control both transverse pressures independently'));
            if(k==='deform'&&s.lateral)nodes.push(grid(unit('p0','横向起始压力','Start transverse P',u.pressure),
                unit('p1','横向结束压力','End transverse P',u.pressure),unit('pdamp','控压阻尼','P damping',u.time)));
            if(k==='cycle')nodes.push(grid(f('axis','加载轴','Load axis',axes),unit('strain','应变振幅','Amplitude','%'),
                f('cycles','循环次数','Cycles')),
                p('正弦往复加载，横向盒长保持不变。用 loadcurve.dat 里的工程应变和拉应力绘制滞回线。',
                    'Sinusoidal load with fixed transverse lengths. Plot tensile stress against engineering strain from loadcurve.dat.'));
            if(k==='shear'||k==='flow')nodes.push(grid(f('plane','剪切平面','Shear plane',[['xy','XY'],['xz','XZ'],['yz','YZ']]),
                unit('strain','本段工程剪应变','Stage shear strain','%')),
                k==='flow'?p('SLLOD 使用速度重映射。平面首字母为流向，第二个为梯度方向。请核对目标版本初始流速处理，按速度剖面检查稳态。',
                    'SLLOD remaps velocities. First axis gives flow, second gives gradient. Check how your build initializes streaming and inspect the steady velocity profile.'):
                p('正交周期盒转为三斜盒。原子随盒仿射变形，每段写出剪应变和剪应力。用于固体加载。','The periodic orthogonal cell becomes triclinic. Atoms follow affine deformation. Each stage records shear strain and stress for solid loading.'));
            if(k==='gradient')nodes.push(grid(f('axis','冷热轴','Bath axis',axes),f('slab','每个热浴宽度占比','Each slab fraction')),
                grid(unit('cold','冷源','Cold',u.temp),unit('hot','热源','Hot',u.temp),unit('tdamp','热浴阻尼','Damping',u.time)),
                p('冷、热源固定在盒长的 ¼、¾ 处。统计区域温度、原子数和热浴累计交换能量。','Cold and hot slabs are centered at ¼ and ¾ of the box. Record local T, population and cumulative bath energies.'));
            if(usesBath(k)||usesPressure(k)||k==='gradient')nodes.push(action('damping','按步长填阻尼起点','Set trial damping from Δt',()=>{
                structural(()=>{
                    if(usesBath(k)||k==='gradient')s.tdamp=+(s.dt*100).toPrecision(10);
                    if(usesPressure(k)||k==='deform'&&s.lateral)s.pdamp=+(s.dt*1000).toPrecision(10);
                },'damping');
            }),p('起点为控温 100 Δt、控压 1000 Δt。阻尼以时间计，需检查体系响应。','Trial values use 100 Δt for T and 1000 Δt for P. Check the system response.'));
            nodes.push(modules(s,u,f,unit),outputs(s,f));
        }
        nodes.push(grid(f('structure','输出末态 data','Write final data'),...(md?[f('checkpoint','保存段末重启点','Save checkpoint')]:[])));
        if(md&&s.checkpoint)nodes.push(p('有后续段时一并生成 in.after 脚本，从该重启点继续。请保留原输入和重启文件，先备份后续输出。','A following stage adds an in.after script. Keep original inputs and restart together. Back up later outputs before resuming.'));
        return box('inspector',...nodes);
    }


    function modules(s,u,f,unit){
        const force=u.force,e=units()==='real'?'('+u.energy+')':u.energy;
        const entries=[grid(f('pull','原子组恒力','Group force'),f('restrain','原子组弹簧约束','Group tethers'),
            f('field','均匀电场','Uniform field'),f('wall','双面反射墙','Reflecting walls'),f('momentum','去线动量','Remove momentum'),
            f('indent','球形压头','Spherical indentation'),f('shake','约束键长 SHAKE','Constrain bonds · SHAKE'),
            f('swap','合金类型交换 · MC','Alloy swaps · MC'))];
        if(s.swap)entries.push(grid(f('swapI','交换类型 I','Swap type I'),f('swapJ','交换类型 J','Swap type J'),
            f('swapEvery','交换间隔（步）','Interval (steps)'),f('swapAttempts','每轮尝试次数','Attempts per round')),
            p('恒温 NVT 与成对类型交换交替进行。使用 data 的类型编号，保持成分，输出累计尝试和接受次数。需 MC 编译包。',
                'Alternate constant-temperature NVT with composition-preserving swaps. Use data type IDs. Output cumulative attempts and acceptances. Requires MC.'));
        if(s.pull)entries.push(grid(f('pullAxis','施力方向','Force axis',axes),unit('force','每原子力','Force per atom',force)));
        if(s.restrain)entries.push(unit('spring','弹簧刚度','Tether stiffness',e+'/'+u.length+'²'));
        if(s.field)entries.push(grid(f('fieldAxis','电场方向','Field axis',axes),
            unit('electric','可动原子电场','Field on mobile atoms',units()==='lj'?'ε/(qσ)':'V/Å')));
        if(s.indent)entries.push(grid(f('tipAxis','压入轴','Load axis',axes),
            unit('tipRadius','球半径','Sphere radius',u.length),unit('tipDepth','向内行程','Inward travel',u.length)),
            grid(unit('tipK','力常数 K','Force constant K',e+'/'+u.length+'³'),f('retract','后半段原路退回','Retract in second half')),
            p('从正向盒面中央向内移动。行程包含真空，选择 f 边界。可在初始原子组中固定底层。',
                'Move inward from the high face. Include vacuum in the travel and use an f boundary. The lower layer may be clamped.'));
        if(s.wall)entries.push(f('wallAxis','反射墙法向','Wall normal',axes));
        if(s.momentum)entries.push(f('momentumEvery','清除间隔（步）','Removal interval (steps)'));
        if(s.shake)entries.push(grid(f('shakeTolerance','SHAKE 容差','SHAKE tolerance'),
            f('shakeIterations','迭代上限','Max iterations'),f('shakeStats','统计间隔（0 关闭）','Stats interval (0 off)')),
            p('定胞 NVE/NVT，需简谐键 1、二原子或星形小簇、RIGID 和 MOLECULE。每段独立启用。','Use NVE/NVT with type 1 harmonic bonds in dimers or small stars. Requires RIGID and MOLECULE. Enable per stage.'));
        entries.push(p('恒力和弹簧作用于上方指定组。外电场与墙作用于全部可动原子。各段结束时解除。','Forces and tethers use the chosen group. Fields and walls act on all mobile atoms. Stage modules end at the boundary.'));
        const n=['swap','indent','pull','restrain','field','wall','momentum','shake'].filter(k=>s[k]).length;
        return details('effects',tr('外场、边界、约束与交换','Fields, walls, constraints & swaps')+' · '+n,...entries);
    }
    function outputTitle(s){
        const on=['rdf','msd','vacf','profile','averages','heat','stressAcf'].filter(k=>s[k]).length;
        return tr('轨迹与分析输出','Trajectory & analysis')+' · '+
            (Number(s.dump)>0?tr('每 '+s.dump+' 步','every '+s.dump+' steps'):tr('轨迹关','dump off'))+' · '+
            tr(on+' 项统计',on+' analyses');
    }
    function outputs(s,f){
        const sample=sampling(s);
        const gridOut=grid(f('dump','轨迹间隔（0 关闭）','Dump interval (0 off)'),
            f('coords','轨迹坐标','Dump coordinates',[
                ['wrapped',tr('盒内 + 镜像','Wrapped + images')],['unwrapped',tr('展开','Unwrapped')],
                ['scaled',tr('分数 + 镜像','Fractional + images')]]));
        const series=grid(f('rdf','径向分布 RDF','Pair distribution RDF'),f('msd','均方位移 MSD','Displacement MSD'),
            f('vacf','速度相关 VACF','Velocity VACF'),f('profile','温度和密度剖面','T & density profile'),
            f('averages','热力学分组平均','Thermo block means'),f('heat','热流与自相关','Heat flux & ACF'),
            f('stressAcf','压力张量自相关','Pressure tensor ACF'));
        const extra=grid(f('dumpVelocity','速度','Velocities'),f('dumpForce','力','Forces'),f('dumpEnergy','势能与动能','PE & KE'),
            f('dumpStress','维里应力 × 体积','Virial stress × volume'),f('dumpCentro','中心对称参数','Centrosymmetry'),f('dumpCoord','配位数','Coordination'));
        const nodes=[gridOut,extra];
        if(s.dumpCentro)nodes.push(f('centro','参考环境','Reference environment',[['fcc','FCC · 12'],['bcc','BCC · 8']]));
        if(s.dumpCoord)nodes.push(f('coordCut','配位半径 ('+scales().length+')','Coordination cutoff ('+scales().length+')'));
        nodes.push(series);
        if(sample)nodes.push(f('sample','统计及曲线间隔（步）','Sampling interval (steps)'));
        if(s.averages)nodes.push(f('block','每个平均窗口的采样数','Samples per block'),
            p('每组独立平均可动组温度、总压力、每原子势能与总能、体积。','Each block averages mobile T, global P, potential and total energy per atom, and volume.'));
        if(s.rdf){
            nodes.push(grid(f('rdfBins','RDF 分箱数','RDF bins'),f('rdfPartial','指定类型对','Select a type pair')));
            if(s.rdfPartial)nodes.push(grid(f('rdfTypeI','中心类型 I','Center type I'),f('rdfTypeJ','邻居类型 J','Neighbor type J')));
        }
        if(s.msd)nodes.push(f('msdCom','MSD 扣除质心漂移','Remove COM drift from MSD'));
        if(s.heat)nodes.push(grid(f('heatEvery','热流间隔','Flux interval'),f('heatLagCount','滞后点数','Lag points'),
            f('heatFrequency','相关输出间隔','ACF interval')),
            p('限全周期正交盒、无键 lj/cut、无驱动的 NVE。输出已除以体积的热流和各方向自相关，热导率需另做收敛和积分分析。',
                'Use unforced NVE in a periodic orthogonal atomic lj/cut model. Flux is divided by volume once. Check convergence and integrate the directional correlations separately.'));
        if(s.stressAcf)nodes.push(grid(f('stressEvery','压力间隔','Pressure interval'),f('stressLagCount','压力滞后点数','Pressure lag points'),
            f('stressFrequency','压力相关输出间隔','Pressure ACF interval')),
            p('平衡 NVE、三向周期。记录全盒 Pxy、Pxz、Pyz 和各自的分块自相关，包含动能项。先核对零均值和收敛，再分析黏度。','Use fully periodic equilibrium NVE. Records global Pxy, Pxz, Pyz including kinetic terms and their block autocorrelations. Check zero means and convergence before estimating viscosity.'));
        if(s.profile)nodes.push(grid(f('profileAxis','剖面方向','Profile axis',axes),
            f('bins','分层数','Slices',[2,4,8,16,32,64,128,256].map(n=>[n,n]))));
        nodes.push(p('轨迹写全部原子，剖面与相关量按可动组统计。MSD、VACF 每段重设参考时刻。剖面温度包含流动。','Dumps include every atom. Profiles and correlations sample mobile atoms. MSD and VACF reset their origins at each stage. Profile T includes streaming motion.'));
        const pane=details('output',outputTitle(s),...nodes);
        outputLabel=pane.firstElementChild;
        return pane;
    }
    function recipes(){
        const area=ref(el('textarea','sc-paste'),'lw-recipe');
        area.maxLength=65536;area.value=recipeText;area.spellcheck=false;
        area.oninput=()=>{recipeText=area.value;};
        const status=ref(el('p','lw-note',importError),'lw-recipe-note');status.setAttribute('role','status');
        const read=action('read','读取当前配方','Show current recipe',()=>{
            try{area.value=recipeText=encodeWorkflow(current.value,units());status.textContent=importError='';area.focus();area.select();}
            catch(e){status.textContent=importError=ui.english?e.en:e.zh;}
        });
        const apply=action('apply','应用配方','Apply recipe',()=>{
            try{
                const w=decodeWorkflow(area.value,units());
                importError='';structural(()=>{current.value=w;current.index=0;});
            }catch(e){status.textContent=importError=ui.english?e.en:e.zh;}
        });
        return details('recipes',tr('复用阶段配方 · workflow.json','Reuse stages · workflow.json'),
            p('可复制文本，或粘贴导出包中的 workflow.json。仅替换阶段、初速度和分组规则，选区取自当前帧。请另行核对力场与边界。','Copy text or paste workflow.json from an export. Only stages, velocity and group rules change. Selections come from this frame. Check the force field and boundaries separately.'),
            field('workflow.json',area),box('actions',read,apply),status);
    }
    function go(issue){
        if(!issue)return;
        if(issue.stage!=null)current.index=issue.stage;
        draw();showIssues(lastIssues);onReveal();
        if(controls.has(issue.key))focus(issue.key);
        else {
            const section=['groups','output','effects','recipes'].includes(issue.key)&&root.querySelector('[data-rs="lw-'+issue.key+'"]');
            if(section){
                section.open=true;section.firstElementChild.focus();
            }else focus('stage-'+current.index);
        }
    }
    function applyFix(issue){
        if(!issue.repair)return;
        onReveal();
        structural(()=>{
            current.value=repairedWorkflow(current.value,issue);
            if(issue.stage!=null)current.index=issue.repair.insert?issue.repair.index:issue.repair.first?0:(issue.repair.last||issue.repair.keepTerminal!=null)?current.value.stages.length-1:issue.stage;
        },'undo');
    }
    function parameterDiff(fields){
        const display=v=>v===true?tr('开','on'):v===false?tr('关','off'):v==null||v===''?'—':String(v);
        return el('code','lw-diff',fields.map(f=>f.key+' '+display(f.before)+' → '+display(f.after)).join(' · '));
    }
    function previewRepairs(issues,changes){
        const fold=ref(el('details','lw-fold'),'lw-batch');
        const panel=stack(p('勾选要一起修改的参数。阶段顺序请逐条调整。应用后会重新检查整个流程。',
            'Choose changes to apply together. Reorder stages individually. The full workflow is checked again after applying.'));
        fold.append(el('summary','',tr('预览并选择修正（'+changes.length+'）','Review and select fixes ('+changes.length+')')),panel);
        const selected=()=>changes.filter((_,i)=>boxes[i].checked).map(c=>c.issue);
        const apply=action('batch-apply','应用所选','Apply selected',()=>{
            if(lastIssues!==issues)return;
            const picked=selected();
            if(!picked.length)return;
            onReveal();
            structural(()=>{current.value=planWorkflowRepairs(current.value,picked).value;},'undo');
        });
        const boxes=changes.map(({issue,fields},i)=>{
            const check=input('checkbox','lw-pick-'+i,{checked:true});
            const label=el('label','lw-pick');
            const prefix=issue.stage==null||issue.repair.global?tr('全程','All stages'):tr('第 '+(issue.stage+1)+' 段','Stage '+(issue.stage+1));
            label.append(check,stack(el('span','',prefix+' · '+tr(issue.repair.zh,issue.repair.en)),parameterDiff(fields)));
            check.onchange=()=>{apply.disabled=!selected().length;};
            panel.append(label);
            return check;
        });
        panel.append(box('actions',apply));
        return fold;
    }
    function showIssues(issues){
        lastIssues=issues||[];
        review.hidden=!lastIssues.length;
        review.textContent=tr('查看 '+lastIssues.length+' 处问题及修正建议','Review issues and fixes ('+lastIssues.length+')');
        problemList.replaceChildren();
        problemList.hidden=!lastIssues.length;
        for(const [i,node] of stageNodes.entries()){
            const bad=lastIssues.some(item=>item.stage===i||item.related?.includes(i));
            node.classList.toggle('lw-invalid',bad);
            if(bad)node.setAttribute('aria-invalid','true');else node.removeAttribute('aria-invalid');
        }
        for(const node of controls.values())node.removeAttribute('aria-invalid');
        if(!lastIssues.length)return;
        problemList.append(el('strong','',tr('请先处理 '+lastIssues.length+' 处设置','Review settings ('+lastIssues.length+')')),
            p('点击建议才会修改参数。可以撤销。全部问题解决后恢复脚本预览和导出。',
              'Choose a fix to apply it. You can undo changes. Preview and export resume when all issues are resolved.'));
        const {changes}=planWorkflowRepairs(current.value,lastIssues);
        if(changes.length>1)problemList.append(previewRepairs(lastIssues,changes));
        lastIssues.forEach((issue,i)=>{
            if(issue.stage==null||issue.stage===current.index)controls.get(issue.key)?.setAttribute('aria-invalid','true');
            const a=box('actions',action('locate-'+i,'定位','Locate',()=>go(issue)));
            const fix=issue.repair;
            if(fix)a.append(action('fix-'+i,fix.zh,fix.en,()=>{
                if(lastIssues[i]!==issue)return;
                applyFix(issue);
            }));
            const problem=box('problem',el('span','',ui.english?issue.en:issue.zh));
            const single=fix?.values&&planWorkflowRepairs(current.value,[issue]).changes[0];
            if(single)problem.append(parameterDiff(single.fields));
            problem.append(a);
            if(issue.choices?.length){
                problem.append(p('选择一条独立流程。其他普通阶段保留原顺序。导出后可撤销，再选另一条，分别存入不同目录。','Choose a separate run. Other preparation stages keep their order. Export, undo and select another path. Save each run to its own folder.'));
                const stageName=i=>pad(i)+' '+tr(...kinds[current.value.stages[i].kind]);
                for(const choice of issue.choices){
                    const key=choice.keepTerminal,name=stageName(key),omit=choice.omit.map(stageName).join(' / ');
                    const button=action('branch-'+key,'以 '+name+' 结束','End with '+name,()=>{
                        if(lastIssues[i]===issue)applyFix({...issue,repair:choice});
                    });
                    problem.append(box('stack',p('此方案移除 '+omit,'This choice removes '+omit),box('actions',button)));
                }
            }
            if(issue.alternative){
                const split=issue.alternative,s=split.insert;
                const names=split.labels.map(x=>x==='J·J'?tr('热流自相关','heat flux ACF'):x==='P·P'?tr('压力自相关','pressure ACF'):x).join(' / ');
                const duration=nice(s.steps*Number(s.dt))+' '+scales().time;
                problem.append(p('也可保留原段，把 '+names+' 移到新增的第 '+(split.index+1)+' 段。增加 '+s.steps+' 步（'+duration+'），沿用速度，重新计采样起点。请核对平衡状态与采样长度。',
                    'Or keep this stage and move '+names+' to new stage '+(split.index+1)+'. Adds '+s.steps+' steps ('+duration+'). Velocities carry over with a new sampling origin. Check equilibration and duration.'),
                    box('actions',action('split-'+i,split.zh,split.en,()=>{
                        if(lastIssues[i]===issue)applyFix({...issue,repair:split});
                    })));
            }
            problemList.append(problem);
        });
    }
    function draw(){
        activate();
        const w=current.value;
        // A toggle event may still be queued when a checkbox rebuilds the view.
        for(const d of root.querySelectorAll('details')){
            const id=d.dataset.rs.slice(3);
            if(d.open)openSections.add(id);else openSections.delete(id);
        }
        controls.clear();typing=null;outputLabel=null;
        const preset=select('lw-preset',choices(presets),current.preset);
        preset.onchange=()=>{current.preset=preset.value;};
        const load=action('load','套用','Apply',()=>structural(()=>{
            current.value=newWorkflow(units(),current.preset);current.index=0;
        }));
        const undo=action('undo','撤销','Undo',()=>{
            const previous=current.history.pop();if(!previous)return;
            previous.revert?.();current.value=previous.value;current.index=previous.index;
            draw();onEdit();focus('stage-'+current.index);
        });
        undoButton=undo;undo.disabled=!current.history.length;
        const head=box('line',field(tr('试算流程','Trial workflow'),preset),load,undo);
        undo.title=tr('撤销上一步参数、模块或建议修正，保留最近 20 步','Undo up to 20 workflow edits including repairs');
        root.replaceChildren(head,p('套用会替换当前流程。可撤销模块调整。力场、质量和晶胞边界仍用上方页签中的设置。',
            'Applying replaces the workflow. Module changes can be undone. The other tabs control forces, masses and boundaries.'),
            review,timeline(w),groups(w,scales()),inspector(stage(),scales()),recipes());
        updateTimeline();
    }
    return {root,problemList,draw,showIssues,go,applyFix,
        repairShared(apply,revert){
            onReveal();
            structural(()=>{current.history.at(-1).revert=revert;apply();},'undo');
        },
        get value(){activate();return current.value;},
        get index(){return current.index;},
        reset(){drafts.delete(units());openSections.clear();root.replaceChildren();draw();}};
}
