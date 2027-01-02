/**
 * `qelos sdk` help, read from the installed SDK so it lists what this version can really call.
 * Names come from the SDK objects; types and optional markers from its `.d.ts` files.
 * Nothing here signs in or calls the network.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';
import { flattenTokens, parseArg, looksLikeJson } from './parse-value.mjs';

/** Methods that only build another SDK object, so help may call them to look inside. */
const FACTORIES = new Set(['entities', 'entitiesOf']);

/** Client state that a one-off command cannot use, and internals that are private in TypeScript. */
const HIDDEN = new Set([
  'impersonateUser', 'clearImpersonation', 'setWorkspace', 'setCustomHeader', 'removeCustomHeader',
  'chatSdk',
]);

const isNamespace = (value) =>
  value !== null && typeof value === 'object' && ![Object, Array, Map, undefined].includes(value.constructor);

/** The classes of an SDK object, stopping at BaseSDK: its request helpers are not abilities. */
function classesOf(object) {
  const classes = [];
  for (let proto = Object.getPrototypeOf(object); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    if (proto.constructor.name === 'BaseSDK') break;
    classes.push(proto);
  }
  return classes;
}

/** The text between the bracket at `start` and its closing one. */
function enclosed(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i]) && --depth === 0) return text.slice(start + 1, i);
  }
  return '';
}

/** Splits a parameter list on its own commas, not the ones inside a type or a default value. */
function splitParams(list) {
  const params = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < list.length; i++) {
    const char = list[i];
    if ('([{<'.includes(char)) depth++;
    else if (')]}'.includes(char) || (char === '>' && list[i - 1] !== '=')) depth--;
    if (char === ',' && depth === 0) {
      params.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  return [...params, current].map((param) => param.trim()).filter(Boolean);
}

/** `{ ClassName: { method: params } }` from every declaration file under `dir`. */
export function readDeclarations(dir, classes = {}) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'cjs') readDeclarations(path, classes);
      continue;
    }
    if (!entry.name.endsWith('.d.ts')) continue;
    const source = readFileSync(path, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, name, body] of source.matchAll(/\bclass (\w+)[^\n]*\{\n([\s\S]*?)\n\}/g)) {
      classes[name] = {};
      // an overloaded method keeps its last, most general, signature
      for (const match of body.matchAll(/^ {4}(\w+)(?:<.*>)?\(/gm)) {
        const list = enclosed(body, match.index + match[0].length - 1);
        classes[name][match[1]] = splitParams(list).map((param) => {
          // a destructured parameter has no name of its own: call it by what it is, options
          const destructured = /^\{[\s\S]*\}(\?)?\s*:\s*([\s\S]*)$/.exec(param);
          if (destructured) {
            return { name: 'options', optional: Boolean(destructured[1]), type: destructured[2].replace(/\s+/g, ' ') };
          }
          const [, rest, label, optional, type] = /^(\.\.\.)?(\w+)(\?)?\s*:?\s*([\s\S]*)$/.exec(param) ?? [, '', param, '', ''];
          return { name: `${rest ?? ''}${label}`, optional: Boolean(optional || rest), type: type.replace(/\s+/g, ' ') };
        });
      }
    }
  }
  return classes;
}

/** Parameter names from the function's own source, for a method with no declaration. */
function runtimeParams(method) {
  const source = method.toString();
  return splitParams(enclosed(source, source.indexOf('('))).map((param) => ({
    name: param.split('=')[0].trim(),
    optional: param.includes('=') || param.startsWith('...'),
    type: '',
  }));
}

function paramsOf(object, name, declarations) {
  for (const proto of classesOf(object)) {
    const declared = declarations[proto.constructor.name]?.[name];
    if (declared) return declared;
  }
  return runtimeParams(object[name]);
}

/** What an SDK object offers: its namespaces and its methods. */
function membersOf(object) {
  const namespaces = Object.keys(object).filter((key) => !HIDDEN.has(key) && isNamespace(object[key]));
  const methods = classesOf(object).flatMap((proto) =>
    Object.getOwnPropertyNames(proto).filter((key) =>
      key !== 'constructor' && !HIDDEN.has(key) && typeof Object.getOwnPropertyDescriptor(proto, key).value === 'function'));
  return { namespaces: namespaces.sort(), methods: [...new Set(methods)] };
}

