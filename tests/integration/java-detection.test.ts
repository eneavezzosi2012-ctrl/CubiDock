import { describe, expect, it } from 'vitest';
import {
  detectJavaRuntimes,
  validateJavaExecutable,
} from '../../src/modules/java-runtime/detection';

describe('Java runtime detection (real host)', () => {
  it('detects installed Java runtimes by running java -version', async () => {
    const runtimes = await detectJavaRuntimes({ platform: 'posix' });
    expect(runtimes.length).toBeGreaterThan(0);
    for (const runtime of runtimes) {
      expect(runtime.major).toBeGreaterThan(0);
      expect(runtime.versionString.length).toBeGreaterThan(0);
    }
    expect(runtimes.some((runtime) => runtime.major === 25)).toBe(true);
  });

  it('validates a real Java executable and rejects a non-Java executable', async () => {
    const runtimes = await detectJavaRuntimes({ platform: 'posix' });
    const first = runtimes[0];
    expect(first).toBeDefined();
    if (first === undefined) {
      return;
    }
    const valid = await validateJavaExecutable(first.path, 'posix');
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.runtime.major).toBe(first.major);
    }

    const notJava = await validateJavaExecutable(process.execPath, 'posix');
    expect(notJava).toEqual({ ok: false, error: { code: 'not_java' } });
  });
});
