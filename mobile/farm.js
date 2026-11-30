
"use strict";
const SURVEY = {"q":[0.5,1.0,1.7],"matrix":[[41,103,249],[8,43,354],[10,11,547]],"regions":{"강원특별자치도":[[1,13,12],[0,1,26],[1,1,96]],"경기도":[[8,7,31],[0,2,31],[0,0,61]],"경상남도":[[5,6,27],[2,6,53],[0,1,97]],"경상북도":[[9,34,59],[0,2,60],[0,0,43]],"전라남도":[[3,2,28],[1,7,45],[0,2,92]],"전북특별자치도":[[5,15,19],[1,9,35],[0,1,61]],"제주특별자치도":[[0,2,3],[0,3,7],[8,3,14]],"충청남도":[[9,17,54],[2,4,56],[1,2,38]],"충청북도":[[1,7,15],[2,9,37],[0,1,36]]}};
const $ = id => document.getElementById(id);
const sides = ["A","B"];
const localFile = location.protocol === "file:";
const state = {mode:"bags", preset:"survey", editedDemo:false, showIssues:false, sampleSoil:false, editedSoilExample:false};
const fmt = n=>new Intl.NumberFormat("ko-KR",{maximumFractionDigits:2}).format(n);
const money = n=>new Intl.NumberFormat("ko-KR",{maximumFractionDigits:0}).format(n);
const names = ["유기물 부족","유기물 적정","유기물 초과"], pNames=["인산 부족","인산 적정","인산 초과"];
function tag(t,txt){const el=document.createElement(t);el.textContent=txt;return el}
function buildProduct(s){
  const group=document.createElement("section");group.className="product";group.setAttribute("aria-label","퇴비 "+s);
  const h=document.createElement("h3");const badge=tag("span",s);badge.className=s==="A"?"badge":"badge b";h.append(badge,document.createTextNode("퇴비 "+s));group.append(h);
  const fields = [
    ["pack","포대 무게","kg","any"],
    ["bags","살포할 포대 수","포","1"],
    ["p","총인산","%","any"],
    ["om","유기물 실측값","%","any"],
    ["price","포대 가격","원, 선택","1"]
  ];
  const container=document.createElement("div");
  container.className="product-fields";
  group.append(container);
  for(const [key,label,unit,step] of fields){
    const wrap=document.createElement("div");
    wrap.className="fieldgroup";
    wrap.id=key+"Label"+s;
    const field=document.createElement("label");
    field.className="field";
    field.htmlFor=key+s;
    const unitTag=tag("span",unit); unitTag.className="unit";
    field.append(document.createTextNode(label+" "),unitTag);
    const input=document.createElement("input");
    input.type="number"; input.id=key+s; input.min=0; input.step=step;
    input.inputMode=step==="1"?"numeric":"decimal";
    input.setAttribute("aria-label","퇴비 "+s+" "+label+" ("+unit+")");
    input.placeholder=key==="price"?"선택 입력":"값 입력";
    if(key==="p"||key==="om")input.max=100;
    field.append(input); wrap.append(field); container.append(wrap);
    if(key==="p"){
      const check=document.createElement("label");
      check.className="check";
      const box=document.createElement("input");
      box.type="checkbox"; box.id="unknown"+s;
      box.setAttribute("aria-label","퇴비 "+s+" 인산 함량 모름");
      check.append(box,document.createTextNode("인산 함량 모름"));
      wrap.append(check);
    }
  }
  $("products").append(group);
}
sides.forEach(buildProduct);
function num(id,opts={}){
  const el=$(id),raw=el.value.trim();const n=el.valueAsNumber;
  const invalid=el.validity.badInput||raw!==""&&(!Number.isFinite(n)||n<0||opts.positive&&n===0||opts.percent&&n>100||opts.int&&!Number.isInteger(n)||n>1e12);
  el.setAttribute("aria-invalid",String(!!invalid));return invalid||raw===""?null:n;
}
const Q=SURVEY.q;
// Both the visible table and dialogue use this calculation. Inputs are as-applied.
function calculatePurchasePlan(mode, inputs, target, area) {
  const {weight, bags, p, om, pricePer, unknown} = inputs;
  let mass = null, count = null;
  if (mode === "bags") {
    count = bags;
    if (weight !== null && bags !== null) mass = weight * bags;
  } else if (om !== null && target !== null) {
    mass = target * 100 / om;
    if (!Number.isFinite(mass)) mass = null;
    if (mass !== null && weight !== null) {
      const exact = mass / weight;
      if (Number.isFinite(exact)) count = Math.ceil(Number(exact.toPrecision(14)));
    }
  }
  const finite = value => Number.isFinite(value) ? value : null;
  const price = pricePer === null || count === null ? null : finite(pricePer * count);
  const point = mass !== null && p !== null ? finite(mass * (p / 100)) : null;
  const span = mass !== null && unknown ? Q.map(percent => mass * (percent / 100)) : null;
  return {mass, count, price, point, span, unknown, area, p, om, weight, bags, pricePer};
}
function plan(s,area,target,issues){
  const weight=num("pack"+s,{positive:true}), bags=num("bags"+s,{int:true}), om=num("om"+s,{positive:true,percent:true}), pricePer=num("price"+s,{int:true});
  const unknown=$("unknown"+s).checked;const p=unknown?null:num("p"+s,{percent:true});
  $("p"+s).disabled=unknown;if(unknown)$("p"+s).setAttribute("aria-invalid","false");
  $("bagsLabel"+s).hidden=state.mode==="om"; $("omLabel"+s).hidden=state.mode!=="om";
  if(state.mode==="bags"&&(weight===null||bags===null))
    issues.push(s+"의 살포 무게를 계산하려면 "+[weight===null?"포대 무게":"",bags===null?"살포할 포대 수":""].filter(Boolean).join("·")+" 항목을 확인하세요.");
  if(state.mode==="om"){
    if(om===null)issues.push(s+"의 현물 유기물 실측값(0 초과~100%)이 필요합니다.");
    if(weight===null)issues.push(s+"의 구입 포대 수를 계산하려면 포대 무게를 입력하세요.");
  }
  if(!unknown&&p===null)issues.push(s+"의 인산 함량(0~100%)을 입력하거나 ‘인산 함량 모름’을 선택하세요.");
  if($("price"+s).getAttribute("aria-invalid")==="true")issues.push(s+"의 가격은 0원 이상의 정수로 입력하세요.");
  return calculatePurchasePlan(state.mode,{weight,bags,p,om,pricePer,unknown},target,area);
}
function phosphorusTie(a,b) {
  return Math.abs(a-b) <= 1e-9*Math.max(1,a,b);
}
function amounts(a,factor=1,unit=" kg"){
  if(a.point!==null)return fmt(a.point*factor)+unit;
  if(a.span)return fmt(a.span[0]*factor)+"~"+fmt(a.span[2]*factor)+unit;
  return "—";
}
function linkText(x){return x===null?"—":fmt(x)}
function compare(){
  const area=num("area",{positive:true});const target=num("target",{positive:true});const issues=[];
  if(area===null)issues.push("10a당 수치를 보려면 0보다 큰 필지 면적을 입력하세요.");
  if(state.mode==="om"&&target===null)issues.push("목표 유기물량을 0보다 크게 입력하세요.");
  const [a,b]=sides.map(s=>plan(s,area,target,issues));
  state.currentComparison = {plans:[a,b], target, area};
  for(const el of document.querySelectorAll("[data-mode]")){el.classList.toggle("on",el.dataset.mode===state.mode);el.setAttribute("aria-pressed",String(el.dataset.mode===state.mode))}
  $("targetBox").hidden=state.mode!=="om";$("modeHelp").textContent=state.mode==="om"?"같은 양의 유기물을 투입한다는 조건입니다. 실제 살포 무게와 구매할 온전한 포대 수를 구분해 표시합니다.":"입력한 포대를 모두 살포하는 경우입니다. 각 구매안의 포대 무게와 수를 따로 바꿀 수 있습니다.";
  const unknown=a.unknown||b.unknown;
  const complete=[a,b].every(x=>x.point!==null||x.span);
  const diff=complete&&!unknown?Math.abs(a.point-b.point):null;const same=diff!==null && phosphorusTie(a.point,b.point);
  $("headline").textContent=diff!==null?(same?"두 구매안의 인산량이 같습니다":(a.point<b.point?"A":"B")+"가 "+(diff>0&&diff<0.005?"0.01 미만":fmt(diff))+" kg 적습니다"):unknown&&complete?"모르는 성분은 조사 범위로 비교합니다":"구매 조건을 입력해 주세요";
  $("explain").textContent=diff!==null?"입력 조건에서 두 퇴비로 들여오는 총 인산량 차이입니다. 실제 흡수량과 토양검정값의 변화는 별도로 평가해야 합니다.":unknown?"함량이 없는 쪽은 조사 중간 50%를 적용한 시나리오입니다. 해당 제품의 가능한 최솟값·최댓값이나 보장 범위를 뜻하지 않습니다.":"두 후보의 무게와 함량을 입력하면 이 자리에 계산 결과가 표시됩니다.";
  const demoSwitch=$("switchDemo");
  demoSwitch.hidden=state.preset!=="flip";
  demoSwitch.textContent=state.mode==="bags"?"같은 유기물로 다시 보기":"포대 수 기준으로 돌아가기";
  const high=x=>x.point??(x.span?x.span[2]:0);const mx=Math.max(high(a),high(b),0.000001);$("barChart").hidden=!complete;
  for(const [i,s] of sides.entries()){const v=[a,b][i];$("bar"+s).textContent=amounts(v);$("fill"+s).style.width=(high(v)/mx*100)+"%";}
  const rows=[
    ["살포 무게",x=>x.mass===null?"—":fmt(x.mass)+" kg"],
    ["총 인산 · 필지 전체",x=>amounts(x)],
    ["총 인산 · 10a당",x=>area===null?"—":amounts(x,1000/area)],
    ["구입 포대",x=>x.count===null?"—":fmt(x.count)+"포"],
    ["포대 구입비",x=>x.price===null?"—":money(x.price)+"원"]
  ];
  if(state.mode==="om")rows.splice(1,0,["공급 유기물",x=>x.mass===null?"—":fmt(x.mass*x.om/100)+" kg"]);
  const body=$("resultRows");body.textContent="";
  for(const [label,fn] of rows){const row=document.createElement("tr");const th=tag("th",label);th.scope="row";row.append(th,tag("td",fn(a)),tag("td",fn(b)));body.append(row)}
  const references=[a,b].map((x,i)=>x.mass===null?null:sides[i]+"의 살포 무게에 조사 함량을 적용하면 "+fmt(x.mass*Q[0]/100)+"~"+fmt(x.mass*Q[2]/100)+" kg (중앙값 "+fmt(x.mass*Q[1]/100)+" kg)").filter(Boolean);
  $("ref").textContent=references.length?"공공자료로 다시 계산 · "+references.join(" / ")+". 조사 511곳의 함량 분포이며 제품별 측정값과 구분합니다.":"공공자료의 퇴비 인산 함량 중앙값은 "+fmt(Q[1])+"%입니다.";
  $("error").hidden=!issues.length||(!state.showIssues&&state.preset==="own");$("error").textContent=issues.join(" ");
  $("printInfo").textContent=$("caseNote").textContent+" / 면적 "+linkText(area)+" m² / "+(state.mode==="om"?"목표 유기물 "+linkText(target)+" kg":"포대 수 기준")+" / "+[a,b].map((x,i)=>sides[i]+": 포대 "+linkText(x.weight)+" kg, 인산 "+(x.unknown?"미확인":linkText(x.p)+"%")+(state.mode==="om"?", 유기물 "+linkText(x.om)+"%":"")+", 포당 "+linkText(x.pricePer)+"원").join(" / ");
}
const presets={
 survey:{note:"공공조사 인산 함량 25·75백분위로 만든 예시입니다. 포대 무게·수량·가격·유기물 값은 가상 조건입니다.",a:[20,50,0.5,30,5500],b:[20,50,1.7,40,8000]},
 flip:{note:"가상 견적 두 개입니다. ‘포대 수’에서 ‘같은 유기물’로 바꾸면 인산을 적게 들이는 쪽이 달라집니다.",a:[20,50,0.8,30,5500],b:[20,50,1.2,60,8000]},
 own:{note:"내 견적서와 성분분석표의 값을 입력하세요. 현물 기준 인산 함량을 알 수 없으면 ‘인산 함량 모름’을 선택하세요.",a:["","","","",""],b:["","","","",""]}
};
function preset(key){
  state.preset=key;state.editedDemo=false;state.showIssues=false;state.mode="bags";const ex=presets[key];$("caseNote").textContent=ex.note;
  $("area").value=key==="own"?"":1000;$("target").value=key==="own"?"":300;
  for(const [i,s] of sides.entries()){["pack","bags","p","om","price"].forEach((k,j)=>{$(k+s).value=(i===0?ex.a:ex.b)[j]});$("unknown"+s).checked=false}
  document.querySelectorAll("[data-preset]").forEach(btn=>{btn.classList.toggle("on",btn.dataset.preset===key);btn.setAttribute("aria-pressed",String(btn.dataset.preset===key))});compare();
}
function soil(){
  const om=num("som"),p=num("sp");const valid=om!==null&&p!==null;
  const i=valid?(om<25?0:om<=35?1:2):-1,j=valid?(p<300?0:p<=550?1:2):-1;
  const region=$("region").value;const matrix=region?SURVEY.regions[region]:SURVEY.matrix;const total=matrix.flat().reduce((sum,v)=>sum+v,0);
  state.currentSoil={
    omGkg:om, pMgkg:p, sample:state.sampleSoil,
    provenance:state.sampleSoil?"demo":state.editedSoilExample?"editedDemo":"own",
    region:region||"전국", regionTotal:total, matrix,
    omClass:valid?names[i]:null, pClass:valid?pNames[j]:null,
    matchedCount:valid?matrix[i][j]:null,
    rowTotal:valid?matrix[i].reduce((sum,value)=>sum+value,0):null
  };
  $("soilTitle").textContent=(region||"전국")+" 시설재배지 표토 "+fmt(total)+"곳";
  const tb=$("matrix");tb.textContent="";
  matrix.forEach((r,ri)=>{const tr=document.createElement("tr");const th=tag("th",names[ri]);th.scope="row";tr.append(th);r.forEach((v,c)=>{const td=tag("td",fmt(v));if(ri===i&&j===c)td.className="cell";tr.append(td)});tb.append(tr)});
  const out=$("soilReply");out.textContent="";
  if(!valid){
    $("soilCarry").hidden=true;
    const invalid=[$("som"),$("sp")].some(el=>el.getAttribute("aria-invalid")==="true");
    out.append(tag("strong",invalid?"검정값은 0 이상의 수로 입력하세요.":om!==null||p!==null?"나머지 검정값도 입력하세요.":"검정표의 유기물과 유효인산을 입력하세요."));
    out.append(tag("p","입력 결과와 같은 구간에 속한 조사 지점 수를 확인할 수 있습니다."));
    return;
  }
  const count=matrix[i][j];const n=matrix[i].reduce((a,b)=>a+b,0);
  $("soilCarry").hidden=false;$("soilCarry").textContent=(state.sampleSoil?"예시 검정표":state.editedSoilExample?"예시에서 수정한 검정표":"내 검정표")+" · "+names[i]+" / "+pNames[j]+" · 유기물 "+fmt(om)+" g/kg, 유효인산 "+fmt(p)+" mg/kg. "+(j===2?"인산을 얼마나 더 들이게 되는지 두 구매안을 비교하세요.":"작물별 처방서와 함께 구매안을 비교하세요.");
  out.append(tag("strong",(state.sampleSoil?"예시 · ":state.editedSoilExample?"수정한 예시 · ":"")+names[i]+" · "+pNames[j]),tag("p",n?((region||"전국")+" 조사에서 같은 유기물 구간 "+fmt(n)+"곳 중 "+fmt(count)+"곳 ("+(100*count/n).toLocaleString("ko-KR",{maximumFractionDigits:1})+"%)이 같은 인산 구간에 속합니다."+(n<30?" 해당 구간의 지점 수가 적어 지역 일반화에 주의가 필요합니다.":"")):"이 지역에는 같은 유기물 구간의 조사 지점이 없습니다."));
  const action=p>550?"이 필지는 일반 인산 적정 상한을 넘습니다. 퇴비를 구매하기 전에 두 자재의 인산 함량과 계획량을 함께 비교해 보세요.":p<300?"유효인산이 일반 적정 범위보다 낮습니다. 작물별 비료사용처방서에서 필요한 양을 확인하고 구매안을 비교하세요.":"유효인산은 일반 적정 범위입니다. 작물별 비료사용처방서에 맞춰 구매안의 투입량을 확인하세요.";
  out.append(tag("p",action+" 입력값 "+fmt(om)+" g/kg · "+fmt(p)+" mg/kg."));const btn=tag("button","이 조건에서 퇴비 비교하기");btn.type="button";btn.className="btn noprint";btn.addEventListener("click",()=>go("compare"));out.append(btn);
}
for(const region of Object.keys(SURVEY.regions)){const option=tag("option",region);option.value=region;$("region").append(option)}$("region").addEventListener("change",soil);
const panelIds = new Set(["home","compare","soil","evidence"]);
let activePanel = "home";
function tab(id) {
  activePanel = panelIds.has(id) ? id : "home";
  for (const panel of document.querySelectorAll(".panel")) panel.hidden = panel.id !== activePanel;
  for (const link of document.querySelectorAll(".main-nav [data-link]")) {
    if (link.dataset.link === activePanel) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  if (activePanel === "soil") soil();
}
function moveToPanel(id, target = "") {
  tab(id);
  const focusTarget = target === "results" ? $("resultsArea") : $(activePanel+"Head");
  focusTarget.focus({preventScroll:true});
  if (target === "results") focusTarget.scrollIntoView({block:"start"});
  else window.scrollTo(0,0);
}
function go(id, target = "") {
  const hash = target === "results" ? (state.preset === "flip" ? "#demo" : "#headline") : "#"+id;
  if (hash !== location.hash) {
    if (localFile) location.hash = hash;
    else history.pushState(null,"",hash);
  }
  moveToPanel(id,target);
}
function routeLocation(firstLoad = false) {
  const key = location.hash.slice(1);
  if (key === "demo" || key === "headline" || key === "resultsArea") {
    if (firstLoad) preset(key === "demo" ? "flip" : "survey");
    moveToPanel("compare","results");
    return;
  }
  const view = key === "workspace" ? "soil" : panelIds.has(key) ? key : "home";
  if (firstLoad && !key) tab(view);
  else moveToPanel(view);
}
window.addEventListener("hashchange",()=>routeLocation());
document.querySelectorAll("[data-link]").forEach(link=>link.addEventListener("click",event=>{
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button>0) return;
  event.preventDefault();
  go(link.dataset.link);
}));
$("skip").addEventListener("click",event=>{
  event.preventDefault();
  moveToPanel(activePanel);
});
document.querySelector("[data-demo]").addEventListener("click",()=>{
  preset("flip");
  go("compare","results");
});
$("switchDemo").addEventListener("click",()=>{
  state.mode = state.mode === "bags" ? "om" : "bags";
  compare();
});
document.querySelectorAll("[data-preset]").forEach(b=>b.addEventListener("click",()=>preset(b.dataset.preset)));
document.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>{
  state.mode=b.dataset.mode;
  compare();
}));
$("compare").addEventListener("input",()=>{
  if(state.preset!=="own"){
    state.editedDemo=true;state.preset="own";
    $("caseNote").textContent="수정한 구매안입니다. 남아 있는 예시값을 실제 성분표와 견적서에 맞게 확인하세요.";
    document.querySelectorAll("[data-preset]").forEach(b=>{
      b.classList.remove("on");
      b.setAttribute("aria-pressed","false");
    });
  }
  compare();
});
$("seeResult").addEventListener("click",()=>{
  state.showIssues=true;
  compare();
  $("resultsArea").focus({preventScroll:true});
  $("resultsArea").scrollIntoView({block:"start"});
});
$("soil").addEventListener("input",event=>{
  if(event.target.id==="som"||event.target.id==="sp") {
    if(state.sampleSoil) state.editedSoilExample=true;
    state.sampleSoil=false;
    if($("som").value===""&&$("sp").value==="") state.editedSoilExample=false;
  }
  soil();
});
$("soilExample").addEventListener("click",()=>{
  $("som").value=20;$("sp").value=750;state.sampleSoil=true;state.editedSoilExample=false;soil();
});
$("soilClear").addEventListener("click",()=>{
  $("som").value="";$("sp").value="";state.sampleSoil=false;state.editedSoilExample=false;soil();$("som").focus();
});
document.querySelectorAll(".print-act").forEach(button=>button.addEventListener("click",()=>window.print()));

