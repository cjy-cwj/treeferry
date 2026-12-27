(() => {
'use strict';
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

// site/lessons.mjs
// A lesson is a fixed, public path list. Each attempt starts from that list,
// including when the visitor changes their mind or follows a shared link.
const longFile = n => '图'.repeat(n) + '.txt';
const previous = ['交接/清单.txt', '交接/封面?.txt'];
const rename = (from, name) => paths => rehearse(paths, from, name).paths;

const lessons = {
  folder: {
    name: ['文件与目录', 'File or folder'],
    question: ['哪种改法能同时保留这两份文件？', 'Which name keeps both files?'],
    prompt: ['cover 是一个没有扩展名的文件。图标却需要同一位置有个 cover 文件夹。试着改文件夹名，让两份文件在不区分大小写的磁盘上也能共存。',
      'The first cover is a file with no extension. The icon needs a folder in the same place. Try a folder name that works even on a case-insensitive drive.'],
    paths: ['cover', 'cover/icon.svg'],
    choices: [
      {
        title: ['把 cover/ 改成 Cover/', 'Rename cover/ to Cover/'],
        apply: rename('cover/', 'Cover'),
        why: ['只改首字母大小写，在不区分大小写的磁盘上，Cover 和 cover 仍指向同一个位置。', 'Changing the first letter to uppercase still leaves both names pointing to the same place on a case-insensitive drive.']
      },
      {
        title: ['把 cover/ 改成 covers/', 'Rename cover/ to covers/'],
        apply: rename('cover/', 'covers'),
        why: ['cover 仍是文件，图标移到了 covers/ 下。整理实际资料时，记得把网页或文档里的图片地址一起更新。', 'The file stays at cover. The icon now has its own folder, covers/. Update any image links when renaming a real folder.']
      }
    ]
  },
  bytes: {
    name: ['文件名长度', 'Name length'],
    question: ['只多了一个字节，该缩短哪里？', 'One byte over. What should you shorten?'],
    prompt: ['这个文件名用了 84 个“图”，再加 .txt。按 UTF-8 算，每个“图”占 3 字节。假设磁盘上每一级名称最多用 255 字节。',
      'The filename contains 84 copies of 图 followed by .txt. Each 图 takes three UTF-8 bytes. Assume a limit of 255 bytes per name.'],
    paths: ['archive/' + longFile(84)],
    choices: [
      {
        title: ['从文件名中去掉一个“图”', 'Remove one 图 from the filename'],
        apply: rename('archive/' + longFile(84), longFile(83)),
        why: ['83 × 3 + 4 = 253，连扩展名也能放下。换用其他文字、扩展名或磁盘时，需要重新计算。', '83 × 3 + 4 = 253 bytes, including the extension. The cutoff depends on the characters, extension and destination filesystem.']
      },
      {
        title: ['把 archive/ 缩短为 a/', 'Shorten archive/ to a/'],
        apply: rename('archive/', 'a'),
        why: ['整条路径短了，最后一级文件名还是 84 × 3 + 4 = 256 字节。这里限制的是每一级名称的长度。', 'The full path is shorter, but the last component still takes 84 × 3 + 4 = 256 bytes. This limit applies to each name separately.']
      }
    ]
  },
  duplicate: {
    name: ['重复条目', 'Duplicates'],
    question: ['两条路径完全相同，怎么保留两份？', 'Same path twice. How can you keep both?'],
    prompt: ['压缩包清单里有两条同名记录。只看路径判断不了内容是否相同，也不知道哪一份更新。先保留原包。',
      'The ZIP lists the same path twice. Names alone cannot tell you if the contents match or which copy is newer. Keep the original archive.'],
    paths: ['说明.txt', '说明.txt'],
    choices: [
      {
        title: ['给这条路径统一加上 -2', 'Add -2 to every matching name'],
        apply: rename('说明.txt', '说明-2.txt'),
        why: ['按路径试改会同时命中两条记录。现在两份都叫“说明-2.txt”，还是分不开。', 'A path-based rename changes both entries. Now both are called 说明-2.txt, so the same collision remains.']
      },
      {
        title: ['核实原件后分目录打包', 'Verify the originals and use separate folders'],
        // This models a repack by the sender, never a disambiguation by index.
        apply: () => ['第一版/说明.txt', '第二版/说明.txt'],
        why: ['这是发送方核实两份原件后重新打包的示例。只有 ZIP 又分不清来源时，请对方分别导出，别让同名文件互相覆盖。', 'This models a sender who checked the originals and repacked them. If all you have is the ZIP, ask for separate exports before risking an overwrite.']
      }
    ]
  },
  compare: {
    name: ['新旧对比', 'Two versions'],
    question: ['多了一份文件，新增了几项命名问题？', 'One more file. How many new issues?'],
    prompt: ['旧版有清单和封面。新版保留这两条路径，又加了签收文件。试试哪种检查能单独找出这次引入的问题。',
      'The earlier list has a checklist and a cover. The new list keeps both paths and adds a receipt. Which check isolates newly introduced issues?'],
    base: previous,
    paths: [...previous, '交接/签收.txt'],
    choices: [
      {
        title: ['对比旧版，只看新增问题', 'Compare with the earlier list'],
        delta: true,
        why: ['签收文件的名字没有问题。封面里的半角问号两版都有，已从新增问题中扣除。交接时还要核对文件内容。', 'The new receipt has a valid name. The question mark in the cover filename was already there, so it is excluded from the new findings. Check file contents separately.']
      },
      {
        title: ['单独检查新版所有路径', 'Check the new list on its own'],
        why: ['半角问号不适用于 Windows 文件名。检查整份清单会报告它，但旧版中也有这个问号。再试试对比。', 'The question mark is invalid in a Windows filename. A full check reports it, even though the old list had the same issue. Try the comparison.']
      }
    ]
  }
};

const lessonKeys = Object.keys(lessons);
function lessonKey(input) {
  return typeof input === 'string' && Object.hasOwn(lessons, input) ? input : lessonKeys[0];
}

function attempt(input, index = -1) {
  const key = lessonKey(input);
  const item = lessons[key];
  const choice = Number.isInteger(index) && index >= 0 && index < item.choices.length ? item.choices[index] : null;
  const paths = choice?.apply ? choice.apply(item.paths) : [...item.paths];
  const full = audit(paths);
  const report = choice?.delta ? compare(full, audit(item.base)) : full;
  const bytes = key === 'bytes' ? new TextEncoder().encode(paths[0].split('/').at(-1)).length : null;
  return { key, item, choice, paths, full, report, bytes, solved: !!choice && report.findings.length === 0 };
}

function listText(paths) {
  return paths.join('\n') + '\n';
}

// site/practice.mjs
const byId = id => document.getElementById(id);
const zh = document.documentElement.lang.startsWith('zh');
const local = (cn, en) => zh ? cn : en;
const answers = new Map();
const keys = lessonKeys;
let current;
let copyRequest = 0;

function el(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function pick(key, moveFocus = true) {
  if (location.hash !== '#' + key) history.pushState(null, '', '#' + key);
  show(key, moveFocus);
}

const switches = keys.map((key, index) => {
  const button = el('button', '');
  button.type = 'button';
  button.append(el('span', '0' + (index + 1)), local(...lessons[key].name));
  button.onclick = () => pick(key, false);
  byId('switcher').append(button);
  return button;
});

function show(key, moveFocus) {
  const item = lessons[key];
  const pos = keys.indexOf(key) + 1;
  byId('question').textContent = local(...item.question);
  byId('position').textContent = local('第 ' + pos + ' 题', 'Puzzle ' + pos) + '  /  ' + local(...item.name);
  byId('prompt').textContent = local(...item.prompt);
  byId('language').hash = key;
  byId('choices').replaceChildren(...item.choices.map((choice, index) => {
    const button = el('button', '');
    button.type = 'button';
    button.append(el('span', String.fromCharCode(65 + index)), local(...choice.title));
    button.onclick = () => {
      answers.set(key, index);
      update(key);
      byId('resultArea').scrollIntoView({ block: 'nearest' });
    };
    return button;
  }));
  byId('exercise').hidden = false;
  document.querySelector('.step').hidden = false;
  update(key);
  if (moveFocus) byId('question').focus();
}

function renderPath(path, index) {
  const { item, key } = current;
  const row = el('div', '');
  const changed = path !== item.paths[index];
  const added = item.base && !item.base.includes(path);
  const number = el('span', added ? '+' : String(index + 1).padStart(2, '0'));
  number.setAttribute('aria-hidden', 'true');
  const code = el('code', '');
  if (key === 'bytes') {
    const [folder, file] = path.split('/');
    code.append(folder + '/', el('mark', file));
  } else if (key === 'compare' && path.includes('?')) {
    const [before, after] = path.split('?');
    code.append(before, el('mark', '?'), after);
  } else if (key === 'folder') {
    const [first, last] = path.split('/');
    code.append(el('mark', first), last ? '/' + last : '');
  } else {
    code.textContent = path;
  }
  if (changed || added) row.className = 'changed';
  row.append(number, code);
  if (added) row.append(el('small', local('新增', 'Added')));
  return row;
}

function update(key) {
  current = attempt(key, answers.get(key));
  const { item, choice, paths, report, solved, bytes } = current;
  clearCopy();
  const solvedKeys = new Set([...answers].filter(([id, option]) => attempt(id, option).solved).map(([id]) => id));
  const complete = solvedKeys.size;
  for (const [i, tab] of switches.entries()) {
    const done = solvedKeys.has(keys[i]);
    tab.setAttribute('aria-pressed', String(keys[i] === key));
    tab.classList.toggle('done', done);
    tab.firstElementChild.textContent = done ? '✓' : '0' + (i + 1);
  }
  byId('progress').textContent = local('已解答 ' + complete + ' / ' + keys.length, complete + ' / ' + keys.length + ' solved');
  byId('nextLesson').textContent = complete === keys.length
    ? local('重新练习 ↺', 'Start over ↺')
    : local('下一题 →', 'Next puzzle →');
  byId('nextLesson').onclick = () => {
    if (complete === keys.length) {
      answers.clear();
      return pick(keys[0]);
    }
    const start = keys.indexOf(key);
    const rest = [...keys.slice(start + 1), ...keys.slice(0, start)];
    pick(rest.find(k => !solvedKeys.has(k)) ?? rest[0]);
  };
  for (const [i, button] of [...byId('choices').children].entries()) {
    button.setAttribute('aria-pressed', String(choice === item.choices[i]));
  }
  byId('listTitle').textContent = item.base
    ? local('旧版 ' + item.base.length + ' 条 → 新版 ' + paths.length + ' 条', item.base.length + ' earlier → ' + paths.length + ' now')
    : choice ? local('试改后的路径', 'Preview') : local('原始路径', 'Original paths');
  byId('list').replaceChildren(...paths.map(renderPath));
  byId('reset').disabled = !choice;
  byId('reset').onclick = () => {
    answers.delete(key);
    update(key);
    byId('choices').firstElementChild.focus({ preventScroll: true });
  };
  const delta = report.comparison;
  let state = solved ? local('通过检查', 'All clear') : local('发现一项问题', 'One issue');
  if (delta) state = local('新增 ' + report.findings.length + ' 项，原有 ' + delta.ignored + ' 项',
    report.findings.length + ' new · ' + delta.ignored + ' existing');
  if (bytes !== null) state = bytes + ' / 255 ' + local('字节', 'bytes');
  if (report.findings[0]?.copies) state = local('同一路径出现 ' + report.findings[0].copies + ' 次', report.findings[0].copies + ' copies of one path');
  byId('resultArea').classList.toggle('solved', solved);
  byId('status').textContent = state;
  byId('rule').textContent = report.findings[0]?.rule ?? (delta ? local('仅看新增', 'New only') : '✓');
  byId('why').textContent = choice ? local(...choice.why) : local('选一种做法，看看检查结果怎么变。', 'Pick an option to see what changes.');
  byId('saveList').textContent = (item.base ? local('新版清单', 'New list') : local('下载清单', 'Save list')) + ' ↓';
  byId('saveBase').hidden = !item.base;
}

function clearCopy() {
  copyRequest++;
  byId('copyInfo').textContent = '';
  byId('fallback').hidden = true;
  byId('fallback').value = '';
}
async function copySample(value, source) {
  clearCopy();
  const request = copyRequest;
  try {
    await navigator.clipboard.writeText(value);
    if (request === copyRequest) byId('copyInfo').textContent = local('已复制', 'Copied');
  } catch {
    if (request !== copyRequest) return;
    const box = byId('fallback');
    box.hidden = false;
    box.value = value;
    box.setAttribute('aria-label', source.textContent);
    byId('copyInfo').textContent = local('请在下方手动复制', 'Copy the text below');
    box.focus();
    box.select();
  }
}

function save(paths, suffix) {
  const link = document.createElement('a');
  link.download = 'treeferry-' + current.key + '-' + suffix + '.txt';
  link.href = URL.createObjectURL(new Blob([listText(paths)], { type: 'text/plain;charset=utf-8' }));
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
byId('saveList').onclick = () => save(current.paths, current.item.base ? 'new' : current.choice ? 'preview' : 'original');
byId('saveBase').onclick = () => save(current.item.base, 'old');
byId('copyList').onclick = event => copySample(listText(current.paths), event.currentTarget);
byId('shareLesson').onclick = event => copySample(document.querySelector('link[rel=canonical]').href + '#' + current.key, event.currentTarget);

const openLink = () => show(lessonKey(location.hash.slice(1)), false);
window.addEventListener('hashchange', openLink);
openLink();
})();
