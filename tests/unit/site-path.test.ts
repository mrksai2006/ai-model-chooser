import { expect, it, vi } from 'vitest';

import { sitePath } from '../../src/build/site-path';

it.each(['/project', '/project/'])('keeps routes and assets under base %s', (base) => {
  vi.stubEnv('BASE_URL', base);

  expect(sitePath()).toBe('/project/');
  expect(sitePath('models/')).toBe('/project/models/');
  expect(sitePath('/mark.svg')).toBe('/project/mark.svg');
  expect(sitePath('/models/#details')).toBe('/project/models/#details');
});

it('keeps links local when served at the domain root', () => {
  vi.stubEnv('BASE_URL', '/');

  expect(sitePath('/')).toBe('/');
  expect(sitePath('/models/')).toBe('/models/');
});
