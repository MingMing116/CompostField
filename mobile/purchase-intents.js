// Grounded purchase turns use the same validated plans as the on-screen calculator.
(() => {
  'use strict';
  const sides = ['A', 'B'];
  const labels = {p:'총인산',cost:'구입비',count:'구입 포대 수',mass:'살포 무게'};
  const finite = Number.isFinite;
  const purchaseTopics = new Set(['comparison','organic','cost','unknown','productTest']);
  const reference = /같은(?:구매)?안|그(?:구매)?안|그제품|그쪽|그자재|그견적|그포대수|그수량/;
  const pair = /두(?:안|구매안|제품|자재|가지|경우|쪽)|둘(?:중|의|의값|사이)|각각|a.{0,15}b|b.{0,15}a/;
  const payment = /(?:사면|사려면|주문|사서|구매|구입).{0,18}얼마(?:나)?(?:를)?(?:내|주|지불|결제)|(?:얼마|몇원)(?:나)?(?:를)?(?:내요|내죠|내나요|내야|낼까|내면|내게|내는)|지불액|결제액/;
  const scopeChange = /검정표|유효인산|검사비|운반비|배송비|부가세|인증|강우|유출|수확|흡수|흙|토성|성분분석|마른시료|건물기준|조사범위|사분위|중앙값|모르면|모르는데|함량모름|성분을몰라/;
  const changeWords = /가정|가령|만약|인조건|조건으로|조건에서|친다면|치면|바꾸|바꿔|바뀌|바꾼|바꿀|쓴다면|쓴다고|쓸때|줄여|늘려|줄이|늘리|줄인|늘린|적게뿌리|많게뿌리|된다면|일때|이라면|라면|놓으면|산다면|사면|주문하면|뿌리면|뿌린다|살포하면|구입하면|주문한다면|구입한다면|주문할때|구입할때|사려고|할인|오르면|내리면/;
  const massWords = /(?:퇴비|자재|제품|내용물|안에든것)(?:자체|전체|실제)?(?:의)?(?:무게|중량)|(?:포대|주문서).{0,20}(?:쏟|뿌리|살포).{0,20}(?:몇kg|무게|중량)|살포(?:하는|할|한)?(?:무게|중량)|(?:뿌리|뿌린|뿌릴|뿌려야)(?:는|을|할)?(?:퇴비의?)?무게|(?:무게|중량).{0,6}(?:얼마|몇)|몇(?:킬로|키로|kg).{0,6}뿌리/;
  const askDifference = /(?:줄어들|줄어드|줄어든|늘어날|늘어나는|늘어난|감소하|증가하|절감되|추가되)(?:는|게될|게되는)?(?:양|무게|금액|비용)|차(?:이|액)(?:만|는|가|를|얼마|다시|좀|숫자)|얼마(?:나)?(?:차이|차이나)|격차|차이(?:가)?(?:얼마|몇)|둘(?:의|사이).{0,6}차이/;
  function sideName(token) {
    return token === 'a' || token === '왼쪽' || token === '첫번째' ? 'A' : 'B';
  }
  function namedSides(q) {
    return [...new Set([...q.matchAll(/(?<![a-z0-9])([ab])(?![a-z0-9])|왼쪽|오른쪽|첫번째|두번째/g)].map(m=>sideName(m[0])))];
  }
  function currentAxis(q, info) {
    if (info.isCost || payment.test(q)) return 'cost';
    if (info.isP) return 'p';
    if (/몇(?:포|봉|자루)|사야(?:할|하는)포대수/.test(q)) return 'count';
    if (massWords.test(q)) return 'mass';
    return info.priorAxis;
  }
  function chosenSide(q,ctx,h) {
    const explicit = namedSides(q);
    if (explicit.length === 2 || pair.test(q)) return null;
    return explicit[0] || h.side || ((reference.test(q)||/거기서|거기에서|그걸|그물량|그주문|그만큼|그제품/.test(q)) ? ctx.focus : null);
  }
  const nativeOnes={하나:1,한:1,둘:2,두:2,셋:3,세:3,넷:4,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9};
  const nativeTens={열:10,스무:20,스물:20,서른:30,마흔:40,쉰:50,예순:60,일흔:70,여든:80,아흔:90};
  const amountPattern='[+-]?(?:[0-9][0-9,]*(?:\\.[0-9]+)?|[영공일이삼사오육칠팔구십백천만억])(?:[영공일이삼사오육칠팔구십백천만억]|[0-9][0-9,]*(?:\\.[0-9]+)?)*';
  const nativePattern='(?:'+Object.keys(nativeTens).join('|')+')(?:'+Object.keys(nativeOnes).join('|')+')?|'+Object.keys(nativeOnes).join('|');
  const bagCounter=new RegExp('('+nativePattern+'|'+amountPattern+')(?:개)?(?:포대|포|봉지|자루)','g');
  const wonAmount='('+amountPattern+')원';
  const pricePrefix='(?:포(?:대)?당(?:가격|단가|값)?|포대(?:가격|단가|값)|(?:한|1)포(?:대)?(?:가격|단가|값|에)|(?:한|1)(?:자루|봉지)(?:가격|값|에)|단가)(?:가|는|를|을|이)?';
  const explicitPrice=new RegExp(pricePrefix+wonAmount);
  function quantityNumber(raw) {
    if ((raw.match(/\d[\d,]*,\d[\d,]*/g)||[]).some(part=>!/^\d{1,3}(?:,\d{3})+$/.test(part))) return NaN;
    const text=raw.replaceAll(',','');
    if (/^[+-]?\d+(?:\.\d+)?$/.test(text)) return Number(text);
    if (Object.hasOwn(nativeOnes,text)) return nativeOnes[text];
    for (const [name,tens] of Object.entries(nativeTens)) {
      if (text===name) return tens;
      const rest=text.slice(name.length);
      if (text.startsWith(name)&&Object.hasOwn(nativeOnes,rest)) return tens+nativeOnes[rest];
    }
    const sign=text.startsWith('-')?-1:1, compact=text.replace(/^[+-]/,'');
    const parts=compact.match(/[0-9]+(?:\.[0-9]+)?|[영공일이삼사오육칠팔구십백천만억]/g)||[];
    if (!parts.length || parts.join('')!==compact) return NaN;
    const digits={영:0,공:0,일:1,이:2,삼:3,사:4,오:5,육:6,칠:7,팔:8,구:9};
    const units={십:10,백:100,천:1000,만:10000,억:100000000};
    let total=0, group=0, number=null, small=10000, large=Infinity;
    for(const tok of parts){
      if(!Object.hasOwn(units,tok)){
        if(number!==null) return NaN;
        number=Object.hasOwn(digits,tok)?digits[tok]:Number(tok);continue;
      }
      const unit=units[tok];
      if(unit<10000){
        if(unit>=small) return NaN;
        group+=(number??1)*unit;small=unit;
      }else{
        if(unit>=large) return NaN;
        total+=(group+(number??(group?0:1)))*unit;group=0;small=10000;large=unit;
      }
      number=null;
    }
    return sign*(total+group+(number??0));
  }
  function requestedBudget(q) {
    const prefix='(?:예산|현금|잔고|잔액|보유금액|가진돈|준비한돈|결제한도|한도)(?:이|가|을|를|은|는|으로|총|딱|약|:|=)*';
    const mention=new RegExp(prefix+wonAmount).exec(q) || new RegExp(wonAmount+'(?:을|를|의|이란|만)?(?:갖고|가지고|보유|들고|예산|한도|현금)').exec(q);
    if (mention) return quantityNumber(mention[1]);
    const direct=new RegExp(wonAmount+'에서.{0,30}(?:차감|빼|결제|지불|사면|사고|쓰면)').exec(q);
    return direct ? quantityNumber(direct[1]) : null;
  }
  function budgetAnswer(q,ctx,s,side,h) {
    const asksBalance=/남|잔액|잔돈|잔고|부족|모자|초과|거스름|가용|예산안|한도내/.test(q);
    const budget=requestedBudget(q) ?? (asksBalance && /같은예산|그예산|아까예산|그금액|같은돈|그돈/.test(q)
      ? (ctx.budgetWon ?? requestedBudget(h.short(ctx.previousQuestion))) : null);
    if (!asksBalance) return null;
    if (budget===null) return /예산|현금|보유금액|잔고|한도/.test(q) ? h.reply('cost','사용할 예산을 먼저 알려 주세요','예산과 선택한 제품의 실제 구입비를 알아야 결제 후 남는 돈을 계산할 수 있습니다. 예산을 원 단위로 알려 주세요.',s.sources?.purchase,{metric:'cost',focus:side}) : null;
    if (!Number.isSafeInteger(budget) || budget<0) return h.reply('cost','사용할 예산을 원 단위로 알려 주세요','정확한 한도와 구매안을 확인한 후 남는 금액을 구합니다.',s.sources?.purchase);
    if (!side && h.prevPurchase && !pair.test(q)) side=ctx.focus||null;
    const lines=[];
    for (const key of side?[side]:sides) {
      const cost=s.current.plans[key]?.costWon;
      if (!finite(cost)) {lines.push(key+'는 구입 포대 수와 포당 가격이 필요합니다.');continue;}
      const diff=budget-cost;
      lines.push(key+' 구입비 '+h.won(cost)+'을 적용하면 '+(diff<0?h.won(-diff)+'이 부족합니다.':diff===0?'예산을 모두 써서 잔액은 0원입니다.':h.won(diff)+'이 남습니다.'));
    }
    return h.reply('cost','사용 가능 금액 '+h.won(budget)+' 기준',lines.join('\n'),h.origin(s)+' · '+h.activeBasisName(s),{metric:'cost',comparisonMode:s.basis||s.mode,focus:side,budgetWon:budget});
  }
  function packaging(s,side,h,showRemainder) {
    const lines=[];
    for (const key of side?[side]:sides) {
      const p=s.current.plans[key];
      if (![p.buyBags,p.weightKg,p.spreadKg].every(finite)) {
        lines.push(key+'는 '+(s.mode==='om'?'유기물 목표·제품 유기물 함량·포대 무게':'포대 수·한 포 무게')+'가 필요합니다.');continue;
      }
      const bought=p.buyBags*p.weightKg, remaining=Math.max(0,bought-p.spreadKg);
      lines.push(key+'는 '+h.digits.format(p.buyBags)+'포 × '+h.kg(p.weightKg)+' = '+h.kg(bought)+'을 구입합니다. 필요한 '+h.kg(p.spreadKg)+'을 살포하면 '+h.kg(remaining)+'이 남습니다.');
    }
    return h.reply('cost',showRemainder?'살포하고 남는 퇴비':'포장 단위로 산 퇴비의 무게',lines.join('\n'),h.origin(s)+' · '+h.activeBasisName(s),{metric:showRemainder?'leftover':'boughtMass',comparisonMode:s.basis||s.mode,focus:side});
  }
  function changeToken(clause, plan, prior={}) {
    // Any relative change starts at the most recent scenario for the named product.
    const currentCount=prior.bags ?? plan?.buyBags;
    const currentPrice=prior.pricePer ?? plan?.pricePerBag;
    const price=explicitPrice.exec(clause);
    // ‘한 포에 6,700원’ specifies a unit price, not a one-bag order.
    const counts=price ? clause.slice(0,price.index)+' '.repeat(price[0].length)+clause.slice(price.index+price[0].length) : clause;
    const bags=[...counts.matchAll(bagCounter)].at(-1);
    const output = {};
    if (bags) {
      const n=quantityNumber(bags[1]), after=clause.slice(bags.index+bags[0].length);
      output.bags=/^(?:를|만)?(?:더|추가|늘리|늘려|늘린)/.test(after) ? (finite(currentCount)?currentCount+n:NaN)
        : /^(?:를|만)?(?:덜|빼|적게|줄이|줄여|줄인)/.test(after) ? (finite(currentCount)?currentCount-n:NaN) : n;
    } else if (/포대수|수량|살포|뿌리|뿌린|구입|주문/.test(clause) && /절반|반만|반으로|두배|2배/.test(clause) && !/가격|단가|값/.test(clause)) {
      output.bags=finite(currentCount)? currentCount*(/두배|2배/.test(clause)?2:0.5) : NaN;
    }
    if (price) {
      const n=quantityNumber(price[1]), after=clause.slice(price.index+price[0].length);
      output.pricePer=/^(?:씩)?(?:인하|할인|내리|깎)/.test(after) ? (finite(currentPrice)?currentPrice-n:NaN)
        : /^(?:씩)?(?:인상|오르|올리)/.test(after) ? (finite(currentPrice)?currentPrice+n:NaN) : n;
    }
    return Object.keys(output).length ? output : null;
  }
  function resolveChanges(q, ctx, s, h) {
    if (!changeWords.test(q) && !explicitPrice.test(q)) return null;
    const mentioned = [...q.matchAll(/(?<![a-z0-9])([ab])(?![a-z0-9])|왼쪽|오른쪽|첫번째|두번째/g)];
    const changes = {};
    if (mentioned.length) {
      for (let i=0; i<mentioned.length; i++) {
        const m=mentioned[i], side=sideName(m[0]);
        const clause=mentioned.length===1?q:q.slice(m.index,mentioned[i+1]?.index);
        const item=changeToken(clause,s.current?.plans?.[side],ctx.purchaseScenario?.[side]);
        if (item) changes[side]={...changes[side],...item};
      }
    } else {
      const side=chosenSide(q,ctx,h) || (explicitPrice.test(q)&&h.prevPurchase?ctx.focus:null), item=changeToken(q,s.current?.plans?.[side],ctx.purchaseScenario?.[side]);
      if (side && item) changes[side]=item;
    }
    // Equal-count comparisons are already represented and validated by the default route.
    if (h.requested==='equalBags' && Object.keys(changes).length<2 && !explicitPrice.test(q)) return null;
    return Object.keys(changes).length ? changes : null;
  }
  function applyChanges(s, changes, h, axis, side, q, ctx) {
    const view=window.compostProjectPurchase?.(s.current,changes,s.targetOmKg,s.areaM2);
    if (!view) return h.reply('comparison','가정한 수량이나 단가를 확인해 주세요','포대 수와 포당 가격에는 0 이상의 정수를 입력해 주세요.',s.sources?.purchase);
    const details=[];
    for (const key of sides) {
      const delta=changes[key];
      if (!delta) continue;
      if (finite(delta.bags)) {
        const amount=view.plans[key]?.spreadKg;
        details.push(key+' '+h.digits.format(delta.bags)+'포'+(finite(amount)?'('+h.kg(amount)+')':''));
      }
      if (finite(delta.pricePer)) details.push(key+' 포당 '+h.won(delta.pricePer));
    }
    const projected={...s,current:view};
    const balance=budgetAnswer(q,ctx,projected,side,h);
    if(balance) return {...balance,text:'가정한 구매 조건은 '+details.join(', ')+'입니다.\n'+balance.text,purchaseScenario:changes};
    const useArea=axis==='p' && (/10a|면적당|십아르/.test(q)||ctx.metric==='p10a' && /그단위|같은단위/.test(q));
    const answer=h.resultFor(projected,view,axis,side,{perArea:useArea,lead:'가정한 조건은 '+details.join(', ')+'입니다. 화면 입력값은 유지됩니다.',unitName:'질문에서 가정한 구매 조건'});
    return {...answer,purchaseScenario:changes,comparisonMode:s.basis||s.mode};
  }
  function difference(s, axis, h, perArea=false) {
    const view=s.current, a=view?.plans?.A, b=view?.plans?.B;
    const fields={p:'pKg',cost:'costWon',mass:'spreadKg',count:'buyBags'};
    const field=axis==='p'&&perArea?'pKgPer10a':fields[axis], values=[a?.[field],b?.[field]];
    if (!values.every(finite)) return h.resultFor(s,view,axis,null,{lead:'두 쪽의 조건을 모두 확인해야 차이를 구할 수 있습니다.'});
    const diff=axis==='p'&&!perArea?view.differencePKg:axis==='cost'?view.differenceWon:Math.abs(values[0]-values[1]);
    const tied=axis==='p'?view.phosphorusLower==='tie':values[0]===values[1];
    const winner=tied?null:values[0]<values[1]?'A':'B';
    const value=axis==='cost'?h.won(diff):axis==='count'?h.digits.format(diff)+'포':axis==='p' && s.basis==='perBag'&&!perArea?new Intl.NumberFormat('ko-KR',{maximumFractionDigits:6}).format(diff*1000)+' g':h.kg(diff);
    const topic=axis==='cost'||axis==='count'?'cost':'comparison';
    return h.reply(topic,(perArea?'10a당 ':'')+labels[axis]+' 차이 '+value,winner?winner+'가 '+(winner==='A'?'B':'A')+'보다 '+value+' 적습니다.':'두 구매안이 같습니다.',h.origin(s)+' · '+h.activeBasisName(s),{metric:perArea?'p10a':axis,focus:winner,comparisonMode:s.basis||s.mode});
  }
  function areaUnits(q,s,side,h) {
    const amount=s.areaM2;
    const whole=/전체|총량|필지당|밭한곳|밭하나|하우스당/.test(q);
    const perArea=/10a|십아르|천제곱|1,?000(?:m2|㎡|제곱)|면적당/.test(q);
    if (!perArea || !whole) return null;
    const keys=side?[side]:sides;
    const lines=[];
    for (const k of keys) {
      const p=s.current?.plans?.[k], total=h.planMetric(p,'p'), unit=h.planMetric(p,'p',true);
      lines.push(k+'의 필지 전체 총인산은 '+(total||'입력 필요')+', 10a당 총인산은 '+(unit||'입력 필요')+'입니다.');
    }
    const conversion=finite(amount)&&amount>0?'화면의 필지 면적은 '+h.digits.format(amount)+'㎡('+h.digits.format(amount/1000)+'×10a)입니다. '+(amount===1000?'필지 면적이 정확히 10a이므로 전체량과 10a당 값이 같습니다.':'전체량에 1,000㎡를 곱하고 실제 면적으로 나누어 10a당 값을 구합니다.'):'10a는 1,000㎡입니다. 10a당 값은 실제 필지 면적을 입력하면 계산됩니다.';
    return h.reply('comparison','필지 전체량과 10a당 환산량',lines.concat(conversion).join('\n'),h.origin(s)+' · '+h.activeBasisName(s),{focus:side,metric:'p10a',comparisonMode:s.basis||s.mode});
  }
  function respond(q,ctx,s,h) {
    // An explicit return after an unrelated question can restore the last calculation basis.
    const pivot=q.split(/말고|대신|별개로|그건됐고|이었고|였고|는알겠고|은알겠고/).pop();
    if (scopeChange.test(pivot) || /말린(?:시료|상태|퇴비)|젖은(?:포대|퇴비)|건조(?:시료|기준)|건물(?:률|비율|중량)|습중량|수분율|수분함량/.test(pivot) ||
        ctx.knowledgeFocus?.type==='dryBasis' && /수분|현물|건물|말린|젖은|환산/.test(pivot)) return null;
    const explicitMissingPrice=/(?:한포(?:대)?(?:가격|값|단가)|포(?:대)?당(?:값|가격|단가)?|포대(?:단가|값|가격)|상품값|제품값|단가|구입가|구매가)/.test(pivot) &&
      /미정|미확정|아직.{0,18}(?:정해지지|정하지|못정|안정|미결|없)|모르|몰라|안정해|비어|빈칸|미입력|없어요|없는데/.test(pivot);
    const suppliedPrice=/(?:한포(?:대)?(?:가격|값)|포(?:대)?당(?:가격|값|단가)?|단가).{0,7}(?:입력했|적었|기입했|넣었|알고|확인했)/.test(pivot);
    if (explicitMissingPrice && !suppliedPrice) return h.reply('cost','구입비를 비교하려면 포당 단가와 구입 수량이 필요해요',
      '총구입비는 제품별 한 포 가격 × 구입할 포대 수입니다. 단가가 정해지지 않은 제품의 총액과 두 제품의 차이는 아직 확정할 수 없습니다. 견적을 받으면 포당 가격과 구입 포대 수를 입력하세요.',s.sources?.purchase,{metric:'cost',focus:h.side,comparisonMode:s.basis||s.mode});
    if (!h.prevPurchase&&!h.isP&&!h.isCost&&!payment.test(q)&&!massWords.test(pivot)&&!/유기물|잔액|예산|현금/.test(pivot)&&!/[ab](?:안|제품|쪽|만|를|의|는|견적)|포대수|총인산|구매안|주문|총몇kg/.test(q)) return null;
    if (!s.current?.plans) return null;
    let axis=currentAxis(q,h);
    let side=chosenSide(pivot,ctx,h);
    const opposite=/(?:반대|나머지|다른)(?:쪽|편|구매안|견적|주문서|상품|제품|후보|안)/.test(pivot);
    if (opposite&&!namedSides(pivot).length) side=ctx.focus==='A'?'B':ctx.focus==='B'?'A':null;
    const retrieve=/아까|앞서|방금|다시|이전/.test(q) && !h.prevPurchase && /차이|구입비|인산|수량/.test(pivot);
    if(retrieve && !h.requested){
      const old=[...(ctx.turns||[])].reverse().find(turn=>purchaseTopics.has(turn.topic)&&turn.comparisonMode);
      if(old){s=h.withBasis(s,old.comparisonMode);if(!h.isCost&&!h.isP)axis=old.metric||axis;}
    }
    const bagNums=[...q.matchAll(/(-?[0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)포(?:대)?/g)].map(m=>Number(m[1].replaceAll(',','')));
    if (bagNums.some(n=>!Number.isSafeInteger(n)||n<0||n>1e12)) return h.reply('comparison','포대 수는 0 이상의 정수로 알려 주세요','온전한 포대를 사는 시나리오에는 소수나 음수 수량을 넣을 수 없습니다. 실제 살포 질량은 kg 단위로 구분해 주세요.',s.sources?.purchase);
    const bagInterval=/[0-9]+(?:\.[0-9]+)?(?:포(?:대)?)?(?:[~∼–—]|-(?=\d))[0-9]+(?:\.[0-9]+)?포|[0-9]+포(?:대)?(?:에서|부터)[0-9]+포(?:대)?까지/.test(q);
    if (bagInterval) return h.reply('comparison','가정할 포대 수를 한 값으로 정해 주세요','범위의 양 끝을 따로 비교할 수 있습니다. 제품명과 각 경우의 포대 수를 알려 주세요.',s.sources?.purchase);
    const newBagWeight=/(?:포대(?:당|무게|중량)?|한포(?:대)?(?:의|당)?(?:무게|중량)?|(?:무게|중량)(?:를|을|가|이|는)?)[0-9.,]+(?:kg|킬로|키로)|[0-9.,]+(?:kg|킬로|키로)(?:짜리|들이)/.test(q);
    if (newBagWeight && changeWords.test(q) && !/살포무게|전체무게/.test(q)) return h.reply('comparison','새 포대 무게를 구매안에 입력해 주세요',
      '포대 수가 같아도 한 포 무게가 바뀌면 총 살포 무게와 투입 인산량이 달라집니다. 해당 제품의 포대 무게와 수량을 화면에 입력한 후 비교해 주세요.',s.sources?.purchase);
    const missingWeight=/(?:포대?|봉지|자루)(?:의|당|한개의?)?(?:무게|중량)|한포(?:대)?가몇(?:kg|킬로)/.test(q) && /모르|몰라|없|미정|미입력|비어|빈칸|확인못|정해지지않/.test(q);
    if (missingWeight && (h.isCost || ctx.topic==='cost')) {
      const inBags=s.mode!=='om';
      const answer=h.resultFor(s,s.current,'cost',side);
      const method='구입비는 구입 포대 수 × 포당 가격입니다. 포대 수를 이미 정했다면 포대 무게가 없어도 총액을 계산할 수 있어요. '+
        '살포 무게와 인산 반입량을 구할 때에는 포대 무게가 필요합니다. 같은 유기물 목표에서 구입 수량까지 구할 때에도 필요한 퇴비 무게를 한 포 무게로 나눠야 해요.';
      const calculated=sides.filter(key=>finite(s.current.plans[key]?.costWon));
      return {...answer,title:inBags?'포대 수와 포당 단가를 알면 구입비를 계산할 수 있어요':'구입할 포대 수가 정해졌는지를 먼저 확인하세요',text:method+(inBags && calculated.length?'\n'+answer.text:'')};
    }
    const quoted=explicitPrice.exec(q);
    if (/(?:포(?:대)?당|한포에|단가|포대값)/.test(q) && /(?:범위|대략|내외|에서.{0,14}사이)|(?:원|천|만)(?:~|∼|–|—|-)[0-9영일이삼사오육칠팔구십]/.test(q)) return h.reply('cost','포당 가격을 한 값으로 알려 주세요','견적의 범위가 있다면 양 끝 가격을 따로 계산할 수 있어요.',s.sources?.purchase);
    if (/(?:한두|두세|서너|대여섯|일고여덟|열댓|여남은)(?:포|자루|봉지)/.test(q)) return h.reply('cost','주문할 포대 수를 한 값으로 알려 주세요','정확한 수량과 한 포 가격을 알면 전체 금액을 계산할 수 있습니다.',s.sources?.purchase);
    if (quoted && !namedSides(q).length && !ctx.focus && !pair.test(q)) {
      const entered=changeToken(q,null);
      if(Number.isSafeInteger(entered?.bags)&&entered.bags>=0&&Number.isSafeInteger(entered?.pricePer)&&entered.pricePer>=0){
        return h.reply('cost','말씀하신 조건의 총구입비 '+h.won(entered.bags*entered.pricePer),h.digits.format(entered.bags)+'포 × 포당 '+h.won(entered.pricePer)+'으로 계산했습니다. 화면 입력값은 유지됩니다.',s.sources?.purchase,{metric:'cost'});
      }
      return h.ask('알려주신 포당 가격을 어느 제품에 적용할까요?',sides.map(key=>[key+' 구매안',key+'의 '+q]));
    }
    if(quoted && h.prevPurchase && !namedSides(q).length && ctx.focus) side=ctx.focus;
    if(quoted && !h.isP && !massWords.test(q)){
      axis='cost';
      if(s.basis==='perBag'&&!/(?:실제|딱|오직)?(?:한|1)포(?:대)?만(?:사|주문|계산)/.test(q)){
        const original=ctx.screen||s;
        s=h.withBasis(original,ctx.comparisonMode && ctx.comparisonMode!=='perBag'?ctx.comparisonMode:original.mode);
      }
    }
    const changed=resolveChanges(pivot,ctx,s,h);
    const retains=ctx.purchaseScenario && h.prevPurchase && !h.requested && !/화면|원래|초기|가정.{0,7}(?:취소|빼|제외)/.test(q) &&
      (payment.test(q)||h.isCost||h.isP||reference.test(q)||/차이|반대쪽|다른쪽|무게|10a|그단위|그조건|그예산/.test(q));
    if (changed || retains){
      const prior=retains ? ctx.purchaseScenario : {};
      const combined={...prior};
      for (const key of Object.keys(changed||{})) combined[key]={...prior[key],...changed[key]};
      if (askDifference.test(q)||/둘중|어느쪽|순위/.test(q)) side=null;
      return applyChanges(s,combined,h,axis,side,pivot,ctx);
    }
    const restoreOrder=h.requested && (h.requested==='bags'||h.requested==='om') && h.prevPurchase &&
      /한포|1포|포당|통째|전체|견적/.test(q) && /같은쪽|어느쪽|순위|결론|바뀌|덜|더적/.test(pivot) && !h.isCost&&!h.isP;
    if(restoreOrder) return h.resultFor(s,s.current,h.priorAxis,null,{lead:'현재 견적의 전체 수량으로 다시 비교한 결과입니다.'});
    const budget=budgetAnswer(pivot,ctx,s,side,h);
    if (budget) return budget;
    const isMaterialLeft=/(?:몇|얼마나)(?:킬로|키로|kg|그램).{0,8}(?:남겨|남아|남을|남나)|(?:남[는은을거나았]|남겨|남게|잔여|잔량).{0,10}(?:퇴비|자재|내용물|중량|무게|살포량)|(?:퇴비|자재|내용물|살포한뒤|쓰고|뿌리고).{0,10}(?:남는|남나|남죠|남을|잔량)/.test(pivot);
    const asksBoughtMass=/(?:싣|싣고|실어|들여오|날라|운반|차로).{0,24}(?:몇kg|킬로|키로|무게|중량)|(?:구입|구매|주문|사온|사둔)(?:한|할|하는)?(?:퇴비|포대|상품|총)?(?:의)?(?:총)?(?:무게|중량)|(?:온전한포대|산포대).{0,8}(?:무게|중량)/.test(pivot);
    if (!h.isCost && (isMaterialLeft || asksBoughtMass) && (h.prevPurchase||/퇴비|구매|포대/.test(pivot))) return packaging(s,side||ctx.focus,h,isMaterialLeft);
    const usePriorUnit=h.prevPurchase && /그단위|같은단위|그기준|같은기준|그대신|대신|그쪽|그수치|그무게/.test(q);
    const briefSide=/^(?:(?:그럼|그러면|이제|이번에는|그다음),?)*(?:[ab]|왼쪽|오른쪽|다른쪽|반대쪽)(?:안|견적|편|쪽|제품|은|는|도|만|요|값|얼마|알려줘|알려주세요)*$/.test(pivot);
    const sideFollow=h.prevPurchase && (opposite || side && (usePriorUnit||briefSide)) && !h.isP&&!h.isCost&&!/유기물/.test(pivot);
    const use10a=/10a|십아르|면적당/.test(pivot) || (sideFollow && ctx.metric==='p10a');
    if (sideFollow && side && !isMaterialLeft && !massWords.test(pivot)) {
      if(ctx.metric==='leftover'||ctx.metric==='boughtMass') return packaging(s,side,h,ctx.metric==='leftover');
      return h.resultFor(s,s.current,h.priorAxis,side,{perArea:use10a && h.priorAxis==='p'});
    }
    if (pivot!==q && side && h.isCost && /(?:구입비|구입대금|주문서금액|가격|총액|대금)/.test(pivot) && !askDifference.test(pivot)) return h.resultFor(s,s.current,'cost',side);
    const measuredProductAmount=h.isP && /몇(?:kg|킬로|키로)|(?:kg|킬로그램)단위|전체.{0,16}인산량|총인산량을?비교/.test(pivot)
      && /제품|상품|퇴비|성분표|구매안|두안|견적|포대|유기물/.test(pivot)
      && !/모르|모름|미상|최소|이상|이하|보증|조사|범위|조건이비|입력값이비|없으면|미확인/.test(pivot);
    if (measuredProductAmount && !use10a) {
      const interest=side?[side]:sides;
      if (interest.every(key=>finite(s.current.plans[key]?.pKg))) return h.resultFor(s,s.current,'p',side);
    }
    const rankQuestion=side && /적은|적게|적죠|적나요|적지|낮은|낮죠|덜(?:들|넣)|많은|많죠|많나요|많지|높은|높죠|싼|비싼|더싸|더비싸/.test(pivot) &&
      (h.isP!==h.isCost) && !/함량|단가|성분표|농도|왜|이유/.test(pivot);
    if(rankQuestion){
      const measuredAxis=h.isCost?'cost':'p';
      const lower=h.isCost?s.current.costLower:s.current.phosphorusLower;
      const basis=h.activeBasisName(s);
      const lead=sides.includes(lower)?basis+'으로 두 제품을 비교하면 '+lower+'의 '+labels[measuredAxis]+(h.isCost?'가':'이')+' 더 적습니다.':
        lower==='tie'?basis+'에서 두 제품의 '+labels[measuredAxis]+(h.isCost?'가':'이')+' 같습니다.':'두 제품의 값을 모두 확인해야 어느 쪽이 더 적은지 판단할 수 있어요.';
      const perArea=measuredAxis==='p' && use10a;
      if(perArea){
        const values=sides.map(key=>s.current.plans[key]?.pKgPer10a);
        const explain=values.every(finite)?difference(s,'p',h,true).text:'10a당 수치를 보려면 면적, 살포량, 각 제품의 현물 총인산 함량을 확인하세요.';
        return {...h.resultFor(s,s.current,'p',null,{perArea:true,lead:explain}),focus:side};
      }
      return {...h.resultFor(s,s.current,measuredAxis,null,{lead}),focus:side};
    }
    if((h.isP||h.priorAxis==='p') && /10a|십아르|면적당/.test(q)){
      const area=areaUnits(q,s,side||(!pair.test(q)?ctx.focus:null),h);
      if(area) return area;
    }
    if((h.isP||h.prevPurchase&&h.priorAxis==='p') && /곱|계산식|계산공식|산출식|계산원리|어떻게계산|어떻게구하/.test(q) && !h.isCost) {
      return h.resultFor(s,s.current,'p',side,{lead:'총인산(kg)은 실제로 살포할 퇴비 무게(kg)에 제품의 현물 총인산 함량(%)을 곱하고 100으로 나눈 값입니다.'});
    }
    const explainConcentration=/진한|진하|농도|농축|고농도|함량|성분표/.test(q) && /왜|이유|적죠|적을수|적게|오히려|더적/.test(q);
    if (s.mode==='om' && h.prevPurchase && explainConcentration && !h.isCost) {
      const answer=h.explainOrganic(s,null,'p');
      return {...answer,text: answer.text+'\n같은 양의 유기물을 공급할 때에는 인산 함량(%)과 실제 살포 무게(kg)를 함께 봅니다.',metric:'p'};
    }
    if (massWords.test(pivot) && !h.isP && !h.isCost) {
      return s.mode==='om' ? h.explainOrganic(s,side,'mass') : h.resultFor(s,s.current,'mass',side);
    }
    if (h.prevPurchase && /몇(?:kg|킬로|키로)|얼마나무거/.test(pivot) && h.priorAxis==='mass' && !h.isP && !h.isCost) return h.resultFor(s,s.current,'mass',side);
    if (h.prevPurchase && /반대(?:견적|주문서|상품|구매안)/.test(pivot) && !side) return h.ask('직전에 비교한 두 견적 중 어느 쪽을 말씀하시나요?',sides.map(key=>[key+' 구매안',key+'의 '+labels[h.priorAxis]+'은 얼마예요?']));
    if (askDifference.test(q) && (h.isP||h.isCost||h.prevPurchase) && !/왜|이유|기준을?바|유기물.{0,6}바꾸/.test(q))return difference(s,axis,h,axis==='p' && (use10a || ctx.metric==='p10a'&&!/전체|총량|필지당/.test(pivot)));
    if (/주문|구입|구매/.test(pivot) && /얼마(?:나)?(?:들|나오|내)|총얼마/.test(pivot) && side && !h.isP) return h.resultFor(s,s.current,'cost',side);
    if (payment.test(q) && (side||h.prevPurchase||/퇴비|구매안|제품|견적/.test(q)) && !h.isP) return h.resultFor(s,s.current,'cost',side);
    return null;
  }
  window.CompostPurchaseIntents=Object.freeze({respond});
})();
