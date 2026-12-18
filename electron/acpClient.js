const { spawn, execFileSync, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseLaunchArgs } = require('./utils');

const execFileAsync = promisify(execFile);
const ACP_CMD_CACHE_TTL_MS = 5 * 60 * 1000;
const resolvedAcpCommandCache = new Map();

const READ_SAFE_TOOL_KINDS = new Set(['read', 'search', 'fetch', 'think']);
const READ_SAFE_OTHER_DENY_RE =
  /\b(?:set_|unset_|close_|(?:write|edit|delete|remove|patch|modify|create|save|kill|terminate|install|uninstall|push|upload|apply)(?:\b|_))/i;
const READ_SAFE_OTHER_ALLOW_RE =
  /\b(?:inspect_|read_|list_|search_|find_|get_|procedure_|demangle_|trace_|compare_|evaluate_|resolve_|identify_|decode_|(?:open_binary|binary_overview|binary_session|analyze_function|analyze_swift|analyze_javascript|xrefs|view_file|grep|glob|rea)\b)/i;

const SHELL_WRITE_OR_DANGER_RE =
  /(?:>>?|Set-Content|Add-Content|Out-File|Remove-Item|New-Item|Move-Item|Copy-Item|Rename-Item|Stop-Process|Start-Process|Invoke-WebRequest|Invoke-RestMethod|WriteProcessMemory|fs\.write|unlink|rmSync|mkdirSync|execSync|\b(?:taskkill|kill|del|erase|rm|mv|cp|mkdir|rmdir|reg|regedit|curl|wget|iwr|irm|chmod|chown|spawn)\b|npm\s+install|git\s+(?:push|reset))/i;
const SHELL_READ_ALLOW_RE =
  /^\s*(?:Get-ChildItem|Get-Item|Get-Content|Get-Process|Get-FileHash|Format-Hex|Test-Path|Select-Object|Select-String|dir|type|where|rea|npx\s+-y\s+rea-agents|node\s+-e)\b/i;

function isReadSafeShellCommand(rawCmd = '') {
  const cmd = String(rawCmd || '').trim();
  if (!cmd || cmd.length > 600) return false;
  if (SHELL_WRITE_OR_DANGER_RE.test(cmd)) return false;
  return SHELL_READ_ALLOW_RE.test(cmd);
}

function isReadSafeToolCall(toolCall = {}) {
  const kind = String(toolCall?.kind || 'other').toLowerCase();
  if (READ_SAFE_TOOL_KINDS.has(kind)) return true;
  if (kind === 'execute') {
    const cmdLine = String(
      toolCall?.args?.CommandLine || toolCall?.rawInput?.CommandLine || toolCall?.title || ''
    );
    return isReadSafeShellCommand(cmdLine);
  }
  if (kind !== 'other' && kind !== 'mcp' && kind !== 'unknown' && kind !== '') return false;
  const label = `${String(toolCall?.name || '')} ${String(toolCall?.title || '')}`.toLowerCase();
  if (!label.trim() || READ_SAFE_OTHER_DENY_RE.test(label)) return false;
  return READ_SAFE_OTHER_ALLOW_RE.test(label);
}

function resolveAcpWinFallbacks(cmd) {
  if (cmd.toLowerCase() !== 'agy') return null;
  const winFallbacks = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Antigravity', 'bin', 'agy.cmd') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'bin', 'agy.cmd') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'antigravity', 'bin', 'agy.exe') : '',
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, '.local', 'bin', 'agy.exe') : '',
    process.env.APPDATA ? path.join(process.env.APPDATA, 'npm', 'agy.cmd') : '',
  ].filter(Boolean);
  for (const candidate of winFallbacks) {
    if (fs.existsSync(candidate)) {
      return {
        command: candidate,
        isBatch: /\.(cmd|bat)$/i.test(candidate),
        found: true,
      };
    }
  }
  return null;
}

function resolveAcpCommand(rawCommand = 'agy') {
  const cmd = String(rawCommand || 'agy').trim() || 'agy';
  const cacheKey = `${process.platform}|${cmd.toLowerCase()}`;
  const cached = resolvedAcpCommandCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return { ...cached.value };
  }

  const hasPathSep = cmd.includes('/') || cmd.includes('\\');

  if (hasPathSep) {
    const resolved = path.resolve(cmd);
    const exists = fs.existsSync(resolved);
    const res = {
      command: exists ? resolved : cmd,
      isBatch: /\.(cmd|bat)$/i.test(resolved),
      found: exists,
    };
    if (exists) resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: res });
    return res;
  }

  if (process.platform === 'win32') {
    try {
      const out = execFileSync('where.exe', [cmd], {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 3000,
      });
      const candidates = String(out || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && fs.existsSync(line));
      if (candidates.length > 0) {
        const preferred =
          candidates.find((c) => /\.exe$/i.test(c)) ||
          candidates.find((c) => /\.(cmd|bat)$/i.test(c)) ||
          candidates[0];
        const res = {
          command: preferred,
          isBatch: /\.(cmd|bat)$/i.test(preferred),
          found: true,
        };
        resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: res });
        return res;
      }
    } catch {
      // Fall through to standard Windows install locations
    }

    const fallback = resolveAcpWinFallbacks(cmd);
    if (fallback) {
      resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: fallback });
      return fallback;
    }

    return {
      command: cmd,
      isBatch: /\.(cmd|bat)$/i.test(cmd),
      found: false,
    };
  }

  try {
    const out = execFileSync('which', [cmd], {
      encoding: 'utf8',
      timeout: 3000,
    });
    const first = String(out || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (first) {
      const res = { command: first, isBatch: false, found: true };
      resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: res });
      return res;
    }
  } catch {
    // ignore lookup error
  }

  return { command: cmd, isBatch: false, found: false };
}

