import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dispatch } from '../services/pages-dispatch/worker.mjs';

test('pages dispatcher posts a workflow_dispatch for main and fails loudly otherwise', async () => {
  let call;
  const ok = async (url, init) => { call = { url, init }; return new Response(null, { status: 204 }); };
  assert.equal(await dispatch({ GITHUB_TOKEN: 't' }, ok), 204);
  assert.equal(call.url, 'https://api.github.com/repos/COF-RyLopez/fresno-storm-watch/actions/workflows/pages.yml/dispatches');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.authorization, 'Bearer t');
  assert.deepEqual(JSON.parse(call.init.body), { ref: 'main' });
  await assert.rejects(dispatch({}, ok), /GITHUB_TOKEN/);
  await assert.rejects(dispatch({ GITHUB_TOKEN: 't' }, async () => new Response('nope', { status: 403 })), /403/);
});

test('a site update on main waits its turn, and no job can hold up the next one for long', async () => {
  const workflow = await readFile(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  assert.match(workflow, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n') + 7).split(/^  (?=[\w-]+:$)/m).filter(job => /^[\w-]+:\n/.test(job));
  assert.deepEqual(jobs.map(job => job.match(/^[\w-]+/)[0]), ['verify', 'deploy', 'archive-forecasts']);
  for (const job of jobs) {
    const minutes = Number(job.match(/^    timeout-minutes: (\d+)/m)?.[1]);
    assert(minutes > 0 && minutes <= 15, `${job.match(/^[\w-]+/)[0]} needs a timeout-minutes of 15 or less`);
  }
});
