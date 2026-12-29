import { problem, LIMITS, VERSION } from './rules.mjs';
import { COPY_LIMITS } from './copy.mjs';

export const PLAN_BYTES = 8 * 1024 * 1024;
const invalidProposal = () => problem(
  'Select the original JSON rename plan saved for this ZIP under Reports & plans.',
  '请在「报告与方案」中保存试改方案，再选取这份 ZIP 对应的方案 JSON。'
);
const planTooLarge = () => problem(
  'The plan exceeds 8 MiB. Save a smaller set of changes or export Markdown.',
  '试改方案超过 8 MiB。请减少步骤或导出 Markdown。'
);
const differentZip = () => problem(
  'This plan belongs to a different ZIP. Select the original file, even if its name has changed.',
  '这份方案与当前 ZIP 的内容不一致。请选择出方案时的原包，原包文件名可以不同。'
);

// Explicit export or restore only. Ordinary scans still read just the ZIP
// directory. This detects an accidental change of input, not authorship.
export async function identifyZip(blob) {
  if (!blob || !Number.isSafeInteger(blob.size) || blob.size < 22) throw invalidProposal();
  if (blob.size > COPY_LIMITS.archive) throw problem(
    'Restorable plans support ZIPs up to 128 MiB. You can still export a report.',
    '可恢复方案支持不超过 128 MiB 的 ZIP。更大的压缩包仍可导出报告。'
  );
  if (!globalThis.crypto?.subtle) throw problem(
    'Cannot check this ZIP here. Open the offline page in a recent browser or use the HTTPS site.',
    '当前环境无法核对原包。请用新版浏览器打开离线页，或使用 HTTPS 版。'
  );
  const bytes = await blob.arrayBuffer();
  if (bytes.byteLength !== blob.size) throw differentZip();
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return { bytes: blob.size, sha256 };
}
function validateProposal(data) {
  const encodings = data?.zip?.legacyEncodings;
  const entries = data?.summary?.entries;
  if (data?.tool !== 'TreeFerry' || !Number.isInteger(data.prefix) || data.prefix < 0 || data.prefix > 259 ||
      !Number.isSafeInteger(entries) || entries < 1 || entries > LIMITS.entries ||
      !Array.isArray(encodings) || encodings.length > 2 || new Set(encodings).size !== encodings.length ||
      !encodings.every(x => ['cp437','utf8','gb18030'].includes(x)) ||
      !Array.isArray(data.plan) || !data.plan.length || data.plan.length > COPY_LIMITS.steps) throw invalidProposal();
  const plan = data.plan.map(step => {
    if (!step || ![step.from,step.to].every(s => typeof s === 'string' && s && s.length <= LIMITS.pathUnits && s.isWellFormed()) ||
        !Number.isInteger(step.affected) || step.affected < 1 || step.affected > entries) throw invalidProposal();
    const result = { from: step.from, to: step.to, affected: step.affected };
    if (Object.hasOwn(step, 'entry')) {
      if (!Number.isSafeInteger(step.entry) || step.entry < 1 || step.entry > entries || step.affected !== 1 ||
          step.from.endsWith('/') || step.to.endsWith('/')) throw invalidProposal();
      result.entry = step.entry;
    }
    return result;
  });
  const encoding = data.schema === 2 || data.schema === 3 ? data.zip.encoding : encodings.length === 1 ? encodings[0] : 'auto';
  if (!['auto','utf8','cp437','gb18030'].includes(encoding) ||
      encodings.some(value => encoding === 'auto' ? value === 'gb18030' : value !== encoding)) throw invalidProposal();
  return { expectedCount: entries, expectedEncodings: encodings, encoding, prefix: data.prefix, plan };
}
// Older readers must refuse a plan that would otherwise rename every copy.
const boundSchema = plan => plan.some(step => step.entry !== undefined) ? 3 : 2;
export async function bindProposal(report, blob, encoding) {
  const options = validateProposal(report);
  // Omit file names unrelated to these steps, comparison details and findings.
  // Restore recalculates every finding after replaying the validated steps.
  const plan = { tool: 'TreeFerry', version: VERSION, schema: boundSchema(options.plan), prefix: options.prefix,
    summary: { entries: options.expectedCount },
    zip: { encoding: encoding ?? options.encoding, legacyEncodings: options.expectedEncodings },
    plan: options.plan };
  validateProposal(plan);
  const sourceZip = await identifyZip(blob);
  const bound = { ...plan, sourceZip };
  const json = JSON.stringify(bound, null, 2) + '\n';
  if (new TextEncoder().encode(json).length > PLAN_BYTES) throw planTooLarge();
  return json;
}
export async function readProposal(file, blob, { allowLegacy = false } = {}) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1) throw invalidProposal();
  if (file.size > PLAN_BYTES) throw planTooLarge();
  let data;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) throw invalidProposal();
    data = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(bytes));
  } catch { throw invalidProposal(); }
  if (data?.schema === 1 && data.tool === 'TreeFerry' && !Object.hasOwn(data, 'sourceZip') && typeof data.version === 'string' &&
      !/^0\.[0-4]\.\d+$/u.test(data.version)) throw problem(
    'This is a report. Use Save rename plan in Reports & plans to create a restorable JSON file.',
    '这是检查报告。要恢复试改，请在「报告与方案」中选择「保存试改方案」。'
  );
  const result = validateProposal(data);
  if (data.schema === 1 && !Object.hasOwn(data, 'sourceZip')) {
    if (boundSchema(result.plan) !== 2) throw invalidProposal();
    if (typeof data.version !== 'string' || !/^0\.[0-4]\.\d+$/u.test(data.version)) throw invalidProposal();
    if (!allowLegacy) throw problem(
      'This older plan has no ZIP checksum. Review it on the original ZIP in the browser and save a new plan.',
      '旧方案没有原包校验值。请在浏览器中打开原 ZIP，逐步核对改名记录，再保存新方案。'
    );
    return { ...result, legacy: true };
  }
  const ref = data.sourceZip;
  if (data.schema !== boundSchema(result.plan) || !ref || !Number.isSafeInteger(ref.bytes) || ref.bytes < 22 ||
      typeof ref.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(ref.sha256)) throw invalidProposal();
  if (!blob || blob.size !== ref.bytes || (await identifyZip(blob)).sha256 !== ref.sha256) throw differentZip();
  return { ...result, legacy: false };
}
