// Entries contain a title, a diagnosis and a suggested next step in each language.
export const VERSION = '0.6.0';
export const LIMITS = Object.freeze({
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

export const RULES = {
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
    ['Repeated entry', 'The exact same entry appears more than once. Archive tools may select different copies.', 'Keep the original. Give repeated files distinct names before extraction. Rebuild repeated directory entries at the source.'],
    ['条目重复', '清单里多次出现完全相同的路径，解压程序可能选用不同的副本。', '先保留原包。重复文件可以分别改名后再解压。重复目录需要回到源文件重新打包。']),
  RELATIVE: rule('error', all,
    ['Non-canonical relative path', 'A drive prefix, leading slash, empty part, dot segment, parent segment or NUL makes this path ambiguous.', 'Rebuild the list with relative paths separated by forward slashes. Inspect the source before extracting.'],
    ['路径格式异常', '路径中包含盘符、开头的斜杠、空段、点目录、上级目录或空字符。', '回到源文件确认路径，用正斜杠分隔的相对路径重新打包。'])
};

export function describe(code, lang = 'en') {
  const [title, why, fix] = RULES[code][lang === 'zh' ? 'zh' : 'en'];
  return { title, why, fix };
}

export function problem(en, zh) {
  const e = new Error(en);
  e.zh = zh;
  return e;
}

// Surface control, bidi and invisible suffix characters in text meant for humans.
export function displayPath(path) {
  return path.replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]| +(?=\/|$)/gu, ch =>
    ch[0] === ' ' ? '␠'.repeat(ch.length) : '\\u{' + ch.codePointAt(0).toString(16).toUpperCase() + '}');
}
