import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { tool } from 'langchain';
import { z } from 'zod';
import * as registeredTools from '../tools/index.tools.js';
import { tools, validateTools } from './toolRegistry.js';

function fakeTool(name: string, description: string) {
  return tool(() => 'ok', { name, description, schema: z.object({}) });
}

describe('tool registry', () => {
  it('includes the built-in tools and every additional tool exported by index.tools.ts', () => {
    const names = tools.map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['calculator', 'current_time','get_current_weather']));
    expect(tools).toEqual(Object.values(registeredTools));
  });

  it('rejects invalid names, short descriptions, and duplicates', () => {
    expect(() => validateTools([fakeTool('BadName', 'A sufficiently long description')])).toThrow(/snake_case/);
    expect(() => validateTools([fakeTool('valid_name', 'short')])).toThrow(/at least 20/);
    const duplicate = fakeTool('same_name', 'A sufficiently long description');
    expect(() => validateTools([duplicate, duplicate])).toThrow(/Duplicate/);
    const typedTools: StructuredToolInterface[] = [duplicate];
    expect(validateTools(typedTools)).toHaveLength(1);
  });

  it('requires every tool file to be registered under its file name', async () => {
    const toolsDirectory = fileURLToPath(new URL('../tools/', import.meta.url));
    const files = await readdir(toolsDirectory);
    const indexSource = await readFile(`${toolsDirectory}/index.tools.ts`, 'utf8');
    const unregistered = files
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && file !== 'index.tools.ts')
      .filter((file) => {
        const name = file.slice(0, -3);
        return !indexSource.includes(`default as ${name} } from './${name}.js'`);
      });

    expect(unregistered, `Register these files in index.tools.ts: ${unregistered.join(', ')}`).toEqual([]);
  });
});
