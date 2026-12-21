"""Offline transfer only. Run from a trusted checkout with the reviewed base in Git."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = '13c0cb0d770971f338563a61331ae0ff57be680a'
PAGES = ('app.html', 'index.html', 'director.html', 'portfolio.html', 'premium-dashboard.html')
RECOVERY = 'scripts/private-preview/password-reset.html'
ASSETS = (*PAGES, 'manifest.webmanifest', 'service-worker.js', 'icons/sbuild-192.png',
          'icons/sbuild-512.png', RECOVERY)
MANIFEST = 'sbuild-build-manifest.json'
FORBIDDEN = re.compile(
    rb'postgres(?:ql)?://|sb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}|'
    rb'[a-z0-9]{20}\.supabase\.co|-----BEGIN [A-Z ]{0,24}PRIVATE KEY-----|'
    rb'eyJ[\w-]{8,}\.[\w-]{12,}\.[\w-]{16,}|sk-[\w-]{24,}|'
    rb'-- PostgreSQL database dump|SBUILD_FORBIDDEN_TEST_DATA', re.I)


def git(*args, data=None):
    return subprocess.run(['git', '--no-replace-objects', *args], cwd=ROOT, input=data,
                          stdout=subprocess.PIPE, check=True).stdout


def tree(sha):
    if not re.fullmatch('[0-9a-f]{40}', sha) or git('cat-file', '-t', sha) != b'commit\n':
        raise ValueError('Expected full commit SHA')
    result = {}
    for entry in git('ls-tree', '-rz', sha, '--', *ASSETS, 'modules', 'icons').split(b'\0'):
        if not entry:
            continue
        meta, path = entry.split(b'\t', 1)
        mode, kind, oid = meta.split()
        name = path.decode()
        if (mode != b'100644' or kind != b'blob' or
                (name not in ASSETS and not re.fullmatch(r'modules/[\w.-]+\.js', name))):
            raise ValueError('Unexpected application entry')
        result[name] = oid
    return result


def sources(sha):
    # Freeze both names and contents. A new JS file or changed asset needs fresh review.
    approved = tree(BASE)
    if not set(ASSETS) <= approved.keys() or tree(sha) != approved:
        raise ValueError('Application tree differs from reviewed base')
    batch = git('cat-file', '--batch', data=b'\n'.join(approved.values()) + b'\n')
    stream = io.BytesIO(batch)
    for name, oid in approved.items():
        actual, kind, length = stream.readline().split()
        content = stream.read(int(length))
        if actual != oid or kind != b'blob' or stream.read(1) != b'\n':
            raise ValueError('Invalid Git blob')
        yield name, content


def clean(content):
    if FORBIDDEN.search(content):
        raise ValueError('Forbidden content in application package')


def package(sha):
    files = {}
    for name, content in sources(sha):
        if name in PAGES:
            content = content.replace(b'https://nwwrxisppqarulclufaf.supabase.co', b'https://backend.invalid')
            content = re.sub(rb'sb_publishable_[\w-]+', b'__SBUILD_PUBLIC_KEY__', content)
            content = content.replace(b'https://t.me/SBuildControlBot', b'https://telegram.invalid')
        if name == RECOVERY:
            name = 'password-reset.html'
            content = content.replace(b'__SBUILD_STAGING_BACKEND__', b'https://backend.invalid')
            content = content.replace(b'__SBUILD_STAGING_KEY__', b'__SBUILD_PUBLIC_KEY__')
        clean(content)
        if b'nwwrxisppqarulclufaf' in content:
            raise ValueError('Production reference remains')
        files[name] = content
    manifest = dict(version=1, sourceSha=sha, files=[
        dict(path=name, bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
        for name, data in sorted(files.items())])
    files[MANIFEST] = (json.dumps(manifest, indent=2) + '\n').encode()
    return files


def archive(files):
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w') as z:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o600 << 16
            z.writestr(info, data)
    return output.getvalue()


def verify(raw, files):
    # Never extract untrusted paths or trust the supplied manifest as authority.
    expected = archive(files)
    if len(raw) > len(expected) + 4096:
        raise ValueError('Unexpected archive size')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if sorted(z.namelist()) != sorted(files):
            raise ValueError('Unexpected, duplicate or missing path')
        for entry in z.infolist():
            if entry.file_size > len(files[entry.filename]) + 4096:
                raise ValueError('Unexpected entry size')
            clean(z.read(entry))
    # Also reject hidden payloads, metadata changes and forged manifests.
    if raw != expected:
        raise ValueError('Archive differs from the reviewed build')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['build', 'verify'])
    parser.add_argument('sha')
    parser.add_argument('path', type=Path)
    args = parser.parse_args()
    files = package(args.sha)
    raw = archive(files) if args.action == 'build' else args.path.read_bytes()
    verify(raw, files)
    if args.action == 'build':
        with args.path.open('xb') as output:
            output.write(raw)
    print(args.sha, len(files)-1, 'files, ZIP SHA-256', hashlib.sha256(raw).hexdigest())


if __name__ == '__main__':
    main()
