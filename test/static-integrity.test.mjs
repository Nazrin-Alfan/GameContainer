import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('../node_modules/esbuild');

const ROOT = path.resolve(import.meta.dirname, '..');

function walkFiles(dir, exts, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.includes(path.extname(ent.name))) {
      out.push(full);
    }
  }
  return out;
}

function collectPatternNames(node, set) {
  if (!node) return;
  if (node.type === 'Identifier') set.add(node.name);
  else if (node.type === 'AssignmentPattern') collectPatternNames(node.left, set);
  else if (node.type === 'RestElement') collectPatternNames(node.argument, set);
  else if (node.type === 'ArrayPattern') node.elements.forEach((e) => collectPatternNames(e, set));
  else if (node.type === 'ObjectPattern') {
    node.properties.forEach((p) => {
      if (p.type === 'RestElement') collectPatternNames(p.argument, set);
      else collectPatternNames(p.value, set);
    });
  }
}

function hoistDeclared(stmts, set) {
  for (const s of stmts || []) {
    if (!s) continue;
    if (s.type === 'VariableDeclaration') {
      for (const d of s.declarations) collectPatternNames(d.id, set);
    } else if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && s.id) {
      set.add(s.id.name);
    } else if (s.type === 'ImportDeclaration') {
      for (const sp of s.specifiers) set.add(sp.local.name);
    } else if (s.type === 'ExportNamedDeclaration' && s.declaration) {
      hoistDeclared([s.declaration], set);
    } else if (s.type === 'ExportDefaultDeclaration' && s.declaration) {
      if ((s.declaration.type === 'FunctionDeclaration' || s.declaration.type === 'ClassDeclaration') && s.declaration.id) {
        set.add(s.declaration.id.name);
      }
    }
  }
}

function findUndefinedRefs(ast, file, globals) {
  const undefs = [];
  const scopes = [new Set(globals)];
  hoistDeclared(ast.body, scopes[0]);

  function isDefined(name) {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      if (scopes[i].has(name)) return true;
    }
    return false;
  }

  function visit(node, parent, key) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, parent, key);
      return;
    }
    if (!node.type) return;

    if (node.type === 'Identifier') {
      if (parent) {
        if (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) return;
        if (parent.type === 'Property' && key === 'key' && !parent.computed) return;
        if (parent.type === 'MethodDefinition' && key === 'key' && !parent.computed) return;
        if (parent.type === 'PropertyDefinition' && key === 'key' && !parent.computed) return;
        if (parent.type === 'VariableDeclarator' && key === 'id') return;
        if (
          (parent.type === 'FunctionDeclaration' ||
            parent.type === 'FunctionExpression' ||
            parent.type === 'ClassDeclaration' ||
            parent.type === 'ClassExpression') &&
          key === 'id'
        ) {
          return;
        }
        if (
          parent.type === 'ImportSpecifier' ||
          parent.type === 'ImportDefaultSpecifier' ||
          parent.type === 'ImportNamespaceSpecifier' ||
          parent.type === 'ExportSpecifier'
        ) {
          return;
        }
        if (
          parent.type === 'LabeledStatement' ||
          parent.type === 'BreakStatement' ||
          parent.type === 'ContinueStatement' ||
          parent.type === 'ObjectPattern' ||
          parent.type === 'ArrayPattern' ||
          parent.type === 'RestElement'
        ) {
          return;
        }
        if (parent.type === 'AssignmentPattern' && key === 'left') return;
      }
      if (!isDefined(node.name)) {
        undefs.push({ file: path.relative(ROOT, file), name: node.name });
      }
      return;
    }

    if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      const sc = new Set();
      if (node.id) sc.add(node.id.name);
      scopes.push(sc);
      if (node.superClass) visit(node.superClass, node, 'superClass');
      visit(node.body, node, 'body');
      scopes.pop();
      return;
    }

    if (node.type === 'StaticBlock') {
      const sc = new Set();
      hoistDeclared(node.body, sc);
      scopes.push(sc);
      visit(node.body, node, 'body');
      scopes.pop();
      return;
    }

    if (node.type === 'BlockStatement') {
      const sc = new Set();
      hoistDeclared(node.body, sc);
      scopes.push(sc);
      visit(node.body, node, 'body');
      scopes.pop();
      return;
    }

    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      const sc = new Set();
      if (node.id) sc.add(node.id.name);
      for (const p of node.params || []) collectPatternNames(p, sc);
      if (node.body && node.body.type === 'BlockStatement') hoistDeclared(node.body.body, sc);
      scopes.push(sc);
      for (const p of node.params || []) {
        if (p.type === 'AssignmentPattern') visit(p.right, p, 'right');
      }
      if (node.body && node.body.type === 'BlockStatement') visit(node.body.body, node.body, 'body');
      else visit(node.body, node, 'body');
      scopes.pop();
      return;
    }

    if (node.type === 'CatchClause') {
      const sc = new Set();
      collectPatternNames(node.param, sc);
      if (node.body) hoistDeclared(node.body.body, sc);
      scopes.push(sc);
      visit(node.body.body, node.body, 'body');
      scopes.pop();
      return;
    }

    if (node.type === 'ForStatement' || node.type === 'ForInStatement' || node.type === 'ForOfStatement') {
      const sc = new Set();
      if (node.init && node.init.type === 'VariableDeclaration') {
        for (const d of node.init.declarations) collectPatternNames(d.id, sc);
      }
      if (node.left && node.left.type === 'VariableDeclaration') {
        for (const d of node.left.declarations) collectPatternNames(d.id, sc);
      }
      scopes.push(sc);
      for (const k of Object.keys(node)) {
        if (k === 'type' || k === 'start' || k === 'end') continue;
        visit(node[k], node, k);
      }
      scopes.pop();
      return;
    }

    if (node.type === 'VariableDeclarator') {
      visit(node.init, node, 'init');
      return;
    }

    if (node.type === 'Property' && parent && parent.type === 'ObjectPattern') {
      if (node.value.type === 'AssignmentPattern') visit(node.value.right, node.value, 'right');
      return;
    }

    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end') continue;
      visit(node[k], node, k);
    }
  }

  visit(ast.body, ast, 'body');
  return undefs;
}

