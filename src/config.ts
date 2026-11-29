// Non-secret settings for the home Sprite (connection ids, room names, paths), loaded before anything
// else reads process.env. No keys live here: every key is in Fly's connector settings.
import { existsSync, readFileSync } from 'node:fs';

const file = process.env.TWINS_ENV_FILE ?? '/home/sprite/twins.env';
if (existsSync(file)) {
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    const i = l.indexOf('=');
    if (i > 0 && !l.startsWith('#') && !process.env[l.slice(0, i)]) process.env[l.slice(0, i)] = l.slice(i + 1);
  }
}
