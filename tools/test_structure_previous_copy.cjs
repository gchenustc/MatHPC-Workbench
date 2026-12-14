'use strict';
// Native helper tests only. Every path and every simulated vault key belongs to a fresh fixture.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const path=require('node:path');
const os=require('node:os');
const {replaceStructure,inspectStructure}=require('../electron/structure-recovery.js');
const file=(x=3)=>Buffer.from('private title\n1\n2 0 0\n0 '+x+' 0\n0 0 4\nCu O\n1 1\nDirect\n0 0 0\n.5 .5 .5\n');
async function setup(t,{name='POSCAR',previous=file(),current=file(6)}={}) {
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'mathpc-compare-fx-'));
    t.after(()=>fs.rm(root,{recursive:true,force:true}));
    const target=path.join(root,name),profile=path.join(root,'private-profile');
    await fs.mkdir(profile,{mode:0o700});
    await fs.writeFile(target,previous);
    const keys=new Map(),io=Object.create(fs);
    const q={root,io,target,profile,copy:path.join(root,'saved.vasp'),closed:false,answer:1};
    const vault={
        isEncryptionAvailable:()=>!q.locked,getSelectedStorageBackend:()=>'fixture',
        encryptString(key){const token=crypto.randomBytes(18);keys.set(token.toString('hex'),key);return token;},
        decryptString(token){return keys.get(token.toString('hex'));}
    };
    const params={fs:io,profile,storage:vault,text:(_,en)=>en,target,owner:{isDestroyed:()=>q.closed},
        dialog:{
            async showMessageBox(owner,opts){q.preview=opts;return {response:q.answer};},
            async showSaveDialog(){await q.picking?.();return {filePath:q.copy};}
        }};
    const initial=await replaceStructure({...params,content:current});
    assert.equal(initial.recoverable,true);
    const vaultDir=path.join(profile,'structure-recovery-v1');
    const folder=path.join(vaultDir,(await fs.readdir(vaultDir))[0]);
    q.record=path.join(folder,(await fs.readdir(folder))[0]);
    const sealed=await fs.readFile(q.record);
    q.inspect=()=>inspectStructure(params);
    q.untouched=async()=>{
        assert.deepEqual(await fs.readFile(target),current);
        assert.deepEqual(await fs.readFile(q.record),sealed);
        assert.equal((await fs.readdir(folder)).length,1);
        assert.deepEqual((await fs.readdir(root)).filter(n=>n.startsWith('.rdt-structure-')),[]);
    };
    q.absent=()=>assert.rejects(fs.stat(q.copy),{code:'ENOENT'});
    q.restore=()=>replaceStructure(params);
    return q;
}

test('POSCAR-derived.xyz uses XYZ metadata and only permits an XYZ previous-version copy',async t=>{
    const previous=Buffer.from('2\nframe\nSi 0 0 0\nC 1 0 0\n'),current=Buffer.from('2\nframe\nSi 0 0 0\nC 0 1 0\n');
    const q=await setup(t,{name:'POSCAR-derived.xyz',previous,current});
    assert.match((await q.inspect()).error,/same format/i);
    await q.absent();
    q.copy=path.join(q.root,'previous.xyz');
    assert.deepEqual(await q.inspect(),{inspected:true,saved:true});
    assert.match(q.preview.detail,/Atoms \(first frame\): 2/);
    assert.deepEqual(await fs.readFile(q.copy),previous);
    await q.untouched();
});

test('a late name collision is never overwritten; a failed exclusive link never falls back to rename',async t=>{
    const q=await setup(t);
    q.io.rename=async()=>assert.fail('never use rename for a new copy');
    let links=0;
    q.io.link=async(from,to)=>{links++;await fs.writeFile(to,'concurrent',{flag:'wx'});await fs.link(from,to);};
    assert.match((await q.inspect()).error,/new name/i);
    assert.equal(links,1);
    assert.equal(await fs.readFile(q.copy,'utf8'),'concurrent');
    q.copy=path.join(q.root,'second.vasp');
    q.io.link=async()=>{links++;throw Error('private failure details');};
    const result=await q.inspect();
    assert.ok(result.error && !result.error.includes('private'));
    assert.equal(links,2);
    await q.absent();await q.untouched();
    delete q.io.rename; // A subsequent explicit Restore, unlike Save As, is allowed to replace.
    assert.ok((await q.restore()).restored);
    assert.deepEqual(await fs.readFile(q.target),file());
});

