import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import fs from 'node:fs';
import path, {dirname} from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import tar from 'tar-fs';
import gunzip from 'gunzip-maybe';
import {tryToCatch} from 'try-to-catch';
import tarStream from 'tar-stream';
import through2 from 'through2';
import {serveOnce} from 'serve-once';
import {test} from 'supertape';
import bzip2Stream from 'unbzip2-stream';
import {pipe} from '../lib/pipe.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const random = Math.random();

test('empty buffer | write file: error directory', async (t) => {
    const inStream = new Readable({
        read() {},
    });
    
    inStream.push(null);
    
    const [e] = await tryToCatch(pipe, [inStream, fs.createWriteStream('/')]);
    
    t.match(e.code, /EISDIR|EEXIST/);
    t.end();
});

test('file1 | gunzip maybe: error', async (t) => {
    const file = fs.createReadStream('/hello');
    
    const [e] = await tryToCatch(pipe, [file, gunzip()]);
    
    t.equal(e.code, 'ENOENT', 'should return error');
    t.end();
});

test('pipe: file1 | gunzip maybe: error', async (t) => {
    const file = fs.createReadStream('/hello');
    
    const [e] = await tryToCatch(pipe, [file, gunzip()]);
    
    t.equal(e.code, 'ENOENT', 'should return error');
    t.end();
});

test('pipe: file | unzip | untar', async (t) => {
    const name = `${__dirname}/fixture/broken.tar.gz`;
    const streamFile = fs.createReadStream(name);
    const streamUnzip = gunzip();
    const streamParse = tarStream.extract();
    
    const [e] = await tryToCatch(pipe, [
        streamFile,
        streamUnzip,
        streamParse,
    ]);
    
    t.equal(e.code, 'Z_DATA_ERROR');
    t.end();
});

test('file1 | file2: no error', async (t) => {
    const tmp = os.tmpdir();
    const name = path.basename(__filename);
    const nameTmp = path.join(tmp, name + random);
    
    await tryPipe(__filename, nameTmp);
    
    const file1 = fs.readFileSync(__filename, 'utf8');
    const file2 = fs.readFileSync(nameTmp, 'utf8');
    
    fs.unlinkSync(nameTmp);
    
    t.equal(file1, file2, 'files equal');
    t.end();
});

test('file1 | file2: no open event', async (t) => {
    const tmp = os.tmpdir();
    const name = path.basename(__filename);
    const nameTmp = path.join(tmp, name + random);
    const from = fs.createReadStream(__filename);
    const to = fs.createWriteStream(nameTmp);
    
    await once(to, 'open');
    await pipe([from, to]);
    
    const file1 = fs.readFileSync(__filename, 'utf8');
    const file2 = fs.readFileSync(nameTmp, 'utf8');
    
    fs.unlinkSync(nameTmp);
    
    t.equal(file1, file2, 'files equal');
    t.end();
});

test('file1 | file2: write open EACESS', async (t) => {
    const name = path.basename(__filename);
    const nameTmp = '/' + name + random;
    
    const [error] = await tryPipe(__filename, nameTmp);
    
    t.ok(error, error?.message);
    t.end();
});

test('file1 | file2: write open EACESS: big file', async (t) => {
    const name = path.basename(__filename);
    const nameTmp = '/' + name + random;
    
    const [error] = await tryPipe('/bin/bash', nameTmp);
    
    t.ok(error, error?.message);
    t.end();
});

test('file1 | file2: read open ENOENT', async (t) => {
    const tmp = os.tmpdir();
    const name = path.basename(__filename);
    const nameTmp = path.join(tmp, name + random);
    
    const read = fs.createReadStream(__filename + random);
    const write = fs.createWriteStream(nameTmp);
    
    const [error] = await tryToCatch(pipe, [read, write]);
    
    t.ok(error, error?.message);
    t.end();
});

test('file1 | file2: error read EISDIR', async (t) => {
    const tmp = os.tmpdir();
    const name = path.basename(__filename);
    const nameTmp = path.join(tmp, name + random);
    
    const [error] = await tryPipe('/', nameTmp);
    fs.unlinkSync(nameTmp);
    
    t.equal(error.code, 'EISDIR', 'EISDIR: read error');
    t.end();
});

test('file | dir: error write EISDIR', async (t) => {
    const [error] = await tryPipe(__filename, '/');
    
    t.match(error.code, /EISDIR|EEXIST/);
    t.end();
});

test('dir1 | dir2: error read/write EISDIR', async (t) => {
    const [error] = await tryPipe(__dirname, '/');
    
    t.equal(error.code, 'EISDIR', 'read/write EISDIR');
    t.end();
});

test('file1 | gzip | file2: no errors', async (t) => {
    const tmp = os.tmpdir();
    const name = path.basename(__filename);
    const nameTmp = path.join(tmp, name + random);
    
    const read = fs.createReadStream(__filename);
    const write = fs.createWriteStream(nameTmp);
    const zipStream = zlib.createGzip();
    
    await pipe([read, zipStream, write]);
    
    const file1 = fs.readFileSync(__filename, 'utf8');
    const file2 = fs.readFileSync(nameTmp);
    const zip = zlib.gzipSync(file1);
    
    fs.unlinkSync(nameTmp);
    
    t.deepEqual(zip, file2, 'file gzipped');
    t.end();
});

test('pipe: file1 | gzip', async (t) => {
    const read = fs.createReadStream(__filename);
    const zip = zlib.createGzip();
    
    const [error] = await tryToCatch(pipe, [read, zip]);
    
    t.notOk(error, 'no errors');
    t.end();
});

test('file1 | gzip: error ENOENT', async (t) => {
    const read = fs.createReadStream(__filename + random);
    const zip = zlib.createGzip();
    
    const [error] = await tryToCatch(pipe, [read, zip]);
    
    t.ok(error, error.message);
    t.end();
});

