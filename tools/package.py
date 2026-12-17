from argparse import ArgumentParser
from pathlib import Path
import json
import re
from zipfile import ZipFile, ZIP_DEFLATED

parser = ArgumentParser(description='Build the install ZIP and optionally stage the same module tree.')
parser.add_argument('--stage', type=Path, metavar='DIR', help='also write DIR/<module-id>; the module directory must not exist')
args = parser.parse_args()

base = Path(__file__).resolve().parent.parent
m = json.loads((base / 'module.json').read_text('utf-8'))
out = base / 'dist' / f"{m['id']}-{m['version']}.zip"
if json.loads((base / 'package.json').read_text('utf-8'))['version'] != m['version']:
    raise ValueError('Version mismatch in package.json')
if m['download'] != f"{m['url']}/releases/download/v{m['version']}/{out.name}":
    raise ValueError('The download URL must refer to the versioned release asset')
if m['manifest'] != m['url'] + '/releases/latest/download/module.json':
    raise ValueError('The manifest must refer to the stable release channel')
out.parent.mkdir(exist_ok=True)
stage = args.stage.resolve() / m['id'] if args.stage else None
languages = {entry['path'] for entry in m['languages']}
if stage:
    stage.mkdir(parents=True)

with ZipFile(out, 'w', ZIP_DEFLATED) as z:
    def put(relative, data):
        z.writestr(m['id']+'/'+relative, data)
        if stage:
            p = stage / relative
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)

    # Follow this module's relative imports, not the contents of a developer's workspace.
    pending = list(m['esmodules'])
    shipped = set()
    while pending:
        name = pending.pop()
        if name in shipped:
            continue
        if not re.fullmatch(r'scripts/[a-z0-9-]+\.mjs', name):
            raise ValueError(f'Unexpected module entry: {name}')
        data = (base / name).read_bytes()
        put(name, data)
        shipped.add(name)
        for dependency in re.findall(r"""\bfrom\s*['"]\./([a-z0-9-]+\.mjs)['"]""", data.decode('utf-8')):
            pending.append('scripts/' + dependency)
    for name in sorted(languages):
        if not re.fullmatch(r'lang/[a-z-]+\.json', name):
            raise ValueError(f'Unexpected language file: {name}')
        data = (base / name).read_bytes()
        if not json.loads(data).get('FVTTStutter'):
            raise ValueError(f'Missing translations: {name}')
        put(name, data)
    for name in ('module.json', 'README.md', 'README.zh-CN.md', 'LICENSE', 'styles/recorder.css'):
        put(name, (base / name).read_bytes())
with ZipFile(out) as z:
    assert z.testzip() is None
    for p in m['esmodules'] + m['styles'] + sorted(languages):
        assert m['id']+'/'+p in z.namelist()
    assert z.read(m['id']+'/module.json') == (base / 'module.json').read_bytes()
(out.parent / 'module.json').write_bytes((base / 'module.json').read_bytes())
print(out)
if stage:
    print(stage)
