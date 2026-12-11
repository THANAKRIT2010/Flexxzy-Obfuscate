'use strict';
// Shared opcode handlers for the mixed backend.
//
// Each Lua opcode gets ONE handler function in the generated runtime. Per-instruction
// operands (a, b, c, next pc, skip pc, jump target, child proto) are stored as plain data
// rows, so the output no longer repeats a full control-flow-flattened handler per instruction.
const { luaNumLit } = require('./vmgen.js');

function luaStrLit(data) {
  // Printable ASCII kept as-is; everything else as a 3-digit decimal escape so a following
  // digit can never be absorbed into the escape (e.g. "\1" followed by "2" would become "\12").
  const out = ['"'];
  for (let i = 0; i < data.length; i++) {
    const b = data.charCodeAt(i);
    if (b >= 32 && b <= 126 && b !== 34 && b !== 92) out.push(String.fromCharCode(b));
    else out.push('\\' + String(b).padStart(3, '0'));
  }
  out.push('"');
  return out.join('');
}

function constLit(c) {
  const [kind, val] = c;
  if (kind === 's') return luaStrLit(val);
  return luaNumLit(val);
}

// Every literal temporary name used inside generated bodies must be listed here, so that
// randomly generated identifiers can never collide with them.
const CPS_RESERVED_TEMPS = new Set([
  'M', 'Z', 'AG', 'RS', 'S', 'ST', 'GO', 'IT', 'T', 'o', 'kk', 'i', 'st', 'RET', 'USn', 'US',
  'CV', 'TV', 'Q', 'W', 'h', 'p1', 'p2', 'p3', 'p4', 'd', 'u', 'x', 'j',
]);

// Operands for one instruction: opcode, a, b, c, next pc, skip pc, jump target, child proto.
function instrSpec(fs, idx, rev, flat) {
  const [op, a, b, c] = fs.code[idx];
  const name = rev[op];
  let t = 0, p = 0;
  if (name === 'JMP' || name === 'FORPREP' || name === 'FORLOOP' || name === 'TFORLOOP') t = idx + 1 + b;
  if (name === 'CLOSURE') p = flat[b - 1].flat_index;
  return { name, a: a ?? 0, b: b ?? 0, c: c ?? 0, n: idx + 1, s: idx + 2, t, p };
}

