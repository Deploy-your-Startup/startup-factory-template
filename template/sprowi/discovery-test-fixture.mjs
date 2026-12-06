import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Real CLI, Git, persistence, patch policy, agent adapters, reviewer and verifier.
// Only Docker Sandboxes and paid model executables are local external stand-ins;
// this does not establish VM isolation, live credentials or model quality.
export function fixture(engine = "claude") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-discovery-test-")));
  const factory = join(root, "factory"); mkdirSync(factory);
  const bin = join(root, "bin"); mkdirSync(bin);
  const source = new URL("../", import.meta.url);
  cpSync(new URL("sprowi", source), join(factory, "sprowi"), { recursive: true, filter: (path) => !/\/(state|tasks|runs|experiments)(\/|$)/.test(path) });
  mkdirSync(join(factory, "scripts"));
  const playbook = new URL("factory.yaml", source);
  if (existsSync(playbook)) cpSync(playbook, join(factory, "factory.yaml"));
  for (const name of ["sprowi.sh", "check-ideas.mjs", "registry.sh"]) cpSync(new URL(`scripts/${name}`, source), join(factory, "scripts", name));
  writeFileSync(join(factory, "projects.yaml"), "projects:\n  - name: board-club\n    repo: https://github.com/example-owner/board-club.git\ntooling: []\n");
  writeFileSync(join(factory, "VISION.md"), "Build a small web product, distribute it and learn from real use.\n");
  cpSync(new URL(".gitignore", source), join(factory, ".gitignore"));
  // The shipped line names this skill. The hub's copy is used before one installed on the machine.
  mkdirSync(join(factory, "skills/deploy-your-startup"), { recursive: true });
  writeFileSync(join(factory, "skills/deploy-your-startup/SKILL.md"), "---\nname: deploy-your-startup\ndescription: How this product is built: checks and deployment.\n---\n\nUse the project's own commands.\n");
  mkdirSync(join(factory, "projects/startups/board-club/docs"), { recursive: true });
  writeFileSync(join(factory, "projects/startups/board-club/docs/product.md"), "# board-club product\n\n## What it is\n\nFriends draw one board game a month.\n");
  const configPath = join(factory, "sprowi/config.default.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  config.engine = engine;
  config.engines.codex.accountIdCommand = "printf synthetic-account";
  writeFileSync(configPath, JSON.stringify(config));
  writeFileSync(join(factory, "sprowi/discovery/config.json"), JSON.stringify({
    timezone: "UTC", language: "English", rounds: 1, preferences: ["solo"], excludedIdeas: [],
    research: { hackerNews: false, storyLimit: 1, commentsPerStory: 0, urls: [] },
  }));
  const git = (...args) => {
    const result = spawnSync("git", ["-c", "user.name=Discovery integration", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: factory, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr); return result.stdout;
  };
  git("init", "-q"); git("config", "commit.gpgsign", "false");
  git("add", "-A"); git("commit", "-qm", "fixture");
  const executable = (name, text) => writeFileSync(join(bin, name), `#!${process.execPath}\n${text}`, { mode: 0o755 });
  executable("npm", `console.log(${JSON.stringify(root)});`);
  executable("sbx", `
import {appendFileSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const args=process.argv.slice(2), stateFile=${JSON.stringify(join(root, "sandboxes.json"))};
const state=existsSync(stateFile)?JSON.parse(readFileSync(stateFile,'utf8')):{};
if(args[0]==='version'){console.log('local external boundary');process.exit(0);}
if(args[0]==='create'&&args.includes('--help')){console.log(existsSync(${JSON.stringify(join(root, "old-sbx"))})?'old create flags':'--skills string');process.exit(0);}
if(args[0]==='ls'){if(existsSync(${JSON.stringify(join(root, "deny-sbx"))})){console.error('synthetic login unavailable');process.exit(1);}console.log('[]');process.exit(0);}
if(args[0]==='env'&&args[1]==='create'){
 // Match the current external CLI: deprecated flags must not pass silently.
 if(args.includes('--auto-approve')){console.error('error: unknown flag: --auto-approve');process.exit(2);}
 if(!args.includes('--force')){console.error('non-interactive create requires --force');process.exit(2);}
 const values={};for(let i=0;i<args.length;i++)if(args[i]==='--env-arg'){const [k,...v]=args[++i].split('=');values[k]=v.join('=');}
 state[values.name]=values;writeFileSync(stateFile,JSON.stringify(state));process.exit(0);
}
if(args[0]==='env'&&args[1]==='rm')process.exit(0);
if(args[0]==='exec'){
 const values=state[args[3]];if(!values)process.exit(97);
 if(values.config&&existsSync(values.config))appendFileSync(${JSON.stringify(join(root, "limits.log"))},JSON.stringify(JSON.parse(readFileSync(values.config,'utf8')).engines.claude.limits)+'\\n');
 const result=spawnSync(args[4],args.slice(5),{cwd:args[2],stdio:'inherit',env:{...process.env,
 SPROWI_ENGINE:values.engine||'',SPROWI_CONFIG:values.config,SPROWI_INPUT_DIR:values.input,
 SPROWI_OUTPUT_DIR:values.output,SPROWI_WORKSPACE:values.workspace,ANTHROPIC_AUTH_TOKEN:'synthetic-placeholder',OPENAI_API_KEY:'synthetic-placeholder'}});
 process.exit(result.status??1);
}
process.exit(98);
`);
  const provider = `
import {mkdirSync,readFileSync,readdirSync,writeFileSync,appendFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const prompt=process.argv.slice(2).find(v=>v.includes('BEGIN TASK DOCUMENT'))||'';
appendFileSync(${JSON.stringify(join(root, "prompts.log"))}, prompt+'\\n');
const modelFlag=process.argv.indexOf('--model');
appendFileSync(${JSON.stringify(join(root, "models.log"))}, JSON.stringify({model:modelFlag>0?process.argv[modelFlag+1]:null})+'\\n');
if(prompt.startsWith('Review')){
 if(!existsSync(${JSON.stringify(join(root, "omit-review"))})){
  const path=/write your verdict as JSON to (.+)\\nand nothing/.exec(prompt)[1];
  mkdirSync(join(path,'..'),{recursive:true});
  writeFileSync(path,JSON.stringify({pass:true,findings:[],scenarios:[]}));
 }
}else if(prompt.includes('Add a keyboard shortcut to the fixture')){
 if(!existsSync(${JSON.stringify(join(root, "no-feature-change"))}))writeFileSync('feature.txt','Keyboard shortcut enabled.\\n');
}else{
 mkdirSync('ideas',{recursive:true});
 const used=readdirSync('ideas').map(n=>Number(n.slice(0,3))).filter(Number.isFinite);
 const reuse=existsSync(${JSON.stringify(join(root, "reuse-numbers"))}), base=reuse?0:Math.max(0,...used);
 const duplicate=existsSync(${JSON.stringify(join(root, "duplicate-rank"))});
 for(let i=1;i<=3;i++){
  const prefix=existsSync(${JSON.stringify(join(root, "title-prefix"))})?readFileSync(${JSON.stringify(join(root, "title-prefix"))},'utf8'):'Distinct customer problem';
  let text='# '+prefix+' '+i+'\\n';
  const headings=['Problem','Evidence','Distribution','Smallest test','Assumption','If validated','Why it might fail','Rationale'];
  if(!existsSync(${JSON.stringify(join(root, "paper-only"))}))headings.push('Web experiment');
  for(const h of headings){
   text+='\\n## '+h+'\\n\\n'+(h==='Web experiment'?'A small web app takes one input and returns a useful result. Use the supported Factory template and deploy with startup after owner approval, then share the URL through a permitted audience channel. Record core_action_completed for eligible visitors.':'If at least five of ten eligible visitors complete the core action in the web app within three days, test customer problem '+i+'. Source: https://example.invalid/evidence')+'\\n';
  }
  if(!existsSync(${JSON.stringify(join(root, "no-personas"))}))text+='\\n## Personas\\n\\n- **User:** Operators who copy data by hand — today: spreadsheets — no because: habit — find them: a public operators forum\\n- **Buyer:** same as user — today: spreadsheets — no because: time — find them: the same forum\\n- **Payer:** nobody yet — today: free tools — no because: no budget — find them: not applicable\\n- **Verdict:** '+(existsSync(${JSON.stringify(join(root, "drop-verdict"))})?'drop':'test')+' — the user is reachable; the incumbent spreadsheet is the objection to test\\n';
  text+='\\n## Rank\\n\\n'+(duplicate?1:i)+'\\n';
  writeFileSync('ideas/'+String(base+i).padStart(3,'0')+'-customer-'+i+'.md',text);
 }
}

if(process.argv[1].endsWith('codex'))console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:40,output_tokens:20}}));
else{
 console.log(JSON.stringify({type:'assistant',message:{usage:{input_tokens:40,output_tokens:20}}}));
 console.log(JSON.stringify({type:'result',num_turns:1,total_cost_usd:0}));
}
`;
  executable("claude", provider); executable("codex", provider);
  const research = join(root, "research.json");
  writeFileSync(research, JSON.stringify({ sources: [{ url: "https://example.invalid/evidence", title: "A real fixture complaint", text: "Operators repeatedly enter the same data manually and ask how to avoid the duplicated work.", observedAt: "2026-01-01T09:00:00Z" }] }));
  // Filing commits the new ideas, so the owner's Git identity is part of the fixture.
  const env = { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", TZ: "UTC", GIT_AUTHOR_NAME: "Discovery integration", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Discovery integration", GIT_COMMITTER_EMAIL: "test@example.invalid" };
  for (const key of Object.keys(env)) if (key.startsWith("SPROWI_")) delete env[key];
  const invoke = (executable, args, extra = {}) => new Promise((resolve) => {
    const child = spawn(executable, args, { cwd: factory, env: { ...env, ...extra } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; }); child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timeout = setTimeout(() => child.kill("SIGKILL"), 30000);
    child.on("close", (status) => { clearTimeout(timeout); resolve({ status, stdout, stderr }); });
  });
  const cli = (args, extra) => invoke(process.execPath, [join(factory, "sprowi/cli.mjs"), ...args], extra);
  return {
    root, factory, research, git, executable,
    run: (args, extra) => cli(["discover", ...args], extra),
    ideas: (args = []) => cli(["ideas", ...args]),
    sprowi: (args, extra) => invoke(join(factory, "scripts/sprowi.sh"), args, extra),
    close: () => rmSync(root, { recursive: true, force: true }),
  };
}
