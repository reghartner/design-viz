import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

/* #1469: section text accepts headings (# → h4, ## → h5, ### or deeper → h6), numbered lists and
   horizontal rules, so a whole high-level design fits in one section. Only section text: a step
   caption starting with # stays literal. Rendered by the standalone viewer page. */
const spec={page:{title:'Design notes',blocks:[{id:'design',heading:'Design',
  text:['# Overview\nThe service **accepts** events.\n## Flow\n1. Receive\n2. Validate\n   - schema\n3. Store\n---\nAfter the rule.'],
  diagram:{view:'step',autoplay:false,nodes:{a:{title:'Client'},b:{title:'Service'}},rows:[['a','b']],edges:[{from:'a',to:'b'}],
    steps:[{id:'send',edge:'a->b',text:'# literal step heading'}]}}]}};

test('section text renders headings, a numbered list and a rule; step text keeps # literal',async({page,server})=>{
  const name='section-text-blocks';
  await writeFile(path.join(server.root,name+'.json'),JSON.stringify(spec));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),path.join(server.root,name+'.json'),path.join(repo,'template/flowview.html'),path.join(server.root,name+'.html')]);
  await page.goto(server.origin+'/'+name+'.html');
  const text=page.locator('#section-design .sec-text').first();
  await expect(text.locator('h4')).toHaveText('Overview');
  await expect(text.locator('h5')).toHaveText('Flow');
  await expect(text.locator('ol > li')).toHaveCount(3);
  await expect(text.locator('ol > li').nth(1).locator('ul > li')).toHaveText('schema');
  await expect(text.locator('hr')).toHaveCount(1);
  await expect(text.locator('strong')).toHaveText('accepts');
  await expect(text).not.toContainText('# Overview');
  await expect(text).not.toContainText('---');
  await expect(text.locator('h4')).toBeVisible();await expect(text.locator('hr')).toBeVisible();
  // Step captions are not section text.
  await page.locator('#section-design .schip').first().click();
  const caption=page.locator('#section-design .stepline:not(.dv-caption-old) .step-text').first();
  await expect(caption).toContainText('# literal step heading');
  await expect(page.locator('#section-design .stepline h4')).toHaveCount(0);
});
