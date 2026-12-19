const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

// Compile in a private temporary directory so the server components can be
// rendered against fixtures without a live Sleeper connection or Next server.
const directory = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"dynasteez-view-"));
after(()=>fs.rmSync(directory,{recursive:true,force:true}));
for (const file of ["app/components/tournament.tsx","app/components/avatar.tsx","lib/postseason.ts",
  "app/components/playoff-coverage.tsx","lib/weekly-editorial.ts","lib/newsletter-lineup.ts",
  "lib/season-odds.ts","lib/playoff-odds.ts","lib/odds-math.ts","lib/league-results.ts","lib/sleeper-model.ts","lib/league-identity.ts"]) {
  const source = fs.readFileSync(path.join(__dirname,"..",file),"utf8").replaceAll("@/lib/","./");
  const compiled = ts.transpileModule(source,{compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX
  }}).outputText.replace(/require\("(react(?:\/jsx-runtime)?)"\)/g,(_,id)=>"require("+JSON.stringify(require.resolve(id))+")");
  fs.writeFileSync(path.join(directory,path.parse(file).name+".js"),compiled);
}
const {Tournament} = require(path.join(directory,"tournament.js"));
const {championshipSlots} = require(path.join(directory,"postseason.js"));
const teams = Array.from({length:10},(_,i)=>({id:i+1,name:"Club "+(i+1),avatars:["https://example.org/"+i+".png"]}));
function render(through,a=3,b=4) {
  const low=Math.max(a,b),high=Math.min(a,b);
  const draw = [
    {r:1,t1:3,t2:6,w:a,l:9-a},{r:1,t1:4,t2:5,w:b,l:9-b},
    {r:2,t1:1,t2:low,w:1,l:low},{r:2,t1:2,t2:high,w:2,l:high},
    {r:2,p:5,t1:9-a,t2:9-b},{r:3,p:3,t1:low,t2:high},
    {r:3,p:1,t1:1,t2:2,w:1,l:2}
  ];
  const slots = championshipSlots(teams.map(t=>t.id),through<14?[]:draw,through);
  const match = (week,x,y)=>{
    if (!x || !y || through<14) return;
    const g=draw.find(s=>s.r+14===week && s.t1===x && s.t2===y);
    return {week,sides:[x,y],status:week<=through?"final":"upcoming",scores:g?.w===y?[100,120]:[120,100],advanced:g?.w};
  };
  return renderToStaticMarkup(React.createElement(Tournament,{teams,slots,through,match,
    projected:()=>undefined,rules:{weeks:[15,16],confirmed:true,tiebreak:null}}));
}
test("picture and opening round keep the draw conditional and separate from coverage",()=>{
  for(const week of [9,13,14]){
    const html=render(week);
    assert.match(html,/stroke-dasharray/);
    assert.match(html,/TBD/);
    assert.equal(html.match(/class="po-game"/g).length,7);
    assert.doesNotMatch(html,/<p>|[Ff]ifth place|[Tt]hird place/);
    if(week<14) assert.match(html,/Hypothetical/);
  }
});
test("the top quarterfinal winner feeds the first seed after every reseed",()=>{
  for(const a of [3,6]) for(const b of [4,5]){
    const html=render(15,a,b);
    assert.doesNotMatch(html,/stroke-dasharray/);
    const first=html.split("</article>")[0];
    assert.ok(first.includes("Club "+Math.max(a,b)));
    assert.match(first,/data-won="true"/);
  }
});
test("completed draw highlights champion and shows both aggregate legs",()=>{
  const html=render(17);
  assert.match(html,/League champion/);
  assert.match(html,/aria-label="Champion"/);
  assert.match(html,/W15 120.00 · W16 120.00/);
  assert.match(html,/240.00/);
  assert.match(html,/last-place punishment/);
  assert.match(html,/example.org\/0.png/);
});

test("offseason coverage recaps the final without previewing the placement game",()=>{
  const {Coverage,Storylines}=require(path.join(directory,"playoff-coverage.js"));
  const final={week:17,id:"title",status:"final",sides:[1,2],scores:[104,101],advanced:1};
  const third={...final,id:"third",sides:[3,4],advanced:3};
  const props={teams,through:17,season:{regular:[],final:[final,third],uncertain:new Set(),
    weeks:[{week:17,games:[final,third]}]},rules:{weeks:[15,16]},match:()=>undefined,
    projected:()=>undefined,slots:[{round:3,place:1,game:{w:1,l:2}},{round:3,place:3,a:3,b:4}]};
  const html=renderToStaticMarkup(React.createElement(Coverage,props));
  assert.match(html,/Club 1 wins the championship/);
  assert.doesNotMatch(html,/Matchup Previews|Club 3/);
  assert.match(renderToStaticMarkup(React.createElement(Storylines,props)),/How Club 1 won it all/);
});
