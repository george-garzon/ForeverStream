export type LogLevel = "info" | "warn" | "error";
export interface LogEntry {
  at: string;
  level: LogLevel;
  scope: string;
  message: string;
}

const MAX = 500;
const entries: LogEntry[] = [];

export function log(level: LogLevel, scope: string, message: string): void {
  const entry = { at: new Date().toISOString(), level, scope, message };
  entries.push(entry);
  if (entries.length > MAX) entries.shift();
  const line = `[${entry.at}] ${level.toUpperCase().padEnd(5)} ${scope}: ${message}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = (scope: string) => ({
  info: (m: string) => log("info", scope, m),
  warn: (m: string) => log("warn", scope, m),
  error: (m: string) => log("error", scope, m),
});

export function recentLogs(limit = 200): LogEntry[] {
  return entries.slice(-limit);
}
