/* #1517: the browser setups must leave the checkout's build outputs as they found them, so a
   company fork never injects or publishes the identity-off sample the contracts build.

   Contract matrix (rule -> check):
   O1 after the run, every build output the setups write (tools/generated-paths.json pages,
      runtime and native bundle, the artifact page and agent kit, Forge's static viewer) has the
      same bytes as before the setup, and an output absent before is absent again
      -> guardCheckoutOutputs(repo).verify(), run by each setup's teardown. */
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';

export function checkoutOutputs(repo){
  const {pages,runtime,native}=JSON.parse(readFileSync(path.join(repo,'tools/generated-paths.json'),'utf8'));
  return [...pages,runtime,native,'workbench/artifact.html','workbench/agent','apps/confluence/static'];
}

function inventory(repo,names){
  const files={};
  const visit=relative=>{
    const full=path.join(repo,relative);
    if(!existsSync(full))return;
    if(statSync(full).isDirectory()){for(const name of readdirSync(full).sort())visit(path.join(relative,name));return;}
    files[relative.split(path.sep).join('/')]=createHash('sha256').update(readFileSync(full)).digest('hex');
  };
  for(const name of names)visit(name);
  return files;
}

export function guardCheckoutOutputs(repo){
  const names=checkoutOutputs(repo),before=inventory(repo,names);
  return {
    verify(){
      const after=inventory(repo,names);
      const changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(name=>before[name]!==after[name]).sort();
      if(changed.length)throw new Error('Browser setup changed the checkout build outputs (#1517); a company fork would '+
        'inject or publish the identity-off sample. Changed, added or removed:\n  '+changed.slice(0,20).join('\n  ')+
        (changed.length>20?'\n  … '+(changed.length-20)+' more':''));
    },
  };
}
