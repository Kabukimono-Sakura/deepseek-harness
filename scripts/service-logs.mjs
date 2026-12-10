import { appendFileSync, closeSync, mkdirSync, openSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { projectRoot } from './project-env.mjs';

const maxSize = 8 * 1024 * 1024;
const keep = 5;

function logPath(root, service, name) {
  const folder = join(root, 'data', 'logs', service);
  mkdirSync(folder, { recursive: true });
  return { folder, name, path: join(folder, name) };
}

function rotate({ folder, name, path }, limit) {
  let size;
  try { size = statSync(path).size; }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (size < limit) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const prefix = name.slice(0, -4) + '.';
  try { renameSync(path, join(folder, prefix + stamp + '-' + randomUUID().slice(0, 8) + '.log')); }
  catch (error) {
    // Windows may still have a service stream open. Keep appending to the live file.
    if (['EACCES', 'EPERM', 'EBUSY', 'ENOENT'].includes(error.code)) return;
    throw error;
  }
  const archives = readdirSync(folder).filter(file => file.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}T[0-9Z-]+-[a-f0-9]{8}\.log$/.test(file.slice(prefix.length)));
  for (const archive of archives.sort().reverse().slice(keep)) {
    try { unlinkSync(join(folder, archive)); }
    catch (error) { if (!['EACCES', 'EPERM', 'EBUSY', 'ENOENT'].includes(error.code)) throw error; }
  }
}

export function openServiceLogs(service, { root = projectRoot, limit = maxSize } = {}) {
  const output = logPath(root, service, 'output.log');
  const errors = logPath(root, service, 'error.log');
  // Rotate only when starting a service, before it inherits the native file descriptors.
  rotate(output, limit);
  rotate(errors, limit);
  const stdout = openSync(output.path, 'a');
  try {
    const stderr = openSync(errors.path, 'a');
    return { stdout, stderr, close() { try { closeSync(stdout); } finally { closeSync(stderr); } } };
  } catch (error) { closeSync(stdout); throw error; }
}

export function panelLog(level, action, phase, duration) {
  try {
    const target = logPath(projectRoot, 'panel', 'events.log');
    rotate(target, maxSize);
    // Store operation codes and elapsed time. Input, replies, URLs and accounts stay out.
    appendFileSync(target.path, new Date().toISOString() + ' [' + level + '] ' + action + ' ' + phase +
      (duration === undefined ? '' : ' · ' + duration + ' ms') + '\n', 'utf8');
  } catch {} // A logging error must not change the result of an already executed action.
}
