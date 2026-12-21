"""Run the reviewed ZIP directly. No static directory or configuration endpoint."""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import sys
from zipfile import ZipFile


def load(path):
    with ZipFile(path) as z:
        manifest = json.loads(z.read('sbuild-build-manifest.json'))
        files = {}
        for item in manifest['files']:
            data = z.read(item['path'])
            if len(data) != item['bytes'] or hashlib.sha256(data).hexdigest() != item['sha256']:
                raise ValueError('Package verification failed')
            files[item['path']] = data
        if sorted(z.namelist()) != sorted([*files, 'sbuild-build-manifest.json']):
            raise ValueError('Unexpected archive entries')
    return files


def gate(profile, target):
    if not profile:
        return 'Конфігурація відсутня. Виберіть локальний профіль репетиції.'
    try:
        values = json.loads(profile, object_pairs_hook=unique_keys)
    except (ValueError, UnicodeError):
        values = None
    expected = dict(target='rehearsal', services='local-stubs', network='disabled')
    if target != 'rehearsal' or values != expected:
        return 'Конфігурація неповна або ціль не дозволена. Перевірте профіль репетиції.'
    return None


def unique_keys(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError('Duplicate configuration key')
    return dict(pairs)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Host') != self.server.authority:
            return self.send_error(403)
        path = self.path.partition('?')[0].removeprefix('/') or 'app.html'
        reason = self.server.reason
        if reason and path == 'app.html':
            body = ('<!doctype html><html lang="uk"><meta charset="utf-8"><title>S-BUILD Control</title>'
                    '<main><h1>Запуск зупинено</h1><p role="alert">' + reason + '</p></main>').encode()
            mime = 'text/html'
        elif not reason and path in self.server.assets:
            body = self.server.assets[path]
            mime = 'text/html' if path == 'app.html' else 'text/javascript'
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy',
                         "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; "
                         "img-src data:; connect-src 'none'; worker-src 'none'; object-src 'none'; "
                         "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def serve(files, profile, target, handler=Handler):
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        server.authority = '127.0.0.1:' + str(server.server_port)
        server.assets = {p: v for p, v in files.items() if p == 'app.html' or p.endswith('.js')}
        server.assets['boot.js'] = server.assets.pop('start.js')
        server.reason = gate(profile, target)
        print('http://' + server.authority + '/app.html', flush=True)
        server.serve_forever()


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--target')
    cli.add_argument('--profile', choices=['rehearsal', 'staging-template'])
    args = cli.parse_args()
    files = load(sys.argv[0])
    profiles = {'rehearsal': 'rehearsal.json', 'staging-template': 'staging.template.json'}
    serve(files, files.get(profiles.get(args.profile)), args.target)
