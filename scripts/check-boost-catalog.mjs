// Checks that every file pinned in boost-catalog.json still exists on Modrinth unchanged.
import { readFileSync } from 'node:fs';

const rows = JSON.parse(readFileSync(new URL('../src-tauri/resources/boost-catalog.json', import.meta.url), 'utf8'));
const pins = rows.flatMap((row) => row.mods.map((mod) => ({ row, mod })));

const ids = JSON.stringify(pins.map(({ mod }) => mod.versionId));
const response = await fetch(`https://api.modrinth.com/v2/versions?ids=${encodeURIComponent(ids)}`, {
    headers: { 'User-Agent': 'boost-catalog-check/1.0' },
    signal: AbortSignal.timeout(30_000),
});
if (!response.ok) {
    console.error(`Modrinth answered ${response.status}`);
    process.exit(1);
}
const versions = new Map((await response.json()).map((version) => [version.id, version]));

const problems = [];
for (const { row, mod } of pins) {
    const label = `${row.loader} ${row.minecraft} ${mod.id}`;
    const version = versions.get(mod.versionId);
    if (!version) {
        problems.push(`${label}: version ${mod.versionId} is gone`);
        continue;
    }
    if (version.project_id !== mod.projectId) problems.push(`${label}: project differs`);
    if (!version.loaders.includes(row.loader)) problems.push(`${label}: not built for ${row.loader}`);
    if (!version.game_versions.includes(row.minecraft)) problems.push(`${label}: not built for ${row.minecraft}`);
    const file = version.files.find((f) => f.filename === mod.fileName);
    if (!file) {
        problems.push(`${label}: file ${mod.fileName} is gone`);
        continue;
    }
    if (file.url !== mod.url) problems.push(`${label}: URL differs`);
    if (file.size !== mod.size) problems.push(`${label}: size differs`);
    if (file.hashes.sha512 !== mod.sha512) problems.push(`${label}: SHA-512 differs`);
}

if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
}
console.log(`${pins.length} pinned files match Modrinth`);
