'use strict';
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.resolve(root,p),'utf8').replace(/\r/g,'');
const published=read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+) /m)?.[1];
const guides=['docs/user-guide.en.md','docs/使用手册.md'];
const start=['README.md','README.zh-CN.md'];
const names=md=>[...md.matchAll(/<a name="([^"]+)"/g)].map(m=>m[1]);
test('README links open the same topics in the English and Chinese online guides',()=>{
    const base='https://gchenustc.github.io/MatHPC-Workbench/';
    const destinations=new Set(names(read(guides[0])));
    const routes=start.map((file,i)=>{
        const doc=read(file),locale=i===0?'en':'zh';
        const links=[...doc.matchAll(/\]\(([^)\s]+)\)/g)].map(m=>m[1])
            .filter(href=>href.startsWith(base));
        assert.doesNotMatch(doc,/\]\(docs\/(?:user-guide\.en|使用手册)\.md(?:#|\))/u,file);
        assert.deepEqual(links.slice(0,2),[locale,i===0?'zh':'en'].map(l=>base+'#'+l+'/workbench-256'),file);
        const topics=links.slice(2).map(href=>{
            const prefix=base+'#'+locale+'/';
            assert.ok(href.startsWith(prefix)&&destinations.has(href.slice(prefix.length)),file+' → '+href);
            return href.slice(prefix.length);
        });
        for(const key of ['upgrade','potential-md-guide','potential-checks','control-first']){
            assert.ok(topics.includes(key),file+' → '+key);
        }
        return [...new Set(topics)].sort();
    });
    assert.deepEqual(routes[0],routes[1]);
});
test('English and Chinese guides have matching destinations and working screenshots',()=>{
    const anchors=names(read(guides[0]));
    assert.deepEqual(anchors,names(read(guides[1])));
    assert.equal(new Set(anchors).size,anchors.length);
    for(const file of [...start,...guides,'docs/examples/README.md']){
        const doc=read(file),en=file===guides[0]||file===start[0];
        for(const [,link] of doc.matchAll(/\]\(([^)\s]+)\)/g)){
            if(/^[a-z]+:/i.test(link))continue;
            const [loc,anchor]=link.split('#');
            const target=loc?path.join(path.dirname(file),decodeURIComponent(loc)).replaceAll('\\','/'):file;
            const full=path.resolve(root,target);
            assert.ok(full.startsWith(root+path.sep)&&fs.statSync(full).isFile(),file+' → '+target);
            if(anchor&&guides.includes(target))assert.ok(anchors.includes(anchor),link);
            if(!target.endsWith('.png'))continue;
            // The occlusion strip has no labels or UI.
            if(en)assert.match(target,/(?:-en|-english|121-fixed-atom-occlusion)\.png$/,link);
            else assert.doesNotMatch(target,/-(en|english)\.png$/,link);
            const png=fs.readFileSync(full);
            assert.equal(png.readUInt32BE(0),0x89504e47,link);
            assert.ok(png.readUInt32BE(16)>0&&png.readUInt32BE(20)>0,link);
            if(target.includes('v230-'))assert.ok(png.length>12000,'Unexpectedly small screenshot '+link);
        }
    }
    const figures=guides.map(file=>[...read(file).matchAll(/images\/(v230-.*?)-(?:en|zh)\.png/g)].map(m=>m[1]));
    assert.deepEqual(figures[0],figures[1]);
});
test('README shows the public version and documentation links matching downloads with checksums',()=>{
    assert.ok(published,'A published version is required');
    for(const file of [...start,...guides]){
        const doc=read(file);
        if(guides.includes(file)){
            assert.ok(doc.includes('**MatHPC Workbench '+published+'**'),file+' documented public version');
            assert.ok(names(doc).includes('portable-262-to-'+published.replaceAll('.','')),file+' migration link');
        }
        for(const ext of ['-Setup.exe','.zip']){
            const url='/releases/download/v'+published+'/MatHPC-Workbench-'+published+'-Windows-x64'+ext;
            assert.ok(doc.includes(url+')')&&doc.includes(url+'.sha256)'),file+' '+url);
        }
    }
});
test('both download pages and guides distinguish the offline reader from program updates',()=>{
    const url='/releases/download/v'+published+'/MatHPC-Workbench-Guide-'+published+'.zip';
    for(const file of [...start,...guides]){
        const doc=read(file);
        assert.ok(doc.includes(url+')')&&doc.includes(url+'.sha256)'),file+' guide archive and checksum');
        assert.ok(doc.includes(file===start[0]||file===guides[0]?'English.html':'中文手册.html'));
    }
});
test('the latest published release has a dated bilingual per-module numbered changelog',()=>{
    const first=read('CHANGELOG.md').split(/^## /m)[1];
    assert.equal(first.split(' · ')[0],published);
    assert.match(first,/^\d+\.\d+\.\d+ · \d{4}-\d\d-\d\d\n/);
    const sections=first.split(/^### /m).slice(1);
    assert.deepEqual(sections.map(s=>s.split('\n')[0]),['English','简体中文']);
    const lists=sections.map(s=>s.split(/^#### /m).slice(1).map(part=>{
        const nums=[...part.matchAll(/^(\d+)\. /gm)].map(m=>Number(m[1]));
        assert.ok(nums.length);
        assert.deepEqual(nums,nums.map((_,i)=>i+1));
        return nums.length;
    }));
    assert.ok(lists[0].length>0);
    assert.deepEqual(lists[0],lists[1]);
});
test('offline lessons ship the synthetic inputs exercised by the analysis tests',()=>{
    const p=require('./phonon-fixtures.cjs'),s=require('./spectra-fixtures.cjs').files;
    const inputs={'elastic/ELASTIC_TENSOR.in':require('./native-fixtures.cjs').elastic['ELASTIC_TENSOR.in'],
        'phonons/band.yaml':p.data(),'phonons/band.follow.yaml':p.data({turn:true}),'phonons/total_dos.dat':p.dos()};
    for(const name of ['POSCAR','ICOHPLIST.lobster','COHPCAR.lobster','lobsterout'])inputs['cohp/'+name]=s[name];
    const normalize=s=>s.replace(/\r/g,'').replace(/[ \t]+$/gm,'').trim();
    for(const [path,text] of Object.entries(inputs))assert.equal(normalize(read('docs/examples/'+path)),normalize(text),path);
});

test('README links to CHANGELOG instead of repeating release changes',()=>{
    const heading=read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+) · (\d{4}-\d{2}-\d{2})$/m);
    assert.ok(heading,'Missing dated release');
    const anchor=heading[1].replaceAll('.','')+'--'+heading[2];
    for(const file of start){
        const doc=read(file);
        assert.doesNotMatch(doc,/^#{1,6}\s+(?:new features|fixes|新增功能|新功能|问题修复|修复)\s*$/imu,file+' repeats release notes');
        assert.ok(doc.includes('(CHANGELOG.md#'+anchor+')'),file+' should link to the release notes');
        assert.ok(doc.includes('/releases/tag/v'+published),file+' should retain a link to the actual public release');
        assert.doesNotMatch(doc,/^#{1,3}.*(?:Source version|源码版本|公开下载版本)/imu,file+' should not promote separate version badges');
    }
});

test('CHANGELOG keeps bilingual new features and fixes in two categories each',()=>{
    const entry=read('CHANGELOG.md').split(/^## /m)[1];
    const languages=entry.split(/^### /m).slice(1);
    for(const [i,language] of languages.entries()){
        const expected=i===0?['New features','Fixes']:['新增功能','问题修复'];
        const blocks=language.split(/^#### /m).slice(1);
        assert.deepEqual(blocks.map(block=>block.split('\n',1)[0]),expected);
        for(const block of blocks){
            const groups=block.split(/^[12]\. /m).slice(1);
            assert.equal(groups.length,2);
            for(const group of groups)assert.match(group,/^ {2,}- \S/m);
        }
    }
});

test('historical release notes only live in the changelog and retain bilingual anchors',()=>{
    const master=read('CHANGELOG.md');
    for(const ver of ['2.4.1','2.4.2','2.4.3','2.4.4','2.5.0']){
        assert.ok(!fs.existsSync(path.join(root,'docs','source-changes-'+ver+'.md')));
        const head='source-'+ver.replaceAll('.','')+'-';
        for(const locale of ['en','zh']){
            const matches=master.match(new RegExp('(?:name|id)="'+head+locale+'"','g'))||[];
            assert.equal(matches.length,1,head+locale);
        }
    }
    for(const file of [...start,...guides,'HANDOFF.md','CHANGELOG.md']){
        const doc=read(file);
        assert.doesNotMatch(doc,/\]\([^)]*source-changes-\d+\.\d+\.\d+\.md/,file+' retains a link to a removed page');
    }
});
