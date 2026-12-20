// Shared, fixed Python 3 helper for the native WSL and SSH bridges. Requests
// are JSON on stdin or a private SFTP file. No user strings in shell commands.
// The client has no ability to select a script or send extra command flags.
export const cp2kRunner=String.raw`
# WB_CP2K_START
import sys, os, json, re, tempfile, shutil, signal, subprocess, time, gzip, base64, hashlib, resource
from pathlib import Path
from decimal import Decimal, InvalidOperation

M = 1024 * 1024
def check(ok, reason):
    if not ok:
        raise ValueError(reason)

def safe(value):
    return isinstance(value, str) and 0 < len(value) <= 1024 and not re.search(r'[\x00-\x1f\x7f]', value)

def directory(value):
    check(safe(value) and value.startswith(('/', '~/')), 'Use an absolute Linux directory')
    root = Path(value).expanduser().resolve(strict=True)
    check(root.is_dir(), 'Directory not found')
    return root

def executable(name):
    if name == 'auto':
        found = next((shutil.which(n) for n in ['cp2k.ssmp','cp2k.psmp','cp2k'] if shutil.which(n)), None)
        if not found:
            paths = sorted(Path.home().glob('soft/cp2k-*/cp2k.ssmp'), reverse=True)
            check(len(paths) == 1, 'Specify the exact CP2K executable')
            found = str(paths[0])
    else:
        check(safe(name) and re.fullmatch(r'(?:(?:/|~/)(?:[^/]+/)*)?cp2k(?:[._+-][A-Za-z0-9.+_-]+)?',name), 'Invalid CP2K executable')
        found = shutil.which(os.path.expanduser(name))
    check(found, 'CP2K executable not found')
    exe = Path(found).resolve(strict=True)
    check(exe.is_file() and os.access(exe, os.X_OK), 'Cannot run CP2K')
    return str(exe)

def schema(path):
    import xml.etree.ElementTree as ET
    check(path.stat().st_size <= 80*M, 'XML exceeds limit')
    raw = path.read_bytes()
    enc = 'utf8' if b'utf-8' in raw[:140].lower() else 'latin1'
    xml = re.sub(r'<\?xml[^>]+\?>', '', raw.decode(enc), count=1)
    xml = re.sub(r'<!DOCTYPE [\s\S]*?\]>', '', xml, count=1)
    xml = re.sub(r'&(?!amp;|lt;|gt;|apos;|quot;|#)[A-Za-z]\w*;', ' ', xml)
    check('<!ENTITY' not in xml and '<!DOCTYPE' not in xml, 'Unsupported XML declaration')
    root = ET.fromstring(xml)
    keywords, sections, ids = [], [], {}
    def walk(node, prefix):
        key = prefix + node.findtext('NAME','').strip().upper()
        fields = []
        for kw in node.findall('KEYWORD'):
            if kw.get('removed') == 'yes':
                continue
            names = [(n.get('type'),n.text.strip().upper()) for n in kw.findall('NAME') if n.text]
            k = next((v for flag,v in names if flag == 'default'),None)
            dt = kw.find('DATA_TYPE')
            if not k or dt is None:
                continue
            aliases = tuple(v for flag,v in names if flag and flag != 'default')
            choices = tuple(i.text.strip() for i in dt.findall("ENUMERATION[@strict='yes']/ITEM/NAME") if i.text)
            record = (k,dt.get('kind',''),int(dt.findtext('N_VAR','0')),kw.findtext('DEFAULT_VALUE','').strip(),
                      kw.findtext('DEFAULT_UNIT','').strip(),kw.get('repeats') == 'yes',aliases,choices)
            if record not in ids:
                ids[record] = len(keywords)
                keywords.append(record)
            fields.append(ids[record])
        sections.append([key,node.get('repeats') == 'yes',node.find('SECTION_PARAMETERS') is not None,fields,node.find('DEFAULT_KEYWORD') is not None])
        for child in node.findall('SECTION'):
            walk(child,key+'/')
    for node in root.findall('SECTION'):
        walk(node,'')
    check(len(sections) > 50 and len(keywords) > 100, 'Incomplete CP2K XML')
    data = json.dumps(dict(version=root.findtext('CP2K_VERSION','').strip(),keywords=keywords,sections=sections),separators=(',',':')).encode()
    return base64.b64encode(gzip.compress(data, compresslevel=3, mtime=0)).decode()

def write_fence(root, seconds, limits):
    # The trial is local only. Refuse to run if the kernel cannot enforce
    # private writes. Also restrict declared paths and preprocessor below.
    import ctypes as ct
    libc = ct.CDLL(None, use_errno=True)
    abi = libc.syscall(444,0,0,1)
    check(abi >= 1, 'WSL kernel lacks Landlock')
    mask = (1<<1) | sum(1<<n for n in range(4,13))
    if abi >= 2:
        mask |= 1<<13
    if abi >= 3:
        mask |= 1<<14
    attr = ct.c_uint64(mask)
    fd = libc.syscall(444,ct.byref(attr),ct.sizeof(attr),0)
    check(fd >= 0,'Cannot establish private write permissions')
    class Rule(ct.Structure):
        _pack_ = 1
        _fields_ = [('rights',ct.c_uint64),('fd',ct.c_int32)]
    for name,rights in [(root,mask),('/dev/null',mask & ((1<<1)|(1<<14)))]:
        h = os.open(name, os.O_PATH | os.O_CLOEXEC)
        rule = Rule(rights,h)
        check(libc.syscall(445,fd,1,ct.byref(rule),0) == 0,'Cannot restrict trial output')
        os.close(h)
    check(libc.prctl(38,1,0,0,0) == 0 and libc.syscall(446,fd,0) == 0,'Cannot activate trial sandbox')
    os.close(fd)
    resource.setrlimit(resource.RLIMIT_CPU,(seconds+2,seconds+3))
    filemax=min(48,limits['disk'])*M
    address=limits['memory']*M
    resource.setrlimit(resource.RLIMIT_FSIZE,(filemax,filemax))
    resource.setrlimit(resource.RLIMIT_AS,(address,address))
    os.sched_setaffinity(0,sorted(os.sched_getaffinity(0))[:limits['threads']])

def scratch_bytes(folder):
    total=0
    for path,dirs,files in os.walk(folder):
        for name in files:
            try:
                total+=os.lstat(os.path.join(path,name)).st_size
            except FileNotFoundError:
                pass
    return total


def run(exe, flags, folder, env, seconds=15, trial=False):
    start = time.monotonic()
    def restrict():
        resource.setrlimit(resource.RLIMIT_CORE,(0,0))
        resource.setrlimit(resource.RLIMIT_FSIZE,(84*M,84*M))
        if trial:
            write_fence(folder,seconds,trial)
    expired = False
    limited = False
    high = scratch_bytes(folder) if trial else 0
    with tempfile.TemporaryFile(dir=folder) as out:
        proc = subprocess.Popen([exe]+flags,stdin=subprocess.DEVNULL,stdout=out,stderr=subprocess.STDOUT,
                                cwd=folder,env=env,preexec_fn=restrict,start_new_session=True)
        try:
            if trial:
                while proc.poll() is None:
                    high=max(high,scratch_bytes(folder)+os.fstat(out.fileno()).st_size)
                    limited=high>trial['disk']*M
                    if limited or time.monotonic()-start>=seconds:
                        raise subprocess.TimeoutExpired('trial',seconds)
                    time.sleep(0.025)
                code=proc.wait()
            else:
                code = proc.wait(timeout=seconds)
        except subprocess.TimeoutExpired:
            expired = not limited
            try:
                os.killpg(proc.pid, signal.SIGTERM)
                proc.wait(timeout=2)
            except ProcessLookupError:
                pass
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
            code = proc.wait()
        size = out.tell()
        if trial:
            high=max(high,scratch_bytes(folder)+size)
            limited=limited or high>trial['disk']*M or code==-signal.SIGXFSZ
        check(trial or size <= 1536*1024, 'Response too large')
        out.seek(0)
        data = out.read(1536*1024)
        if size > len(data):
            out.seek(max(len(data),size-180000))
            data = data[:750000]+b'\n... truncated ...\n'+out.read()
    result=dict(code=code,seconds=round(time.monotonic()-start,3),timeout=expired,text=data.decode('utf8','replace'))
    if trial:
        usage=resource.getrusage(resource.RUSAGE_CHILDREN)
        result.update(limits=trial,diskLimit=limited,diskBytes=high,peakKiB=usage.ru_maxrss)
    return result

def significant(raw):
    return re.sub(r'''("[^"]*"|'[^']*')|[#!].*$''',lambda m:m[1] or '',raw).strip()

def input_text(value,trial):
    check(isinstance(value,str) and 0 < len(value.encode()) <= 2*M and '\x00' not in value, 'Invalid input size')
    for raw in value.splitlines():
        line = significant(raw)
        if not line:
            continue
        if not trial:
            check(not line.startswith(('@','$')) or re.match(r'^@(SET|IF|ENDIF)(\s|$)',line,re.I), 'Expand includes before checking')
        else:
            check(not re.search(r'[@$\\;\x60]|(?:^|[\s="\'(])(?:/|~|\.\.(?:/|$))|/\.\.(?:/|$)',line), 'Trial needs local filenames and expanded input')
            check(not re.search(r'^(?:&(?:EXTERNAL|EXTERNAL_POTENTIAL|EXTERNAL_DENSITY|QMMM|FARMING|EXT_RESTART|MIXED|DRIVER|BAND|MC|PLUMED|PYTHON|EMBED)|.*(?:COMMAND|SCRIPT|SHELL_COMMAND|USE_PLUMED|WFN_RESTART_FILE_NAME|RESTART_FILE_NAME))\b',line,re.I), 'Unsupported trial input')
    if trial:
        cleaned='\n'.join(significant(raw) for raw in value.splitlines())
        run_types = re.findall(r'^\s*RUN_TYPE\s+(\S+)',cleaned,re.I|re.M)
        check(len(run_types) == 1 and run_types[0] in ['ENERGY','ENERGY_FORCE','MD'],'Invalid short run')
        if run_types[0] == 'MD':
            steps = re.findall(r'^\s*STEPS\s+(\S+)',cleaned,re.I|re.M)
            check(len(steps) == 1 and steps[0] in ['1','2','3'],'Invalid short MD length')
    return value

def resolve(name,work,lib,is_data):
    check(safe(name),'Invalid data file')
    p = Path(name)
    if not p.is_absolute():
        p = work / name
        if not p.exists() and is_data:
            if not lib:
                return None,'unknown'
            p = lib / name
    if not p.is_file() or not os.access(p,os.R_OK):
        return p,'missing'
    return p,'ok'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def scan_library(path,requests):
    check(path.stat().st_size <= 48*M,'Library exceeds 48 MiB')
    # Recognize conventional contracted Gaussian and GTH records only.
    # A header and a plausible charge are not evidence of a complete record.
    def number(text):
        if not re.fullmatch(r'[+-]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][+-]?\d+)?',text):
            raise ValueError()
        n = Decimal(re.sub('[dD]','e',text))
        if abs(n.adjusted())>350:
            raise ValueError()
        if not n:
            return '0'
        sign,digits,exponent=n.as_tuple()
        coeff=''.join(map(str,digits))
        return ('-' if sign else '')+coeff.rstrip('0')+'E'+str(exponent+len(coeff)-len(coeff.rstrip('0')))
    def count(x):
        if not re.fullmatch('[0-9]{1,5}',x):
            raise ValueError()
        return int(x)
    def valid(rows,kind):
        try:
            if kind=='basis':
                if len(rows[0])!=1 or count(rows[0][0])<1:
                    return False
                i=1
                for _ in range(count(rows[0][0])):
                    n,lo,hi,num,*sizes=map(count,rows[i])
                    if n<1 or hi<lo or hi-lo+1!=len(sizes) or not sum(sizes) or not num:
                        return False
                    for _ in range(num):
                        i+=1
                        if len(rows[i])!=sum(sizes)+1 or float(rows[i][0].lower().replace('d','e'))<=0:
                            return False
                    i+=1
            else:
                if len(rows[1])!=count(rows[1][1])+2 or len(rows[2])!=1:
                    return False
                i=3
                for _ in range(count(rows[2][0])):
                    n=count(rows[i][1])
                    if len(rows[i])!=n+2:
                        return False
                    i+=1
                    for k in range(n-1,0,-1):
                        if len(rows[i])!=k:
                            return False
                        i+=1
            return len(rows)==i
        except (ValueError,IndexError):
            return False
    block, matches, first = [], [], 0
    def finish():
        if not matches:
            return
        content = ''.join(block)
        norm = [re.sub(r'[#!].*','',l).split() for l in block]
        norm = [l for l in norm if l]
        try:
            basis = '\n'.join(' '.join(number(v) for v in row) for row in norm[1:])
        except (InvalidOperation,ValueError,OverflowError):
            basis = ''
        for req,entries in matches:
            valence = None
            if len(norm)>1 and req['type']=='potential' and norm[0][1].upper().startswith('GTH-') and all(re.fullmatch(r'[0-9]{1,3}',x) for x in norm[1]):
                q = sum(map(int,norm[1]))
                tags = {int(s) for s in re.findall(r'-q(\d+)\b',' '.join(norm[0][1:]),re.I)}
                if 0<q<=118 and (not tags or tags=={q}):
                    valence=q
            state='ok' if basis and (valence or req['type']=='basis') and valid(norm[1:],req['type']) else 'malformed'
            if state!='ok':
                valence=None
            check(len(entries)<32,'Too many duplicate library records')
            entries.append(dict(path=str(path),line=first,name=norm[0][1][:120],state=state,valence=valence,
                                raw=digest(content.encode()),coefficients=digest(basis.encode())))
    with path.open('r',encoding='latin1',newline='') as f:
        for line,raw in enumerate(f,1):
            a = re.sub(r'[#!].*','',raw).split()
            if len(a)>=2 and re.fullmatch(r'[A-Za-z]{1,2}',a[0]):
                finish()
                first, block = line, []
                matches=[(req,e) for req,e in requests if a[0].upper()==req['element'].upper() and req['name'].upper() in [v.upper() for v in a[1:]]]
            if matches:
                block.append(raw)
        finish()

def library_results(p,work,lib):
    deps,reqs = p.get('dependencies',[]),p.get('libraryChecks',[])
    check(len(deps)<=100 and len(reqs)<=96,'Too many dependencies')
    result,scans = [],{}
    for req in reqs:
        check(req['type'] in ('potential','basis') and safe(req['element']) and safe(req['name']) and 0<len(req['files'])<=12,'Invalid kind')
        records=[]
        for name in req['files']:
            file,status=resolve(name,work,lib,True)
            data=dict(name=name,path=str(file or ''),state=status,entries=[])
            records.append(data)
            if status=='ok':
                scans.setdefault(file,[]).append((req,data['entries']))
        result.append(records)
    check(len(scans)<=24 and sum(f.stat().st_size for f in scans)<=96*M,'Too many library files')
    for file,requests in scans.items():
        scan_library(file,requests)
    dependencies=[]
    for item in deps:
        file,state=resolve(item['value'],work,lib,item.get('data',False))
        dependencies.append(dict(name=item['value'],state=state,path=str(file or '')))
    return dict(libraries=result,dependencies=dependencies)

def main(p,remote):
    task=p.get('labTask')
    check(task in ('profile','compare','preflight','trial') and not (remote and task=='trial'), 'Unsupported CP2K task')
    work=directory(p['directory'])
    exe=executable(p['executable'])
    data=p.get('dataDirectory') or os.environ.get('CP2K_DATA_DIR')
    lib=directory(data) if data else None
    if not lib and not remote and p['executable']=='auto' and Path(exe).with_name('data').is_dir():
        lib=Path(exe).with_name('data')
    env=dict(os.environ,OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1',OMP_STACKSIZE='64M',LC_ALL='C')
    if lib:
        env['CP2K_DATA_DIR']=str(lib)
    with tempfile.TemporaryDirectory(prefix='mathpc-input-',dir='/tmp') as tmp:
        env.update(TMPDIR=tmp,HOME=tmp)
        root=Path(tmp)
        info=run(exe,['--version'],root,env,8)
        m=re.search(r'CP2K version\s+([^\s]+)',info['text'])
        check(info['code']==0 and m,'Cannot verify CP2K --version')
        flags=re.search(r'^\s*cp2kflags:\s*(.*)$',info['text'],re.M)
        result=dict(version=m.group(1),flags=flags[1].strip().split() if flags else [],executable=exe,dataDirectory=str(lib or ''),target='remote' if remote else 'wsl')
        if task=='profile':
            out=run(exe,['--xml'],root,env,22)
            check(out['code']==0 and not out['timeout'],'Cannot export CP2K input schema')
            result['schema']=schema(root/'cp2k_input.xml')
        elif task=='compare':
            for key in ['original','text']:
                path=root/(key+'.inp')
                path.write_text(input_text(p[key],False),encoding='utf8')
                result[key]=run(exe,['--echo','-i',path.name],root,env,12)
        elif task=='preflight':
            result.update(library_results(p,work,lib))
            (root/'draft.inp').write_text(input_text(p['text'],False),encoding='utf8')
            result['check']=run(exe,['--check','-i','draft.inp'],root,env,15)
        else:
            value=input_text(p['text'],True)
            limits={key:p.get(key,hi if key!='threads' else 1) for key,hi in [('memory',4096),('disk',256),('threads',4)]}
            check(all(type(v) is int for v in limits.values()) and 512<=limits['memory']<=4096 and 4<=limits['disk']<=256 and 1<=limits['threads']<=min(4,len(os.sched_getaffinity(0))), 'Invalid trial limits or CPU count')
            check(shutil.disk_usage(root).free>limits['disk']*M+64*M,'Insufficient scratch space')
            env.update(OMP_NUM_THREADS=str(limits['threads']),OMP_THREAD_LIMIT=str(limits['threads']),OMP_DYNAMIC='FALSE',MALLOC_ARENA_MAX='2')
            # Copy only the declared, local, single-file libraries. Scratch
            # contains no old trajectory, restart or wavefunction.
            total=0
            cleaned='\n'.join(significant(raw) for raw in value.splitlines())
            for name in set(re.findall(r'^\s*(?:BASIS_SET_FILE_NAME|POTENTIAL_FILE_NAME|PARAMETER_FILE_NAME|T_C_G_DATA)\s+["\x27]?([A-Za-z0-9_+.-]+)["\x27]?\s*$',cleaned,re.I|re.M)):
                if name.startswith('.') or name=='draft.inp':
                    raise ValueError('Invalid trial library filename')
                src,state=resolve(name,work,lib,True)
                if state=='ok':
                    total+=src.stat().st_size
                    check(total<=96*M and total+len(value.encode())<limits['disk']*M,'Trial libraries exceed disk limit')
                    shutil.copyfile(src,root/name)
            (root/'draft.inp').write_text(value,encoding='utf8')
            seconds=int(p.get('seconds',60))
            check(1<=seconds<=180, 'Choose 1 to 180 seconds')
            result['trial']=run(exe,['-i','draft.inp'],root,env,seconds,limits)
            result['outputs']={}
            for f in root.iterdir():
                if f.name.startswith('WBPROBE') and f.suffix in ('.xyz','.ener','.cell','.stress') and f.is_file() and not f.is_symlink() and f.stat().st_size<=300000:
                    result['outputs'][f.name]=f.read_text(encoding='utf8',errors='replace')
        return result

try:
    remote = len(sys.argv)>1
    request=Path(sys.argv[1]).read_bytes() if remote else sys.stdin.buffer.read(6*M+1)
    check(len(request)<=6*M,'Input task exceeds limit')
    result=main(json.loads(request),remote)
    payload=json.dumps(result,separators=(',',':'))
    check(len(payload)<3600000,'CP2K result exceeds transfer limit')
    print(payload)
except Exception as e:
    print(json.dumps(dict(error=str(e)[:700])))
# WB_CP2K_END
`;
