import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const packageNameRegex = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;

const packageNameSchema = z
  .string()
  .min(1)
  .max(214)
  .regex(packageNameRegex, 'Invalid package name')
  .refine((name) => !/^[._]/.test(name), {
    message: 'Invalid package name',
  });

const responseSchema = z.object({
  name: z.string(),
  version: z.string(),
  description: z.string().optional(),
});

export default tool(
  async ({ packageName }, config) => {
    const validation = packageNameSchema.safeParse(packageName);

    if (!validation.success) {
      throw new Error('Invalid package name');
    }

    try {
      const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(packageName)}/latest`, {
        signal: combineAbortSignal(config?.signal, 10_000),
      });

      if (res.status === 404) {
        throw new Error('Package not found');
      }

      if (!res.ok) {
        throw new Error(`npm registry returned HTTP ${res.status}`);
      }

      const data: unknown = await res.json();
      const validData = responseSchema.safeParse(data);

      if (!validData.success) {
        throw new Error('Invalid response schema');
      }

      return JSON.stringify({
        name: validData.data.name,
        version: validData.data.version,
        description: validData.data.description ?? '',
        url: `https://www.npmjs.com/package/${validData.data.name}`,
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }

      if (error instanceof Error) {
        if (error.name === 'TimeoutError') {
          throw new Error('npm registry request timed out after 10 seconds');
        }

        if (error instanceof SyntaxError) {
          throw new Error('Malformed npm registry response');
        }

        throw error;
      }

      throw new Error('Failed to fetch npm package information');
    }
  },
  {
    name: 'npm_package_info',
    description:
      'Retrieves the name, latest version, description and URL of an npm package. Use when the user asks for npm package information. npm package names are case-sensitive and almost always lowercase.',
    schema: z.object({
      packageName: z.string().describe('The npm package name, for example express or @langchain/core'),
    }),
  },
);
