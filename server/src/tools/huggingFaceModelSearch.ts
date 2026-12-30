import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal } from '../utils/toolSignal.js';

/** Common Hugging Face task names the user is likely to ask about. */
const TASKS = [
  'text-generation',
  'summarization',
  'translation',
  'text-classification',
  'question-answering',
  'feature-extraction',
  'automatic-speech-recognition',
  'text-to-speech',
  'text-to-image',
  'image-classification',
] as const;

/** Only the fields we need from each model the API returns. */
const modelsSchema = z.array(
  z.object({
    id: z.string(),
    downloads: z.number().optional(),
    likes: z.number().optional(),
    pipeline_tag: z.string().optional(),
  }),
);

/** Finds popular AI models on Hugging Face by name, by task, or both. */
export default tool(
  async ({ search, task }, config) => {
    if (!search && !task) {
      throw new Error('Give a search word, a task, or both');
    }

    const url = new URL('https://huggingface.co/api/models');
    if (search) url.searchParams.set('search', search);
    if (task) url.searchParams.set('pipeline_tag', task);
    url.searchParams.set('sort', 'downloads');
    url.searchParams.set('direction', '-1');
    url.searchParams.set('limit', '5');

    const res = await fetch(url.toString(), { signal: combineAbortSignal(config?.signal, 10_000) });
    if (!res.ok) {
      throw new Error(`Hugging Face returned HTTP ${res.status}`);
    }

    const parsed = modelsSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new Error('Unexpected response from Hugging Face');
    }
    if (parsed.data.length === 0) {
      return 'No models found on Hugging Face for that search.';
    }

    return parsed.data
      .map(
        (model, i) =>
          `${i + 1}. ${model.id} (${model.pipeline_tag ?? 'unknown task'}): ` +
          `${model.downloads ?? 0} downloads, ${model.likes ?? 0} likes, https://huggingface.co/${model.id}`,
      )
      .join('\n');
  },
  {
    name: 'huggingface_model_search',
    description:
      'Finds the most downloaded AI models on Hugging Face. Use when the user wants a model for a task, such as summarization, or by name, such as llama.',
    schema: z.object({
      search: z
        .string()
        .max(100)
        .optional()
        .describe('Words in the model name, e.g. "llama" or "hindi". Leave out to search by task only.'),
      task: z
        .enum(TASKS)
        .optional()
        .describe('What the model should do, e.g. "summarization" or "text-generation".'),
    }),
  },
);
