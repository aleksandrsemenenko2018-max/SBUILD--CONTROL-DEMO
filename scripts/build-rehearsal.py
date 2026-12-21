"""Create a deterministic, loopback-only ZIP application at an exact commit."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy

base = runpy.run_path(str(Path(__file__).with_name('private-package.py')))


def build(sha):
    source = base['package'](sha)
    files = {k: v for k, v in source.items()
             if k.startswith('modules/') and k not in ('modules/vendor-supabase.js', 'modules/pwa.js')}
    for name in ('serve.py', 'start.js', 'local-client.js', 'rehearsal.json', 'staging.template.json'):
        data = base['git']('cat-file', 'blob', sha + ':scripts/rehearsal/' + name)
        files['__main__.py' if name == 'serve.py' else name] = data

    # Keep the actual entry markup and module. Delay even static imports until the gate passes.
    html, script = source['app.html'].decode().split('<script type="module">')
    script, tail = script.split('</script>')
    html = re.sub(r'<link [^>]*>|<script type="module" src="./modules/pwa.js"></script>', '', html)
    html = re.sub(r'https://images\.unsplash\.com/[^"\s)\']+', 'data:,', html)
    html = html.replace('</style><header>', '''</style><body>
    <p id="rehearsal" role="status">Перевіряємо локальний запуск…</p>
    <div id="screen" inert hidden><header>''', 1)
    if 'id="screen"' not in html or '<script' in html or script.count('./modules/vendor-supabase.js') != 1:
        raise ValueError('Unexpected entry structure')
    files['app.html'] = (html + '</div><script type="module" src="./boot.js"></script></body>' + tail).encode()
    files['application.js'] = script.replace('./modules/vendor-supabase.js', './local-client.js').encode()
    for data in files.values():
        base['clean'](data)
    manifest = dict(version=1, sourceSha=sha, profile='rehearsal', files=[
        dict(path=name, bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
        for name, data in sorted(files.items())])
    files[base['MANIFEST']] = (json.dumps(manifest, indent=2) + '\n').encode()
    raw = base['archive'](files)
    base['verify'](raw, files)
    return raw


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sha')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    raw = build(args.sha)
    with args.output.open('xb') as out:
        out.write(raw)
    print(args.sha, hashlib.sha256(raw).hexdigest(), args.output)
