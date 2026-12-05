import { readFileSync } from 'node:fs';

const STYLESHEET_FILES = [
  '../index.css',
  '../styles/app-system.css',
  '../styles/surfaces.css',
  '../styles/workbench.css',
] as const;

export function readStellarStylesheet(metaUrl: string): string {
  return STYLESHEET_FILES.map((file) => readFileSync(new URL(file, metaUrl), 'utf8')).join('\n');
}
