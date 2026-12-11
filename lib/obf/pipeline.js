'use strict';
// Faithful JS port of core/pipeline.py's public obfuscate() entry point (the only one the
// CLI / website need — obfuscate_source, obfuscate_source_cps and obfuscate_stats are other
// backends the Python project also exposes but the default tool never calls).
const { Compiler, OPNAMES } = require('./compile.js');
const { applyBuildFlags } = require('./buildflags.js');
const { buildRuntimeMixed } = require('./vmgen_mixed.js');
const { shuffle } = require('./vmgen.js');
const { LuaSyntaxError } = require('./luaparse.js');
const { BuildFlagError } = require('./buildflags.js');

function randomOpmap() {
  const nums = [];
  for (let i = 1; i <= OPNAMES.length; i++) nums.push(i);
  shuffle(nums);
  const map = {};
  OPNAMES.forEach((name, i) => { map[name] = nums[i]; });
  return map;
}

const DEFAULT_MAX_CHARS = 6000000;
const PRESETS = { DEFAULT: [0.15, 0.05, 0.0], FAST: [0.0] };

function luaString(value) {
  let out = '"';
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 32 && c <= 126 && c !== 34 && c !== 92) out += String.fromCharCode(c);
    else if (c === 34 || c === 92) out += '\\' + String.fromCharCode(c);
    else out += '\\' + String(c).padStart(3, '0');
  }
  return out + '"';
}

// Dictionary substitution compressor. The generated wrapper intentionally uses loadstring.
function compressRuntime(source) {
  // Avoid quadratic dictionary scans on very large input; uncompressed output remains valid.
  if (source.length > 500000) return source;
  let packed = source;
  const dictionary = [];
  const tokens = Array.from({ length: 31 }, (_, i) => String.fromCharCode(i + 1));
  for (const token of tokens) {
    let best = null, bestGain = 0;
    for (let len = 24; len >= 8; len--) {
      const seen = new Map();
      for (let i = 0; i + len <= packed.length; i++) {
        const part = packed.slice(i, i + len);
        if (/^[\x01-\x1f]+$/.test(part)) continue;
        seen.set(part, (seen.get(part) || 0) + 1);
      }
      for (const [part, count] of seen) {
        const gain = (part.length - 1) * count - (part.length + 8);
        if (count > 1 && gain > bestGain) { best = part; bestGain = gain; }
      }
      if (best) break;
    }
    if (!best) break;
    packed = packed.split(best).join(token);
    dictionary.push([token, best]);
  }
  if (!dictionary.length) return source;
  // Tokens were introduced in order, and a later token's text may contain an earlier token, so
  // expansion must run newest-first. An array keeps that order (pairs() over a table does not).
  const entries = dictionary.slice().reverse().map(([k, v]) => `{${luaString(k)},${luaString(v)}}`).join(',');
  const wrapper = `local s=${luaString(packed)} local d={${entries}} for _,p in ipairs(d) do s=s:gsub(p[1],function() return p[2] end) end return assert(loadstring(s))()`;
  return wrapper.length < source.length ? wrapper : source;
}

// Throws LuaSyntaxError (parse error) or BuildFlagError (used FLE_OBFUSCATED as a name) on bad input.
function obfuscate(source, maxChars = DEFAULT_MAX_CHARS, preset = 'DEFAULT', options = {}) {
  if (typeof source !== 'string') throw new TypeError('source must be str');
  if (!source.trim()) throw new RangeError('Input source is empty');
  if (maxChars <= 0) throw new RangeError('max_chars must be positive');
  if (!Object.prototype.hasOwnProperty.call(PRESETS, preset)) {
    throw new RangeError(`unknown preset ${JSON.stringify(preset)}; choose one of ${Object.keys(PRESETS).sort()}`);
  }
  if (typeof options !== 'object' || options === null) throw new TypeError('options must be an object');
  // Default output is the executable VM wrapper (bytecode rows + dispatch loop + constants).
  // functionTableOnly is only a library/debug mode and must be requested explicitly.
  const settings = { intenseVM: false, compress: false, disableLineInfo: false, staticEnvironment: true, functionTableOnly: false, ...options };
  const opmap = randomOpmap();
  const comp = new Compiler(opmap);
  let main;
  try { main = comp.compileChunk(source, applyBuildFlags); }
  catch (error) {
    if (settings.disableLineInfo && error && typeof error.message === 'string') error.message = error.message.replace(/line \d+:? ?/gi, '');
    throw error;
  }
  const flat = comp.flatten(main);
  let out = '';
  for (const ratio of PRESETS[preset]) {
    out = buildRuntimeMixed(flat, opmap, { ...settings, decoyRatio: settings.intenseVM ? 1.0 : ratio });
    if (out.length <= maxChars) break;
  }
  if (out.length > maxChars) {
    throw new RangeError(`output is ${out.length} chars, exceeds max_chars ${maxChars}; split the source or raise max_chars`);
  }
  if (settings.compress) out = compressRuntime(out);
  if (settings.functionTableOnly) {
    if (!out.startsWith('return({') || !out.endsWith('})')) {
      throw new Error('internal: function-table output was not generated');
    }
  } else {
    if (!out.startsWith('return(function(...)') || !out.endsWith(')(...)')) {
      throw new Error('internal: executable VM wrapper was not generated');
    }
    // Guard against the earlier failure mode: the program's rows and dispatch loop must exist.
    // The executable output must carry the program's data, so it can never be smaller than the input.
    if (out.length <= source.length) {
      throw new Error('internal: VM output is smaller than the input; program data is missing');
    }
    if (!out.includes('while true do') || !/\[0[xXbB0-9a-fA-F_]*\]=/.test(out)) {
      throw new Error('internal: VM output is missing its instruction data');
    }
  }
  if (out.includes('\n') || out.includes('\r')) throw new Error('internal: output is not single-line');
  return out;
}

module.exports = { obfuscate, randomOpmap, compressRuntime, DEFAULT_MAX_CHARS, PRESETS, LuaSyntaxError, BuildFlagError };
