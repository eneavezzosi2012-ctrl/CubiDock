import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { BEDROCK_EXECUTABLE_NAME } from '../../shared/bedrock';
import type { BedrockServerRecord } from '../../shared/server-registry';

export interface BedrockLaunchSpec {
  command: string;
  args: string[];
  cwd: string;
}

export type BedrockLaunchResult =
  | { ok: true; spec: BedrockLaunchSpec }
  | { ok: false; code: 'missing_bedrock_executable'; message: string };

export async function prepareBedrockLaunch(
  record: BedrockServerRecord,
): Promise<BedrockLaunchResult> {
  const executablePath = path.join(record.directory, BEDROCK_EXECUTABLE_NAME);
  let info;
  try {
    info = await lstat(executablePath);
  } catch {
    info = null;
  }
  if (info === null || info.isSymbolicLink() || !info.isFile()) {
    return {
      ok: false,
      code: 'missing_bedrock_executable',
      message: `${BEDROCK_EXECUTABLE_NAME} is missing from the server directory.`,
    };
  }
  return {
    ok: true,
    spec: {
      command: executablePath,
      args: [],
      cwd: record.directory,
    },
  };
}

export function bedrockStopCommand(): string {
  return 'stop\n';
}
