/* #1462 Artifact agent loop: where an agent puts a proposal and where the page answers. Shared by the page (#1464) and the agent kit (#1463). */
var ARTIFACT_AGENT_DB={collection:'flowview-agent',proposal:'proposal',decision:'decision',maxBytes:262144};
/* #1475 An artifact holds only standalone specs: flowspec.json, versions/<n>.spec.json and agent
   proposals. The page and the kit's validate.cjs (tools/artifact_agent_kit.py reads this line)
   refuse a diagram that still imports or exports topology with this remedy. */
var ARTIFACT_STANDALONE_REMEDY="this diagram still imports or exports topology (topologyImports or topologyExports), and an artifact holds only standalone specs. Flatten the spec in the diagram's repository: run python3 tools/build.py, then node tools/canon/local-imports.mjs <spec> <repository folder or registry.json>, and use its output.";
/* The page's errors for a spec in the artifact (normalized page). A diagram with topology
   declarations gets the remedy in place of the validator's generic text, and its other errors
   (such as missing nodes the providers would supply) are left out. */
function artifactSpecErrors(page){
  var errors=validate(page).errors,marker=': unresolved topology declarations';
  var unresolved=errors.filter(function(error){return error.indexOf(marker)>=0;});
  return unresolved.length?unresolved.map(function(error){return error.slice(0,error.indexOf(marker))+': '+ARTIFACT_STANDALONE_REMEDY;}):errors;
}
