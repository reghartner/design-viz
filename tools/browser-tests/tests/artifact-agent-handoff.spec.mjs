import {test,expect} from '../helpers/test.mjs';
import {artifactHost,probe} from '../helpers/artifact-frame.mjs';

/* #1465 Artifact Workbench: an editor's read-only bar offers "Work with an agent". One click
   copies a handoff that names the artifact's own claude.ai link and its agent guide
   (agent/README.md, #1463). The page finds its link from its frame host
   (<artifact uuid>.frame.claudeusercontent.com): the uuid in base58 (Bitcoin alphabet), checked
   with artifact.metadata([link]). When the check fails or cannot run, the text carries a
   placeholder instead and the page says so. When the clipboard refuses, the page shows the text
   in a selectable box. Non-editors and pages without the artifact runtime never see the button.
   Desktop only. */
const {openArtifact}=artifactHost(test);
// Synthetic ids only (computed independently); never a real artifact's.
const UUID='12345678-90ab-4cde-8f01-23456789abcd',LINK='https://claude.ai/artifact/'+'3FP9ScdoN2QhWiNB2vmDZE';
const FRAME_HOST=UUID+'.frame.claudeusercontent.com',PLACEHOLDER='[paste this artifact\'s link]';

async function reader(editor,access){
  const section=editor.locator('#artifact-reader');
  await expect(section).toHaveAttribute('data-access',access);
  return section;
}
const handoffButton=section=>section.getByRole('button',{name:'Work with an agent',exact:true});
const copied=frame=>frame.evaluate(()=>window.__clipboard);
const metadataCalls=frame=>frame.evaluate(()=>window.__metadataCalls);

for(const [label,claude] of [['a viewer who cannot edit',{canEdit:false,metadata:{id:UUID},clipboard:'record'}],
  ['a page without the artifact runtime',{artifact:false,metadata:{id:UUID},clipboard:'record'}]]){
  test(label+' never sees Work with an agent',async({page,server,audit})=>{
    const {editor,frame}=await openArtifact(page,server,audit,{claude,frameHost:FRAME_HOST});
    const section=await reader(editor,'read');
    await expect(section.locator('#artifact-reader-view .node[data-dv-node=inbox]')).toContainText('Artifact inbox');
    await expect(editor.locator('#artifact-agent-handoff')).toHaveCount(0);
    await expect(handoffButton(section)).toHaveCount(0);
    expect(await copied(frame)).toEqual([]);
    expect(await probe(frame)).toEqual({calls:[],errors:[]});
  });
}

test('an editor copies a handoff with the artifact link that metadata confirms',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{metadata:{id:UUID},clipboard:'record'},frameHost:FRAME_HOST});
  const section=await reader(editor,'edit');
  const button=handoffButton(section);
  await expect(button).toBeVisible();
  // It sits in the read-only bar with Edit.
  await expect(section.locator('.artifact-reader-actions #artifact-agent-handoff')).toBeVisible();
  await button.click();
  await expect.poll(()=>copied(frame)).toHaveLength(1);
  const [text]=await copied(frame);
  expect(text).toContain(LINK);
  expect(text).toContain('agent/README.md');
  expect(text).toContain('proposal');
  expect(text).not.toContain(PLACEHOLDER);
  // The link was checked with the runtime before it was used.
  expect(await metadataCalls(frame)).toEqual([[LINK]]);
  const status=editor.locator('#artifact-agent-handoff-status');
  await expect(status).toBeVisible();await expect(status).toContainText('Copied');
  await expect(status).not.toContainText('could not confirm');
  await expect(editor.locator('#artifact-agent-handoff-text')).toHaveCount(0);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('while the link check is pending the button waits; once it settles a click copies the confirmed link',async({page,server,audit})=>{
  // The copy must run inside the click itself (the clipboard needs the viewer's gesture), so the
  // button is not usable until the page knows which text it will copy.
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{metadata:{id:UUID,hold:true},clipboard:'record'},frameHost:FRAME_HOST});
  await reader(editor,'edit');
  const button=editor.locator('#artifact-agent-handoff');
  await expect.poll(()=>metadataCalls(frame)).toEqual([[LINK]]);
  await expect(button).toBeVisible();
  await expect(button).toBeDisabled();
  await expect(button).toHaveText(/Checking link/);
  expect(await copied(frame)).toEqual([]);
  await frame.evaluate(()=>window.__releaseMetadata());
  await expect(button).toBeEnabled();
  await expect(button).toHaveText('Work with an agent');
  await button.click();
  await expect.poll(()=>copied(frame)).toHaveLength(1);
  const [text]=await copied(frame);
  expect(text).toContain(LINK);
  expect(text).not.toContain(PLACEHOLDER);
  await expect(editor.locator('#artifact-agent-handoff-status')).toContainText('Copied');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('when metadata names another artifact, the handoff carries the paste placeholder and says so',async({page,server,audit})=>{
  const other='fedcba98-7654-4321-8fed-cba987654321';
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{metadata:{id:other},clipboard:'record'},frameHost:FRAME_HOST});
  const section=await reader(editor,'edit');
  await handoffButton(section).click();
  await expect.poll(()=>copied(frame)).toHaveLength(1);
  const [text]=await copied(frame);
  expect(text).toContain(PLACEHOLDER);
  expect(text).not.toContain('claude.ai/artifact/');
  expect(text).toContain('agent/README.md');
  const status=editor.locator('#artifact-agent-handoff-status');
  await expect(status).toContainText('Copied');
  await expect(status).toContainText('could not confirm');
  await expect(status).toContainText(PLACEHOLDER);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a page that is not on an artifact frame host copies the placeholder without asking metadata',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{metadata:{id:UUID},clipboard:'record'}});
  const section=await reader(editor,'edit');
  await handoffButton(section).click();
  await expect.poll(()=>copied(frame)).toHaveLength(1);
  const [text]=await copied(frame);
  expect(text).toContain(PLACEHOLDER);
  expect(text).not.toContain('claude.ai/artifact/');
  expect(await metadataCalls(frame)).toEqual([]);
  await expect(editor.locator('#artifact-agent-handoff-status')).toContainText('could not confirm');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a runtime without metadata copies the placeholder',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{clipboard:'record'},frameHost:FRAME_HOST});
  const section=await reader(editor,'edit');
  await handoffButton(section).click();
  await expect.poll(()=>copied(frame)).toHaveLength(1);
  expect((await copied(frame))[0]).toContain(PLACEHOLDER);
  await expect(editor.locator('#artifact-agent-handoff-status')).toContainText('could not confirm');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('when the clipboard refuses, the handoff is shown in a selectable box',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{metadata:{id:UUID},clipboard:'reject'},frameHost:FRAME_HOST});
  const section=await reader(editor,'edit');
  await handoffButton(section).click();
  const box=editor.locator('#artifact-agent-handoff-text');
  await expect(box).toBeVisible();
  const text=await box.inputValue();
  expect(text).toContain(LINK);expect(text).toContain('agent/README.md');
  await expect(box).toHaveAttribute('readonly','');
  // The text is selected, ready to copy by hand.
  expect(await box.evaluate(node=>node.selectionStart===0 && node.selectionEnd===node.value.length)).toBe(true);
  await expect(editor.locator('#artifact-agent-handoff-status')).not.toContainText('Copied');
  expect(await copied(frame)).toEqual([]);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});