test('src/**/*.{js,jsx} has zero undefined identifier references', async () => {
  const { parseAst } = await import('../node_modules/rollup/dist/es/parseAst.js');
  const BROWSER_GLOBALS = new Set([
    'window', 'document', 'navigator', 'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
    'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Math', 'Date', 'Number', 'String', 'Boolean',
    'Object', 'Array', 'Set', 'Map', 'WeakMap', 'WeakSet', 'Promise', 'Symbol', 'RegExp', 'Error', 'TypeError',
    'JSON', 'URL', 'URLSearchParams', 'Intl', 'Image', 'Audio', 'AudioContext', 'webkitAudioContext', 'AbortController',
    'fetch', 'getComputedStyle', 'HTMLElement', 'Element', 'Event', 'KeyboardEvent', 'MouseEvent', 'ResizeObserver',
    'IntersectionObserver', 'localStorage', 'sessionStorage', 'location', 'history', 'crypto', 'Uint8Array', 'Float32Array', 'Blob',
    'FileReader', 'FormData', 'atob', 'btoa', 'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent',
    'decodeURIComponent', 'undefined', 'NaN', 'Infinity', 'globalThis', 'arguments', 'React', 'queueMicrotask',
    'structuredClone', 'alert', 'confirm', 'prompt', 'MutationObserver', 'CustomEvent', 'DOMParser',
  ]);

  const files = walkFiles(path.join(ROOT, 'src'), ['.js', '.jsx']);
  const undefs = [];
  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const transformed = esbuild.transformSync(raw, {
      loader: file.endsWith('.jsx') ? 'jsx' : 'js',
      jsx: 'automatic',
      sourcefile: file,
    });
    const ast = parseAst(transformed.code);
    undefs.push(...findUndefinedRefs(ast, file, BROWSER_GLOBALS));
  }

  assert.deepEqual(undefs, []);
});

test('electron/*.js has zero undefined identifier references', async () => {
  const { parseAst } = await import('../node_modules/rollup/dist/es/parseAst.js');
  const NODE_GLOBALS = new Set([
    'require', 'module', 'exports', '__dirname', '__filename', 'process', 'Buffer', 'console',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
    'URL', 'URLSearchParams', 'fetch', 'Response', 'Request', 'Headers', 'AbortController', 'AbortSignal',
    'Math', 'Date', 'Number', 'String', 'Boolean', 'Object', 'Array', 'Set', 'Map', 'WeakMap', 'WeakSet',
    'Promise', 'Symbol', 'RegExp', 'Error', 'TypeError', 'RangeError', 'JSON', 'Intl', 'Uint8Array',
    'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent',
    'undefined', 'NaN', 'Infinity', 'globalThis', 'global', 'arguments', 'TextDecoder', 'TextEncoder',
    'structuredClone', 'queueMicrotask',
  ]);

  const files = walkFiles(path.join(ROOT, 'electron'), ['.js']);
  const undefs = [];
  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const ast = parseAst(raw);
    undefs.push(...findUndefinedRefs(ast, file, NODE_GLOBALS));
  }

  assert.deepEqual(undefs, []);
});

test('window.api methods, ipcMain.handle handlers, and event channels match across preload, main, and src', () => {
  const preloadSrc = fs.readFileSync(path.join(ROOT, 'electron', 'preload.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8');
  const electronAll = walkFiles(path.join(ROOT, 'electron'), ['.js'])
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');

  const preloadMethods = new Set([...preloadSrc.matchAll(/^\s*([a-zA-Z0-9_]+)\s*:/gm)].map((m) => m[1]));
  const preloadInvokes = [...preloadSrc.matchAll(/ipcRenderer\.invoke\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const preloadEvents = [...preloadSrc.matchAll(/subscribe\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const mainHandlers = new Set([...mainSrc.matchAll(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));

  const missingHandlers = preloadInvokes.filter((ch) => !mainHandlers.has(ch));
  assert.deepEqual(missingHandlers, [], `Missing ipcMain.handle for: ${missingHandlers.join(', ')}`);

  const missingEvents = preloadEvents.filter((ch) => !electronAll.includes(ch));
  assert.deepEqual(missingEvents, [], `Missing .send channel for: ${missingEvents.join(', ')}`);

  const srcFiles = walkFiles(path.join(ROOT, 'src'), ['.js', '.jsx']);
  const missingApiCalls = [];
  for (const f of srcFiles) {
    const code = fs.readFileSync(f, 'utf8');
    for (const m of code.matchAll(/window\.api(?:\?\.|\.)([a-zA-Z0-9_]+)/g)) {
      if (!preloadMethods.has(m[1])) {
        missingApiCalls.push(`${path.relative(ROOT, f)}:${m[1]}`);
      }
    }
  }
  assert.deepEqual(missingApiCalls, [], `Missing preload window.api methods: ${missingApiCalls.join(', ')}`);
});