/**
 * Where a path leads: a namespace to list, a method to describe, or a name that does not exist.
 * @param {object} sdk
 * @param {string[]} rawTokens
 */
export function resolvePath(sdk, rawTokens) {
  const tokens = flattenTokens(rawTokens).filter((token) => !looksLikeJson(token));
  const path = [];
  let current = sdk;

  for (let index = 0; index < tokens.length; index++) {
    const key = tokens[index];
    const member = current[key];
    if (member === undefined) return { kind: 'unknown', object: current, path, key };
    path.push(key);

    if (isNamespace(member)) {
      current = member;
    } else if (typeof member !== 'function') {
      return { kind: 'unknown', object: current, path: path.slice(0, -1), key };
    } else if (FACTORIES.has(key) && index + 1 < tokens.length) {
      current = member.call(current, parseArg(tokens[++index]));
      path.push(tokens[index]);
    } else {
      return { kind: 'method', object: current, path, key, args: tokens.slice(index + 1) };
    }
  }

  return { kind: 'namespace', object: current, path };
}

const command = (...parts) => ['qelos sdk', ...parts].join(' ');

const placeholder = ({ name, optional }) => (optional ? `[${name}]` : `<${name}>`);

function formatNamespace({ object, path }, declarations) {
  const { namespaces, methods } = membersOf(object);
  const lines = [`Usage: ${command(...path, '<name>')}`];
  if (namespaces.length) {
    lines.push('', 'Groups:', ...namespaces.map((name) => `  ${name}`));
  }
  if (methods.length) {
    lines.push('', 'Methods:', ...methods.map((name) =>
      `  ${[name, ...paramsOf(object, name, declarations).map(placeholder)].join(' ')}`));
  }
  lines.push('', `Run \`${command(...path, '<name>', '--help')}\` for details.`);
  if (!path.length) {
    lines.push(
      '',
      'Options:',
      '  --compact  Print JSON without pretty formatting',
      '',
      'Examples:',
      '  qelos sdk workspaces getList',
      '  qelos sdk blueprints entitiesOf todo create \'{"title":"Buy milk"}\'',
      '  cat query.json | qelos sdk users getList',
    );
  }
  return lines.join('\n');
}

function formatMethod({ object, path, key }, declarations) {
  const params = paramsOf(object, key, declarations);
  const lines = [`Usage: ${command(...path, ...params.map(placeholder))}`, ''];
  if (params.length) {
    const width = Math.max(...params.map((param) => param.name.length));
    lines.push('Arguments, in this order:', ...params.map(({ name, optional, type }) =>
      `  ${name.padEnd(width)}  ${optional ? 'optional' : 'required'}  ${type}`.trimEnd()));
    lines.push('', 'Pass objects and arrays as quoted JSON.');
  } else {
    lines.push('Takes no arguments.');
  }
  if (FACTORIES.has(key)) {
    lines.push('', `To list what it returns: ${command(...path, ...params.map(placeholder), '--help')}`);
  }
  return lines.join('\n');
}

const singular = (name) => name.toLowerCase().replace(/s$/, '');

function formatUnknown({ object, path, key }, declarations) {
  const { namespaces, methods } = membersOf(object);
  const close = [...namespaces, ...methods].find((name) => singular(name) === singular(key));
  const hint = close ? ` Did you mean "${close}"?` : '';
  return `Unknown SDK member "${key}".${hint}\n\n${formatNamespace({ object, path }, declarations)}`;
}

/** The help text for a resolved path. */
export function formatHelp(target, declarations = {}) {
  const format = { namespace: formatNamespace, method: formatMethod, unknown: formatUnknown }[target.kind];
  return format(target, declarations);
}

/** The installed administrator SDK, never signed in, with the declarations beside it. */
export async function loadSdkSurface() {
  const jiti = createJiti(import.meta.url);
  const { default: Sdk } = await jiti('@qelos/sdk/administrator');
  const dist = dirname(dirname(fileURLToPath(jiti.esmResolve('@qelos/sdk/administrator'))));
  return {
    sdk: new Sdk({ appUrl: 'http://localhost', extraQueryParams: () => ({}) }),
    declarations: readDeclarations(dist),
  };
}
