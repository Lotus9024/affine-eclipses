import json,urllib.request,sys
repo='toeverything/affine';tag='stable'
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
print('layers:',[(l['size']//1048576) for l in man['layers']],'MB')
c=cfg['config'];print('Cmd',c.get('Cmd'),'Entrypoint',c.get('Entrypoint'),'WorkingDir',c.get('WorkingDir'));print('Env',[e.split('=')[0] for e in c.get('Env',[])])
print('labels',c.get('Labels'))
for h in cfg['history']: print(' ',h.get('created_by','')[:150])
