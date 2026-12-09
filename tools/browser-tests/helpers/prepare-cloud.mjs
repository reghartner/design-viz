import {chromium} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {guardCheckoutOutputs} from './checkout-outputs.mjs';
export default async function(){
  const guard=guardCheckoutOutputs(fileURLToPath(new URL('../../..',import.meta.url)));
  const browser=await chromium.launch();await browser.close();
  execFileSync('python3',[fileURLToPath(new URL('../../../tools/build.py',import.meta.url)),'--no-config','--no-library','--no-catalog'],{stdio:'inherit'});
  return ()=>guard.verify();
}
