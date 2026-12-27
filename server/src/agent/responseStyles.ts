/** System prompt line for each response style. To add a style on the server, add one line here. */
export const RESPONSE_STYLES = {
  default: '',
  concise: 'Keep answers short: lead with the answer and leave out details the user did not ask for.',
  detailed: 'Give thorough answers: explain the reasoning, add useful context, and include examples when they help.',
  friendly: 'Write in a warm, conversational tone and use simple, encouraging words.',
};

export type ResponseStyle = keyof typeof RESPONSE_STYLES;

export const DEFAULT_RESPONSE_STYLE: ResponseStyle = 'default';

/** Every accepted style value, used by the chat model and the request validators. */
export const responseStyleNames = Object.keys(RESPONSE_STYLES) as ResponseStyle[];
