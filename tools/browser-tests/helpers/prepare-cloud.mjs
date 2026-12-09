import {chromium} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {guarded} from './checkout-outputs.mjs';
// #1517: builds write into the checkout; checkout-outputs.mjs puts its outputs back afterward.
export default function prepare(){return guarded(fileURLToPath(new URL('../../..',import.meta.url)),setup);}

async function setup(){
  const browser=await chromium.launch();await browser.close();
  execFileSync('python3',[fileURLToPath(new URL('../../../tools/build.py',import.meta.url)),'--no-config','--no-library','--no-catalog'],{stdio:'inherit'});
}