async function resolveAcpCommandAsync(rawCommand = 'agy') {
  const cmd = String(rawCommand || 'agy').trim() || 'agy';
  const cacheKey = `${process.platform}|${cmd.toLowerCase()}`;
  const cached = resolvedAcpCommandCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return { ...cached.value };
  }

  const hasPathSep = cmd.includes('/') || cmd.includes('\\');
  if (hasPathSep) {
    const resolved = path.resolve(cmd);
    const exists = fs.existsSync(resolved);
    const res = {
      command: exists ? resolved : cmd,
      isBatch: /\.(cmd|bat)$/i.test(resolved),
      found: exists,
    };
    if (exists) resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: res });
    return res;
  }

  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync('where.exe', [cmd], {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 3000,
      });
      const candidates = String(stdout || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && fs.existsSync(line));
      if (candidates.length > 0) {
        const preferred =
          candidates.find((c) => /\.exe$/i.test(c)) ||
          candidates.find((c) => /\.(cmd|bat)$/i.test(c)) ||
          candidates[0];
        const res = {
          command: preferred,
          isBatch: /\.(cmd|bat)$/i.test(preferred),
          found: true,
        };
        resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: res });
        return res;
      }
    } catch {
      // Fall through to standard Windows install locations
    }

    const fallback = resolveAcpWinFallbacks(cmd);
    if (fallback) {
      resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: fallback });
      return fallback;
    }

    return {
      command: cmd,
      isBatch: /\.(cmd|bat)$/i.test(cmd),
      found: false,
    };
  }

  try {
    const { stdout } = await execFileAsync('which', [cmd], {
      encoding: 'utf8',
      timeout: 3000,
    });
    const first = String(stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (first) {
      const res = { command: first, isBatch: false, found: true };
      resolvedAcpCommandCache.set(cacheKey, { expiresAt: Date.now() + ACP_CMD_CACHE_TTL_MS, value: res });
      return res;
    }
  } catch {
    // ignore lookup error
  }

  return { command: cmd, isBatch: false, found: false };
}

function extractAcpModels(sessionNewResult = {}) {
  const res = sessionNewResult && typeof sessionNewResult === 'object' ? sessionNewResult : {};
  const availableModels = [];
  const seenIds = new Set();

  const pushModel = (id, name, description = '') => {
    const cleanId = String(id || '').trim();
    if (!cleanId || seenIds.has(cleanId)) return;
    seenIds.add(cleanId);
    availableModels.push({
      id: cleanId,
      name: String(name || cleanId).trim() || cleanId,
      description: String(description || '').trim(),
    });
  };

  let modelConfigId = '';
  let currentModelId = '';

  const configOptions = Array.isArray(res.configOptions) ? res.configOptions : [];
  const modelOption = configOptions.find(
    (opt) => opt && typeof opt === 'object' && (opt.category === 'model' || opt.id === 'model')
  );

  if (modelOption) {
    modelConfigId = String(modelOption.id || 'model');
    currentModelId = String(modelOption.currentValue || '').trim();
    const items = Array.isArray(modelOption.options) ? modelOption.options : [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      if (Array.isArray(item.options)) {
        for (const sub of item.options) {
          if (sub && typeof sub === 'object') {
            pushModel(sub.value, sub.name || sub.value, sub.description);
          }
        }
      } else {
        pushModel(item.value, item.name || item.value, item.description);
      }
    }
  }

  const legacyModels = res.models && typeof res.models === 'object' ? res.models : null;
  if (legacyModels) {
    if (!currentModelId && legacyModels.currentModelId) {
      currentModelId = String(legacyModels.currentModelId).trim();
    }
    const legacyList = Array.isArray(legacyModels.availableModels) ? legacyModels.availableModels : [];
    for (const m of legacyList) {
      if (m && typeof m === 'object') {
        pushModel(m.modelId || m.id, m.name || m.modelId || m.id, m.description);
      }
    }
  }

  return {
    modelConfigId,
    currentModelId,
    availableModels,
    hasLegacyModels: Boolean(legacyModels),
  };
}

