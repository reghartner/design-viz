import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect,pastePage,closeTools} from '../helpers/test.mjs';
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

/* Review (cycle 1): the desktop editor's live preview of a section paragraph renders the same
   blocks while typing; a step caption's preview keeps them literal. */
test('the editor preview of section text renders blocks while typing; a step caption preview stays literal',async({page,server})=>{
  const fixture={page:{title:'Blocks preview',sections:[{heading:'Notes',text:['Start here'],diagram:{view:'step',autoplay:false,
    nodes:{a:{title:'Alpha'}},rows:[['a']],steps:[{id:'first',text:'First',nodes:['a']}]}}]}};
  await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(fixture,null,2));await closeTools(page);
  await page.locator('#docview [data-dv-para="0"]').dblclick();
  const edit=page.getByRole('textbox',{name:'Edit section text',exact:true});await expect(edit).toBeFocused();
  await edit.fill('# Overview\n1. One\n2. Two\n---\nDone');
  const preview=page.getByRole('region',{name:'Live Markdown preview',exact:true});
  await expect(preview.locator('h4')).toHaveText('Overview');
  await expect(preview.locator('ol > li')).toHaveText(['One','Two']);
  await expect(preview.locator('hr')).toHaveCount(1);
  await edit.press('Escape');await expect(edit).toHaveCount(0);
  const line=page.locator('#docview .termbar .stepline:not(.dv-caption-old)');
  await line.locator('.step-text').dblclick();
  const stepEdit=line.getByRole('textbox',{name:'Edit step text',exact:true});await expect(stepEdit).toBeFocused();
  await stepEdit.fill('# Not a heading\n1. not a list');
  const stepPreview=line.getByRole('region',{name:'Live Markdown preview',exact:true});
  await expect(stepPreview).toContainText('# Not a heading');
  await expect(stepPreview.locator('h4,h5,h6,ol,hr')).toHaveCount(0);
  await stepEdit.press('Escape');await expect(stepEdit).toHaveCount(0);
});
