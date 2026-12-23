// Starts a stopped dedicated server: one fixed command over the system's ssh client, with your own keys and known_hosts.
// Satiscope stores no password or key, and nothing new listens anywhere. ssh hands the command to a shell on the
// host, so every part of it is checked here, again right before it runs.
import {spawn} from 'node:child_process';
import path from 'node:path';

export const START_KINDS = ['docker', 'systemd'];
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const USER = /^[a-z_][a-z0-9_.-]{0,31}$/i;
const HOST = /^[A-Za-z0-9:][A-Za-z0-9.:-]{0,252}$/; // no leading "-", no "%"

/** The stored form of the start settings, or null to turn starting off. Throws on bad input. */
export function cleanStart(input) {
    if (input === null) return null;
    if (!input || typeof input !== 'object') throw new Error('Expected an object');
    const kind = input.kind;
    const user = String(input.user ?? '').trim();
    const name = String(input.name ?? '').trim();
    const port = Number(input.port ?? 22);
    if (!START_KINDS.includes(kind)) throw new Error('Choose Docker or systemd');
    if (!USER.test(user)) throw new Error('Enter the SSH user name');
    if (!NAME.test(name)) throw new Error(kind === 'docker' ? 'Enter the container name' : 'Enter the service name');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SSH port must be 1 to 65535');
    return {kind, user, name, port};
}

export function sshPath(platform = process.platform, env = process.env) {
    return platform === 'win32' ? path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe') : '/usr/bin/ssh';
}

export function sshArgs(host, start) {
    const s = cleanStart(start);
    if (!HOST.test(host)) throw new Error('The server address cannot be used for SSH');
    const command = s.kind === 'docker' ? ['docker', 'start', s.name]
        : ['sudo', '-n', 'systemctl', 'start', s.name.replace(/\.service$/, '') + '.service'];
    const options = ['BatchMode=yes', 'ConnectTimeout=10', 'ServerAliveInterval=5', 'ServerAliveCountMax=3', 'StrictHostKeyChecking=yes',
        'ClearAllForwardings=yes', 'PermitLocalCommand=no', 'RemoteCommand=none', 'ControlPath=none'];
    return ['-T', '-n', '-a', '-x', ...options.flatMap((o) => ['-o', o]), '-p', String(s.port), '-l', s.user, '--', host, ...command];
}

/** Runs the command. Rejects with one of a few fixed sentences; ssh's own output is never passed on. */
export function runStart(host, start, {spawnFn = spawn, file = sshPath(), timeoutMs = 60000} = {}) {
    const args = sshArgs(host, start);
    return new Promise((resolve, reject) => {
        const child = spawnFn(file, args, {stdio: 'ignore', windowsHide: true});
        let late = false;
        const timer = setTimeout(() => {
            late = true;
            child.kill();
        }, timeoutMs);
        const fail = (message) => reject(Object.assign(new Error(message), {code: 'start_failed'}));
        child.once('error', () => {
            clearTimeout(timer);
            fail('No SSH client was found on this PC');
        });
        child.once('close', (code) => {
            clearTimeout(timer);
            if (late) fail('The host did not finish the start command in time');
            else if (code === 0) resolve();
            else if (code === 255) fail('SSH could not log in. Connect once by hand with the same user and check that your key works without a password prompt');
            else fail(start.kind === 'docker' ? 'Docker on the host did not start the container' : 'The host did not start the service');
        });
    });
}
