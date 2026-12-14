'use strict';
// Deterministic fixtures only; every HTTP operation below uses a fake transport.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {Readable}=require('node:stream');
const {queryCod,registerCodIpc}=require('../electron/cod-client.js');
const picker=import('../web/structure/cod-picker.mjs');
const editor=import('../web/structure/cod-import.mjs');

const id='1234567';
const entry={file:1234567,formula:'- Cu -',sg:'P -1',title:'Synthetic lattice',year:2020,authors:'Test, A.',
    doi:'10.1234/example',journal:'Synthetic',url:'https://example.invalid/',credentials:'should never leave this record'};
const crystal=[
    '# synthetic pedagogical crystal','data_'+id,'_cod_database_code '+id,
    "_chemical_formula_sum 'Cu'","_symmetry_space_group_name_H-M 'P -1'",
    "_publ_section_title 'Synthetic crystal'",'_journal_paper_doi 10.1234/original',
    'loop_','_publ_author_name',"'Author, B.'","'Student, C.'",
    '_cell_length_a 4','_cell_length_b 4','_cell_length_c 4',
    '_cell_angle_alpha 90','_cell_angle_beta 90','_cell_angle_gamma 90',
    'loop_','_space_group_symop_operation_xyz',"'x,y,z'","'-x,-y,-z'",
    'loop_','_atom_site_label','_atom_site_type_symbol','_atom_site_fract_x','_atom_site_fract_y',
    '_atom_site_fract_z','_atom_site_occupancy','Cu1 Cu .25 .25 .25 1',''
].join('\n');

function mock(text,{code=200,headers={}}={}){
    const calls=[];
    return {calls,get(url,options,callback){
        calls.push({url,options});
        const req=new EventEmitter();req.destroy=()=>{};
        const stream=Readable.from(Array.isArray(text)?text:[Buffer.from(text)]);
        stream.statusCode=code;stream.headers=headers;
        queueMicrotask(()=>callback(stream));
        return req;
    }};
}
const search=query=>({op:'search',query});
const cif={op:'cif',id};

test('only bounded, canonical Hill formulas and single IDs reach the trusted HTTPS endpoint',async()=>{
    const transport=mock(JSON.stringify([entry]));
    for(const [query,expected] of [['NaCl','Cl Na'],['TiO₂','O2 Ti'],['OH2','H2 O'],['CH3COOH','C2 H4 O2'],['Cu2 O','Cu2 O'],[id,id]]){
        const {rows,total,term}=await queryCod(search(query),transport);
        assert.equal(term,expected);
        assert.equal(total,1);assert.equal(rows[0].spacegroup,'P -1');assert.equal(rows[0].formula,'Cu');
        assert.equal(rows[0].id,id);assert.ok(!('credentials' in rows[0])&&!('url' in rows[0]));
        const {url,options}=transport.calls.at(-1);
        assert.equal(url.origin,'https://www.crystallography.net');
        assert.equal(url.pathname,'/cod/result');assert.equal(url.username+url.password,'');
        assert.deepEqual([...url.searchParams],[[query===id?'id':'formula',expected],['format','json']]);
        assert.equal(options.agent,false);assert.equal(options.rejectUnauthorized,true);
        assert.doesNotMatch(Object.keys(options.headers).join(' '),/cookie|authorization|referer|token/i);
    }
    const original=mock(crystal);
    const payload=await queryCod(cif,original);
    assert.equal(original.calls[0].url.href,'https://www.crystallography.net/cod/1234567.cif');
    assert.deepEqual(payload,{id,cif:crystal});
});

test('invalid elements, malformed formula, wildcards and extra IPC fields never start a network request',async()=>{
    const transport=mock('[]');
    for(const payload of [null,{},[],{op:'cif',id:'1234567.evil'},{op:'cif',id:1234567},
        {op:'cif',id,url:'https://example.invalid/'},{op:'deposit',id},{op:'search',query:'Cu',token:'secret'},
        ...['',' ',null,'0000000','42','Xx2','C0','Ca(OH)2','u','H1.5','Cu%','Cu\nH','C&token=abc','/etc','https://a',{},'H1000','H'.repeat(97)].map(search)])
        await assert.rejects(queryCod(payload,transport),{message:'query'});
    assert.equal(transport.calls.length,0);
});

