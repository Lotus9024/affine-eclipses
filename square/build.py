import tarfile,zipfile,os,io
t=tarfile.open('app-layer.tar.gz')
members={m.name:m for m in t.getmembers()}
def part(name):
    if name.startswith('app/node_modules/'): return 'p2-node_modules'
    if name.startswith('app/static/mobile/') or name.endswith('main.js.map'): return None
    if name.startswith('app/static/'):
        return 'p4-static-a' if (name.startswith('app/static/js/') or name.endswith('.wasm')) else 'p5-static-b'
    if name=='app/package.json': return None
    return 'p3-server'
zips={}
def z(p):
    if p not in zips: zips[p]=zipfile.ZipFile(p+'.zip','w',zipfile.ZIP_DEFLATED,compresslevel=6)
    return zips[p]
n=0;skipped=[]
for m in members.values():
    p=part(m.name)
    if not p or m.isdir(): continue
    src=m
    if m.islnk():
        src=members.get(m.linkname)
        if src is None: skipped.append(m.name); continue
    elif m.issym():
        skipped.append(m.name); continue
    data=t.extractfile(src).read()
    zi=zipfile.ZipInfo(m.name[4:],date_time=(2026,11,30,0,0,0)); zi.compress_type=zipfile.ZIP_DEFLATED
    zi.external_attr=((m.mode or 0o644)|0o100000)<<16
    z(p).writestr(zi,data); n+=1
z('p5-static-b').writestr('PARTS_OK','ok\n')
for p,zf in zips.items(): zf.close(); print(p, round(os.path.getsize(p+'.zip')/1048576,1),'MB')
with zipfile.ZipFile('p1-base.zip','w',zipfile.ZIP_DEFLATED) as zf:
    for f in os.listdir('pkg'): zf.write(os.path.join('pkg',f),f)
print('arquivos',n,'symlinks ignorados',len(skipped),[s for s in skipped if '.bin/' not in s][:8])
