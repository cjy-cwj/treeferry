(() => {
'use strict';
const examplePlan = "{\n  \"tool\": \"TreeFerry\",\n  \"version\": \"0.5.0\",\n  \"schema\": 2,\n  \"prefix\": 32,\n  \"summary\": {\n    \"entries\": 2\n  },\n  \"zip\": {\n    \"encoding\": \"auto\",\n    \"legacyEncodings\": []\n  },\n  \"plan\": [\n    {\n      \"from\": \"docs/Guide.md\",\n      \"to\": \"docs/Guide-2.md\",\n      \"affected\": 1\n    }\n  ],\n  \"sourceZip\": {\n    \"bytes\": 458,\n    \"sha256\": \"14c80d7da0a965cb9d21822d436c2e715c11f8668031d9110ef220d5229fd04d\"\n  }\n}\n";
// src/rules.mjs
// Entries contain a title, a diagnosis and a suggested next step in each language.
const VERSION = '0.5.0';
const LIMITS = Object.freeze({
  entries: 100_000, pathUnits: 4096, depth: 128, totalUnits: 12_000_000,
  nodes: 250_000, nodeUnits: 32_000_000, listBytes: 32 * 1024 * 1024, directoryBytes: 32 * 1024 * 1024
});

function rule(level, platforms, en, zh) {
  return { level, platforms, en, zh };
}
const win = ['windows'];
const mac = ['macos'];
const both = ['windows', 'macos'];
const all = ['windows', 'macos', 'linux'];

const RULES = {
  CASE_CLASH: rule('error', both,
    ['Names differ only by case', 'A case-insensitive volume can map these files to the same location.', 'Give each file a distinct name, then update imports and links.'],
    ['文件名仅大小写不同', '在不区分大小写的磁盘上，这些文件会指向同一位置。', '给文件起不同的名字，并同步修改代码引用和文档链接。']),
  CASE_DIR: rule('warning', both,
    ['Directory case differs', 'These directories may merge on a case-insensitive volume.', 'Use a single spelling if they belong together. Otherwise choose distinct names.'],
    ['目录大小写不一致', '在不区分大小写的磁盘上，这几个目录可能合并。', '同一目录请统一写法。需要分开时，请改成不同的目录名。']),
  NORM_CLASH: rule('error', mac,
    ['Unicode name collision', 'After canonical normalization and case comparison these names coincide, as they may on APFS.', 'Use distinct base names. Changing only the encoding of an accent is insufficient.'],
    ['Unicode 文件名重合', '这些名称在统一字符表示和大小写后相同，在常见的 macOS 磁盘上可能重合。', '改用明显不同的文件名。只替换重音字符的编码方式仍可能冲突。']),
  NORM_DIR: rule('warning', mac,
    ['Unicode directory aliases', 'Canonically equivalent spellings can merge directory trees on APFS.', 'Unify the spelling or give the directories distinct names.'],
    ['Unicode 目录名重合', '同一个字符的不同编码写法可能让两个目录在 macOS 上合并。', '统一目录名的写法，或给目录起不同的名字。']),
  FILE_DIR: rule('error', all,
    ['File blocks a directory', 'One path needs to be a file and a directory at the same location.', 'Rename the file or the directory and review its descendants.'],
    ['文件与目录同名', '同一个位置既要存文件，又要作为目录使用。', '改动文件名或目录名，并检查目录里的相关路径。']),
  WIN_ALIAS: rule('error', win,
    ['Windows path alias', 'Stripping final spaces or dots and comparing case can merge these paths.', 'Remove the suffix and choose distinct names for the remaining paths.'],
    ['Windows 路径重合', '忽略尾部空格、句点和大小写后，这些路径会重合。', '去掉末尾的空格或句点，再给重合的路径分别命名。']),
  WIN_DEVICE: rule('error', win,
    ['Reserved Windows name', 'The name matches a device such as AUX or CON, even when followed by an extension.', 'Add a meaningful prefix or change the base name.'],
    ['Windows 保留名', 'Windows 会把 AUX、CON 等名称当作设备名，加上扩展名也可能无法创建。', '在名称前加上用途说明，或换一个文件或目录名。']),
  WIN_CHAR: rule('error', win,
    ['Unsupported Windows character', 'This component contains a Windows-reserved or control character.', 'Replace the listed characters with dashes or underscores.'],
    ['Windows 不支持的字符', '名称里有 Windows 保留的符号或控制字符。', '将这些字符替换成短横线或下划线。']),
  WIN_TRAILING: rule('error', win,
    ['Final dot or space', 'Windows tools can reject a trailing period or space, or silently remove it.', 'Remove the suffix and check that the shorter path is unique.'],
    ['名称末尾有句点或空格', 'Windows 工具可能拒绝这个名称，也可能直接去掉末尾的句点或空格。', '去掉末尾的句点或空格，并确认新名称没有被占用。']),
  WIN_SEGMENT: rule('error', win,
    ['Name over 255 UTF-16 units', 'One name exceeds the common NTFS component limit.', 'Shorten this single name. Moving the checkout root will not shorten it.'],
    ['单个名称超过 255 个 UTF-16 单元', '这个文件名或目录名超过常见 NTFS 单段长度上限。', '缩短这个名称。只调整上级目录的长度无法解决。']),
  UTF8_SIZE: rule('warning', ['linux'],
    ['Name over 255 UTF-8 bytes', 'Many Linux file systems limit a component to 255 bytes. One character can use several bytes.', 'Shorten this name and check the target file system.'],
    ['单个名称超过 255 个 UTF-8 字节', '很多 Linux 文件系统限制每段名称最多 255 字节。一个汉字通常占 3 个字节。', '缩短这个文件名或目录名，并确认目标磁盘的限制。']),
  WIN_LENGTH: rule('warning', win,
    ['Long path for legacy Windows tools', 'The estimated full path reaches 260 UTF-16 units. Long-path-aware applications may work.', 'Try a shorter checkout root or shorten a directory along the path.'],
    ['旧版 Windows 工具可能无法打开', '加上预留的根目录后，完整路径达到 260 个 UTF-16 单元。支持长路径的程序仍可能正常运行。', '试用更短的解压位置，或缩短路径中的目录名。']),
  DUPLICATE: rule('error', all,
    ['Repeated entry', 'The exact same entry appears more than once. Archive tools may select different copies.', 'Review the source entries and keep one copy before repacking.'],
    ['条目重复', '清单里多次出现完全相同的路径，解压程序可能选用不同的副本。', '检查原始文件，确认保留哪一份，再重新打包。']),
  RELATIVE: rule('error', all,
    ['Non-canonical relative path', 'A drive prefix, leading slash, empty part, dot segment, parent segment or NUL makes this path ambiguous.', 'Rebuild the list with relative paths separated by forward slashes. Inspect the source before extracting.'],
    ['路径格式异常', '路径中包含盘符、开头的斜杠、空段、点目录、上级目录或空字符。', '回到源文件确认路径，用正斜杠分隔的相对路径重新打包。'])
};

function describe(code, lang = 'en') {
  const [title, why, fix] = RULES[code][lang === 'zh' ? 'zh' : 'en'];
  return { title, why, fix };
}

function problem(en, zh) {
  const e = new Error(en);
  e.zh = zh;
  return e;
}

// Surface control, bidi and invisible suffix characters in text meant for humans.
function displayPath(path) {
  return path.replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]| +(?=\/|$)/gu, ch =>
    ch[0] === ' ' ? '␠'.repeat(ch.length) : '\\u{' + ch.codePointAt(0).toString(16).toUpperCase() + '}');
}

