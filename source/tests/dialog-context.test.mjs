import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app/dialog.js',import.meta.url),'utf8');
const fakePlan = (count, price, rate) => ({
  buyBags:count, bagsEntered:count, weightKg:20, pricePerBag:price,
  costWon:count*price, spreadKg:count*20, pPct:rate, pKg:count*20*rate/100, omPct:50
});
function view(a,b) {
  const delta=a.pKg-b.pKg, costDelta=a.costWon-b.costWon;
  return {plans:{A:a,B:b},phosphorusLower:delta===0?'tie':delta<0?'A':'B',
    costLower:costDelta===0?'tie':costDelta<0?'A':'B',
    differencePKg:Math.abs(delta),differenceWon:Math.abs(costDelta)};
}
function dialogue() {
  const bagView=view(fakePlan(40,5400,0.7),fakePlan(40,7100,1.1));
  const organicView=view(fakePlan(40,5400,0.7),fakePlan(20,7100,1.1));
  const screen = {mode:'om', current:organicView, byMode:{om:organicView,bags:bagView},targetOmKg:250,
                  preset:'own',provenance:'own',areaM2:1000,equalBags:bagView};
  const window={compostDialogueSnapshot:({equalBags})=>({...screen,equalBags:view(
    fakePlan(equalBags,5400,0.7),fakePlan(equalBags,7100,1.1))})};
  vm.runInNewContext(source,{window,Intl});
  return (text,ctx)=>window.CompostDialogue.respond(text,{screen,...ctx});
}
test('a follow-up payment uses the number of bags from the preceding organic matter calculation',()=>{
  const ask=dialogue();
  const answer=ask('그 포대 수로 결제하면 B값은 얼마예요?',{topic:'cost',focus:'B',comparisonMode:'om',metric:'count'});
  assert.match(answer.text,/142,000원/);
  assert.match(answer.text,/20포/);
  assert.equal(answer.comparisonMode,'om');
});
test('a fixed number of bags changes the comparison even when asking if the previous conclusion holds',()=>{
  const ask=dialogue();
  const answer=ask('두 제품을 각 30포씩 사면 그 결론이 남나요?',{topic:'comparison',comparisonMode:'om',metric:'p'});
  assert.equal(answer.comparisonMode,'equalBags');
  assert.match(answer.text,/4\.2 kg/);
  assert.match(answer.text,/6\.6 kg/);
  assert.match(answer.title,/A/);
});
