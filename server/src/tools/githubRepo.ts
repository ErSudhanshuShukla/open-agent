import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

// GitHub usernames: 1-39 chars, alphanumeric or single hyphens, no leading/trailing hyphen.
const ownerSchema = z.string().regex(/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i, 'Invalid GitHub owner name');

// Repository names: 1-100 chars of letters, numbers, ".", "_" or "-". "." and ".." are reserved.
const repoSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[\w.-]+$/, 'Invalid GitHub repository name')
  .refine((name) => name !== '.' && name !== '..', {
    message: 'Invalid GitHub repository name',
  });

const responseSchema = z.object({
  full_name: z.string(),
  description: z.string().nullable(),
  stargazers_count: z.number(),
  language: z.string().nullable(),
  html_url: z.string(),
});

export default tool(
  async ({ owner, repo }, config) => {
    if (!ownerSchema.safeParse(owner).success) {
      throw new Error('Invalid GitHub owner name');
    }

    if (!repoSchema.safeParse(repo).success) {
      throw new Error('Invalid GitHub repository name');
    }

    try {
      const res = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        {
          headers: { Accept: 'application/vnd.github+json' },
          signal: combineAbortSignal(config?.signal, 10_000),
        },
      );

      if (res.status === 404) {
        throw new Error('Repository not found or is private');
      }

      if (res.status === 403 || res.status === 429) {
        throw new Error('GitHub API rate limit exceeded, try again later');
      }

      if (!res.ok) {
        throw new Error(`GitHub API returned HTTP ${res.status}`);
      }

      const data: unknown = await res.json();
      const validData = responseSchema.safeParse(data);

      if (!validData.success) {
        throw new Error('Invalid response schema');
      }

      return JSON.stringify({
        name: validData.data.full_name,
        description: validData.data.description ?? '',
        stars: validData.data.stargazers_count,
        language: validData.data.language ?? 'Unknown',
        url: validData.data.html_url,
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }

      if (error instanceof Error) {
        if (error.name === 'TimeoutError') {
          throw new Error('GitHub API request timed out after 10 seconds');
        }

        if (error instanceof SyntaxError) {
          throw new Error('Malformed GitHub API response');
        }

        throw error;
      }

      throw new Error('Failed to fetch GitHub repository information');
    }
  },
  {
    name: 'github_repo_summary',
    description:
      'Retrieves a short summary of a public GitHub repository: its description, star count, main language and URL. Use when the user asks about a public GitHub repository.',
    schema: z.object({
      owner: z
        .string()
        .describe('The GitHub user or organization that owns the repository, for example facebook'),
      repo: z.string().describe('The repository name without the owner, for example react'),
    }),
  },
);
