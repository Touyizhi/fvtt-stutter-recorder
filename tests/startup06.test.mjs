import assert from "node:assert/strict";
import test from "node:test";
import {makeStartup06,validStartup06} from "../scripts/startup06.mjs";

const origin=1_800_000_000_123.125;
const id="11111111-1111-1111-1111-111111111111",bootId="22222222-2222-2222-2222-222222222222";
const same={version:1,id,bootId,source:"client-only",navigationAtMs:Math.round(origin*10)/10,hostNavigationAtMs:origin,
  page:{preloadMs:21,marks:{"ready-dispatch-returned":920},timing:{},stages:[],frames:[]}};
test("the host document, early phase and confirmed on-board action stay pinned together",()=>{
  const rows=[],rec=makeStartup06({origin,publish:row=>rows.push(row)});
  rec.worldLoad({navigationAtMs:origin,attachedMs:540,milestones:{ready:908},throughMs:920,state:"ready",stages:[]});
  rec.interaction({kind:"board-selected",fromMs:910,toMs:920});
  rec.receive({...same,navigationAtMs:origin-300});
  assert.equal(rows.length,0);
  rec.receive(same);
  assert.equal(validStartup06(rows[0]),true);
  assert.equal(rows[0].interaction,undefined);
  rec.interaction({kind:"board-pointer-handled",fromMs:1200,toMs:1240});
  assert.deepEqual(rows.at(-1).interaction,{kind:"board-pointer-handled",fromMs:1200,toMs:1240});
  rec.receive({...same,id:bootId});
  assert.equal(rows.length,2,"another host navigation cannot replace an in-progress page");
});
test("a cutoff forbids a later user action and still accepts the same finished host snapshot",()=>{
  const rows=[],x=makeStartup06({origin,publish:row=>rows.push(row)});
  x.receive(same);
  x.stop(origin+930);x.interaction({kind:"board-selected",fromMs:935,toMs:950});
  assert.equal(rows.at(-1).interaction,undefined);
  x.receive({...same,closedAtMs:origin+930});
  assert.equal(rows.at(-1).closedAtMs,origin+930);
});