test('reject redirects, HTML, malformed UTF-8, overlarge streams, mismatched IDs and failed responses',async()=>{
    for(const [payload,transport,issue] of [
        [cif,mock(crystal,{code:302,headers:{location:'https://example.invalid/'}}),'network'],
        [cif,mock(crystal,{code:429}),'rate'],[cif,mock('not found',{code:404}),'missing'],
        [cif,mock(crystal,{headers:{'content-type':'text/html'}}),'response'],
        [cif,mock(crystal,{headers:{'content-length':1048577}}),'size'],
        [cif,mock([Buffer.alloc(1048576),Buffer.alloc(1)]),'size'],
        [cif,mock(crystal.replace('data_1234567','data_7654321')),'response'],
        [cif,mock('<!doctype html>'),'response'],
        [search('Cu'),mock([Buffer.of(0xc3,0x28)]),'response'],
        [search(id),mock(JSON.stringify([{file:'7654321'}])),'response'],
        [search('Cu'),mock('{}'),'response'],[search('Cu'),mock('bad response'),'response']
    ]){
        await assert.rejects(queryCod(payload,transport),{message:issue});
        assert.equal(transport.calls.length,1);
    }
});

test('IPC requires a trusted frame, rejects overlap, aborts on sender disposal and caps rows',async()=>{
    const rows=Array.from({length:53},(_,i)=>({...entry,file:1000000+i}));
    const transport=mock(JSON.stringify(rows));let handler;
    registerCodIpc({handle(key,fn){assert.equal(key,'rdt-cod');handler=fn;}},ev=>ev.trusted,transport);
    const sender=new EventEmitter(),ev={trusted:true,sender};
    assert.deepEqual(await handler({sender},cif),{error:'denied'});
    assert.equal(transport.calls.length,0);
    const inFlight=handler(ev,search('Cu'));
    assert.deepEqual(await handler(ev,search('Cu')),{error:'busy'});
    const answer=await inFlight;
    assert.equal(answer.total,53);assert.equal(answer.rows.length,40);
    const cancelled=handler(ev,search('Cu'));sender.emit('destroyed');
    assert.deepEqual(await cancelled,{error:'cancel'});
    assert.equal(sender.listenerCount('destroyed'),0);
});

test('CIF geometry expands exactly once; retain original attribution and create an explicit P1 editor draft',async()=>{
    const {inspectCodRecord}=await picker,{codEditorModel}=await editor;
    const {rows}=await queryCod(search(id),mock(JSON.stringify([entry])));
    const inspected=inspectCodRecord(rows[0],{id,cif:crystal});
    assert.ok(!inspected.issue,inspected.issue);
    const {frame,source}=inspected;
    assert.equal(source.spacegroup,'P -1');assert.equal(source.url,'https://www.crystallography.net/cod/1234567.html');
    assert.equal(source.doi,'10.1234/original');assert.match(source.citation,/Author, B.; Student, C./);
    assert.ok(!source.citation.includes('example.invalid'));
    assert.equal(frame.atoms.length,2);
    const model=codEditorModel(frame,source);
    assert.equal(model.group,1);
    assert.deepEqual(model.sites.map(s=>s.position),[[.25,.25,.25],[.75,.75,.75]]);
    assert.equal(inspected.cif,crystal);
});

test('unsupported, unknown or partial occupancy, absent symmetry, and editor cap preserve CIF but never offer a frame',async()=>{
    const {inspectCodRecord}=await picker;
    const check=(text,issue,extra={})=>{
        const report=inspectCodRecord({id,...extra},{id,cif:text});
        assert.equal(report.issue,issue);assert.equal(report.cif,text);assert.equal(report.frame,undefined);
    };
    for(const value of ['?','.','0.5','0.333(2)'])check(crystal.replace('.25 1\n','.25 '+value+'\n'),'disorder');
    check(crystal,'disorder',{disorder:true});
    check(crystal,'flagged',{flagged:true});
    check(crystal.replace("_atom_site_occupancy\n","_atom_site_disorder_group\n"),'disorder');
    check(crystal.replace("loop_\n_space_group_symop_operation_xyz\n'x,y,z'\n'-x,-y,-z'\n",''),'symmetry');
    const sites=Array.from({length:65},(_,i)=>'Cu'+(i+1)+' Cu '+(i+1)/200+' .25 .25 1').join('\n');
    check(crystal.replace('Cu1 Cu .25 .25 .25 1',sites),'sites');
    check(crystal.replace('_cell_angle_alpha 90','_cell_angle_alpha bad'),'unsupported');
    for(const text of [crystal.replace('_cod_database_code 1234567','_cod_database_code 1234568'),crystal+'data_7654321\n',crystal+'\0','<html>'])
        assert.throws(()=>inspectCodRecord({id},{id,cif:text}),/response/);
});
