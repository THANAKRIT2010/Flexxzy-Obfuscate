'use strict';
// Mixed runtime backend. Each opcode has one shared, control-flow-flattened handler; every
// instruction is a data row {op, a, b, c, next, skip, target, proto} dispatched through it.
const { genNames, junkPreamble, junkFunctions, lit, secretsRandbelow, shuffle } = require('./vmgen.js');
const { handlerBody, instrSpec, constLit, CPS_RESERVED_TEMPS } = require('./vmgen_cps.js');
const { flattenHandler } = require('./protection.js');

const DEC_STRIDE = 7;
const DEFAULT_DECOY_RATIO = 1.0;

function encStr(data, key) {
  // hex-encode with additive key stream: (b + key + j*STRIDE) % 256
  let out = '';
  for (let j = 0; j < data.length; j++) {
    const b = data.charCodeAt(j);
    const v = (b + key + j * DEC_STRIDE) % 256;
    out += v.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

function decoderSrc(name, h, k, o, j, i) {
  return `local function ${name}(${h},${k}) local ${o}={} local ${j}=0 ` +
    `for ${i}=1,#${h},2 do ${o}[#${o}+1]=string.char((tonumber(string.sub(${h},${i},${i}+1),16)` +
    `-(${k}+${j}*${DEC_STRIDE}))%256) ${j}=${j}+1 end return table.concat(${o}) end`;
}


// Rewrites every plain integer literal in generated code into a randomly chosen notation.
// Each literal gets its own choice, so the same value looks different across the output.
// Lua 5.1 accepts decimal (with leading zeros) and hex (0x/0X, mixed case). Luau also accepts
// binary (0b/0B) and "_" digit separators, so those are only used when target is 'luau'.
// Strings, long brackets, identifiers and non-integer numbers (floats/exponents) are left alone.
const MAX_STYLED_INT = 2147483647;

function styleInteger(value, luau) {
  const forms = ['dec', 'hex'];
  if (luau) forms.push('bin', 'dec_us', 'hex_us');
  const form = forms[secretsRandbelow(forms.length)];
  const pad = (s, n) => '0'.repeat(n) + s;
  const randCase = (s) => s.split('').map((c) => (secretsRandbelow(2) ? c.toUpperCase() : c.toLowerCase())).join('');
  const group = (s, sep, size) => {
    const parts = [];
    for (let i = s.length; i > 0; i -= size) parts.unshift(s.slice(Math.max(0, i - size), i));
    return parts.join(sep);
  };
  switch (form) {
    case 'dec': return pad(String(value), secretsRandbelow(3));
    case 'hex': {
      const x = secretsRandbelow(2) ? 'x' : 'X';
      return '0' + x + pad(randCase(value.toString(16)), secretsRandbelow(2));
    }
    case 'bin': {
      const b = secretsRandbelow(2) ? 'b' : 'B';
      const bits = value.toString(2);
      return '0' + b + pad(secretsRandbelow(2) ? group(bits, '_', 4) : bits, 0);
    }
    case 'dec_us': return group(String(value), '_', 3);
    case 'hex_us': return '0x' + group(randCase(value.toString(16)), '_', 2);
    default: return String(value);
  }
}

function normalizeNumericLiterals(source, opts = {}) {
  const luau = opts.target !== 'lua51';
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];

    // Preserve quoted strings byte-for-byte; numeric-looking text inside strings is data.
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const start = i++;
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === quote) { i++; break; }
        i++;
      }
      out += source.slice(start, i);
      continue;
    }

    // Preserve Lua long-bracket strings.
    if (ch === '[') {
      const m = /^\[(=*)\[/.exec(source.slice(i));
      if (m) {
        const close = ']' + m[1] + ']';
        const end = source.indexOf(close, i + m[0].length);
        const stop = end < 0 ? source.length : end + close.length;
        out += source.slice(i, stop);
        i = stop;
        continue;
      }
    }

    // A numeric token that does not start inside an identifier.
    const prev = i > 0 ? source[i - 1] : '';
    if (/[0-9]/.test(ch) && !/[A-Za-z0-9_.]/.test(prev)) {
      const m = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+(\.[0-9]*)?([eE][+-]?[0-9]+)?)/.exec(source.slice(i));
      const token = m[0];
      const after = source[i + token.length] || '';
      const plainInt = /^[0-9]+$/.test(token) && !/[A-Za-z_.]/.test(after);
      if (plainInt && Number(token) <= MAX_STYLED_INT) {
        out += styleInteger(Number(token), luau);
      } else if (/^0[xX][0-9a-fA-F]+$/.test(token) && !/[A-Za-z0-9_.]/.test(after) &&
                 Number.parseInt(token.slice(2), 16) <= MAX_STYLED_INT) {
        out += styleInteger(Number.parseInt(token.slice(2), 16), luau);
      } else {
        out += token;
      }
      i += token.length;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

function buildRuntimeMixed(flat, opmap, options = {}) {
  const decoyRatio = options.intenseVM ? DEFAULT_DECOY_RATIO : (options.decoyRatio ?? 0.15);
  const staticEnvironment = options.staticEnvironment !== false;
  const intense = !!options.intenseVM;
  const rev = {};
  for (const name in opmap) rev[opmap[name]] = name;

  const pool = genNames(120, CPS_RESERVED_TEMPS);
  let pi = 0;
  const next = () => pool[pi++];
  // names shared by the whole runtime
  const [nENV, npk, nup, nmkup, nPR, nUPV, nHN, nSN, nKT] = [0, 0, 0, 0, 0, 0, 0, 0, 0].map(next);
  const [nok, nENV2, nDEC, dh, dk, dO, dj, di] = [0, 0, 0, 0, 0, 0, 0, 0].map(next);
  const [nic, nlk, ni3, nres2, nok2] = [0, 0, 0, 0, 0].map(next);
  const [nstate, nscratch] = [next(), next()];
  // handler parameters and operand names
  const [nR, nTP, nO, nVA, nVN, nUS, nK, nE] = [0, 0, 0, 0, 0, 0, 0, 0].map(next);
  const [nA, nB, nC, nN, nS, nT, nP] = [0, 0, 0, 0, 0, 0, 0].map(next);
  const nSt = next();

  const names = {
    R: nR, TP: nTP, O: nO, VA: nVA, VN: nVN, US: nUS, K: nK,
    A: nA, B: nB, C: nC, N: nN, S: nS, T: nT, P: nP,
    ENV: nENV, PK: npk, UP: nup, MK: nmkup, PR: nPR, UPV: nUPV,
  };

  const parts = [];
  parts.push(`local ${nENV}`);
  if (staticEnvironment) {
    parts.push(`local ${nok},${nENV}=pcall(getfenv)`);
    parts.push(`if not ${nok} then ${nENV}=setmetatable({},{__index=_G}) end`);
  } else {
    parts.push(`local ${nENV}=setmetatable({},{__index=function(_,k) local ok,e=pcall(getfenv) if ok and e then return e[k] end return _G[k] end,__newindex=function(_,k,v) local ok,e=pcall(getfenv) if ok and e then e[k]=v else _G[k]=v end end})`);
  }
  parts.push(
    `local ${npk}=table.pack or function(...) local T={} local n=select('#',...) ` +
    `for i=1,n do T[i]=select(i,...) end T.n=n return T end`
  );
  parts.push(`local ${nup}=table.unpack or unpack`);
  parts.push(
    `local function ${nmkup}(${nO},${nR},${nTP}) local o=${nO}[${nTP}] ` +
    `if not o then o={l=true,R=${nR},r=${nTP},v=nil} ${nO}[${nTP}]=o end return o end`
  );
  parts.push(decoderSrc(nDEC, dh, dk, dO, dj, di));
  parts.push('do');
  parts.push(` local ${nic}=iscclosure`);
  parts.push(` if type(${nic})=='function' then`);
  parts.push(`  local ${nlk}={pcall,type,setmetatable,rawget,tostring,error}`);
  parts.push(`  for ${ni3}=1,#${nlk} do`);
  parts.push(`   local ${nok2},${nres2}=pcall(${nic},${nlk}[${ni3}])`);
  parts.push(`   if ${nok2} and ${nres2}==false then error("integrity check failed") end`);
  parts.push('  end');
  parts.push(' end');
  parts.push('end');

  // Store upvalue descriptors as compact strings rather than nested numeric tables.
  // Format: "instack:index;instack:index;". The CLOSURE handler decodes each pair.
  // Stored as a flat numeric list {instack, index, instack, index, ...}; no text to parse at runtime.
  const upvData = flat.map((fs) => {
    const encoded = fs.upvals.map(([, instack, uidx]) => `${instack ? 1 : 0},${uidx}`).join(',');
    return `[${fs.flat_index}]={${encoded}}`;
  }).join(',');
  parts.push(`local ${nPR},${nUPV},${nHN}={},{${upvData}},{}`);

  const junkExcl = new Set([...pool]);
  parts.push('do');
  parts.push(junkPreamble(junkExcl));
  parts.push(junkFunctions(junkExcl));
  parts.push('end');

  // One shared handler per opcode, stored under a random token (no opcode numbers in the data).
  // Each row stores its operands offset by a per-row key k: field i is stored as value + (i+1)*k,
  // and the handler subtracts it back out. This keeps rows compact and hides operand values.
  const specsByFs = flat.map((fs) => fs.code.map((_, idx) => instrSpec(fs, idx, rev, flat)));
  const usedOps = new Set();
  for (const specs of specsByFs) for (const s of specs) usedOps.add(s.name);

  // Optional library-style output: return a table whose fields are named functions.
  // Each function receives the VM context explicitly, so the returned table is self-contained
  // as a handler library and does not depend on the old numeric opcode dispatch table.
  if (options.functionTableOnly) {
    const ops = [...usedOps];
    const fieldNames = genNames(ops.length, CPS_RESERVED_TEMPS);
    const entries = [];
    const argKeys = ['R', 'TP', 'O', 'VA', 'VN', 'US', 'K', 'E', 'St', 'ENV', 'PK', 'UP', 'MK', 'PR', 'UPV'];
    const argCount = argKeys.length;
    for (let oi = 0; oi < ops.length; oi++) {
      const localPool = genNames(argCount + 4, new Set([...CPS_RESERVED_TEMPS, ...fieldNames]));
      const args = localPool.slice(0, argCount);
      const [stateName, scratchName, operandN, operandS] = localPool.slice(argCount);
      const names = {};
      argKeys.forEach((key, i) => { names[key] = args[i]; });
      const [aName, bName, cName, tName, pName] = genNames(5, new Set([...CPS_RESERVED_TEMPS, ...fieldNames, ...localPool]));
      Object.assign(names, { A: aName, B: bName, C: cName, T: tName, P: pName, N: operandN, S: operandS });
      const body = handlerBody(ops[oi], names);
      const flattened = flattenHandler(body, stateName, scratchName, intense);
      const decode = `local ${aName},${bName},${cName},${tName},${pName}=` +
        `${args[7]}[2]-${args[7]}[7],${args[7]}[3]-2*${args[7]}[7],` +
        `${args[7]}[4]-3*${args[7]}[7],${args[7]}[5]-4*${args[7]}[7],${args[7]}[6]-5*${args[7]}[7] ` +
        `local ${operandN},${operandS}=${args[8]}+1,${args[8]}+2 `;
      entries.push(`${fieldNames[oi]}=function(${args.join(',')}) ${decode}${flattened} end`);
    }
    let tableSource = `return({${entries.join(',')}})`;
    tableSource = tableSource.trim().split(/\s+/).join(' ');
    tableSource = normalizeNumericLiterals(tableSource, { target: options.target });
    return tableSource;
  }

  if (usedOps.size > 8000) throw new Error('too many opcodes for the token range');
  const tokens = new Set();
  const newToken = () => {
    for (;;) {
      const t = secretsRandbelow(9000) + 1000;
      if (!tokens.has(t)) { tokens.add(t); return t; }
    }
  };
  // stored operands; next/skip pcs are derived from the state index, so they are not stored
  const FIELDS = [nA, nB, nC, nT, nP];
  const tokenFor = new Map();
  const emitHandler = (tok, body) => {
    const fnBody = flattenHandler(body, nstate, nscratch, intense);
    const values = FIELDS.map((_, i) => `${nE}[${i + 2}]-${i + 1}*${nE}[7]`).join(',');
    parts.push(
      `${nHN}[${tok}]=function(${nR},${nTP},${nO},${nVA},${nVN},${nUS},${nK},${nE},${nSt})\n` +
      `local ${FIELDS.join(',')}=${values}\n` +
      `local ${nN},${nS}=${nSt}+1,${nSt}+2\n${fnBody}\nend`
    );
  };
  for (const name of usedOps) {
    const tok = newToken();
    tokenFor.set(name, tok);
    emitHandler(tok, handlerBody(name, names));
  }

  flat.forEach((fs, fi) => {
    const specs = specsByFs[fi];
    const kEntries = [];
    fs.consts.forEach(([kind, val], i0) => {
      const ci = i0 + 1;
      if (kind === 's') {
        const key = secretsRandbelow(256);
        kEntries.push(`[${ci}]=${nDEC}("${encStr(val, key)}",${key})`);
      } else {
        kEntries.push(`[${ci}]=${constLit([kind, val])}`);
      }
    });

    const rowFor = (tok, vals) => {
      const k = secretsRandbelow(9) + 1;
      const enc = vals.map((v, i) => v + (i + 1) * k);
      return `{${tok},${enc.join(',')},${k}}`;
    };
    const entries = specs.map((s, idx) =>
      `[${lit(idx)}]=${rowFor(tokenFor.get(s.name), [s.a, s.b, s.c, s.t, s.p])}`
    );

    const nDecoys = Math.round(fs.code.length * decoyRatio);
    const usedKeys = new Set();
    const keyPoolSize = Math.max(900000, nDecoys * 2 + 10);
    for (let d = 0; d < nDecoys; d++) {
      let dkey;
      for (;;) {
        dkey = -(secretsRandbelow(keyPoolSize) + 1);
        if (!usedKeys.has(dkey)) { usedKeys.add(dkey); break; }
      }
      const vals = FIELDS.map(() => secretsRandbelow(65000) + 2);
      // Decoy rows reuse real opcode tokens, so they look the same as genuine rows.
      const realTokens = [...tokenFor.values()];
      entries.push(`[${dkey}]=${rowFor(realTokens[secretsRandbelow(realTokens.length)], vals)}`);
    }
    shuffle(entries);

    parts.push('do');
    parts.push(`local ${nSN}={${entries.join(',')}}`);
    parts.push(`local ${nKT}={${kEntries.join(',')}}`);
    parts.push(
      `${nPR}[${fs.flat_index}]=function(${nUS},...)\n` +
      ` local ${nR}={}\n local ${nO}={}\n local ${nVA}={...}\n` +
      ` local ${nVN}=select('#',...)\n` +
      ` for i=1,${fs.nparams} do ${nR}[i-1]=${nVA}[i] end\n` +
      ` local ${nTP}=0\n local st=0\n` +
      ` while true do\n` +
      `  local h=${nSN}[st]\n` +
      `  local p1,p2,p3,p4=${nHN}[h[1]](${nR},${nTP},${nO},${nVA},${nVN},${nUS},${nKT},h,st)\n` +
      `  if p3 then return ${nup}(p4,1,p4.n) end\n` +
      `  st,${nTP}=p1,p2\n` +
      ` end\n` +
      `end`
    );
    parts.push('end');
  });

  const mainIdx = flat[flat.length - 1].flat_index;
  const bodySrc = parts.join('\n');
  let src = `return(function(...)\n${bodySrc}\nreturn ${nPR}[${mainIdx}]({},...)\nend)(...)\n`;
  src = src.trim().split(/\s+/).join(' ');
  src = normalizeNumericLiterals(src, { target: options.target });
  if (src.includes('@')) throw new Error('internal: unexpected @ in generated source');
  return src;
}

module.exports = { buildRuntimeMixed, encStr, decoderSrc, normalizeNumericLiterals, DEC_STRIDE, DEFAULT_DECOY_RATIO };