const credits = $("credits");
credits.addEventListener("close",()=>$("openCredits").focus({preventScroll:true}));
$("openCredits").addEventListener("click",()=>{
  credits.showModal();
  credits.querySelector(".credits-body").scrollTop=0;
});
credits.addEventListener("click",event=>{
  if (event.target !== credits) return;
  const bounds=credits.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) credits.close();
});
function updateConnectionHint(){
  const offline=navigator.onLine===false;
  document.documentElement.classList.toggle("no-connection",offline);
  $("creditsHint").textContent=offline
    ? "현재 오프라인입니다. 출처와 이용 조건은 여기에서 읽고, 외부 원문은 인터넷에 연결한 뒤 열어 보세요."
    : "아래 내용은 오프라인에서도 읽을 수 있습니다. 외부 원문을 열려면 인터넷 연결이 필요합니다.";
}
updateConnectionHint();
window.addEventListener("online",updateConnectionHint);
window.addEventListener("offline",updateConnectionHint);


function dialoguePlan(plan, area) {
  const finite = n => Number.isFinite(n) ? n : null;
  const per10a = amount => amount === null || area === null ? null : finite(amount * (1000 / area));
  return {
    weightKg:plan.weight, bagsEntered:plan.bags, pPct:plan.p, omPct:plan.om,
    pricePerBag:plan.pricePer, unknownP:plan.unknown,
    spreadKg:plan.mass, buyBags:plan.count, costWon:plan.price,
    pKg:plan.point, pRangeKg:plan.span ? [...plan.span] : null,
    pKgPer10a:per10a(plan.point),
    pRangePer10a:plan.span && area !== null ? plan.span.map(per10a) : null,
    omKg:plan.mass !== null && plan.om !== null ? finite(plan.mass * (plan.om / 100)) : null
  };
}
function dialogueComparison(mode, pair, area) {
  const [a,b] = pair;
  const measured = a.point !== null && b.point !== null;
  const priced = a.price !== null && b.price !== null;
  function lower(x, y, equal) { return equal ? "tie" : x < y ? "A" : "B"; }
  return {
    mode, plans:{A:dialoguePlan(a,area),B:dialoguePlan(b,area)},
    phosphorusLower:measured ? lower(a.point,b.point,phosphorusTie(a.point,b.point)) : null,
    costLower:priced ? lower(a.price,b.price,a.price===b.price) : null,
    differencePKg:measured ? Math.abs(a.point-b.point) : null,
    differenceWon:priced ? Math.abs(a.price-b.price) : null
  };
}
// A read-only snapshot of validated form values. Each call returns detached results.
// Bag counts in byMode.bags may differ. equalBags uses matched counts or an explicit scenario.
window.compostDialogueSnapshot = function(options={}) {
  const {plans,area,target} = state.currentComparison;
  const source = state.editedDemo ? "예시에서 수정한 화면 입력" : state.preset === "own" ? "현재 화면의 구매안 입력" : "앱의 비교 예시";
  const evaluateMode = mode => {
    const pair = mode===state.mode ? plans : plans.map(p => calculatePurchasePlan(mode,p,target,area));
    return dialogueComparison(mode,pair,area);
  };
  const byMode = {bags:evaluateMode("bags"),om:evaluateMode("om")};
  const normalizedBags = n => {
    const pair = plans.map(p => calculatePurchasePlan("bags",{...p,bags:n},target,area));
    return {...dialogueComparison("bags",pair,area),eachBags:n};
  };
  const specified = options !== null && Object.prototype.hasOwnProperty.call(options,"equalBags");
  const equal = specified ? options.equalBags : plans[0].bags === plans[1].bags ? plans[0].bags : null;
  const comparableBags = Number.isInteger(equal) && equal>=0 && equal<=1e12;
  return {
    mode:state.mode, preset:state.preset,
    provenance:state.editedDemo ? "editedDemo" : state.preset==="own" ? "own" : "demo",
    areaM2:area, targetOmKg:target, current:byMode[state.mode], byMode,
    equalBags:comparableBags ? normalizedBags(equal) : null,
    perBag:normalizedBags(1), soil:{...state.currentSoil, matrix:state.currentSoil.matrix.map(row=>[...row])},
    survey:{pQuartilesPct:[...Q], compostCount:511, soilMatrix:SURVEY.matrix.map(row=>[...row]), soilCount:SURVEY.matrix.flat().reduce((n,v)=>n+v,0)},
    sources:{
      purchase:source+" · 퇴비 비교실 계산식",
      survey:"국립농업과학원 · 2024년 농업환경 실태조사",
      soil:"흙토람 시설재배지 일반 기준 · 토양검정표 입력",
      surveyUrl:"https://www.data.go.kr/data/15163798/fileData.do",
      soilUrl:"https://soil.rda.go.kr/soilact/composition.do"
    }
  };
};