function formatAcpError(err, command = 'agy', stderrTail = '') {
  const rawMsg = String(err?.message || err || '').trim();
  const combined = `${rawMsg}\n${stderrTail || ''}`.trim();

  if (
    err?.code === 'ENOENT' ||
    /spawn .*ENOENT|not recognized|tidak ditemukan/i.test(rawMsg)
  ) {
    return `Perintah '${command}' tidak ditemukan di PATH Windows. Pastikan Antigravity CLI (agy) sudah terpasang, atau pilih file agy.exe di Pengaturan → AI Companion.`;
  }

  if (
    err?.rpcCode === -32000 ||
    /\b(auth(?:enticat(?:e|ion))?|login|unauthenticated|credential|sign.?in)\b/i.test(combined)
  ) {
    return "Antigravity CLI belum login. Klik 'Login Antigravity (agy acp --login)' di Pengaturan → AI Companion atau jalankan 'agy acp --login' di terminal.";
  }

  const stderrLines = String(stderrTail || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lastStderr = stderrLines.length > 0 ? stderrLines[stderrLines.length - 1] : '';

  if (rawMsg && lastStderr && !rawMsg.includes(lastStderr)) {
    return `${rawMsg} (${lastStderr.slice(0, 220)})`;
  }
  return rawMsg || lastStderr || 'Terjadi kesalahan saat berkomunikasi dengan Antigravity ACP.';
}

function normalizeAcpArgs(rawArgs) {
  if (Array.isArray(rawArgs)) {
    return rawArgs.map((a) => String(a)).filter((a) => a.length > 0);
  }
  const str = String(rawArgs ?? 'acp').trim();
  if (!str) return [];
  return parseLaunchArgs(str);
}

function resolveValidCwd(preferredCwd) {
  if (preferredCwd && typeof preferredCwd === 'string') {
    const clean = path.resolve(preferredCwd.trim());
    try {
      if (fs.existsSync(clean) && fs.statSync(clean).isDirectory()) {
        return clean;
      }
    } catch {
      // ignore stat errors
    }
  }
  return os.tmpdir();
}

const pendingPermissions = new Map();
const activeTurnsByRequestId = new Map();

class AcpProcessClient {
  constructor({ command = 'agy', args = ['acp'], env = null, initTimeoutMs = 30000, requestTimeoutMs = 30000 } = {}) {
    this.command = String(command || 'agy').trim() || 'agy';
    this.args = normalizeAcpArgs(args);
    this.env = env && typeof env === 'object' ? { ...process.env, ...env } : { ...process.env };
    this.initTimeoutMs = initTimeoutMs;
    this.requestTimeoutMs = requestTimeoutMs;

    this.child = null;
    this.closed = false;
    this.nextId = 1;
    this.stdoutBuffer = '';
    this.stderrTail = '';
    this.initResult = null;
    this.startPromise = null;
    this.pendingRequests = new Map();
    this.activeTurns = new Map();
  }

  isAlive() {
    return Boolean(this.child && !this.closed && this.child.exitCode === null && !this.child.killed);
  }

  async start() {
    if (this.initResult && this.isAlive()) {
      return this.initResult;
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = (async () => {
      const resolved = await resolveAcpCommandAsync(this.command);
      if (!resolved.found && (this.command.includes('/') || this.command.includes('\\') || process.platform === 'win32')) {
        const missingErr = new Error(`Command not found: ${this.command}`);
        missingErr.code = 'ENOENT';
        throw new Error(formatAcpError(missingErr, this.command, ''));
      }

      this.closed = false;
      this.stdoutBuffer = '';
      this.stderrTail = '';

      const child = spawn(resolved.command, this.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: resolved.isBatch,
        env: this.env,
      });
      this.child = child;

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => this._onStdoutData(chunk));

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        this.stderrTail = `${this.stderrTail}${chunk}`.slice(-4096);
      });

      const spawnReadyPromise = new Promise((resolve, reject) => {
        const onSpawn = () => {
          child.removeListener('error', onEarlyError);
          resolve();
        };
        const onEarlyError = (err) => {
          child.removeListener('spawn', onSpawn);
          reject(err);
        };
        child.once('spawn', onSpawn);
        child.once('error', onEarlyError);
      });

      child.on('error', (err) => {
        this._handleProcessFailure(new Error(formatAcpError(err, this.command, this.stderrTail)));
      });

      child.on('close', (code, signal) => {
        const reason =
          code === 0
            ? 'Proses Antigravity ACP berhenti secara normal.'
            : `Proses Antigravity ACP berhenti (code=${code ?? 'null'}${signal ? `, signal=${signal}` : ''}).`;
        this._handleProcessFailure(new Error(formatAcpError(new Error(reason), this.command, this.stderrTail)));
      });

      try {
        await spawnReadyPromise;
        const initRes = await this.sendRequest(
          'initialize',
          {
            protocolVersion: 1,
            clientInfo: {
              name: 'game-container',
              title: 'GameContainer AI Companion',
              version: '2.0.0',
            },
            clientCapabilities: {
              fs: {
                readTextFile: false,
                writeTextFile: false,
              },
              terminal: false,
            },
          },
          this.initTimeoutMs
        );
        this.initResult = initRes || {};
        return this.initResult;
      } catch (err) {
        this.close();
        throw new Error(formatAcpError(err, this.command, this.stderrTail));
      } finally {
        this.startPromise = null;
      }
    })();

    return this.startPromise;
  }

  _handleProcessFailure(err) {
    this.closed = true;
    this.initResult = null;
    for (const [id, pending] of this.pendingRequests.entries()) {
      this.pendingRequests.delete(id);
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(err);
    }
    for (const [sessionId] of this.activeTurns.entries()) {
      this._cancelPendingPermissionsForSession(sessionId);
    }
    this.activeTurns.clear();
  }

  _cancelPendingPermissionsForSession(sessionId) {
    for (const [permId, entry] of pendingPermissions.entries()) {
      if (entry.sessionId === sessionId) {
        pendingPermissions.delete(permId);
        try {
          entry.onResolved?.(permId);
        } catch {
          // ignore
        }
        entry.resolve({ outcome: 'cancelled' });
      }
    }
  }

  _onStdoutData(chunk) {
    this.stdoutBuffer += chunk;
    let nlIdx;
    while ((nlIdx = this.stdoutBuffer.indexOf('\n')) !== -1) {
      const rawLine = this.stdoutBuffer.slice(0, nlIdx).replace(/\r$/, '').trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(nlIdx + 1);
      if (!rawLine) continue;
      let msg;
      try {
        msg = JSON.parse(rawLine);
      } catch {
        // Ignore non-JSON stdout noise safely
        continue;
      }
      if (msg && typeof msg === 'object') {
        this._handleIncomingMessage(msg);
      }
    }
  }

  _writeMessage(payload) {
    if (!this.isAlive() || !this.child?.stdin || this.child.stdin.destroyed) {
      throw new Error('Proses ACP belum berjalan atau stdin sudah tertutup.');
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  sendRequest(method, params = {}, timeoutMs = this.requestTimeoutMs) {
    return new Promise((resolve, reject) => {
      const id = this.nextId;
      this.nextId += 1;

      let timer = null;
      if (timeoutMs && timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pendingRequests.delete(id);
          reject(new Error(`Timeout menunggu respons ACP untuk "${method}".`));
        }, timeoutMs);
      }

      this.pendingRequests.set(id, { resolve, reject, timer, method });

      try {
        this._writeMessage({
          jsonrpc: '2.0',
          id,
          method,
          params,
        });
      } catch (err) {
        this.pendingRequests.delete(id);
        if (timer) clearTimeout(timer);
        reject(err);
      }
    });
  }

  sendNotification(method, params = {}) {
    if (!this.isAlive()) return;
    try {
      this._writeMessage({
        jsonrpc: '2.0',
        method,
        params,
      });
    } catch {
      // ignore notification write failure on closed stream
    }
  }

  _sendResponse(id, result) {
    if (!this.isAlive()) return;
    try {
      this._writeMessage({
        jsonrpc: '2.0',
        id,
        result,
      });
    } catch {
      // ignore response write failure on closed stream
    }
  }

  _sendErrorResponse(id, code, message) {
    if (!this.isAlive()) return;
    try {
      this._writeMessage({
        jsonrpc: '2.0',
        id,
        error: { code, message },
      });
    } catch {
      // ignore error response write failure
    }
  }

  _handleIncomingMessage(msg) {
    const hasId = msg.id !== undefined && msg.id !== null;
    const hasMethod = typeof msg.method === 'string' && msg.method.length > 0;

    // 1. JSON-RPC Response
    if (hasId && !hasMethod) {
      const pending = this.pendingRequests.get(msg.id);
      if (!pending) return;
      this.pendingRequests.delete(msg.id);
      if (pending.timer) clearTimeout(pending.timer);

      if (msg.error) {
        const err = new Error(msg.error.message || `ACP error (${msg.error.code ?? 'unknown'})`);
        err.rpcCode = msg.error.code;
        err.rpcData = msg.error.data;
        pending.reject(err);
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // 2. JSON-RPC Notification
    if (!hasId && hasMethod) {
      if (msg.method === 'session/update') {
        const sessionId = msg.params?.sessionId;
        const turn = sessionId ? this.activeTurns.get(sessionId) : null;
        if (turn?.onUpdate) {
          try {
            turn.onUpdate(msg.params?.update || {}, msg.params || {});
          } catch {
            // ignore update callback error
          }
        }
      }
      return;
    }

    // 3. Agent-to-Client JSON-RPC Request
    if (hasId && hasMethod) {
      if (msg.method === 'session/request_permission') {
        const sessionId = msg.params?.sessionId;
        const turn = sessionId ? this.activeTurns.get(sessionId) : null;
        Promise.resolve()
          .then(() =>
            turn?.onPermission
              ? turn.onPermission(msg.params || {})
              : { outcome: 'cancelled' }
          )
          .catch(() => ({ outcome: 'cancelled' }))
          .then((outcome) => {
            this._sendResponse(msg.id, { outcome: outcome || { outcome: 'cancelled' } });
          });
        return;
      }

      this._sendErrorResponse(msg.id, -32601, `Method not supported by client: ${msg.method}`);
    }
  }

  async createSession(cwd) {
    const validCwd = resolveValidCwd(cwd);
    try {
      const res = await this.sendRequest(
        'session/new',
        {
          cwd: validCwd,
          mcpServers: [],
        },
        this.requestTimeoutMs
      );
      const modelInfo = extractAcpModels(res);
      return {
        sessionId: res?.sessionId,
        cwd: validCwd,
        ...modelInfo,
        turnCount: 0,
        lastSpoilerKey: '',
        lastLiveStateSig: '',
        approvedToolKinds: new Set(),
        autoAllowSession: false,
      };
    } catch (err) {
      throw new Error(formatAcpError(err, this.command, this.stderrTail));
    }
  }

  async setSessionModel(session, targetModel) {
    const cleanModel = String(targetModel || '').trim();
    if (!session?.sessionId || !cleanModel || cleanModel === session.currentModelId) {
      return;
    }

    try {
      if (session.modelConfigId) {
        const res = await this.sendRequest(
          'session/set_config_option',
          {
            sessionId: session.sessionId,
            configId: session.modelConfigId,
            value: cleanModel,
          },
          this.requestTimeoutMs
        );
        if (res && Array.isArray(res.configOptions)) {
          const parsed = extractAcpModels(res);
          if (parsed.modelConfigId) session.modelConfigId = parsed.modelConfigId;
          if (parsed.availableModels.length > 0) session.availableModels = parsed.availableModels;
          session.currentModelId = parsed.currentModelId || cleanModel;
        } else {
          session.currentModelId = cleanModel;
        }
        return;
      }

      if (session.hasLegacyModels) {
        await this.sendRequest(
          'session/set_model',
          {
            sessionId: session.sessionId,
            modelId: cleanModel,
          },
          this.requestTimeoutMs
        );
        session.currentModelId = cleanModel;
      }
    } catch (err) {
      throw new Error(formatAcpError(err, this.command, this.stderrTail));
    }
  }

  async sendPrompt({ sessionId, promptBlocks, requestId, onUpdate, onPermission }) {
    if (!sessionId) throw new Error('ACP sessionId tidak valid.');
    this.activeTurns.set(sessionId, { onUpdate, onPermission });
    if (requestId) {
      activeTurnsByRequestId.set(requestId, { client: this, sessionId });
    }
    try {
      const result = await this.sendRequest(
        'session/prompt',
        {
          sessionId,
          prompt: promptBlocks,
        },
        0
      );
      return result || {};
    } catch (err) {
      throw new Error(formatAcpError(err, this.command, this.stderrTail));
    } finally {
      this._cancelPendingPermissionsForSession(sessionId);
      this.activeTurns.delete(sessionId);
      if (requestId) {
        activeTurnsByRequestId.delete(requestId);
      }
    }
  }

  cancelSession(sessionId) {
    if (!sessionId) return false;
    this._cancelPendingPermissionsForSession(sessionId);
    this.sendNotification('session/cancel', { sessionId });
    return true;
  }

  close() {
    this.closed = true;
    this.startPromise = null;
    const closeErr = new Error('Koneksi Antigravity ACP ditutup.');
    this._handleProcessFailure(closeErr);
    if (this.child) {
      try {
        if (this.child.stdin && !this.child.stdin.destroyed) {
          this.child.stdin.end();
        }
      } catch {
        // ignore stdin close error
      }
      try {
        if (this.child.exitCode === null && !this.child.killed) {
          this.child.kill();
        }
      } catch {
        // ignore kill error
      }
      this.child = null;
    }
  }
}

let sharedClient = null;
let sharedClientKey = '';
const sessionsByChatKey = new Map();

function getClientCacheKey(cfg = {}) {
  const cmd = String(cfg.acpCommand || 'agy').trim() || 'agy';
  const args = normalizeAcpArgs(cfg.acpArgs ?? 'acp');
  return `${cmd}\0${args.join('\0')}`;
}

async function ensureSharedClient(cfg = {}) {
  const key = getClientCacheKey(cfg);
  if (sharedClient && sharedClientKey === key && sharedClient.isAlive()) {
    await sharedClient.start();
    return sharedClient;
  }

  if (sharedClient) {
    sharedClient.close();
    sharedClient = null;
    sharedClientKey = '';
    sessionsByChatKey.clear();
  }

  const client = new AcpProcessClient({
    command: cfg.acpCommand || 'agy',
    args: normalizeAcpArgs(cfg.acpArgs ?? 'acp'),
  });
  sharedClient = client;
  sharedClientKey = key;

  try {
    await client.start();
    return client;
  } catch (err) {
    if (sharedClient === client) {
      sharedClient.close();
      sharedClient = null;
      sharedClientKey = '';
      sessionsByChatKey.clear();
    }
    throw err;
  }
}

function pickPermissionOption(options = [], kinds = []) {
  const list = Array.isArray(options) ? options : [];
  for (const kind of kinds) {
    const match = list.find((o) => o && o.kind === kind && o.optionId);
    if (match) return match.optionId;
  }
  return '';
}

function pickAllowOption(options = []) {
  const preferred = pickPermissionOption(options, ['allow_always', 'allow_once']);
  if (preferred) return preferred;
  const list = Array.isArray(options) ? options : [];
  const fallback = list.find((o) => o && o.optionId && !String(o.kind || '').startsWith('reject'));
  return fallback?.optionId || '';
}

function resolveAcpPermission({
  permissionMode = 'ask',
  toolCall = {},
  options = [],
  requestId = '',
  chatKey = 'global',
  sessionId = '',
  session = null,
  onPermissionRequest,
  onPermissionResolved,
}) {
  const mode = ['ask', 'read-only', 'auto-allow', 'reject-all'].includes(permissionMode)
    ? permissionMode
    : 'ask';
  const kind = String(toolCall?.kind || 'other').toLowerCase();

  if (mode === 'reject-all') {
    const rejectId = pickPermissionOption(options, ['reject_once', 'reject_always']);
    return Promise.resolve(rejectId ? { outcome: 'selected', optionId: rejectId } : { outcome: 'cancelled' });
  }

  if (mode === 'auto-allow' || session?.autoAllowSession === true) {
    const allowId = pickAllowOption(options);
    if (allowId) {
      return Promise.resolve({ outcome: 'selected', optionId: allowId });
    }
  }

  if (mode === 'read-only' && isReadSafeToolCall(toolCall)) {
    const allowId = pickAllowOption(options);
    if (allowId) {
      return Promise.resolve({ outcome: 'selected', optionId: allowId });
    }
  }

  if (session?.approvedToolKinds instanceof Set && session.approvedToolKinds.has(kind)) {
    const allowId = pickAllowOption(options);
    if (allowId) {
      return Promise.resolve({ outcome: 'selected', optionId: allowId });
    }
  }

  if (typeof onPermissionRequest !== 'function') {
    const rejectId = pickPermissionOption(options, ['reject_once', 'reject_always']);
    return Promise.resolve(rejectId ? { outcome: 'selected', optionId: rejectId } : { outcome: 'cancelled' });
  }

  const permissionId = `perm-${crypto.randomUUID().slice(0, 10)}`;
  return new Promise((resolve) => {
    pendingPermissions.set(permissionId, {
      resolve,
      sessionId,
      requestId,
      chatKey,
      toolKind: kind,
      options: Array.isArray(options) ? options : [],
      session: session || null,
      onResolved: onPermissionResolved,
    });
    try {
      onPermissionRequest({
        permissionId,
        toolCall,
        options: Array.isArray(options) ? options : [],
      });
    } catch {
      pendingPermissions.delete(permissionId);
      resolve({ outcome: 'cancelled' });
    }
  });
}

function respondAcpPermission({ permissionId, optionId = '', cancelled = false, rememberMode = '' } = {}) {
  const cleanId = String(permissionId || '').trim();
  const entry = pendingPermissions.get(cleanId);
  if (!entry) {
    return { ok: false, error: 'Permintaan izin ACP sudah tidak aktif.' };
  }
  pendingPermissions.delete(cleanId);

  let chosenOptionId = String(optionId || '');
  const chosenOption = (entry.options || []).find((o) => o && o.optionId === chosenOptionId);
  const nextRememberMode = ['ask', 'read-only', 'auto-allow', 'reject-all'].includes(rememberMode)
    ? rememberMode
    : '';

  if (!cancelled && nextRememberMode === 'auto-allow' && entry.session) {
    entry.session.autoAllowSession = true;
  }
  if (!cancelled && chosenOption?.kind === 'allow_always' && entry.session && entry.toolKind) {
    if (!(entry.session.approvedToolKinds instanceof Set)) {
      entry.session.approvedToolKinds = new Set();
    }
    entry.session.approvedToolKinds.add(entry.toolKind);
  }
  if (!cancelled && !chosenOptionId && nextRememberMode === 'auto-allow') {
    chosenOptionId = pickAllowOption(entry.options);
  }

  try {
    entry.onResolved?.(cleanId);
  } catch {
    // ignore callback error
  }

  if (cancelled || !chosenOptionId) {
    entry.resolve({ outcome: 'cancelled' });
  } else {
    entry.resolve({ outcome: 'selected', optionId: chosenOptionId });
  }

  // Drain any other queued permission prompts for this chatKey if user enabled auto-allow or read-only
  if (!cancelled && (nextRememberMode === 'auto-allow' || nextRememberMode === 'read-only')) {
    for (const [otherId, other] of Array.from(pendingPermissions.entries())) {
      if (other.chatKey !== entry.chatKey) continue;
      if (nextRememberMode === 'read-only' && !READ_SAFE_TOOL_KINDS.has(other.toolKind)) continue;
      const otherAllowId = pickAllowOption(other.options);
      if (!otherAllowId) continue;
      pendingPermissions.delete(otherId);
      if (nextRememberMode === 'auto-allow' && other.session) {
        other.session.autoAllowSession = true;
      }
      try {
        other.onResolved?.(otherId);
      } catch {
        // ignore callback error
      }
      other.resolve({ outcome: 'selected', optionId: otherAllowId });
    }
  }

  return { ok: true, rememberMode: nextRememberMode };
}

async function testAcpConnection(cfg = {}, { cwd } = {}) {
  try {
    const client = await ensureSharedClient(cfg);
    const session = await client.createSession(cwd);
    const agentName = client.initResult?.agentInfo?.title || client.initResult?.agentInfo?.name || 'Antigravity ACP';
    const agentVersion = client.initResult?.agentInfo?.version ? ` v${client.initResult.agentInfo.version}` : '';
    const supportsImages = client.initResult?.agentCapabilities?.promptCapabilities?.image !== false;
    return {
      ok: true,
      message: `Terhubung ke ${agentName}${agentVersion} (${session.availableModels.length} model tersedia).`,
      agentInfo: client.initResult?.agentInfo || null,
      models: session.availableModels.map((m) => m.id),
      currentModelId: session.currentModelId,
      supportsImages,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Gagal terhubung ke Antigravity ACP.',
    };
  }
}

async function listAcpModels(cfg = {}, { cwd } = {}) {
  try {
    const client = await ensureSharedClient(cfg);
    const session = await client.createSession(cwd);
    return {
      ok: true,
      models: session.availableModels.map((m) => m.id),
      modelDetails: session.availableModels,
      currentModelId: session.currentModelId,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Gagal memuat daftar model ACP.',
      models: [],
    };
  }
}

async function streamAcpChat({
  requestId,
  chatKey = 'global',
  cwd = '',
  cfg = {},
  getPermissionMode = null,
  systemPrompt = '',
  messages = [],
  imageBase64 = '',
  isToolFollowUp = false,
  toolObservationText = '',
  spoilerKey = '',
  liveStateSig = '',
  liveStateDeltaBlock = '',
  onDelta,
  onToolEvent,
  onPermissionRequest,
  onPermissionResolved,
}) {
  const client = await ensureSharedClient(cfg);
  const validCwd = resolveValidCwd(cwd);

  let session = sessionsByChatKey.get(chatKey);
  if (!session || !session.sessionId || session.cwd !== validCwd) {
    session = await client.createSession(validCwd);
    sessionsByChatKey.set(chatKey, session);
  }

  if (cfg.model) {
    await client.setSessionModel(session, cfg.model);
  }

  const promptBlocks = [];
  if (isToolFollowUp && toolObservationText) {
    promptBlocks.push({ type: 'text', text: String(toolObservationText) });
  } else {
    const history = Array.isArray(messages) ? messages : [];
    const lastUserMsg = [...history].reverse().find((m) => m && m.role === 'user');
    const userText = String(lastUserMsg?.content || 'Analisis konteks ini dan bantu saya.').trim();

    if (session.turnCount === 0) {
      const chunks = [];
      if (systemPrompt) {
        chunks.push(`[KONTEKS GAMECONTAINER]\n${systemPrompt}`);
      }
      const priorMessages = history.slice(0, -1).slice(-8);
      if (priorMessages.length > 0) {
        const priorLines = priorMessages.map(
          (m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${String(m.content || '').trim()}`
        );
        chunks.push(`[RIWAYAT SINGKAT]\n${priorLines.join('\n')}`);
      }
      chunks.push(`[PESAN PENGGUNA]\n${userText}`);
      promptBlocks.push({ type: 'text', text: chunks.join('\n\n') });
    } else {
      const prefixParts = [];
      if (spoilerKey && session.lastSpoilerKey && spoilerKey !== session.lastSpoilerKey) {
        prefixParts.push(
          `[PEMBARUAN MODE SPOILER]\n${
            spoilerKey.startsWith('true:')
              ? `Mode Anti-Spoiler AKTIF (Level Petunjuk: ${spoilerKey.split(':')[1]}).`
              : 'Mode Anti-Spoiler NONAKTIF.'
          }`
        );
      }
      if (liveStateSig && liveStateSig !== session.lastLiveStateSig && liveStateDeltaBlock) {
        prefixParts.push(`[PEMBARUAN LIVE GAME STATE]\n${liveStateDeltaBlock}`);
      }
      const prefix = prefixParts.length > 0 ? `${prefixParts.join('\n\n')}\n\n` : '';
      promptBlocks.push({ type: 'text', text: `${prefix}${userText}` });
    }
  }

  if (imageBase64) {
    if (client.initResult?.agentCapabilities?.promptCapabilities?.image === false) {
      throw new Error('Agent ACP saat ini tidak mendukung lampiran gambar (promptCapabilities.image = false).');
    }
    promptBlocks.push({
      type: 'image',
      mimeType: 'image/jpeg',
      data: imageBase64,
    });
  }

  let fullText = '';
  const deniedTools = [];
  const executedTools = [];
  const pushUniqueLimited = (arr, item, limit) => {
    const clean = String(item || '').trim();
    if (!clean || arr.includes(clean) || arr.length >= limit) return;
    arr.push(clean);
  };

  const result = await client.sendPrompt({
    sessionId: session.sessionId,
    promptBlocks,
    requestId,
    onUpdate: (update) => {
      if (!update || typeof update !== 'object') return;
      const kind = update.sessionUpdate;
      if (kind === 'agent_message_chunk') {
        const content = update.content;
        const chunks = [];
        if (Array.isArray(content)) {
          for (const part of content) {
            if (part && part.type === 'text' && typeof part.text === 'string' && part.text) {
              chunks.push(part.text);
            }
          }
        } else if (content && content.type === 'text' && typeof content.text === 'string' && content.text) {
          chunks.push(content.text);
        } else if (typeof update.text === 'string' && update.text) {
          chunks.push(update.text);
        }
        for (const chunk of chunks) {
          fullText += chunk;
          onDelta?.(chunk);
        }
      } else if (kind === 'tool_call' || kind === 'tool_call_update') {
        const rawStatus = String(update.status || (kind === 'tool_call' ? 'in_progress' : '')).toLowerCase();
        const mappedStatus =
          rawStatus === 'completed'
            ? 'done'
            : rawStatus === 'failed' || rawStatus === 'error'
              ? 'error'
              : 'running';
        const label = update.title || (kind === 'tool_call' ? 'Menjalankan tool Antigravity...' : '');
        pushUniqueLimited(executedTools, update.title || update.kind || 'acp_tool', 10);
        onToolEvent?.({
          id: update.toolCallId || '',
          tool: update.kind || 'acp_tool',
          label,
          status: mappedStatus,
        });
      } else if (kind === 'config_option_update' && Array.isArray(update.configOptions)) {
        const parsed = extractAcpModels({ configOptions: update.configOptions });
        if (parsed.modelConfigId) session.modelConfigId = parsed.modelConfigId;
        if (parsed.currentModelId) session.currentModelId = parsed.currentModelId;
        if (parsed.availableModels.length > 0) session.availableModels = parsed.availableModels;
      }
    },
    onPermission: (params) => {
      const liveMode =
        typeof getPermissionMode === 'function' ? getPermissionMode() : cfg.acpPermissionMode || 'ask';
      const opts = Array.isArray(params?.options) ? params.options : [];
      return resolveAcpPermission({
        permissionMode: liveMode || cfg.acpPermissionMode || 'ask',
        toolCall: params?.toolCall || {},
        options: opts,
        requestId,
        chatKey,
        sessionId: session.sessionId,
        session,
        onPermissionRequest,
        onPermissionResolved,
      }).then((decision) => {
        const chosenOpt = decision?.optionId ? opts.find((o) => o && o.optionId === decision.optionId) : null;
        const wasRejected =
          decision?.outcome === 'cancelled' ||
          String(chosenOpt?.kind || '').startsWith('reject');
        if (wasRejected) {
          const toolLabel =
            params?.toolCall?.title || params?.toolCall?.name || params?.toolCall?.kind || 'tool';
          pushUniqueLimited(deniedTools, toolLabel, 8);
        }
        return decision;
      });
    },
  });

  if (!fullText && typeof result?.text === 'string' && result.text) {
    fullText = result.text;
  }

  session.turnCount += 1;
  if (spoilerKey) {
    session.lastSpoilerKey = spoilerKey;
  }
  if (liveStateSig) {
    session.lastLiveStateSig = liveStateSig;
  }

  return {
    rawText: fullText,
    aborted: result?.stopReason === 'cancelled',
    stopReason: String(result?.stopReason || ''),
    deniedTools,
    executedTools,
  };
}

function cancelAcpRequest(requestId) {
  const entry = activeTurnsByRequestId.get(requestId);
  if (!entry) return false;
  return entry.client.cancelSession(entry.sessionId);
}

function resetAcpSession(chatKey = 'global') {
  return sessionsByChatKey.delete(chatKey || 'global');
}

function shutdownAcpClient() {
  for (const [permId, entry] of pendingPermissions.entries()) {
    pendingPermissions.delete(permId);
    try {
      entry.onResolved?.(permId);
    } catch {
      // ignore
    }
    entry.resolve({ outcome: 'cancelled' });
  }
  activeTurnsByRequestId.clear();
  sessionsByChatKey.clear();
  if (sharedClient) {
    sharedClient.close();
    sharedClient = null;
  }
  sharedClientKey = '';
}

function launchAcpLoginTerminal(cfg = {}) {
  const rawCmd = String(cfg.acpCommand || 'agy').trim() || 'agy';
  const resolved = resolveAcpCommand(rawCmd);
  if (!resolved.found && process.platform === 'win32') {
    const missingErr = new Error(`Command not found: ${rawCmd}`);
    missingErr.code = 'ENOENT';
    return {
      ok: false,
      error: formatAcpError(missingErr, rawCmd, ''),
    };
  }

  try {
    if (process.platform === 'win32') {
      const quotedCmd = resolved.command.includes(' ') ? `"${resolved.command}"` : resolved.command;
      const child = spawn(
        'cmd.exe',
        ['/c', 'start', 'Antigravity Login', 'cmd.exe', '/k', `${quotedCmd} acp --login`],
        {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        }
      );
      child.unref();
    } else {
      const child = spawn(resolved.command, ['acp', '--login'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    }
    return {
      ok: true,
      message: 'Terminal login Antigravity (agy acp --login) dibuka. Selesaikan login di browser lalu klik Tes Koneksi AI.',
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Gagal membuka terminal login Antigravity.',
    };
  }
}

module.exports = {
  AcpProcessClient,
  resolveAcpCommand,
  resolveAcpCommandAsync,
  extractAcpModels,
  formatAcpError,
  testAcpConnection,
  listAcpModels,
  streamAcpChat,
  cancelAcpRequest,
  isReadSafeShellCommand,
  isReadSafeToolCall,
  resolveAcpPermission,
  respondAcpPermission,
  resetAcpSession,
  shutdownAcpClient,
  launchAcpLoginTerminal,
};
