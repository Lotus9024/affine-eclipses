import json,urllib.request,sys
repo='toeverything/affine';tag='0.27.4'  # versão base do fork (stable muda com o tempo)
tok=json.load(urllib.request.urlopen(f'https://ghcr.io/token?scope=repository:{repo}:pull'))['token']
def get(url,accept):
    r=urllib.request.Request(url,headers={'Authorization':'Bearer '+tok,'Accept':accept})
    return urllib.request.urlopen(r)
A='application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json'
idx=json.load(get(f'https://ghcr.io/v2/{repo}/manifests/{tag}',A))
if 'manifests' in idx:
    m=[x for x in idx['manifests'] if x['platform'].get('architecture')=='amd64' and x['platform'].get('os')=='linux'][0]
    man=json.load(get(f'https://ghcr.io/v2/{repo}/manifests/{m["digest"]}',A))
else: man=idx
json.dump(man,open('manifest.json','w'))
cfg=json.load(get(f'https://ghcr.io/v2/{repo}/blobs/{man["config"]["digest"]}','*/*'))
json.dump(cfg,open('config.json','w'))
print('layers:',[(l['digest'],l['size']//1048576) for l in man['layers']])
c=cfg['config'];print('Cmd',c.get('Cmd'),'Entrypoint',c.get('Entrypoint'),'WorkingDir',c.get('WorkingDir'));print('Env',[e.split('=')[0] for e in c.get('Env',[])])
print('labels',c.get('Labels'))
for h in cfg['history']: print(' ',h.get('created_by','')[:150])
# Com um digest como argumento, baixa essa camada para app-layer.tar.gz (a que tem a pasta app/).
if len(sys.argv)>1:
    with get(f'https://ghcr.io/v2/{repo}/blobs/{sys.argv[1]}','*/*') as r, open('app-layer.tar.gz','wb') as f:
        while chunk:=r.read(1<<20): f.write(chunk)
    print('app-layer.tar.gz salvo')