// Project only explicitly provided purchase inputs; the form and its saved state are untouched.
window.compostProjectPurchase = function(view, changes, target, area) {
  if (!view?.plans || !changes) return null;
  const rows = sides.map(side => {
    const plan = view.plans[side];
    const change = changes[side] || {};
    if (!plan || Object.entries(change).some(([field,value]) => !['bags','pricePer'].includes(field) || !Number.isSafeInteger(value) || value < 0 || value > 1e12)) return null;
    const mode = Object.hasOwn(change, 'bags') ? 'bags' : view.mode;
    return calculatePurchasePlan(mode, {weight:plan.weightKg, bags:plan.bagsEntered, p:plan.pPct,
      om:plan.omPct, pricePer:plan.pricePerBag, unknown:plan.unknownP, ...change}, target, area);
  });
  return rows.every(Boolean) ? dialogueComparison(view.mode,rows,area) : null;
};

// Use the same validated results that the comparison and soil screens display.
window.compostChatAnswer = function(topic) {
  const {plans, target} = state.currentComparison;
  const organicMode = state.mode === "om";
  const mode = organicMode ? "같은 유기물량 기준" : "포대 수 기준";
  const purchaseSource = (state.editedDemo ? "예시에서 수정한 화면 입력" : state.preset === "own" ? "현재 화면의 구매안" : "앱에 제공된 비교 예시") + " · " + mode;
  const surveySource = "국립농업과학원 · 2024년 농업환경 실태조사";
  const answer = (title, text, source) => ({title, text, source});
  switch (topic) {
    case "comparison": {
      const lines = plans.map((p,i) => {
        const side = sides[i];
        if (p.mass === null) {
          const missing = organicMode
            ? [target === null ? "목표 유기물량" : "", p.om === null ? "유기물 실측값" : ""]
            : [p.weight === null ? "포대 무게" : "", p.bags === null ? "살포할 포대 수" : ""];
          return side + "의 살포 무게를 보려면 " + missing.filter(Boolean).join("·") + " 항목을 입력하세요.";
        }
        if (p.unknown) return side + "는 " + fmt(p.mass) + " kg을 살포하며, 조사 함량을 적용한 총인산은 " + amounts(p) + "입니다.";
        if (p.p === null) return side + "의 총인산(%)을 입력하거나 ‘인산 함량 모름’을 선택하세요.";
        return side + "는 퇴비 " + fmt(p.mass) + " kg × 총인산 " + p.p + "%로, 필지 전체에 총인산 " + amounts(p) + "을 넣는 조건입니다.";
      });
      lines.push("표시한 양은 제품의 총인산(P₂O₅) 기준입니다.");
      if (organicMode && target !== null)
        lines.unshift("두 구매안에 같은 유기물 " + fmt(target) + " kg을 공급하도록 살포 무게를 계산합니다.");
      if (plans.some(p => p.unknown))
        lines.push("제품의 실제 함량에 따라 투입량은 이 범위를 벗어날 수 있습니다.");
      return answer($("headline").textContent, lines.join("\n"), purchaseSource);
    }
    case "cost": {
      const missingByPlan = plans.map(p => {
        const missing = [];
        if (organicMode && p.weight === null) missing.push("포대 무게");
        if (!organicMode && p.bags === null) missing.push("살포할 포대 수");
        if (organicMode && target === null) missing.push("목표 유기물량");
        if (organicMode && p.om === null) missing.push("유기물 실측값");
        if (p.pricePer === null) missing.push("포대 가격");
        return missing.join(", ");
      });
      const lines = ["구입비는 구입할 포대 수 × 한 포 가격입니다."];
      if (missingByPlan[0] && missingByPlan[0] === missingByPlan[1]) {
        lines.push("A와 B 모두 " + missingByPlan[0] + " 항목을 입력하세요.");
      } else {
        plans.forEach((p,i) => lines.push(missingByPlan[i]
          ? sides[i] + "의 구입비 계산에 필요한 입력값은 " + missingByPlan[i] + "입니다."
          : sides[i] + "는 " + fmt(p.count) + "포 × " + money(p.pricePer) + "원으로 " + money(p.price) + "원입니다."));
      }
      const [a,b] = plans;
      let title = "포대 구입비";
      if (a.price !== null && b.price !== null) {
        title = a.price === b.price ? "두 구매안의 포대 구입비가 같습니다"
          : (a.price < b.price ? "A" : "B") + "의 포대 구입비가 " + money(Math.abs(a.price-b.price)) + "원 적습니다";
      }
      if (organicMode) lines.push("구입할 포대 수는 올림하고, 실제 살포량은 목표 유기물량에 맞춥니다.");
      return answer(title, lines.join("\n"), purchaseSource);
    }
    case "organic": {
      const lines = ["같은 양의 유기물을 넣으려면 유기물 함량이 높은 퇴비를 더 적게 뿌리게 됩니다. 총인산량도 이 살포 무게에 따라 달라집니다."];
      if (organicMode && target !== null && plans.every(p => p.mass !== null)) {
        lines.push("현재 목표는 유기물 " + fmt(target) + " kg입니다. " + plans.map((p,i) =>
          sides[i] + "(유기물 " + p.om + "%)의 살포 무게는 " + fmt(p.mass) + " kg").join(", ") + "입니다.");
      } else {
        lines.push("‘같은 유기물로 비교’에서 목표 유기물량(kg)과 두 제품의 현물 기준 유기물 실측값(%)을 사용하세요. ‘몇 % 이상’이라는 보증값만 있으면 ‘포대 수로 비교’를 이용하세요.");
      }
      return answer("유기물 기준에서 결과가 달라지는 이유", lines.join("\n"), organicMode ? purchaseSource : "자료실 · 계산과 해석");
    }
    case "unknown": {
      const lines = ["‘인산 함량 모름’을 선택하면 조사 511곳의 퇴비 인산 함량 중간 50%(" + Q[0] + "~" + Q[2] + "%, 중앙값 " + Q[1].toFixed(1) + "%)를 살포 무게에 적용합니다."];
      plans.forEach((p,i) => {
        if (p.span) lines.push("현재 " + sides[i] + "의 " + fmt(p.mass) + " kg에 적용하면 총인산 " + amounts(p) + "입니다.");
      });
      lines.push("제품별 실제 함량은 이 범위를 벗어날 수 있습니다. 성분분석표에 현물 기준 총인산(%)이 있으면 그 값을 입력하세요.");
      return answer("인산 함량을 모를 때", lines.join("\n"), surveySource + " · 비료사용 조사");
    }
    case "soil": {
      const soilPanel = $("soilReply");
      const title = soilPanel.querySelector("strong").textContent;
      const soilSource = "흙토람 시설재배지 일반 기준 · " + $("soilTitle").textContent;
      const units = "퇴비의 총인산(kg)은 밭에 넣을 양이고, 검정표의 유효인산(mg/kg)은 흙에서 측정한 농도입니다.";
      if ($("soilCarry").hidden)
        return {...answer(title,"흙토람의 ‘비료사용처방 → 토양검정정보’에서 내 필지 지번을 조회하고 검사 날짜를 확인하세요. 최근 검정표에서 유기물(g/kg)과 유효인산(mg/kg) 두 값을 찾아 ‘내 검정값 입력하기’에 옮기세요.\n" + units,soilSource),
          url:"https://soil.rda.go.kr/sibi/sibiExamPick_pop.do"};
      const values = (state.sampleSoil ? "불러온 예시 검정값은 유기물 " : state.editedSoilExample ? "예시에서 수정한 검정값은 유기물 " : "입력한 검정값은 유기물 ") + fmt($("som").valueAsNumber) + " g/kg, 유효인산 " + fmt($("sp").valueAsNumber) + " mg/kg입니다.";
      return answer(title,values + "\n" + soilPanel.querySelector("p").textContent + "\n" + units + " 작물별 투입량은 토양검정의 비료사용처방서를 확인하세요.",soilSource);
    }
    case "sampling":
      return {...answer("흙은 이렇게 떠서 검정을 의뢰하세요",
        "① 작물을 심기 전에 한 필지 안의 여러 곳을 지그재그로 고릅니다. 같은 관리 구역의 흙끼리 섞고, 관리 이력이나 토양 상태가 다른 동은 구분해서 각각 담으세요.\n② 각 지점에서 뿌리가 주로 분포하는 깊이까지 흙을 같은 두께로 뜹니다. 흙토람의 일반 채취 예시는 약 15cm입니다. 지점별 흙을 고루 섞어 시료 봉투에 담으세요.\n③ 필지 위치와 재배 작물을 적어 시·군 농업기술센터에 토양검정을 신청하세요. 결과가 나오면 검정표의 유기물과 유효인산을 이 앱에 옮길 수 있습니다.",
        "농촌진흥청 흙토람 · 토양시료 채취와 비료사용처방 신청 방법"),
        url:"https://soil.rda.go.kr/sibi/sibiExamPick_pop.do"};
    case "soilLab":
      return {...answer("분석할 흙을 준비하면 센터에서 화학성을 측정해요",
        "시·군 농업기술센터에서는 의뢰받은 흙을 바람에 말리고 체로 거른 뒤 섞어서 분석합니다. 검정 항목에는 유기물과 유효인산, 산도(pH), 전기전도도(EC) 등이 있습니다. 작물과 검정 목적에 맞는 항목은 접수할 때 확인하세요.\n결과를 받으면 채취한 필지와 검사 날짜를 먼저 확인하고 유기물(g/kg)과 유효인산(mg/kg)을 ‘토양검정’에 입력하세요.",
        "농촌진흥청 흙토람 · 토양검정 절차"),
        url:"https://soil.rda.go.kr/sibi/sibiExamPick_pop.do"};
    case "composition":
      return {...answer("흙은 고형물·물·공기로 이루어져 있어요",
        "흙의 고형물에는 광물 입자와 유기물이 있고, 그 사이의 빈틈에는 물과 공기가 들어 있습니다. 모래·미사·점토의 비율을 알고 싶은 경우에는 ‘토성’을 살펴보세요.\n내 밭의 정확한 구성이나 양분 함량은 지역 이름만으로 알 수 없습니다. 어떤 값이 궁금한지에 따라 확인 방법이 달라집니다.",
        "농촌진흥청 흙토람 · 토양의 구성"),
        url:"https://soil.rda.go.kr/soilact/soilComposition.do"};
    case "texture":
      return {...answer("흙의 종류는 모래·미사·점토 비율로 구분해요",
        "토성은 2mm 이하의 흙 입자에서 모래·미사·점토가 각각 차지하는 비율로 나누는 흙의 성질입니다. 모래가 많은 흙인지, 점토가 많은 흙인지 궁금하다면 흙토람 토양환경지도에서 필지 위치를 찾아 ‘표토토성’을 확인하세요.\n현재 앱에 있는 지역별 표는 시설재배지의 유기물·유효인산 조사 결과입니다. 이 표나 밭의 주소만으로는 내 흙의 토성이나 개별 성분 함량을 정할 수 없습니다.",
        "농촌진흥청 흙토람 · 토성지도와 형태적·물리적 특성"),
        url:"https://soil.rda.go.kr/soilmap/characteristic_pop_a.do"};
    case "textureMeasure":
      return {...answer("토성을 확인하려면 흙 입자의 비율을 봅니다",
        "필지의 대략적인 토성은 흙토람 토양환경지도의 ‘표토토성’에서 볼 수 있습니다. 내 시료의 실제 비율을 알고 싶다면 토성(입도) 분석을 의뢰할 때 모래·미사·점토 비율을 요청하세요.\n검정표의 유기물(g/kg)과 유효인산(mg/kg)은 양분 관련 수치입니다. 두 수치만으로는 흙 입자의 비율을 계산할 수 없습니다.",
        "농촌진흥청 흙토람 · 토성지도와 토양검정 안내"),
        url:"https://soil.rda.go.kr/soilmap/characteristic_pop_a.do"};
    case "productTest":
      return answer("퇴비에서 확인할 값은 현물 기준 성분 함량이에요",
        "제품명과 제조번호가 맞는 성분분석표에서 현물 기준 총인산(%)을 찾으세요. 건조 기준은 수분을 뺀 무게를 기준으로 하므로 그 수치를 현물 칸에 그대로 입력하면 안 됩니다. ‘같은 유기물로 비교’에서는 유기물 실측값(%)도 필요합니다. 포대에 ‘유기물 ○% 이상’만 적혀 있다면 ‘포대 수로 비교’를 쓰세요.\n퇴비의 총인산 수치가 없으면 ‘인산 함량 모름’을 선택할 수 있습니다. 이때 표시되는 값은 조사 함량을 적용한 예시 범위입니다.",
        "퇴비 비교실 · 제품 성분 입력과 계산 기준");
    case "survey": {
      const stat = document.querySelector("#evidence .stat");
      return answer("공공조사에서 확인한 시설재배지", "2024년 시설재배지 표토 1,366곳을 분석했습니다. 퇴비 인산 함량은 별도 비료사용 조사에서 조사한 511곳의 집계이며, 시중 제품의 종류나 상표 수를 세는 자료가 아닙니다. 이 숫자는 조사한 지점 수입니다. 전국 모든 하우스의 전수 결과나 내 필지의 실측값으로 해석할 수 없습니다.\n" + stat.querySelector("strong").textContent.trim() + ". " + stat.querySelector("p").textContent, surveySource + " · 시설재배지 표토");
    }
    case "howto":
      return answer("제품 두 개를 비교하는 순서","‘퇴비 비교’에서 ‘내 구매안 입력’을 누르세요. 두 제품의 포대 무게·살포할 포대 수·현물 총인산(%)을 넣고 ‘계산 결과 보기’를 누르세요. 구입비도 비교하려면 포대 가격을 입력하세요. 하단 ‘사용방법 PDF’에서 한 장 안내서를 열 수 있습니다.","사용방법 PDF · 퇴비 비교");
    default:
      return answer("퇴비 비교실의 계산을 물어보세요","여기에서는 입력한 구매안의 인산량·비용, 성분표 읽기, 토양검정 구간과 공공조사 결과를 설명합니다. 작물별 적정 시비량은 비료사용처방서를 확인하세요.","퇴비 비교실 · 사용 범위");
  }
};

preset("own");
soil();
routeLocation(true);
