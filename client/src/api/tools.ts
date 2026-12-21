
import { request } from './client.ts';

export type Tool = {
  name: string;
  description: string;
};

/** Retrieves the registered tools available to the agent. */
export async function listTools(): Promise<Tool[]> {
  const data = await request<{ tools: Tool[] }>('/tools');
  return data.tools;
}
