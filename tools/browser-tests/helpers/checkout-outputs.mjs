/* #1517: the browser setups build the identity-off sample in the checkout, because specs and the
   tools they import read the built pages and runtime there. They must leave the checkout's build
   outputs as they found them, so a company fork never injects or publishes that sample.

   Contract matrix (rule -> check):
   O1 after the run, every build output the setups write (tools/generated-paths.json pages,
      runtime and native bundle, the artifact page and agent kit, Forge's static viewer) has the
      same bytes as before the setup, and an output absent before is absent again
      -> guardCheckoutOutputs(repo): restore() then verify(), run by each setup's teardown.
   O2 a setup that fails part way also puts the outputs back -> restore() in each setup's catch. */
import {createHash} from 'node:crypto';
import {cpSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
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
  const saved=mkdtempSync(path.join(tmpdir(),'flowview-checkout-outputs-'));
  const present=names.filter(name=>existsSync(path.join(repo,name)));
  for(const name of present)cpSync(path.join(repo,name),path.join(saved,name),{recursive:true});
  return {
    restore(){
      if(!existsSync(saved))return;
      for(const name of names){
        rmSync(path.join(repo,name),{recursive:true,force:true});
        if(present.includes(name))cpSync(path.join(saved,name),path.join(repo,name),{recursive:true});
      }
      rmSync(saved,{recursive:true,force:true});
    },
    verify(){
      const after=inventory(repo,names);
      const changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(name=>before[name]!==after[name]).sort();
      if(changed.length)throw new Error('Browser setup changed the checkout build outputs (#1517); a company fork would '+
        'inject or publish the identity-off sample. Changed, added or removed:\n  '+changed.slice(0,20).join('\n  ')+
        (changed.length>20?'\n  … '+(changed.length-20)+' more':''));
    },
  };
}

// Wraps a global setup: outputs are put back when the setup fails or the run ends, then checked.
export async function guarded(repo,setup){
  const guard=guardCheckoutOutputs(repo);
  let teardown;
  try{teardown=await setup();}catch(error){guard.restore();throw error;}
  return async()=>{try{if(teardown)await teardown();}finally{guard.restore();}guard.verify();};
}
