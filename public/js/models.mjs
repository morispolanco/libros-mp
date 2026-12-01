export const DEEPSEEK_FLASH_MODEL = 'deepseek/deepseek-v4.1-flash-1017';
export const CLAUDE_BATCH_MODEL = 'anthropic/claude-sonnet-5.5:batch';
export const isBatchModel = model => typeof model === 'string' && model.endsWith(':batch');
export const baseModel = model => isBatchModel(model) ? model.slice(0, -6) : model;
export const validBatchId = id => typeof id === 'string' && /^batch[-_][A-Za-z0-9_-]{1,180}$/.test(id);
export const validRequestId = id => typeof id === 'string' && /^arje-[A-Za-z0-9_-]{1,80}$/.test(id);
