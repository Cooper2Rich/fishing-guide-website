import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Windows does not implement POSIX owner/group/other permission bits. */
export const posixModes = process.platform !== 'win32';

/** Windows refuses symlinks without Developer Mode or elevation; elsewhere a failure is a real error. */
function probeSymlink(): boolean {
  const directory = mkdtempSync(join(tmpdir(), 'symlink-probe-'));
  try {
    symlinkSync(join(directory, 'target'), join(directory, 'link'));
    return true;
  } catch (error) {
    if (process.platform === 'win32' && (error as NodeJS.ErrnoException).code === 'EPERM') return false;
    throw error;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
export const canSymlink = probeSymlink();
