// Builds zotero-flashcards-<version>.xpi (in the project folder) from src/.
// The version comes from package.json (or the PACKAGE_VERSION environment
// variable, if set) and is written into the packaged manifest.json, so
// package.json is the only place to bump it. No dependencies needed.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const version = process.env.PACKAGE_VERSION || pkg.version;
if (!/^\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?$/.test(version)) {
	console.error(`Invalid version "${version}"`);
	process.exit(1);
}
const srcDir = join(root, "src");
const outDir = root;
const outFile = join(outDir, `${pkg.name}-${version}.xpi`);

// Collect files (skip dotfiles such as .DS_Store)
function walk(dir) {
	let files = [];
	for (let name of readdirSync(dir).sort()) {
		if (name.startsWith(".")) continue;
		let p = join(dir, name);
		if (statSync(p).isDirectory()) files.push(...walk(p));
		else files.push(p);
	}
	return files;
}

const entries = walk(srcDir).map((p) => {
	let name = relative(srcDir, p).split(sep).join("/");
	let data = readFileSync(p);
	if (name == "manifest.json") {
		let manifest = JSON.parse(data.toString("utf8"));
		manifest.version = version;
		data = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");
	}
	return { name, data };
});
if (!entries.some(e => e.name == "manifest.json") || !entries.some(e => e.name == "bootstrap.js")) {
	console.error("src/ must contain manifest.json and bootstrap.js");
	process.exit(1);
}

// Minimal ZIP writer (deflate), enough for an .xpi
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
function crc32(buf) {
	let c = 0xffffffff;
	for (let b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}
function dosTime(d) {
	return {
		time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
		date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
	};
}

const now = dosTime(new Date());
const locals = [];
const centrals = [];
let offset = 0;
for (let { name, data } of entries) {
	let nameBuf = Buffer.from(name, "utf8");
	let crc = crc32(data);
	let compressed = deflateRawSync(data, { level: 9 });
	let method = 8;
	if (compressed.length >= data.length) {
		compressed = data;
		method = 0;
	}
	let local = Buffer.alloc(30);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(20, 4);
	local.writeUInt16LE(0x0800, 6); // UTF-8 names
	local.writeUInt16LE(method, 8);
	local.writeUInt16LE(now.time, 10);
	local.writeUInt16LE(now.date, 12);
	local.writeUInt32LE(crc, 14);
	local.writeUInt32LE(compressed.length, 18);
	local.writeUInt32LE(data.length, 22);
	local.writeUInt16LE(nameBuf.length, 26);
	local.writeUInt16LE(0, 28);
	locals.push(local, nameBuf, compressed);

	let central = Buffer.alloc(46);
	central.writeUInt32LE(0x02014b50, 0);
	central.writeUInt16LE(20, 4);
	central.writeUInt16LE(20, 6);
	central.writeUInt16LE(0x0800, 8);
	central.writeUInt16LE(method, 10);
	central.writeUInt16LE(now.time, 12);
	central.writeUInt16LE(now.date, 14);
	central.writeUInt32LE(crc, 16);
	central.writeUInt32LE(compressed.length, 20);
	central.writeUInt32LE(data.length, 24);
	central.writeUInt16LE(nameBuf.length, 28);
	central.writeUInt32LE(offset, 42);
	centrals.push(central, nameBuf);
	offset += local.length + nameBuf.length + compressed.length;
}
const centralBuf = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(entries.length, 8);
end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, Buffer.concat([...locals, centralBuf, end]));
console.log(`Built ${relative(root, outFile)} (version ${version}, ${entries.length} files)`);