// Body of the shared handler for one opcode. `n` maps logical names to generated identifiers.
// Operands are read from the names A, B, C, N (next pc), S (skip pc), T (target), P (proto);
// constants are read from the per-prototype table K. Returns: next pc, top (or a final-return tuple).
function handlerBody(name, n) {
  const { R, TP, O, VA, VN, US, K, A, B, C, N, S, T, P, ENV, PK, UP, MK, PR, UPV } = n;
  const next = `return ${N},${TP}`;
  const arith = { ADD: '+', SUB: '-', MUL: '*', DIV: '/', MOD: '%', POW: '^' };
  const cmp = { EQ: '==', LT: '<', LE: '<=' };
  if (name in arith) return `${R}[${A}]=${R}[${B}]${arith[name]}${R}[${C}]\n${next}`;
  if (name in cmp) return `local CV=${R}[${B}]${cmp[name]}${R}[${C}]\nif (${A}~=0)==CV then return ${S},${TP} end\n${next}`;
  switch (name) {
    case 'DECOY':
      return `local Q=(${TP}*${A}+${B})%65521\nlocal W=(Q*${C})%65537\nif W%2==0 then W=W+${A} end\n${next}`;
    case 'MOVE': return `${R}[${A}]=${R}[${B}]\n${next}`;
    case 'LOADK': return `${R}[${A}]=${K}[${B}]\n${next}`;
    case 'GETFIELD': return `${R}[${A}]=${R}[${B}][${K}[${C}]]\n${next}`;
    case 'SETFIELD': return `${R}[${B}][${K}[${C}]]=${R}[${A}]\n${next}`;
    case 'GETGLOBAL': return `${R}[${A}]=${ENV}[${K}[${B}]]\n${next}`;
    case 'SETGLOBAL': return `${ENV}[${K}[${B}]]=${R}[${A}]\n${next}`;
    case 'GETTABLE': return `${R}[${A}]=${R}[${B}][${R}[${C}]]\n${next}`;
    case 'SETTABLE': return `${R}[${B}][${R}[${C}]]=${R}[${A}]\n${next}`;
    case 'NEWTABLE': return `${R}[${A}]={}\n${next}`;
    case 'SETLIST':
      return `local M=${B}\nif ${B}==0 then M=${TP}-${A} end\n` +
        `for i=1,M do ${R}[${A}][i]=${R}[${A}+i] end\n${next}`;
    case 'CALL':
      return `local M=${B}-1\nif ${B}==0 then M=${TP}-${A} end\n` +
        `local AG={}\nfor i=1,M do AG[i]=${R}[${A}+i] end\n` +
        `local RS=${PK}(${R}[${A}](${UP}(AG,1,M)))\n` +
        `if ${C}==0 then local Z=RS.n for i=1,Z do ${R}[${A}+i-1]=RS[i] end return ${N},(${A}+Z-1)\n` +
        `elseif ${C}==1 then ${R}[${A}]=RS[1] return ${N},${TP}\n` +
        `else for i=1,${C}-1 do ${R}[${A}+i-1]=RS[i] end return ${N},${TP} end`;
    case 'SELF':
      return `${R}[${A}+1]=${R}[${B}]\n${R}[${A}]=${R}[${B}][${K}[${C}]]\n${next}`;
    case 'CONCAT':
      return `local RS=${R}[${B}]\nfor i=${B}+1,${C} do RS=RS..${R}[i] end\n${R}[${A}]=RS\n${next}`;
    case 'UNM': return `${R}[${A}]=-${R}[${B}]\n${next}`;
    case 'NOT': return `${R}[${A}]=not ${R}[${B}]\n${next}`;
    case 'LEN': return `${R}[${A}]=#${R}[${B}]\n${next}`;
    case 'JMP': return `return ${T},${TP}`;
    case 'TEST':
      return `local TV=${R}[${A}]~=nil and ${R}[${A}]~=false\n` +
        `if (${B}~=0)==TV then return ${S},${TP} end\n${next}`;
    case 'LOADBOOL':
      return `${R}[${A}]=(${B}~=0)\nif ${C}~=0 then return ${S},${TP} end\n${next}`;
    case 'LOADNIL': return `for i=${A},${A}+${B} do ${R}[i]=nil end\n${next}`;
    case 'FORPREP':
      return `local ST=${R}[${A}+2]\nif ST==0 then error("'for' step is zero") end\n` +
        `${R}[${A}+3]=${R}[${A}]\nreturn ${T},${TP}`;
    case 'FORLOOP':
      return `${R}[${A}]=${R}[${A}]+${R}[${A}+2]\nlocal ST=${R}[${A}+2]\nlocal GO\n` +
        `if ST>0 then GO=${R}[${A}]<=${R}[${A}+1] else GO=${R}[${A}]>=${R}[${A}+1] end\n` +
        `if GO then ${R}[${A}+3]=${R}[${A}] return ${T},${TP} end\n${next}`;
    case 'TFORCALL':
      return `local IT=${R}[${A}]\nlocal RS=${PK}(IT(${R}[${A}+1],${R}[${A}+2]))\n` +
        `for i=1,${C} do ${R}[${A}+2+i]=RS[i] end\n${next}`;
    case 'TFORLOOP':
      return `if ${R}[${A}+3]==nil then return ${T},${TP} end\n` +
        `${R}[${A}+2]=${R}[${A}+3]\n${next}`;
    case 'CLOSURE':
      return `local d=${UPV}[${P}]\nlocal USn={}\nlocal j=0\n` +
        `for instack,uidx in d:gmatch('(\\d+):(\\d+);') do j=j+1 uidx=tonumber(uidx) if tonumber(instack)==1 then USn[j]=${MK}(${O},${R},uidx) else USn[j]=${US}[uidx] end end\n` +
        `${R}[${A}]=function(...) return ${PR}[${P}](USn,...) end\n${next}`;
    case 'SETUPVAL':
      return `local o=${US}[${B}]\nif o.l then o.R[o.r]=${R}[${A}] else o.v=${R}[${A}] end\n${next}`;
    case 'GETUPVAL':
      return `local o=${US}[${B}]\nif o.l then ${R}[${A}]=o.R[o.r] else ${R}[${A}]=o.v end\n${next}`;
    case 'NILTO': return `for i=${TP}+1,${A}+${B}-1 do ${R}[i]=nil end\n${next}`;
    case 'VARARG':
      return `if ${C}==0 then for i=1,${VN} do ${R}[${A}+i-1]=${VA}[i] end return ${N},(${A}+${VN}-1) end\n` +
        `for i=1,${C}-1 do ${R}[${A}+i-1]=${VA}[i] end\n${next}`;
    case 'RETURN':
      return `local M=${B}-1\nif ${B}==0 then M=${TP}-${A}+1 end\n` +
        `for kk,o in pairs(${O}) do o.l=false o.v=o.R[o.r] end\n` +
        `local RET={n=M}\nfor i=1,M do RET[i]=${R}[${A}+i-1] end\n` +
        `return nil,${TP},true,RET`;
    case 'CLOSE':
      return `for kk,o in pairs(${O}) do if kk>=${A} then o.l=false o.v=o.R[o.r] ${O}[kk]=nil end end\n${next}`;
    case 'ITERPREP':
      return `local IT=${R}[${A}]\nif type(IT)~='function' then ${R}[${A}]=next ${R}[${A}+1]=IT ${R}[${A}+2]=nil end\n${next}`;
    default:
      throw new Error(`unhandled opcode ${name}`);
  }
}

module.exports = { handlerBody, instrSpec, constLit, luaStrLit, CPS_RESERVED_TEMPS };
