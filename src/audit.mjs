import { LIMITS, RULES, VERSION, problem } from './rules.mjs';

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

export function parseList(input) {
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

export function audit(entries, { prefix = 32 } = {}) {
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

export function countFindings(findings) {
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

export function wrapperPair(current, previous) {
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

export function compare(report, base, roots = null) {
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

export function suggestName(path, rule, entries = []) {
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
  if (proposal === input || /CLASH|ALIAS|_DIR|DUPLICATE/u.test(rule) || used.has(nameKey(proposal))) {
    do { proposal = short + '-' + number++ + ext; } while (used.has(nameKey(proposal)));
  }
  return rule === 'WIN_LENGTH' && proposal.length >= input.length ? '' : proposal;
}

export const canRenamePath = path => isRelative(bare(path)) && !path.endsWith('//');

// A path-only step still targets all matching names. An explicit entry is
// one-based in the original input order, which a rename never changes.
export function rehearse(entries, from, newName, entry) {
  if (!canRenamePath(from) || !newName || !newName.isWellFormed() || /[\/\\]/u.test(newName)
      || badChar.test(newName) || /[ .]$/u.test(newName) || isDevice(newName)
      || newName.length > 255 || encoder.encode(newName).length > 255) {
    throw problem('Use one portable name without separators, reserved names or trailing dots and spaces.',
      '请填一个有效名称，不能含路径分隔符、保留名、末尾句点或空格，也不能超过长度限制。');
  }
  const dir = from.endsWith('/');
  if (entry !== undefined && (dir || !Number.isSafeInteger(entry) || entry < 1 ||
      entry > entries.length || entries[entry - 1] !== from || entries.indexOf(from) === entries.lastIndexOf(from))) {
    throw problem('Choose a matching repeated file entry from the current list.',
      '请选择当前清单中与该文件同名的重复条目。');
  }
  const to = bare(from).slice(0, -baseName(from).length) + newName + (dir ? '/' : '');
  if (from === to) throw problem('Choose a different name.', '请输入不同的名称。');
  let affected = 0;
  const unchanged = new Set();
  const occupiedDirs = new Set();
  const change = (path, i) => dir ? path.startsWith(from) : path === from && (entry === undefined || i + 1 === entry);
  for (const [index, path] of entries.entries()) {
    if (change(path, index)) continue;
    unchanged.add(path);
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) occupiedDirs.add(path.slice(0, i));
  }
  const paths = entries.map((path, index) => {
    if (!change(path, index)) return path;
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
  const step = { from, to, affected };
  if (entry !== undefined) step.entry = entry;
  return { paths, step };
}