// src/audit.mjs
const device = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$) *$/i;
const badChar = /[<>:"\\|?*\x00-\x1f]/u;
const encoder = new TextEncoder();
const cmp = (x, y) => x < y ? -1 : x > y ? 1 : 0;
const isDevice = name => device.test(name.split('.', 1)[0]);
function winTrim(s) {
  let i = s.length;
  while (i && (s[i - 1] === '.' || s[i - 1] === ' ')) i--;
  return s.slice(0, i);
}
const bare = path => path.endsWith('/') ? path.slice(0, -1) : path;
const baseName = path => bare(path).split('/').at(-1);
const isRelative = path =>
  path.length > 0 && !/^(?:[a-zA-Z]:|[\\/])|[\x00]|(?:^|\/)\.{1,2}(?:\/|$)|\/\//u.test(path);

function parseList(input) {
  if (typeof input !== 'string') throw new TypeError('Expected a string');
  if (input.length > LIMITS.listBytes) throw problem('List too large.', '清单过大。');
  const nul = input.includes('\0');
  const text = nul ? input : input.replace(/^\ufeff/u, '');
  const rows = text.split(nul ? '\0' : /\r?\n/u, LIMITS.entries + 2);
  if (rows.at(-1) === '') rows.pop();
  if (rows.length > LIMITS.entries) throw problem('Too many input rows (maximum 100,000).', '输入超过 100,000 行。');
  if (nul && rows.includes('')) throw problem('Empty NUL-separated path.', '以空字符分隔的清单中有空路径。');
  return nul ? rows : rows.filter(line => line !== '');
}

function guardPath(raw) {
  if (typeof raw !== 'string' || !raw || !raw.isWellFormed()) {
    throw problem('Empty or invalid Unicode path.', '存在空路径或无效的 Unicode 字符。');
  }
  if (raw.length > LIMITS.pathUnits) {
    throw problem('Path exceeds 4,096 UTF-16 units.', '单条路径最多 4,096 个 UTF-16 单元。');
  }
}

function checkComponent(name, path, add) {
  if (isDevice(name)) add('WIN_DEVICE', [path]);
  if (badChar.test(name)) add('WIN_CHAR', [path], { characters: [...new Set(name.match(/[<>:"\\|?*\x00-\x1f]/gu))] });
  if (/[ .]$/u.test(name)) add('WIN_TRAILING', [path]);
  if (name.length > 255) add('WIN_SEGMENT', [path], { units: name.length });
  if (name.length > 85) {
    const bytes = encoder.encode(name).length;
    if (bytes > 255) add('UTF8_SIZE', [path], { bytes });
  }
}

// Store a string for a singleton. A bucket becomes an array only if it collides.
function group(index, key, path) {
  const first = index.get(key);
  if (first === undefined) index.set(key, path);
  else if (typeof first === 'string') index.set(key, [first, path]);
  else first.push(path);
}

// First group case-only aliases. Grouping again by canonical form or by Win32
// suffix trimming only emits findings when that step joined distinct groups.
function findCollisions(nodes, add) {
  const folded = new Map();
  for (const path of nodes) group(folded, bare(path).toLowerCase(), path);
  const canonical = new Map();
  const trimmed = new Map();
  const addGroup = (paths, mode) => {
    const dirs = paths.filter(s => s.endsWith('/')).length;
    const mixed = dirs > 0 && dirs !== paths.length;
    if (mode === 'windows') {
      add('WIN_ALIAS', paths);
    } else if (mixed) {
      let platforms = mode === 'macos' ? ['macos'] : ['windows', 'macos'];
      if (mode === 'case') {
        const actual = new Set(paths.map(bare));
        if (actual.size < paths.length) platforms = ['windows', 'macos', 'linux'];
      }
      add('FILE_DIR', paths, {}, platforms);
    } else if (mode === 'macos') add(dirs ? 'NORM_DIR' : 'NORM_CLASH', paths);
    else add(dirs ? 'CASE_DIR' : 'CASE_CLASH', paths);
  };
  // Unchanged keys can be looked up in folded directly. This keeps the two
  // auxiliary indexes small on ordinary, largely ASCII repositories.
  function alias(index, key, normalized) {
    if (key === normalized) return;
    if (!index.has(normalized) && folded.has(normalized)) index.set(normalized, normalized);
    group(index, normalized, key);
  }
  for (const [key, paths] of folded) {
    if (Array.isArray(paths)) addGroup(paths, 'case');
    if (/[^\x00-\x7f]/u.test(key)) alias(canonical, key, key.normalize('NFC'));
    if (/[ .](?:\/|$)/u.test(key)) alias(trimmed, key, key.split('/').map(winTrim).join('/'));
  }
  for (const [index, mode] of [[canonical, 'macos'], [trimmed, 'windows']]) {
    for (const keys of index.values()) {
      if (Array.isArray(keys)) addGroup(keys.flatMap(key => folded.get(key)), mode);
    }
  }
}

function audit(entries, { prefix = 32 } = {}) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 259) {
    throw problem('Prefix must be an integer from 0 to 259.', '根目录长度必须是 0 到 259 的整数。');
  }
  if (!Array.isArray(entries) || entries.length > LIMITS.entries) {
    throw problem('Provide an array with at most 100,000 entries.', '一次最多检查 100,000 条路径。');
  }
  const findings = [];
  const explicit = new Map();
  const nodes = new Set();
  let totalUnits = 0, nodeUnits = 0, longest = 0, files = 0, dirs = 0;
  function add(rule, paths, details = {}, platforms = RULES[rule].platforms) {
    findings.push({ rule, level: RULES[rule].level, platforms: [...platforms], paths: paths.slice().sort(cmp), ...details });
  }
  for (const raw of entries) {
    guardPath(raw);
    totalUnits += raw.length;
    if (totalUnits > LIMITS.totalUnits) throw problem('Name list exceeds 12 million UTF-16 units.', '名称总长超过 1,200 万个 UTF-16 单元。');
    explicit.set(raw, (explicit.get(raw) ?? 0) + 1);
    if (explicit.get(raw) > 1) continue;
    const path = bare(raw);
    longest = Math.max(longest, path.length);
    if (!isRelative(path) || raw.endsWith('//')) {
      add('RELATIVE', [raw]);
      continue;
    }
    if (path.length + prefix >= 260) add('WIN_LENGTH', [raw], { units: path.length + prefix });
    const parts = path.split('/');
    if (parts.length > LIMITS.depth) throw problem('Path exceeds 128 components.', '路径深度超过 128 层。');
    let current = '';
    for (const [index, name] of parts.entries()) {
      const dir = index < parts.length - 1 || raw.endsWith('/');
      current += name + (dir ? '/' : '');
      if (nodes.has(current)) continue;
      nodes.add(current);
      nodeUnits += current.length;
      if (nodes.size > LIMITS.nodes || nodeUnits > LIMITS.nodeUnits) {
        throw problem('Expanded directories exceed 250,000 nodes or 32 million UTF-16 units.',
          '计入各级目录后超过 250,000 个节点或 3,200 万个 UTF-16 单元。');
      }
      if (dir) dirs++; else files++;
      checkComponent(name, current, add);
    }
  }
  for (const [path, copies] of explicit) if (copies > 1) add('DUPLICATE', [path], { copies });
  findCollisions(nodes, add);
  findings.sort((a, b) => cmp(a.level, b.level) || cmp(a.paths[0], b.paths[0]) || cmp(a.rule, b.rule));
  return {
    tool: 'TreeFerry', version: VERSION, schema: 1, prefix,
    summary: { entries: entries.length, files, directories: dirs, longest, prefixBudget: 259 - longest,
      ...countFindings(findings) },
    findings
  };
}

function countFindings(findings) {
  const errors = findings.reduce((sum, item) => sum + (item.level === 'error' ? 1 : 0), 0);
  return { errors, warnings: findings.length - errors };
}

// Only an unambiguous enclosing directory may be aligned. Keep the original
// paths in both audits so we never hide a newly invalid root or a length limit.
function wrapper(paths) {
  const path = paths[0];
  if (!path) return null;
  const slash = path.indexOf('/');
  if (slash < 1) return null;
  const root = path.slice(0, slash + 1);
  let child = false;
  for (const entry of paths) {
    if (!entry.startsWith(root) || !isRelative(bare(entry)) || entry.endsWith('//')) return null;
    if (entry !== root) child = true;
  }
  return child ? root : null;
}

function wrapperPair(current, previous) {
  const after = wrapper(current);
  const before = wrapper(previous);
  return before && after && before !== after ? { before, after } : null;
}

// A collision that lost a member has improved. A new member in an old group
// is still a regression. Check whole groups, never just the changed filenames.
function remaining(current, prior, roots) {
  // Child keys start with '/', which cannot occur at the start of a valid
  // wrapper. Do not prepend a potentially very long previous root to each key.
  const key = (path, root) => root && path.length > root.length && path.startsWith(root)
    ? path.slice(root.length - 1) : path;
  const index = new Map();
  for (const issue of prior) {
    const id = issue.rule + '\0' + issue.platforms.join(',');
    if (!index.has(id)) index.set(id, new Map());
    for (const path of issue.paths) index.get(id).set(key(path, roots?.before), issue);
  }
  return current.filter(item => {
    const table = index.get(item.rule + '\0' + item.platforms.join(','));
    const old = table?.get(key(item.paths[0], roots?.after));
    return !old || (item.copies ?? 1) > (old.copies ?? 1) || !item.paths.every(path => table.get(key(path, roots?.after)) === old);
  });
}

function compare(report, base, roots = null) {
  if (report.prefix !== base.prefix) throw new Error('Use the same prefix for both trees.');
  const findings = remaining(report.findings, base.findings, roots);
  return {
    ...report, findings,
    summary: { ...report.summary, ...countFindings(findings) },
    comparison: { ignored: report.findings.length - findings.length, baseEntries: base.summary.entries,
      priorErrors: base.summary.errors, priorWarnings: base.summary.warnings,
      ...(roots ? { alignedRoots: roots } : {}), ...(base.zip ? { baseZip: base.zip } : {}) }
  };
}

function cutName(name, limit) {
  let out = '', bytes = 0;
  for (const ch of name) {
    const size = encoder.encode(ch).length;
    if (bytes + size > limit) break;
    bytes += size;
    out += ch;
  }
  return out;
}

const nameKey = name => winTrim(name.toLowerCase()).normalize('NFC');

// Compare every ancestor, not just the leaf. An equivalent directory can have
// a different string length, and a child can imply a directory absent from a ZIP.
function siblingKeys(path, parent, entries) {
  const ancestors = parent.split('/').slice(0, -1).map(nameKey);
  const used = new Set();
  const dir = path.endsWith('/');
  next: for (const other of entries) {
    if (other === path || (dir && other.startsWith(path))) continue;
    let start = parent.length;
    if (!other.startsWith(parent)) {
      start = 0;
      for (const expected of ancestors) {
        const slash = other.indexOf('/', start);
        if (slash < 0 || nameKey(other.slice(start, slash)) !== expected) continue next;
        start = slash + 1;
      }
    }
    const end = other.indexOf('/', start);
    if (start < other.length) used.add(nameKey(other.slice(start, end < 0 ? other.length : end)));
  }
  return used;
}

function suggestName(path, rule, entries = []) {
  const input = baseName(path);
  let name = winTrim(input.normalize('NFC').replace(/[<>:"\\|?*\x00-\x1f]/gu, '-'));
  if (name.toLowerCase() === 'aux' && path.endsWith('/')) name = 'auxiliary';
  if (!name || isDevice(name)) name = 'file-' + (name || 'new');
  const extAt = name.lastIndexOf('.');
  const ext = extAt > 0 && !path.endsWith('/') && name.length - extAt < 15 ? name.slice(extAt) : '';
  let stem = ext ? name.slice(0, -ext.length) : name;
  if (rule === 'WIN_CHAR') stem = stem.replace(/-+$/u, '') || 'file';
  const shorten = rule === 'WIN_LENGTH' || rule === 'UTF8_SIZE' || rule === 'WIN_SEGMENT';
  let short = cutName(stem, shorten ? 30 : 180);
  if (shorten && short === stem) {
    const chars = [...stem];
    short = chars.slice(0, Math.max(1, Math.floor(chars.length / 2))).join('');
  }
  // A cut can turn CONabc into CON or expose a final dot or space.
  short = winTrim(short) || 'file';
  if (isDevice(short)) short = (shorten ? '_' : 'file-') + short;
  const parent = bare(path).slice(0, -input.length);
  const used = siblingKeys(path, parent, entries);
  let proposal = short + ext;
  let number = 2;
  if (proposal === input || /CLASH|ALIAS|_DIR/u.test(rule) || used.has(nameKey(proposal))) {
    do { proposal = short + '-' + number++ + ext; } while (used.has(nameKey(proposal)));
  }
  return rule === 'WIN_LENGTH' && proposal.length >= input.length ? '' : proposal;
}

// Only return a hypothetical list. No filesystem operations exist in this module.
function rehearse(entries, from, newName) {
  if (!isRelative(bare(from)) || !newName || !newName.isWellFormed() || /[\/\\]/u.test(newName)
      || badChar.test(newName) || /[ .]$/u.test(newName) || isDevice(newName)
      || newName.length > 255 || encoder.encode(newName).length > 255) {
    throw problem('Use one portable name without separators, reserved names or trailing dots and spaces.',
      '请填一个有效名称，不能含路径分隔符、保留名、末尾句点或空格，也不能超过长度限制。');
  }
  const dir = from.endsWith('/');
  const to = bare(from).slice(0, -baseName(from).length) + newName + (dir ? '/' : '');
  if (from === to) throw problem('Choose a different name.', '请输入不同的名称。');
  let affected = 0;
  const unchanged = new Set();
  const occupiedDirs = new Set();
  const change = path => dir ? path.startsWith(from) : path === from;
  for (const path of entries) {
    if (change(path)) continue;
    unchanged.add(path);
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) occupiedDirs.add(path.slice(0, i));
  }
  const paths = entries.map(path => {
    if (!change(path)) return path;
    const next = to + path.slice(from.length);
    if (unchanged.has(next) || (next.endsWith('/') ? unchanged.has(bare(next)) : occupiedDirs.has(next))) {
      throw problem('That name is occupied. No changes made.', '目标名称已被占用，本次未修改。');
    }
    for (let i = next.indexOf('/'); i >= 0; i = next.indexOf('/', i + 1)) {
      if (unchanged.has(next.slice(0, i))) throw problem('A file blocks that directory.', '目标目录被同名文件占用。');
    }
    affected++;
    return next;
  });
  if (!affected) throw problem('The source path is missing.', '未找到要改名的路径。');
  return { paths, step: { from, to, affected } };
}

// site/demos.mjs
// These are the only linkable examples. Never encode a user's file list or file
// name in a link. The interactive preview uses the same audit as the CLI.
const demos = {
  case: {
    entries: ['docs/guide.md', 'docs/Guide.md'], from: 'docs/Guide.md', name: 'Guide-2.md',
    part: ['g', 'G'], platform: 'Windows · macOS', rule: 'CASE_CLASH',
    status: ['文件名冲突', 'Case collision'],
    diagnosis: ['在不区分大小写的磁盘上，这两个文件会指向同一个位置。', 'Both names point to one location on a case-insensitive drive.']
  },
  device: {
    entries: ['assets/aux/icon.svg', 'assets/aux/font.otf'], from: 'assets/aux/', name: 'auxiliary',
    part: ['aux', 'aux'], platform: 'Windows', rule: 'WIN_DEVICE',
    status: ['目录名被系统保留', 'Reserved folder name'],
    diagnosis: ['Windows 把 AUX 当作设备名。把目录试改为 auxiliary，下面的两条路径都会更新。', 'AUX names a Windows device. Preview a folder rename to update both child paths.']
  },
  time: {
    entries: ['截图 14:30.png', '截图 14-30.png'], from: '截图 14:30.png', name: '截图 14-30-2.png',
    part: [':', '-'], platform: 'Windows', rule: 'WIN_CHAR',
    status: ['时间里的冒号', 'Colon in a timestamp'],
    diagnosis: ['Windows 文件名不能含半角冒号。换成短横线又会重名，加上 -2 就能保留两张图。', 'Windows filenames cannot contain a colon. A dash alone would reuse the second name. Add -2 to keep both screenshots.']
  },
  unicode: {
    entries: ['img/Caf\u00e9.svg', 'img/Cafe\u0301.svg'], from: 'img/Cafe\u0301.svg', name: 'Cafe-alt.svg',
    part: ['\u00e9', 'e\u0301'], platform: 'macOS', rule: 'NORM_CLASH',
    points: ['U+00E9', 'U+0065 + U+0301'],
    status: ['两种写法，同一个名字', 'Unicode collision'],
    diagnosis: ['一个 é 有两种编码方式。在按规范等价性比较文件名的磁盘上，它们会重合。', 'One accent, two spellings. A drive that compares canonical equivalents can treat these as one name.']
  }
};

function runDemo(key, preview = false) {
  const item = Object.hasOwn(demos, key) ? demos[key] : demos.case;
  const paths = preview ? rehearse(item.entries, item.from, item.name).paths : item.entries;
  return { item, paths, report: audit(paths) };
}

// site/landing.mjs
const byId = key => document.getElementById(key);
const zh = document.documentElement.lang.startsWith('zh');
const local = (cn, en) => zh ? cn : en;
const action = byId('preview'), share = byId('share'), message = byId('shareStatus');
const tabs = document.querySelectorAll('[data-case]');
let active = 'case', done = false, tip;

// Some in-app browsers preview a static JSON response instead of saving it.
// The normal href still works without JS and remains available for sharing.
byId('planDownload').onclick = event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = document.createElement('a');
  link.download = 'treeferry-notes-plan.json';
  link.href = URL.createObjectURL(new Blob([examplePlan], { type: 'application/json' }));
  event.preventDefault();
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};

function demoPath(path, part, points) {
  const line = document.createElement('code');
  const offset = path.indexOf(part, path.indexOf('/') + 1);
  const mark = document.createElement('mark');
  mark.textContent = part;
  line.append(path.slice(0, offset), mark, path.slice(offset + part.length));
  if (points) {
    const mini = document.createElement('small');
    mini.textContent = points;
    line.append(mini);
  }
  return line;
}
function show() {
  const { item, paths, report } = runDemo(active, done);
  const clean = report.findings.length === 0;
  byId('openExample').hash = local('zh-', 'en-') + active;
  byId('otherLanguage').hash = active;
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.case === active));
  byId('paths').replaceChildren(...paths.map((path, i) => {
    const changed = clean && item.entries[i] !== path;
    return demoPath(path, changed ? item.name : item.part[i], !changed && item.points?.[i]);
  }));
  document.querySelector('.panel').classList.toggle('resolved', clean);
  byId('result').textContent = clean ? local('冲突已消除', 'No conflict') : local(...item.status);
  byId('target').textContent = item.platform;
  byId('diagnosis').textContent = clean
    ? local('这两条示例路径已通过检查。实际改名时，记得更新引用它们的代码和链接。', 'Both sample paths pass. When you rename real files, update any code and links that refer to them.')
    : local(...item.diagnosis);
  action.textContent = clean ? local('还原示例', 'Reset example') : local('试改为 ', 'Try ') + item.name;
  message.hidden = true;
}
function fromLink() {
  const key = location.hash.slice(1);
  active = Object.hasOwn(demos, key) ? key : 'case';
  done = false;
  show();
}
for (const tab of tabs) tab.onclick = () => {
  active = tab.dataset.case;
  done = false;
  history.replaceState(null, '', '#' + active);
  show();
};
action.disabled = share.disabled = false;
action.onclick = () => { done = !done; show(); };
window.addEventListener('hashchange', fromLink);
fromLink();

async function copyValue(value, btn) {
  try {
    await navigator.clipboard.writeText(value);
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = local('已复制', 'Copied');
    setTimeout(() => { btn.disabled = false; btn.textContent = old; }, 1600);
  } catch {
    const block = btn === share ? message : byId('command');
    block.textContent = value;
    block.hidden = false;
    const range = document.createRange();
    range.selectNodeContents(block);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (btn === share) {
      clearTimeout(tip);
      tip = setTimeout(() => { message.hidden = true; }, 15000);
    }
  }
}
share.onclick = () => copyValue(document.querySelector('link[rel=canonical]').href + '#' + active, share);
byId('copy').onclick = () => copyValue(byId('command').textContent, byId('copy'));
})();
