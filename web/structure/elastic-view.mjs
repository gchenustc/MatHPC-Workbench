import {fmt,infoFold,valuesTable,dataTable} from './spectra-ui.mjs';
import {directionElastic,elasticSections,elasticDat,sectionPlanes} from './elastic-tensor.mjs';
import {number,fail} from './spectra-core.mjs';
import {seriesColor} from './science-plot.mjs';
import {elasticMap} from './elastic-map-view.mjs';

export function showElastic(ctx,out){
    const {primary,side,tools,ui,errorOf}=ctx;
    const {tr,el,row,ref,field,select,input,btn}=ui;
    const kind={
        total:tr('总刚度 · 含离子弛豫','Total · relaxed ions'),
        symmetrized:tr('固定离子 · 已对称化','Clamped ions · symmetrized'),
        raw:tr('原始表 · 未对称化','Raw · unsymmetrized'),
        matrix:tr('输入矩阵','Input matrix'),missing:tr('未找到弹性表','No elastic block')
    };
    const title=b=>tr('段 ','Run ')+b.run+' · '+kind[b.kind]+' · L'+b.line+(b.problem?' ⚠':'');
    const source=select('el-block',out.blocks.map((b,i)=>[i,title(b)]),out.selected);
    const head=el('section','rs-card sp-inspect'),note=ref(el('p'),'el-state');
    head.append(row(el('h3','',tr('三维弹性','3D elasticity')),field(tr('计算段与刚度表','Run and block'),source)),note);
    primary.append(head);
    const middle=el('section','rs-card sp-chart sp-elastic'),matrix=el('section','rs-card sp-inspect');
    const constants=el('section','rs-card sp-inspect'),probe=el('section','rs-card sp-inspect');
    const guide=el('section','rs-card sp-inspect');
    primary.append(middle,matrix);side.append(constants,probe,guide);
    const metrics={E:tr('杨氏模量 E','Young’s modulus E'),G:tr('剪切模量 G','Shear modulus G'),
        nu:tr('泊松比 ν','Poisson ratio ν'),beta:tr('线压缩率 β','Linear compressibility β')};
    const unit=k=>k==='beta'?' (TPa⁻¹)':k==='nu'?'':' (GPa)';
    const quantity=select('el-metric',Object.entries(metrics)),angle=input('range','el-angle',{min:0,max:180,step:1,value:0});
    const cursor=ref(el('p','sp-readout'),'el-readout');
    const plot=ctx.plot('el-plot',hit=>{angle.value=hit.j;read();});
    const slider=row(angle,cursor);slider.classList.add('sp-cursor');
    angle.setAttribute('aria-label',tr('平面内角度','In-plane angle'));
    middle.append(row(el('h3','',tr('单晶方向响应','Single-crystal response')),field(tr('物理量','Quantity'),quantity)),
        slider,plot.box,el('p','rs-sub',tr('方向从平面第一轴转向第二轴，横向取同平面内再转 90° 的方向。横轴使用笛卡尔角度。','Rotate from the first Cartesian axis to the second. The transverse axis is 90° ahead in that plane.')));
    const axis=input('text','el-axis',{value:'1 0 0',maxLength:100}),cross=input('text','el-cross',{value:'0 1 0',maxLength:100});
    const custom=ref(el('p','sp-readout'),'el-point');
    probe.append(el('h3','',tr('指定方向','Custom directions')),row(field(tr('加载方向 n','Load n'),axis),field(tr('横向 m','Transverse m'),cross)),
        custom,el('p','rs-sub',tr('填入互相垂直的笛卡尔向量。非正交晶胞请先把晶向换算为笛卡尔坐标。','Supply perpendicular Cartesian vectors. Convert crystal directions to Cartesian coordinates first.')));
    guide.append(el('h3','',tr('判读与局限','Interpretation')),
        el('p','rs-sub',tr('正定性只检验零初应力、三维体相的均匀小应变。高压下需另查应力修正，含真空层的薄膜不能直接套用体模量。','The test covers small homogeneous strain in 3D bulk at zero initial stress. Review stress corrections under pressure. Vacuum slabs require a different normalization.')),
        infoFold(ui,tr('计算约定','Conventions'),
            tr('K 为体模量，G 为剪切模量。Voigt 假定均匀应变，Reuss 假定均匀应力。Hill 先平均 K 和 G，再算 E 和 ν。通用各向异性指数 Aᵁ 越接近零，越接近各向同性。','K is bulk modulus and G is shear modulus. Voigt assumes uniform strain and Reuss uniform stress. Hill averages K and G before deriving E and ν. An isotropic solid has zero universal anisotropy Aᵁ.'),
            tr('最大非对称差除以最大分量超过 1% 时停止。其余使用对称部分。Kelvin 最小特征值在谱半径的 ±10⁻⁹ 内时视为临界。仅为数值筛查，不能证明动力学稳定。','Skew above 1% of the largest entry blocks analysis. Otherwise the symmetric part is used. Kelvin minima within ±10⁻⁹ of the spectral radius count as marginal. This numerical screen cannot establish dynamical stability.')));
    let block,result,sections,point,model;
    let spatial=false;
    const tabs=el('nav','sp-tabs sp-el-tabs');
    const flat=btn(tr('平面截面','Plane sections'),'el-planes',()=>mode(false),'plain');
    const map=btn(tr('三维方向图','3D response'),'el-3d',()=>mode(true),'plain');
    tabs.setAttribute('aria-label',tr('弹性视图','Elastic view'));tabs.append(flat,map);
    const selector=row(tabs,note);selector.classList.add('sp-el-selector');head.append(selector);
    const globe=elasticMap(ctx,{refresh:exports,readAxis:()=>vector(axis),apply:(n,m)=>{
        axis.value=n.join(' ');cross.value=m.join(' ');pointValues();
        probe.scrollIntoView({block:'nearest'});
    }});
    middle.after(globe.box);constants.before(globe.info);
    function visibility(){
        tabs.hidden=!result?.S;middle.hidden=spatial||!result?.S;
        flat.setAttribute('aria-pressed',String(!spatial));map.setAttribute('aria-pressed',String(spatial));
        globe.show(spatial,block,out.source);
    }
    function mode(value){
        spatial=value;visibility();exports();
        if(!value)plot.redraw();
    }
    function exports(){
        if(spatial&&result?.S){tools(globe.datasets());return;}
        const names=[['raw',tr('原始刚度 · 标准顺序','Input C · standard order')]];
        if(result.state!=='asymmetric')names.push(['stiffness',tr('对称刚度矩阵','Symmetric stiffness')]);
        if(result.S){
            names.push(['compliance',tr('柔度矩阵','Compliance')]);
            names.unshift(['summary',tr('多晶平均','Polycrystal estimates')],['angles',tr('三个平面的方向曲线','All directional curves')]);
            if(point)names.push(['point',tr('指定方向的数值','Custom direction')]);
        }
        tools(names.map(([type,label])=>({filename:'elastic-'+type,label,
            make:()=>elasticDat(out.source,block,type,sections,point)})),model?()=>model:undefined);
    }
    function vector(n){
        const tokens=n.value.trim().split(/[\s,，]+/);
        if(tokens.length!==3)fail('elasticVector');
        return tokens.map(x=>number(x));
    }
    function pointValues(){
        if(!result?.S)return;
        try{
            point=directionElastic(result.S,vector(axis),vector(cross));
            custom.textContent=['E '+fmt(point.E)+' GPa','G '+fmt(point.G)+' GPa','ν '+fmt(point.nu),'β '+fmt(point.beta)+' TPa⁻¹'].join('  ·  ');
        }catch{point=null;custom.textContent=errorOf({problem:'elasticVector'});}
        custom.classList.toggle('sp-caution',!point);exports();
    }
    function read(){
        const k=quantity.value,i=Number(angle.value);
        cursor.textContent=i+'°   ·   '+sections.map((s,j)=>sectionPlanes[j]+'  '+fmt(s[i][k])).join('   ·   ')+unit(k);
        angle.setAttribute('aria-valuetext',cursor.textContent);plot.redraw();
    }
    function draw(){
        const k=quantity.value;
        model={title:metrics[k]+' · '+kind[block.kind],note:out.source+' · L'+block.line,
            xLabel:tr('角度 (°)','Angle (°)'),yLabel:metrics[k]+unit(k),xlim:[0,180],
            xTicks:[0,30,60,90,120,150,180].map(value=>({value,label:String(value)})),
            hint:tr('点击曲线或移动滑块，比较三个平面的响应。','Pick a point or move the slider to compare all three planes.'),
            overlay:(ctx,{t,b,px,py})=>{
                const i=Number(angle.value),x=px(i);
                ctx.save();ctx.strokeStyle=seriesColor(0);ctx.setLineDash([3,4]);
                ctx.beginPath();ctx.moveTo(x,t);ctx.lineTo(x,b);ctx.stroke();ctx.setLineDash([]);
                sections.forEach((s,j)=>{
                    ctx.fillStyle=seriesColor(j);ctx.strokeStyle='#fff';
                    ctx.beginPath();ctx.arc(x,py(s[i][k]),4,0,2*Math.PI);ctx.fill();ctx.stroke();
                });
                ctx.restore();
            },
            curves:sections.map((s,i)=>({label:sectionPlanes[i],x:s.map(v=>v.angle),y:s.map(v=>v[k]),dash:i===1}))};
        plot.set(model);read();exports();
    }
    function update(){
        block=out.blocks[Number(source.value)];result=block.result;
        model=sections=point=undefined;
        tools();plot.set(null);matrix.replaceChildren();constants.replaceChildren();
        constants.hidden=probe.hidden=!result?.S;
        visibility();
        matrix.hidden=!!block.problem;
        note.className='sp-caution';
        if(block.problem){
            note.textContent=errorOf(block)+(out.blocks.length>1?' '+tr('请选择其他完整表，或等文件写完再读取。','Select another complete block or wait for the run to finish.'):'');
            return;
        }
        const labels=['XX','YY','ZZ','YZ','XZ','XY'];
        const tensor=(key,units,M)=>dataTable(ui,key,[units,...labels],M.map((r,i)=>[labels[i],...r.map(fmt)]));
        matrix.append(row(el('h3','',tr('输入刚度 · 标准顺序','Input stiffness · standard order'))),
            el('p','rs-sub',out.source+' · '+block.unit+' · '+block.columns.join(' ')+' → GPa  ·  max |Cᵢⱼ − Cⱼᵢ| = '+fmt(result.asymmetry)+' GPa'),
            tensor('el-input','GPa',block.matrix));
        if(result.values)matrix.append(el('p','rs-sub',tr('Kelvin 特征值','Kelvin eigenvalues')+' (GPa)   '+result.values.map(fmt).join('  ·  ')));
        if(out.ionic)matrix.append(el('p','rs-sub',tr('已排除仅含离子弛豫贡献的表。','Ionic-only corrections excluded.')+' × '+out.ionic));
        const label={
            positive:tr('零初应力下刚度正定','Positive definite at zero initial stress'),
            negative:tr('存在负特征值，零初应力下刚度不正定。','Negative eigenvalue. The stiffness is indefinite or negative at zero initial stress.'),
            singular:tr('最小特征值接近零，矩阵临界或奇异。','Near-zero smallest eigenvalue. Marginal or singular stiffness.'),
            asymmetric:tr('非对称偏差超过 1%，请核对来源和方向顺序。','Asymmetry above 1%. Review the source and component order.')
        };
        note.textContent=label[result.state]+(result.values?'  ·  λₘᵢₙ = '+fmt(result.values[0])+' GPa':'');
        if(!result.S){exports();return;}
        note.className='sp-readout';
        if(result.asymmetry>0)note.textContent+='  ·  '+tr('采用对称部分','Using symmetric part');
        if(block.kind==='raw'||block.kind==='symmetrized'){
            note.classList.add('sp-caution');note.textContent+='  ·  '+tr('未使用含离子弛豫的总表','Relaxed-ion total not used');
        }
        matrix.append(infoFold(ui,tr('柔度矩阵 S','Compliance S'),tensor('el-compliance','1/GPa',result.S)));
        constants.append(row(el('h3','',tr('多晶平均','Polycrystal estimates')),el('strong','sp-number','Aᵁ = '+fmt(result.anisotropy))),
            valuesTable(ui,[[tr('体模量 K','Bulk K'),fmt(result.hill.K)+' GPa'],[tr('剪切模量 G','Shear G'),fmt(result.hill.G)+' GPa'],
                [tr('杨氏模量 E','Young’s E'),fmt(result.hill.E)+' GPa'],[tr('泊松比 ν','Poisson ν'),fmt(result.hill.nu)]],'el-hill'),
            dataTable(ui,'el-averages',['GPa','K','G','E','ν'],['Voigt','Reuss','Hill'].map(name=>{
                const v=result[name.toLowerCase()];return [name,...[v.K,v.G,v.E,v.nu].map(x=>fmt(x))];
            })));
        sections=elasticSections(result.S);pointValues();draw();
    }
    axis.oninput=cross.oninput=pointValues;quantity.onchange=draw;angle.oninput=()=>{if(model){plot.clearPick();read();}};source.onchange=update;
    update();
}