test('file1 | gzip: error EISDIR', async (t) => {
    const read = fs.createReadStream('/');
    const zip = zlib.createGzip();
    
    const [error] = await tryToCatch(pipe, [read, zip]);
    
    t.ok(error, error.message);
    t.end();
});

test('file1 | gunzip: error header check', async (t) => {
    const read = fs.createReadStream(__filename);
    const gunzip = zlib.createGunzip();
    
    const [error] = await tryToCatch(pipe, [read, gunzip]);
    
    t.ok(error, error.message);
    t.end();
});

test('file1 | gunzip | untar: error header check', async (t) => {
    const read = fs.createReadStream(__filename);
    const gunzip = zlib.createGunzip();
    const tarStream = tar.extract(__dirname);
    
    const [error] = await tryToCatch(pipe, [read, gunzip, tarStream]);
    
    t.ok(error, error.message);
    t.end();
});

test('file1 | gunzip | untar: error header check: gz', async (t) => {
    const read = fs.createReadStream(`${__dirname}/fixture/awk.1.gz`);
    const gunzip = zlib.createGunzip();
    const tarStream = tar.extract(__dirname);
    
    const [error] = await tryToCatch(pipe, [read, gunzip, tarStream]);
    
    t.ok(error, error.message);
    t.end();
});

test('pipe: tar | gzip | file', async (t) => {
    const fixture = new URL('fixture', import.meta.url).pathname;
    const to = path.join(os.tmpdir(), `${Math.random()}.tar.gz`);
    
    const tarStream = tar.pack(fixture, {
        entries: ['pipe.txt'],
    });
    
    const gzip = zlib.createGzip();
    const write = fs.createWriteStream(to);
    
    await pipe([tarStream, gzip, write]);
    const toFile = fs.readFileSync(to);
    
    fs.unlinkSync(to);
    
    t.ok(toFile.length, 'should pack file');
    t.end();
});

test('tar | gzip | file: error: EACESS', async (t) => {
    const fixture = new URL('fixture', import.meta.url).pathname;
    const to = path.join(`/${Math.random()}.tar.gz`);
    
    const tarStream = tar.pack(fixture, {
        entries: ['pipe.txt'],
    });
    
    const gzip = zlib.createGzip();
    const write = fs.createWriteStream(to);
    
    const [error] = await tryToCatch(pipe, [tarStream, gzip, write]);
    
    t.ok(error);
    t.end();
});

test('pipe: put file', async (t) => {
    const middleware = () => async (req, res) => {
        const write = fs.createWriteStream('/xxxxxxx');
        const [error] = await tryToCatch(pipe, [req, write]);
        
        res.end(error.message);
    };
    
    const {request} = serveOnce(middleware);
    
    const {body} = await request.get('/');
    
    t.match(body, /EACCES|EROFS/);
    t.end();
});

test('read file| through| write directory: error', async (t) => {
    const transform = through2((chunk, enc, cb) => cb(null, chunk));
    const [e] = await tryToCatch(pipe, [
        fs.createReadStream('/sdlfj'),
        transform,
        fs.createWriteStream('/dsfsdf'),
    ]);
    
    t.match(e.code, /EACCES|EROFS/);
    t.end();
});

test('file | unbzip2 | untar: error no magic number: non-zlib middle stream must not hang', async (t) => {
    const name = `${__dirname}/fixture/not-bzip2.txt`;
    const streamFile = fs.createReadStream(name);
    const streamUnbzip2 = bzip2Stream();
    const streamParse = tarStream.extract();
    
    streamParse.on('entry', (header, entryStream, next) => {
        entryStream.resume();
        entryStream.on('end', next);
    });
    
    const result = await Promise.race([
        tryToCatch(pipe, [streamFile, streamUnbzip2, streamParse]),
        wait(1000, 'TIMEOUT'),
    ]);
    
    t.notEqual(result, 'TIMEOUT', 'pipe() must settle, not hang, when a non-zlib middle stream errors after the source has already ended');
    t.end();
});

test('pipe: put file | unzip', async (t) => {
    const middleware = () => async (req, res) => {
        const gunzip = zlib.createGunzip();
        const transform = through2((chunk, enc, cb) => cb(null, chunk));
        
        const [e] = await tryToCatch(pipe, [req, gunzip, transform]);
        
        res.end(e.message);
    };
    
    const {request} = serveOnce(middleware);
    const {body} = await request.get('/');
    
    t.equal(body, 'unexpected end of file');
    t.end();
});

test('file1, file2 | options: end: false', async (t) => {
    const middleware = () => async (req, res) => {
        const read1 = fs.createReadStream(__filename);
        const read2 = fs.createReadStream(__filename);
        
        await pipe([read1, res], {
            end: false,
        });
        
        await pipe([read2, res]);
    };
    
    const {request} = serveOnce(middleware);
    const {body} = await request.get('/');
    
    const {length} = await readFile(__filename);
    
    t.equal(body.length, length * 2, 'response == file * 2');
    t.end();
});

test('file1, file2 | options: empty object', async (t) => {
    const middleware = () => async (req, res) => {
        const read1 = fs.createReadStream(__filename);
        const read2 = fs.createReadStream(__filename);
        
        await pipe([read1, res]);
        await pipe([read2, res], {});
    };
    
    const {request} = serveOnce(middleware);
    const {body} = await request.get('/');
    
    const {length} = await readFile(__filename);
    
    t.equal(body.length, length, 'response == file');
    t.end();
});

async function tryPipe(from, to) {
    const read = fs.createReadStream(from);
    const write = fs.createWriteStream(to);
    
    return await tryToCatch(pipe, [read, write]);
}
