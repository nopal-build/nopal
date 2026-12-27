// Executed inside the target webapp. No production credentials or remote DB access.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { RecordId, Surreal } from 'surrealdb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const owner = 'super_1'; // seed/tables/humans.ts
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const db = new Surreal();

function locallyModified(row, file, root) {
  if (row.devbox_site !== root || row.human_id !== owner || row.name !== row.devbox_name ||
      (row.folder_id ?? row.parent_folder_id) !== row.devbox_parent) return true;
  if (!file) return row.folder_type !== 'website' || row.is_folder_type_root !== (row.id.id === root);
  if (row.s3_key !== row.devbox_key || row.content_hash !== row.devbox_hash) return true;
  return row.s3_key ? row.content != null : row.content == null || hash(row.content) !== row.devbox_hash;
}

async function run({ folders, files, data }) {
  const env = process.env;
  if (env.NODE_ENV !== 'development' || env.DATABASE_URL !== 'http://db:8080/rpc' ||
      env.S3_ENDPOINT !== 'http://minio:9000' || env.REDIS_URL !== 'redis://redis:6379') {
    throw new Error('Expected an isolated devbox stack.');
  }
  await db.connect(env.DATABASE_URL, { versionCheck: false });
  await db.signin({ username: env.DATABASE_USERNAME, password: env.DATABASE_PASSWORD });
  await db.use({ namespace: 'nopal', database: 'opuntia' });
  const root = folders[0].id;
  const [projects] = await db.query(`SELECT id FROM vault_folders WHERE human_id = $owner
    AND name = 'projects' AND parent_folder_id = NULL AND vault_root_key = 'projects'`, { owner });
  if (projects.length !== 1) throw new Error('Expected the seeded Super account’s Projects root. Run make seed first.');
  folders[0].parent = projects[0].id.id;
  const [localFolders, localFiles] = await db.query(`
    SELECT * FROM vault_folders WHERE id IN $folders OR parent_folder_id IN $parents;
    SELECT * FROM file_refs WHERE id IN $files OR folder_id IN $sites;`, {
    folders: folders.map(f => new RecordId('vault_folders', f.id)),
    files: files.map(f => new RecordId('file_refs', f.id)),
    sites: folders.map(f => f.id), parents: [folders[0].parent, ...folders.map(f => f.id)],
  });
  const pending = [];
  const changes = [];
  const objects = [];
  const now = new Date().toISOString();
  for (const item of [...folders, ...files]) {
    const file = 'has_s3' in item;
    const existing = (file ? localFiles : localFolders).find(r => r.id.id === item.id);
    const clash = [...localFolders, ...localFiles].some(r =>
      (r.parent_folder_id ?? r.folder_id) === item.parent && r.name.toLowerCase() === item.name.toLowerCase() && r !== existing);
    if (clash || (existing && locallyModified(existing, file, root))) {
      throw new Error(`Local conflict at ${item.path}. Resolve it before syncing.`);
    }
    const row = {
      human_id: owner, name: item.name, devbox_name: item.name, devbox_site: root, devbox_parent: item.parent,
      created_at: existing?.created_at ?? now, updated_at: item.updated_at || now,
    };
    const moved = !existing || existing.name !== item.name || existing.devbox_parent !== item.parent;
    if (file) {
      if (!moved && item.updated_at && existing.devbox_version === item.updated_at) continue;
      pending.push(item.id);
      if (!data) continue;
      if (!Object.hasOwn(data, item.id)) throw new Error('Destination changed during download; retry.');
      const body = Buffer.from(data[item.id], 'base64');
      const digest = hash(body);
      // Immutable keys keep the old site intact if a later upload or the transaction fails.
      const ext = item.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '';
      const key = item.has_s3 ? `devbox/${root}/${item.id}/${digest}${ext}` : null;
      if (key) objects.push({ Key: key, Body: body, ContentType: item.content_type });
      Object.assign(row, {
        folder_id: item.parent, content_type: item.content_type, size: body.length,
        content: key ? null : new TextDecoder('utf-8', { fatal: true }).decode(body),
        content_hash: digest, md_versions: existing?.md_versions ?? [],
        s3_key: key, s3_url: key ? `https://${env.S3_PUBLIC_HOSTNAME}/${env.BUCKET_NAME}/${key}` : null,
        devbox_version: item.updated_at, devbox_hash: digest, devbox_key: key,
      });
    } else {
      if (!moved) continue;
      Object.assign(row, {
        parent_folder_id: item.parent, folder_type: 'website', is_folder_type_root: item.id === root,
        organization_id: 'nopal', vault_root_key: 'projects', shared_with: existing?.shared_with ?? [],
      });
    }
    changes.push({ rid: new RecordId(file ? 'file_refs' : 'vault_folders', item.id),
      create: !existing, previous: existing?.updated_at ?? null, row });
  }
  if (!data) return console.log(JSON.stringify(pending));
  const s3 = new S3Client({ region: 'us-east-1', endpoint: env.S3_ENDPOINT, forcePathStyle: true });
  for (const object of objects) await s3.send(new PutObjectCommand({ Bucket: env.BUCKET_NAME, ...object }));
  if (changes.length) await db.query(`BEGIN TRANSACTION;
    FOR $change IN $changes {
      LET $rid = $change.rid;
      IF $change.create {
        CREATE $rid CONTENT $change.row;
      } ELSE {
        LET $old = SELECT * FROM ONLY $rid;
        IF $old.devbox_site != $root OR $old.updated_at != $change.previous {
          THROW 'Local site changed during import';
        };
        UPDATE $rid MERGE $change.row;
      };
    };
    COMMIT TRANSACTION;`, { changes, root });
  console.log(`Applied ${changes.length} records and ${objects.length} attachments.`);
}

try {
  await run(JSON.parse(readFileSync(0, 'utf8')));
} catch (err) {
  console.error('Website import:', err.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
