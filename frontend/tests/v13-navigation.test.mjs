
import assert from 'node:assert/strict';
import test from 'node:test';
import {navigationHash, resolveNavigation} from '../src/navigation.js';

test('a question run can open its evaluation case and return to the original or replay run', () => {
 for (const page of ['agent', 'evaluation']) {
  const route = {page, view: 'run_84fb9dd6e2c14996bded985e0a7737a9'};
  assert.deepEqual(resolveNavigation(navigationHash(route)), route);
  assert.deepEqual(resolveNavigation(page + '/unknown'), {page, view: ''});
 }
});
