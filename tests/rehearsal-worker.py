"""Serve the same ZIP with a deliberately stale service worker on a disposable origin."""
import runpy
import sys

app = runpy.run_path(sys.argv[1])


class PreviousVersion(app['Handler']):
    def do_GET(self):
        if self.path not in ('/previous', '/old.js'):
            return super().do_GET()
        self.send_response(200)
        if self.path == '/previous':
            self.send_header('Content-Type', 'text/html')
            data = b'<title>Previous version</title>'
        else:
            self.send_header('Content-Type', 'text/javascript')
            data = b"""
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.url.endsWith('.json')) {
    e.respondWith(new Response('{"target":"old"}'));
  }
});
"""
        self.end_headers()
        self.wfile.write(data)


files = app['load'](sys.argv[1])
app['serve'](files, files['rehearsal.json'], 'rehearsal', PreviousVersion)
