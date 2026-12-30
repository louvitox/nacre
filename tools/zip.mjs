/** Écrit une archive ZIP (deflate) avec les seuls modules de Node. */
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

export function zipDirectory(dir) {
  const files = fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
    .filter((f) => !path.relative(dir, f).startsWith('_metadata')) // index propre à chaque Chrome
    .sort();
  const body = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(path.relative(dir, file).split(path.sep).join('/'), 'utf8');
    const raw = fs.readFileSync(file);
    const data = deflateRawSync(raw, { level: 9 });
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); // version requise
    h.writeUInt16LE(0x0800, 2); // noms en UTF-8
    h.writeUInt16LE(8, 4); // deflate
    h.writeUInt32LE(0x00210000, 6); // date fixe : archives reproductibles
    h.writeUInt32LE(crc32(raw), 10);
    h.writeUInt32LE(data.length, 14);
    h.writeUInt32LE(raw.length, 18);
    h.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, name, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), h, tail, name]));
    body.push(local);
    offset += local.length;
  }
  const dirBuf = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(dirBuf.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...body, dirBuf, Buffer.from('PK\x05\x06', 'latin1'), end]);
}
