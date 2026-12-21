
import type { RequestHandler } from 'express';
import { sendSuccess } from '../utils/apiResponse.js';

type ToolInfo = {
  name: string;
  description: string;
};

/** Handles retrieval of the registered tools available to the agent. */
export class ToolController {
  constructor(private readonly tools: readonly ToolInfo[]) {}

  /** Returns registered tool names and descriptions alphabetically. */
  list: RequestHandler = (_req, res) => {
    const tools = this.tools
      .map(({ name, description }) => ({ name, description }))
      .sort((a, b) => a.name.localeCompare(b.name));

    sendSuccess(res, 200, 'Tools retrieved', { tools });
  };
}
