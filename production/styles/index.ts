import { brandStyles } from './brand.ts';
import { merchStyles } from './merch.ts';
import { publicStyles } from './public.ts';
import { sitePhotosStyles } from './site-photos.ts';
import { siteStyles } from './site.ts';
import { workspaceStyles } from './workspace.ts';

export const stylesheets: ReadonlyMap<string, string> = new Map([
  ['/assets/brand.css', brandStyles],
  ['/assets/merch.css', merchStyles],
  ['/assets/public.css', publicStyles],
  ['/assets/site-photos.css', sitePhotosStyles],
  ['/assets/site.css', siteStyles],
  ['/assets/workspace.css', workspaceStyles],
]);
