"""Read Nopal Web via the host CLI. Only website data crosses into the dev stack."""
import argparse
import base64
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import subprocess
import tempfile

SOURCE = 'projects/Nopal Web'
ROOT = 'iln8y982xu1t3bzp7kmt'
COMPOSE = ['docker', 'compose']


def output(*args):
    return subprocess.check_output(args, text=True, timeout=120).strip()


def manifest():
    if not output('nopal', 'whoami').splitlines()[0].endswith('(https://o.nopal.build)'):
        raise SystemExit('Run nopal login against https://o.nopal.build on the dev box.')
    root = json.loads(output('nopal', 'vault', 'info', SOURCE, '--json'))
    if root['id'] != ROOT or root['kind'] != 'folder':
        raise SystemExit('Unexpected Nopal Web folder ID. Check your production account.')
    folders = [dict(id=ROOT, name='Nopal Web', parent=None, path=SOURCE)]
    files = []
    seen = {ROOT}
    for folder in folders:  # appended children are visited breadth first
        listing = json.loads(output('nopal', 'vault', 'ls', folder['path'], '--json'))
        names = set()
        for key, records in [('folders', folders), ('files', files)]:
            for item in listing[key]:
                name, ident = item['name'], item['id']
                # Match the CLI's path normalization; never download an ambiguous path.
                normalized = name.strip().lower().replace(' ', '-')
                if not normalized or '/' in name or normalized in names or name in ('.', '..'):
                    raise SystemExit(f'Invalid or ambiguous name under {folder["path"]}: {name!r}')
                if not re.fullmatch('[a-zA-Z0-9_-]+', ident) or ident in seen:
                    raise SystemExit(f'Invalid or duplicate Vault ID: {ident!r}')
                names.add(normalized)
                seen.add(ident)
                records.append(dict(item, parent=folder['id'], path=folder['path'] + '/' + name))
    if not any(f['path'] == SOURCE + '/README.md' and not f['has_s3'] for f in files):
        raise SystemExit('Production website has no homepage.')
    return dict(folders=folders, files=files)


def download(file, directory):
    target = directory / file['id']
    output('nopal', 'vault', 'download', file['path'], '--output', str(target))
    data = target.read_bytes()
    if file['has_s3'] and file['size'] is not None and len(data) != file['size']:
        raise SystemExit(f'Incomplete attachment: {file["path"]}')
    return base64.b64encode(data).decode('ascii')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    name = os.environ['INSTANCE']
    if not re.fullmatch('[a-z0-9][a-z0-9-]{0,29}', name) or os.environ['COMPOSE_PROJECT_NAME'] != 'nopal-' + name:
        raise SystemExit('Run via devbox sync-website <name>.')
    running = output(*COMPOSE, 'ps', '--status', 'running', '--services').splitlines()
    if not {'db', 'redis', 'minio', 'webapp'} <= set(running):
        raise SystemExit(f'Start {name} before syncing.')
    config = json.loads(output(*COMPOSE, 'config', '--format', 'json'))
    if config['services']['webapp']['environment'].get('WEBSITE_PROJECT_FOLDER_ID') != ROOT:
        raise SystemExit('Check the devbox overlay and WEBSITE_PROJECT_FOLDER_ID; refusing to replace another site.')
    print(f'Production {SOURCE} -> {name}: reading folder tree…', flush=True)
    tree = manifest()
    script = Path(__file__).with_name('import-website.mjs').read_text()
    command = COMPOSE + ['exec', '-T', '-w', '/app/webapp', 'webapp', 'node', '--input-type=module', '-e', script]

    def invoke(payload):
        return subprocess.check_output(command, input=json.dumps(payload), text=True, timeout=180)

    needed = set(json.loads(invoke(tree)))
    files = [f for f in tree['files'] if f['id'] in needed]
    print(f'{len(tree["folders"])} folders, {len(tree["files"])} files, {len(files)} downloads needed.', flush=True)
    if args.dry_run:
        return
    with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(4) as pool:
        data = pool.map(lambda f: download(f, Path(tmp)), files)
        payload = {f['id']: body for f, body in zip(files, data)}
        print(invoke(dict(tree, data=payload)).strip())
    subprocess.run(COMPOSE + ['exec', '-T', 'redis', 'redis-cli', 'INCR', 'website:page-cache-version:' + ROOT], check=True, stdout=subprocess.DEVNULL)
    # Older running stacks predate the overlay. Only recreate www if necessary.
    current = output(*COMPOSE, 'exec', '-T', 'webapp', 'node', '-p', 'process.env.WEBSITE_PROJECT_FOLDER_ID || ""')
    if current != ROOT:
        # pnpm 11 may otherwise skip relinking a separately mounted webapp/node_modules
        # on recreation. Invalidate only its generated install state, not pnpm-lock.yaml.
        subprocess.run(COMPOSE + ['exec', '-T', 'webapp', 'rm', '-f',
                                  '/app/node_modules/.pnpm-workspace-state-v1.json',
                                  '/app/node_modules/.pnpm/lock.yaml'], check=True)
        subprocess.run(COMPOSE + ['up', '-d', '--wait', '--no-deps', '--no-build', 'webapp'], check=True)
    print(f'Website ready: https://www-{name}.{os.environ["DEVBOX_DOMAIN"]}')


if __name__ == '__main__':
    try:
        main()
    except (subprocess.SubprocessError, OSError) as error:
        raise SystemExit(f'Website sync failed: {type(error).__name__}. Check nopal login and the running stack.') from None
