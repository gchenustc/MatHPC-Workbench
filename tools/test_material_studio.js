import test from 'node:test';
import assert from 'node:assert/strict';
import {elementStyle,elementSymbol,displayRadius} from '../web/structure/visual/elements.mjs';
import {createLens,depthBlurFraction} from '../web/structure/visual/lens.mjs';
import {bondTilt,createSurfaceBuffer} from '../web/structure/visual/surface-depth.mjs';
import {createSurfaceLighting,lamps,materialOptions,renderStyles,surfaceRGB} from '../web/structure/visual/materials.mjs';
import {createVectorContext} from '../web/structure/visual/vector-context.mjs';
import {lightingFor,loadSurface,surfaceDefaults} from '../web/structure/surface-editor.mjs';
import {drawFinish} from '../web/structure/surface-compare.mjs';

test('display scales for all elements stay separate from physical and bond radii',()=>{
  for (let z=0;z<=118;z++) {
    const el=elementSymbol(z),r=elementStyle(el);
    assert.equal(r.z,z);
    const snapshot={...r};
    for(const mode of ['ball-stick','atom','spacefill']) {
      const size=displayRadius(el,mode);
      assert.ok(Number.isFinite(size) && size>0,el);
      if (mode==='spacefill') {
        assert.equal(size,displayRadius(el,mode,'classic'));
        if (r.vdw) assert.equal(size,r.vdw);
      }
    }
    assert.deepEqual(r,snapshot);
  }
  const ball=e=>displayRadius(e,'ball-stick');
  assert.ok(ball('C')>ball('N') && ball('N')>ball('O'));
  assert.ok(ball('H')<ball('He') && ball('He')>=.30);
  assert.ok(ball('Si')<.55 && ball('C')+ball('O')<1.2);
  assert.equal(elementStyle('He').covalent,.28);
  assert.equal(elementStyle('X').covalent,null);
});

test('old sessions default to the old sizes and lighting, modern styles survive restoration',()=>{
  const style=surfaceDefaults();
  const input={...style,material:'alloy',renderStyle:'daylight',intensity:.75,depthClear:.27,depthSlope:3.73};
  loadSurface(style,input);assert.deepEqual(style,input);
  loadSurface(style,{material:'metal',intensity:.25});
  assert.deepEqual([style.material,style.intensity,style.radiusProfile,style.renderStyle,style.contact],['metal',.25,'classic','classic',0]);
  loadSurface(style,{material:'__proto__',renderStyle:'unknown',depthSlope:-1,depthClear:1,ambient:NaN,highlights:3,contact:'0'});
  assert.deepEqual(style,surfaceDefaults());
});

test('finish, direction, rim and light rig affect the shared shader, flat colors remain constant',()=>{
  const base=surfaceRGB('#548bdf');
  const sample=(options,key='resin')=>{
    const rig=createSurfaceLighting(options);
    return [[-.3,-.32],[-.65,.02],[.28,.76],[.65,.7],[.69,-.72],[0,0]].map(([x,y])=>
      rig.colorOf(base,x,y,Math.sqrt(1-x*x-y*y),key)).join();
  };
  assert.equal(new Set(materialOptions.map(([key])=>sample({},key))).size,12);
  for (const material of ['soft','ink']) {
    const style=surfaceDefaults();
    loadSurface(style,{...style,material});
    assert.equal(style.material,material);
    assert.equal(sample({intensity:0},material),sample({},'flat'));
  }
  const ink=createSurfaceLighting();
  const inkAt=z=>ink.colorOf(base,Math.sqrt(1-z*z),0,z,'ink');
  assert.equal(inkAt(1),inkAt(.6));
  assert.ok((inkAt(.1)&255)<(inkAt(1)&255));
  assert.equal(new Set(renderStyles.map(([renderStyle])=>sample({renderStyle}))).size,5);
  assert.equal(new Set(Object.values(lamps).map(lamp=>sample({lamp}))).size,6);
  assert.notEqual(sample({rim:0}),sample({rim:1}));
  assert.notEqual(sample({highlights:0}),sample({highlights:1}));
  assert.equal(sample({intensity:0}),sample({},'flat'));
});

test('finish comparison preserves the captured camera, representation and selection callbacks',()=>{
  for (const renderMode of ['ball-stick','atoms','spacefill']) {
    const lighting=Object.freeze({material:'flat',intensity:.9,renderStyle:'daylight'});
    const settings=Object.freeze({lighting,renderMode,isAtomSelected:i=>i===1,projection:'orthographic'});
    const view=Object.freeze({w:920,h:550,settings,draw(canvas,options){
      assert.deepEqual(options,{settings:{...settings,lighting:{...lighting,material:'ink'}},contain:true});
      assert.deepEqual(canvas,{width:1080,height:646});
    }});
    drawFinish(view,{},'ink');
    assert.equal(view.settings.lighting.material,'flat');
  }
});

