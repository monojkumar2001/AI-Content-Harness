import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('responsive layout', () => {
  it('includes mobile sidebar and form breakpoints', () => {
    const css = readFileSync(path.join(process.cwd(), 'app/globals.css'), 'utf8');
    expect(css).toContain('@media (max-width: 920px)');
    expect(css).toContain('.sidebar.open');
    expect(css).toContain('.video-frame');
    expect(css).toContain('overflow-x: auto');
  });
});
