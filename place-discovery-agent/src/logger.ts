import { Logger } from './types';

function emit(level: string, message: string, fields?: Record<string, unknown>): void {
  const line = JSON.stringify({ level, message, ...(fields ?? {}) });
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const consoleLogger: Logger = {
  info: (message, fields) => emit('info', message, fields),
  warn: (message, fields) => emit('warn', message, fields),
  error: (message, fields) => emit('error', message, fields),
};