const lighting={...lightingFor(surfaceDefaults()),lamp:lamps.left,scale:100,contactRadius:5};
const atom=(x,y,z,r=15,extra={})=>({kind:'atom',p:{x,y,z,depth:1},r,dz:r/100,opacity:1,color:'#8ac0d6',material:'resin',...extra});
test('a nearby atom occludes the soft key, while a translucent caster does not',()=>{
  const scene=createSurfaceBuffer(),center=atom(52.5,52.5,0);
  const blocker=atom(32.5,30.5,.39,14);
  function shade(blocker) {
    const image=scene.paint(84,84,84,84,[center,blocker],{lighting});
    return image[(52*84+52)*4];
  }
  assert.ok(shade(blocker)<shade({...blocker,opacity:.6})-5);
  assert.equal(shade({...blocker,opacity:.6}),shade({...blocker,opacity:0}));
  assert.equal(shade(atom(32.5,30.5,-.39,14)),shade({...blocker,opacity:0}));
});
test('camera-space bond orientation is independent of segment order',()=>{
  const a={x:0,y:0,z:0},b={x:30,y:0,z:.4};
  const forward=bondTilt(a,b,100),reverse=bondTilt(b,a,100);
  assert.equal(forward.sine,.8);assert.equal(forward.cosine,.6);
  assert.equal(reverse.sine,-forward.sine);assert.equal(reverse.cosine,forward.cosine);
  const bond={kind:'bond',a:{...a,y:10},b:{...b,y:10},r:6,dz:.06,material:'resin',color:'#995600',opacity:1};
  const scene=createSurfaceBuffer();
  const paint=item=>scene.paint(30,20,30,20,[item],{lighting}).slice();
  assert.deepEqual(paint(bond),paint({...bond,a:bond.b,b:bond.a}));
  assert.notDeepEqual(paint(bond),paint({...bond,b:{...bond.b,z:0}}));
});

test('continuous aperture scatters premultiplied colors while retaining in-focus edges',()=>{
  const w=61,h=61,mid=30*w+30;
  const blur=createLens(),extents=new Set();
  for (let i=1;i<=20;i++) {
    const pixels=new Uint8ClampedArray(w*h*4),z=new Float32Array(w*h).fill(-Infinity);
    pixels.set([247,62,173,255],mid*4);z[mid]=-i/20;
    pixels.set([15,210,130,255],(mid+1)*4);z[mid+1]=0;
    blur(pixels,w,h,z,{nearZ:0,span:1,clear:0,radius:11});
    assert.deepEqual([...pixels.slice((mid+1)*4,(mid+2)*4)],[15,210,130,255]);
    let extent=0;
    for(let x=0;x<30;x++){
      const p=(mid-x)*4;
      if(pixels[p+3]) {extent=x;assert.deepEqual([...pixels.slice(p,p+3)],[247,62,173]);}
    }
    extents.add(extent);
  }
  assert.ok(extents.size>8);
  assert.equal(depthBlurFraction(.9,1,1,1,.2),0);
  assert.ok(depthBlurFraction(.6,1,1,.5,.1)<depthBlurFraction(.6,1,1,1,.1));
  assert.equal(depthBlurFraction(.4,1,1,0,.08),0);
});

test('an opaque depth ramp stays solid through the transition out of focus',()=>{
  const w=231,h=w,z=new Float32Array(w*h),blur=createLens();
  for(let i=0;i<z.length;i++) z[i]=Math.sqrt(Math.max(0,1-Math.pow(Math.hypot(i%w-115,Math.floor(i/w)-115)/100,2)))-.6;
  for(const radius of [10,22,44]){
    const image=new Uint8ClampedArray(z.length*4).fill(255);
    blur(image,w,h,z,{nearZ:0,span:1,slope:2,clear:.05,radius});
    for(let i=0;i<z.length;i++) if(Math.hypot(i%w-115,Math.floor(i/w)-115)<90) assert.equal(image[i*4+3],255);
  }
});
test('cropped high resolution tiles join without a shading or lens seam',()=>{
  const scene=createSurfaceBuffer(),blur=createLens(),items=[atom(24,21,.31),atom(38,23,.05),atom(41,12,-.28)];
  const draw=(width,height,ox,oy)=>{
    const z=new Float32Array(width*height);
    const data=scene.paint(width,height,width/2,height/2,items,{lighting,originX:ox,originY:oy,depthOutput:z});
    return blur(data,width,height,z,{nearZ:.31,span:.6,clear:.1,slope:1.1,radius:8}).slice();
  };
  const full=draw(144,104,0,0),tile=draw(88,88,16,4);
  let max=0;
  for(let y=20;y<68;y++) for(let x=20;x<68;x++) for(let i=0;i<4;i++)
    max=Math.max(max,Math.abs(full[((y+8)*144+x+32)*4+i]-tile[(y*88+x)*4+i]));
  assert.ok(max<=1,'max difference '+max);
});
test('vector output preserves shapes, gradients, units and text and escapes unsafe labels',()=>{
  const view={width:1800,height:1200,crop:{x:2,y:8,width:450,height:300}};
  const svg=createVectorContext(view);
  svg.atom({x:3,y:20,r:5,index:14},'#df8054','resin',lighting);
  svg.atom({x:80,y:45,r:9,index:15},'#df8054','resin',lighting);
  svg.beginPath();svg.moveTo(3,20);svg.lineTo(80,45);svg.stroke();
  svg.fillText('A&B <script>"Ω"',10,20);
  const data=svg.finish();
  assert.match(data,/viewBox="2 8 450 300"/);assert.match(data,/data-atom="15"/);
  assert.equal(data.match(/<circle/g)?.length,2);
  assert.equal(data.match(/<radialGradient/g)?.length,1);
  assert.match(data,/<path d="M3 20L80 45"/);
  assert.match(data,/A&amp;B &lt;script&gt;&quot;Ω&quot;/);
  assert.doesNotMatch(data,/data:image|<image|<script|NaN|Infinity/);
  assert.throws(()=>createVectorContext(view,null,20).finish(),/矢量图过大/);
});
