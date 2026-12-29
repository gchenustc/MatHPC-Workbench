'use strict';
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.resolve(root,p),'utf8').replace(/\r/g,'');
const published=read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+) /m)?.[1];
const source=read('docs/guide.html');
const start=['README.md','README.zh-CN.md'];
const locales=['en','zh'];
const guides=locales.map(lang=>source.split('<template id="topics-'+lang+'">')[1].split('</template>')[0]);
const names=guide=>[...guide.matchAll(/<(?:section|span) id="([^"]+)"(?: data-aliases="([^"]+)")?/g)]
    .flatMap(m=>[m[1],...(m[2]?m[2].split(' '):[])]);
const base='https://gchenustc.github.io/MatHPC-Workbench/';
test('README links open the same topics in the English and Chinese online guides',()=>{
    const destinations=new Set(names(guides[0]));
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
function checkPng(target,en) {
    // The occlusion strip has no labels or UI.
    if(en)assert.match(target,/(?:-en|-english|121-fixed-atom-occlusion)\.png$/,target);
    else assert.doesNotMatch(target,/-(en|english)\.png$/,target);
    const png=fs.readFileSync(path.join(root,target));
    assert.equal(png.readUInt32BE(0),0x89504e47,target);
    assert.ok(png.readUInt32BE(16)>0&&png.readUInt32BE(20)>0,target);
    if(target.includes('v230-'))assert.ok(png.length>12000,'Unexpectedly small screenshot '+target);
}
test('English and Chinese guides have matching destinations and working screenshots',()=>{
    const anchors=names(guides[0]);
    assert.deepEqual(anchors,names(guides[1]));
    assert.equal(new Set(anchors).size,anchors.length);
    assert.ok(anchors.length>=174);
    for(const [i,doc] of guides.entries()) {
        for(const [,id] of doc.matchAll(/href="#([^"]+)"/g))assert.ok(anchors.includes(id),id);
        const photos=[...doc.matchAll(/(?:src|href)="(images\/[\w.-]+\.png)"/gu)];
        assert.ok(photos.length>220);
        for(const [,url] of photos)checkPng('docs/'+url,i===0);
    }
    const figures=guides.map(doc=>[...doc.matchAll(/images\/(v230-.*?)-(?:en|zh)\.png/g)].map(m=>m[1]));
    assert.deepEqual(figures[0],figures[1]);
});
test('manual links in examples, release notes and setup instructions resolve to HTML chapters',()=>{
    const anchors=new Set(names(guides[0]));
    for(const file of [...start,'docs/examples/README.md','docs/local-update-notes.md','docs/WB12-ACCEPTANCE.md','HANDOFF.md','CHANGELOG.md']){
        const doc=read(file);
        for(const [,link] of doc.matchAll(/\]\(([^)\s]+)\)/g)){
            if(link.startsWith(base)) {
                const [locale,id]=link.slice(base.length+1).split('/');
                assert.ok(locales.includes(locale)&&anchors.has(id),file+' → '+link);
            }
            if(/^[a-z]+:/i.test(link))continue; // Includes permanent URLs at historical release tags.
            const loc=link.split('#')[0];
            assert.doesNotMatch(loc,/(?:user-guide\.en|使用手册)\.md$/u,file);
            if(!start.includes(file)&&file!=='docs/examples/README.md')continue;
            const target=loc?path.join(path.dirname(file),decodeURIComponent(loc)).replaceAll('\\','/'):file;
            const full=path.resolve(root,target);
            assert.ok(full.startsWith(root+path.sep)&&fs.statSync(full).isFile(),file+' → '+target);
            if(target.endsWith('.png'))checkPng(target,file===start[0]);
        }
    }
});
test('README and both HTML editions match the public version, downloads and checksums',()=>{
    assert.ok(published,'A published version is required');
    assert.ok(source.includes('<meta name="guide-version" content="'+published+'">'));
    for(const [i,locale] of locales.entries()){
        assert.ok(guides[i].includes('<strong>MatHPC Workbench '+published+'</strong>'),locale);
        assert.ok(names(guides[i]).includes('portable-262-to-'+published.replaceAll('.','')),locale+' migration link');
        for(const ext of ['-Setup.exe','.zip']){
            const url='/releases/download/v'+published+'/MatHPC-Workbench-'+published+'-Windows-x64'+ext;
            for(const suffix of ['','.sha256']){
                assert.ok(read(start[i]).includes(url+suffix+')'),start[i]+' '+url+suffix);
                assert.ok(guides[i].includes(url+suffix+'"'),locale+' '+url+suffix);
            }
        }
    }
});
test('both download pages and guides distinguish the offline reader from program updates',()=>{
    const url='/releases/download/v'+published+'/MatHPC-Workbench-Guide-'+published+'.zip';
    for(const [i,locale] of locales.entries()){
        for(const [doc,end] of [[read(start[i]),')'],[guides[i],'"']]) {
            assert.ok(doc.includes(url+end)&&doc.includes(url+'.sha256'+end),locale+' guide archive and checksum');
            assert.ok(doc.includes(i===0?'English.html':'中文手册.html'));
        }
    }
});
test('the latest published release has a dated bilingual per-module numbered changelog',()=>{
    const first=read('CHANGELOG.md').split(/^## /m)[1];
    assert.equal(first.split(' · ')[0],published);
    assert.match(first,/^\d+\.\d+\.\d+ · \d{4}-\d\d-\d\d\n/);
    const date=first.split('\n',1)[0].split(' · ')[1];
    const latest='CHANGELOG.md#'+published.replaceAll('.','')+'--'+date;
    for(const [i,locale] of locales.entries()){
        assert.ok(read(start[i]).includes(']('+latest+')'),locale+' README changelog link');
        assert.ok(guides[i].includes('/blob/v'+published+'/'+latest+'"'),locale+' guide changelog link');
    }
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
    for(const file of [...start,'docs/guide.html','HANDOFF.md','CHANGELOG.md']){
        const doc=read(file);
        assert.doesNotMatch(doc,/\]\([^)]*source-changes-\d+\.\d+\.\d+\.md/,file+' retains a link to a removed page');
    }
});
