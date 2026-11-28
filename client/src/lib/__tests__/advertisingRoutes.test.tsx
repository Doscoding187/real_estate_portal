import { render, screen } from '@testing-library/react';
import { Route, Router, Switch } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { describe, expect, it } from 'vitest';
import appSource from '../../App.tsx?raw';
import developerSource from '../../pages/DeveloperRoutes.tsx?raw';

/**
 * Builds a Switch from the real <Route path="..."> patterns in the given
 * source, in source order, so a shadowing route (such as the public
 * /agent/:id profile) is caught the way the app would resolve it.
 */
function resolve(source: string, prefix: string, url: string) {
  const paths = Array.from(source.matchAll(/<Route path="(\/[^"]*)"/g))
    .map(match => match[1])
    .filter(path => path.startsWith(prefix));
  const { hook } = memoryLocation({ path: url, static: true });
  const { unmount } = render(
    <Router hook={hook}>
      <Switch>
        {paths.map(path => (
          <Route key={path} path={path}>
            <div data-testid="matched">{path}</div>
          </Route>
        ))}
      </Switch>
    </Router>,
  );
  const matched = screen.queryByTestId('matched')?.textContent ?? null;
  unmount();
  return matched;
}

describe('advertising routes are not shadowed by public profile routes', () => {
  it.each(['/agent/advertising', '/agent/advertising/book', '/agent/advertising/123'])(
    '%s reaches the agent workspace, not /agent/:id',
    url => {
      expect(resolve(appSource, '/agent/', url)).toMatch(/^\/agent\/advertising/);
    },
  );

  it.each(['/developer/advertising', '/developer/advertising/book', '/developer/advertising/123'])(
    '%s reaches the developer workspace',
    url => {
      expect(resolve(developerSource, '/developer', url)).toMatch(/^\/developer\/advertising/);
    },
  );

  it.each(['/agency/advertising', '/agency/advertising/book', '/agency/advertising/123'])(
    '%s falls in the agency workspace catch-all',
    url => {
      expect(resolve(appSource, '/agency/', url)).toBe('/agency/*');
    },
  );
});
