import { execFile } from 'node:child_process';

const INSTRUCTIONS =
  'You are advising a Satisfactory factory player. Below is a compact factory summary. ' +
  'Reply with at most 3 short, concrete tips, one per line, no preamble.\n\n';

export function runClaude(prompt, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const names = process.platform === 'win32' ? ['claude.exe', 'claude'] : ['claude'];
    const attempt = (i) => {
      execFile(names[i], ['-p', prompt], { timeout: timeoutMs, killSignal: 'SIGKILL', windowsHide: true, shell: false, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        if (err) {
          if (err.code === 'ENOENT' && i + 1 < names.length) return attempt(i + 1);
          return reject(err.killed ? new Error(`claude timed out after ${timeoutMs}ms`) : err);
        }
        resolve(String(stdout));
      });
    };
    attempt(0);
  });
}

function parseTips(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^(?:[-*•]+|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 3);
}

export class LlmAdvisor {
  constructor({ enabled = true, cooldownMs = 5 * 60 * 1000, timeoutMs = 120000, now = Date.now, runner = runClaude } = {}) {
    Object.assign(this, { enabled, cooldownMs, timeoutMs, now, runner });
    this.lastRun = null;
    this.lastSummary = null;
    this.busy = false;
  }

  async maybeAdvise(summaryText, { force = false } = {}) {
    if (!this.enabled) return { tips: [], skipped: 'disabled' };
    if (this.busy) return { tips: [], skipped: 'busy' };
    if (!force) {
      if (this.lastRun !== null && this.now() - this.lastRun < this.cooldownMs) return { tips: [], skipped: 'cooldown' };
      if (this.lastSummary === summaryText) return { tips: [], skipped: 'unchanged' };
    }
    this.busy = true;
    this.lastRun = this.now();
    this.lastSummary = summaryText;
    try {
      const out = await this.runner(INSTRUCTIONS + summaryText, { timeoutMs: this.timeoutMs });
      return { tips: parseTips(out) };
    } catch (e) {
      return { tips: [], error: String(e?.message ?? e) };
    } finally {
      this.busy = false;
    }
  }
}