test('a vault swap with identical ciphertext and a different file identity is rejected',async t=>{
    const q=await setup(t);
    q.picking=async()=>{
        const old=path.join(q.root,'sealed-original');
        await fs.rename(q.record,old);await fs.copyFile(old,q.record);
        if (process.platform!=='win32') await fs.chmod(q.record,0o600);
    };
    assert.match((await q.inspect()).error,/changed/i);
    await q.absent();await q.untouched();
});

test('two windows cannot open competing previews of the same file; late vault loss cancels publishing',async t=>{
    const q=await setup(t);
    let nested;
    q.picking=async()=>{nested=await q.inspect();q.locked=true;};
    assert.match((await q.inspect()).error,/changed/i);
    assert.match(nested.error,/pending/i);
    await q.absent();await q.untouched();
    q.locked=false;q.picking=undefined;
    assert.deepEqual(await q.inspect(),{inspected:true,saved:true});
    assert.deepEqual(await fs.readFile(q.copy),file());
    await q.untouched();
});

test('a failed staged write and closing the parent just before publication leave no partial file',async t=>{
    const q=await setup(t);
    let writes=0;
    q.io.open=async(...args)=>{
        const f=await fs.open(...args);
        if (args[1]==='wx') {
            f.writeFile=async()=>{writes++;await f.write('partial');throw Error('private title');};
        }
        return f;
    };
    const result=await q.inspect();
    assert.ok(result.error && !result.error.includes('private title'));
    assert.equal(writes,1);
    await q.absent();await q.untouched();
    delete q.io.open;
    q.io.open=async(...args)=>{
        const f=await fs.open(...args);
        if (args[1]==='wx') q.closed=true;
        return f;
    };
    assert.deepEqual(await q.inspect(),{cancelled:true});
    await q.absent();await q.untouched();
});

test('destination cannot be executable-looking, inside the encrypted profile, or redirected by an alias',async t=>{
    const q=await setup(t);
    const out=path.join(q.root,'out'),alias=path.join(q.root,'alias');
    await fs.mkdir(out);
    await fs.symlink(out,alias,process.platform==='win32'?'junction':'dir');
    for (const candidate of [path.join(q.root,'POSCAR.cmd'),path.join(q.profile,'plain.vasp'),path.join(alias,'plain.vasp')]) {
        q.copy=candidate;
        assert.ok((await q.inspect()).error);
        await q.absent();
    }
    assert.deepEqual(await fs.readdir(out),[]);
    await q.untouched();
});

test('CIF cell lengths are verified, and zero-byte previous content remains byte-exact without invented fields',async t=>{
    const current=Buffer.from('data_cu\n_cell_length_a 2\n_cell_length_b 3\n_cell_length_c 4\n'+
        '_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\n_space_group_name_H-M_alt \'P 1\'\n'+
        'loop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nCu1 Cu 0 0 0\n');
    const q=await setup(t,{name:'sites.cif',current,previous:Buffer.alloc(0)});
    q.copy=path.join(q.root,'zero.cif');
    assert.deepEqual(await q.inspect(),{inspected:true,saved:true});
    const [now,previous]=q.preview.detail.split('Previous version');
    assert.match(now,/Cu: 1/);assert.match(now,/2, 3, 4/);
    assert.match(previous,/0 bytes/);assert.ok(!previous.includes('Atoms (first frame)'));
    assert.equal((await fs.stat(q.copy)).size,0);
    await q.untouched();
});
