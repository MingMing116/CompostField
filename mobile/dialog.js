// Local, grounded conversational guidance. The calculator owns all screen values.
(() => {
  'use strict';
  const urls = {
    sample: 'https://soil.rda.go.kr/sibi/sibiExamPick_pop.do',
    ranges: 'https://soil.rda.go.kr/soilact/composition.do',
    survey: 'https://www.data.go.kr/data/15163798/fileData.do',
    texture: 'https://soil.rda.go.kr/soilmap/characteristic_pop_a.do'
  };
  const sources = {
    calc: '퇴비 비교실 · 구매안 계산 기준',
    product: '퇴비 비교실 · 제품 성분 입력 기준',
    soil: '농촌진흥청 흙토람 · 토양검정 및 비료사용처방',
    survey: '국립농업과학원 · 2024년 농업환경 실태조사'
  };
  const digits = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:2});
  const kg = n => digits.format(n) + ' kg';
  const won = n => digits.format(n) + '원';
  const pct = n => digits.format(n) + '%';
  const known = Number.isFinite;
  const quantity = n => n > 0 && n < 0.005 ? '0.01 kg 미만' : kg(n);
  const short = q => String(q || '').normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/[?？!.~。]+$/g,'');
  const reply = (topic,title,text,source,extra={}) => ({topic,title,text,source,...extra});
  const ask = (title, options) => ({clarify:true,title,options:options.map(([label,question])=>({label,question}))});
  const compareChoices = () => ask('어떤 기준으로 골라 볼까요?', [
    ['인산을 덜 넣는 쪽','현재 두 구매안 중 총인산이 적은 쪽은?'],
    ['포대 구입비가 낮은 쪽','현재 두 구매안 중 총 구입비가 싼 쪽은?'],
    ['같은 유기물량을 공급할 때','같은 유기물량으로 맞추면 인산량은 어떻게 달라져?']
  ]);
  const soilChoices = () => ask('흙의 어떤 성질을 알고 싶으세요?', [
    ['양분과 유기물','내 밭의 유효인산과 유기물은 어떻게 검사해?'],
    ['모래·미사·점토 비율','내 흙의 토성은 어떻게 측정해?'],
    ['흙의 구성','흙은 무엇으로 이루어져 있어?']
  ]);
  const measureChoices = () => ask('무엇을 측정할지 알려주시면 맞는 방법을 설명할게요.', [
    ['밭의 양분','토양검정을 받으려면 흙을 어떻게 떠?'],
    ['퇴비 성분','퇴비의 인산 함량은 어디서 확인해?'],
    ['흙 알갱이의 크기와 비율','토성을 어떻게 측정해?']
  ]);
  const costWords = /(?:비용|구입비|구매비|가격|포대값|포댓값|금액|합계금|견적금|단가|결제|저렴|싼|싸게|싸요|싸지|쌀까|싼가|덜들|돈(?!분)|예산|비싸|경제적|지출|계산서|몇원|몇만원|절약|총액|구매가|구입가|대금|얼마짜리)/;
  const phosphorus = /(?:인산|p₂?2?o₅?5|인을|인이[더덜적많]|인함량|양분투입)/;
  const omWords = /유기물|부식질|organicmatter/;
  const normalizeOm = /같(?:은|게|이)|똑같|동일|일정|맞추|맞춰|맞출|기준|목표|동량|맞췄|맞춘|공급량/;
  const compareWords = /비교|적[은게]|더적|덜|낮은|많[아은]|많은|더들|덜들|어느|어떤쪽|둘중|둘다|어디가|어느쪽|차이|반대|둘사이|뭐가|얼마|살포|투입|총량|양이|구매안|들어가/;
  const unknownWords = /모르|모를|몰라|몰랐|미상|미확인|안[적써쓰보나읽]|없는|없[어는데을음]|빠져|빠졌|누락|빈칸|흐려|지워|확인못|적혀있지않|기재되지않|표시되지않|안나와/;
  const reportWords = /검정표|검사표|검정서|처방서|토양검정결과|토양분석결과|흙검사결과|유효인산/;
  const soilWords = /토양|흙|밭땅|필지|검정표|하우스땅|검사표|유효인산/;
  const productWords = /퇴비|자재|제품|성분표|포대|업체|성적서|분석서|보증표|제조|라벨/;
  const collectWords = /채취|샘플|시료|흙뜨|흙떠|흙을떠|흙을뜨|흙퍼|흙을퍼|여러군데|떠서|흙을파|흙을모|떠가|혼합시료/;
  const textureWords = /토성|입도|모래|점토|미사|사질토|식양토|사양토|흙알갱이|흙입자|찰흙/;
  const measure = /측정|재는|재나|재지|재요|재고|재려|재야|재볼|재면|잴|분석해|검사해|검사하|검정해|분석법|알아내|알수|확인하/;
  const evidence = /출처|근거|어디서나온|어디서가져|조사대상|조사한곳|전수|대표성|공공데이터|표본|조사자료|원자료|원문|조사연도|조사년도|조사기관/;
  const purchaseTopics = new Set(['comparison','organic','cost','unknown','productTest']);
  const soilTopics = new Set(['soil','sampling','soilLab','composition','texture','textureMeasure']);
  const followWords = /^(?:(?:그럼|그러면|그렇다면|그러니까|근데|아까|그런데|그래서|혹시|그러면요|그건|그걸|그거|그게|그러면그건)[,，]?)*(?:왜|왜요|왜지|왜죠|왜그런|어떻게|쉽게|좀더|더쉽게|다시|정확히|자세히|구체적|예를|예시|예제|예로|무슨뜻|뭔뜻|무슨말|한줄|짧게|요약|설명|그게뭐|알려|무슨의미|어디서|어디에|어디로|어디쯤|언제|몇개|몇군데|얼마나|몇포|어느정도|어떤거|어느쪽|뭐부터|다음은|그다음|다음단계|그건|그거|맞아|맞나요|그러니까|정말|믿어도|그수치|단위|측정|재는|재야|재나요|측정법|넣어|입력|그게|계산|기준|차이|포함|어디|몇곳)/;
  const followPivots = /반대로|반대쪽|다른쪽|나머지쪽|그쪽|그제품|그자재|그후보|그포대|그견적|이쪽|저쪽/;
  const vaguePick = /어떤(?:걸|게|거|것)|어느(?:게|게더|걸|쪽)|무얼|뭘|뭐가|골라|하나만|선택|추천|어떤퇴비|어느퇴비|택해야/;
  function sideReference(q, ctx) {
    const a=/(?:^|[^a-z0-9])a(?=$|[^a-z0-9])|왼쪽|첫(?:번째|째)(?:것|거|제품|쪽|는|은)?/.test(q);
    const b=/(?:^|[^a-z0-9])b(?=$|[^a-z0-9])|오른쪽|두번째|둘째/.test(q);
    if (a && b) return null;
    if (a || b) return a?'A':'B';
    if (/반대쪽|다른쪽|나머지쪽|반대(?:거|안|는)|다른(?:건|거는|것은)|그럼반대로/.test(q))
      return ctx.focus==='A'?'B':ctx.focus==='B'?'A':null;
    if (followPivots.test(q) || followWords.test(q) || /거기서|그물량에서|그견적에서|그주문에서/.test(q)) return ['A','B'].includes(ctx.focus)?ctx.focus:null;
    return null;
  }
  const allSides = side => side?[side]:['A','B'];
  const origin = s => s.provenance==='demo'||s.preset==='flip'||s.preset==='survey'?'화면의 예시 구매안'
    : s.provenance==='editedDemo'?'예시에서 수정한 화면 구매안':'현재 화면에 입력한 구매안';
  const modeName = mode => mode==='om'?'같은 유기물량 기준':'입력한 포대 수 기준';
  function fromApp(topic,extra={}) {
    if (typeof window.compostChatAnswer!=='function') return null;
    const answer=window.compostChatAnswer(topic);
    return answer && {...answer,topic,...extra};
  }
  const purchaseBases=new Set(['bags','om','perBag','equalBags']);
  function askedBasis(q) {
    // A bag's price/weight is an input in both methods. Only the comparison unit changes basis.
    if(/포대수를?같|같은포대수|같은수의포대|동일한포대수|똑같은포대수/.test(q)) return 'equalBags';
    if(fixedBagCount(q)!==null) return 'equalBags';
    const unitPriceInput=/(?:포대?당|한포(?:대)?값|단가).{0,15}(?:알고|입력|적었|기입|미정|모르|몰라|정해지지|확인했)/.test(q) && /구입비|구매비|주문|결제|금액|총액|지불/.test(q);
    if(!unitPriceInput && !/포당.{0,10}(?:말고|아니|아닌)|한포.{0,10}(?:말고|아니|아닌)|총(?:구입비|액|금액)|전부(?:사|구입)|다사면/.test(q) &&
       /(?:1|한)포(?:대)?(?:당|씩|로만|만|기준|에(?:얼마|들어|포함))|포대당|포당|자루당|한자루씩|한포씩|단가/.test(q)) return 'perBag';
    const referencesQuantity=/(?:그|이|앞서(?:구한|계산한)?|계산된|계산한|방금(?:나온|구한)?|나온|필요한|말한)포대(?:수|개수)로/.test(q);
    if(!referencesQuantity && /포대수(?:로|를기준|기준)|입력한포대(?:를|수|기준)|포대기준|포대개수(?:로|기준)|포대수로돌/.test(q)) return 'bags';
    if((omWords.test(q)&&normalizeOm.test(q))||/같은공급량|같은목표량|동량공급/.test(q)) return 'om';
    return null;
  }
  function fixedBagCount(q){
    const match=/(?:각각|각자|각|둘다|양쪽(?:모두)?|모두|똑같이|동일하게)([0-9][0-9,]*)포(?:대)?|(?<![0-9.,\-])([0-9][0-9,]*)포(?:대)?씩/.exec(q);
    if(!match) return null;
    const n=Number((match[1]||match[2]).replace(/,/g,''));
    return Number.isSafeInteger(n)&&n>=0?n:null;
  }
  function previousBasis(ctx,screen) {
    if(!purchaseTopics.has(ctx.topic)) return null;
    const history=[{question:ctx.previousQuestion,answer:ctx.previousAnswer,comparisonMode:ctx.comparisonMode},
      ...(Array.isArray(ctx.turns)?ctx.turns.slice().reverse():[])];
    for(const turn of history){
      if(turn.topic && !purchaseTopics.has(turn.topic)) break;
      const metadata=turn.comparisonMode||turn.answer?.comparisonMode;
      if(purchaseBases.has(metadata)) return metadata;
      const question=short(turn.question);
      // A general explanation of both modes does not select either mode.
      if(!/역전|뒤집|바꾸면왜|왜바뀌|두기준|두방식/.test(question) && !(omWords.test(question)&&/포대수|포대씩|포씩/.test(question))){
        const named=askedBasis(question);
        if(named) return named;
      }
      const source=short(typeof turn.answer==='object'?turn.answer?.source:'');
      if(!/두비교|계획별|두방식/.test(source)){
        const named=askedBasis(source);
        if(named) return named;
      }
    }
    return screen.mode;
  }
  function withBasis(screen,basis){
    if(!basis)return screen;
    const view=basis==='perBag'?screen.perBag:basis==='equalBags'?screen.equalBags:screen.byMode?.[basis] || (basis===screen.mode?screen.current:null);
    return {...screen,basis,mode:basis==='om'?'om':'bags',current:view};
  }
  const activeBasisName = s => s.basis==='perBag'?'각 한 포 기준':s.basis==='equalBags'?'같은 포대 수 기준':modeName(s.mode);
  function planMetric(plan, axis, perArea=false) {
    if (!plan) return '';
    if (axis==='cost') return known(plan.costWon)?won(plan.costWon):'';
    if (axis==='count') return known(plan.buyBags)?digits.format(plan.buyBags)+'포':'';
    if (axis==='mass') return known(plan.spreadKg)?quantity(plan.spreadKg):'';
    const value=perArea?plan.pKgPer10a:plan.pKg, interval=perArea?plan.pRangePer10a:plan.pRangeKg;
    if (known(value)) return quantity(value);
    if (Array.isArray(interval)&&known(interval[0])&&known(interval[2])) return kg(interval[0])+'~'+kg(interval[2])+' (조사 함량 적용)';
    return '';
  }
  function missingInputs(p,axis,mode,target,perArea,area) {
    const fields=[];
    if (perArea && !(area>0)) fields.push('필지 면적');
    if (mode==='om') {
      if (!(target>0)) fields.push('목표 유기물량');
      if (!(p.omPct>0)) fields.push('현물 유기물 실측값');
      if ((axis==='cost'||axis==='count') && !(p.weightKg>0)) fields.push('포대 무게');
    } else {
      if (!known(p.bagsEntered)) fields.push('살포할 포대 수');
      if (!['cost','count'].includes(axis) && !(p.weightKg>0)) fields.push('포대 무게');
    }
    if (axis==='cost' && !known(p.pricePerBag)) fields.push('포대 가격');
    if (axis==='p' && !known(p.pPct) && !p.unknownP) fields.push('현물 총인산(%) 또는 ‘인산 함량 모름’');
    return fields;
  }
  function resultFor(s,view,axis,side,{perArea=false,lead='',unitName='',mode=s.mode,perBag=false,equal=false}={}) {
    if (!view?.plans) return reply(axis==='cost'||axis==='count'?'cost':'comparison','이 기준의 비교값을 아직 계산할 수 없어요','비교하려는 포대 수 또는 유기물 공급 목표와 제품별 값을 먼저 확인해 주세요.',sources.calc);
    const topic=axis==='cost'||axis==='count'?'cost':'comparison';
    const basis=perBag?'perBag':equal?'equalBags':view===s.current?(s.basis||mode):mode;
    const one=basis==='perBag';
    const name={p:perArea?'10a당 총인산':one?'한 포당 총인산':basis==='equalBags'?'같은 포대 수에서의 총인산':'필지 전체 총인산',
      cost:one?'한 포 가격':'구입비',count:'구입할 포대 수',mass:one?'한 포 무게':'실제 살포 무게'}[axis];
    const grams=amount=>new Intl.NumberFormat('ko-KR',{maximumFractionDigits:6}).format(amount*1000)+' g';
    const pQuantity=one&&!perArea?grams:quantity;
    const fieldName=unitName || (basis==='perBag'?'각 한 포 기준':basis==='equalBags'?'같은 포대 수 기준':modeName(mode));
    const values=[];
    let covered=0;
    for(const key of allSides(side)){
      const p=view.plans[key];
      if(!p) continue;
      const value=one && !perArea && axis==='p' ? (known(p.pKg)?grams(p.pKg):p.pRangeKg?.length===3?p.pRangeKg.filter((_,i)=>i!==1).map(grams).join('~')+' (조사 함량 적용)':'') : planMetric(p,axis,perArea);
      if(value){
        covered++;
        let calculation='';
        if(axis==='cost' && known(p.buyBags)&&known(p.pricePerBag)) calculation=' ('+digits.format(p.buyBags)+'포 × '+won(p.pricePerBag)+')';
        if(axis==='p' && !perArea && known(p.spreadKg)&&known(p.pPct)) calculation=' (살포 '+kg(p.spreadKg)+' × '+pct(p.pPct)+')';
        values.push(key+'는 '+value+calculation+'입니다.');
      }else{
        const fields=missingInputs(p,axis,mode,s.targetOmKg,perArea,s.areaM2);
        values.push(key+'의 '+name+(axis==='p'?'을':'를')+' 보려면 '+(fields.length?fields.join('·')+'을 확인해 주세요.':'구매안 입력값을 확인해 주세요.'));
      }
    }
    let title=fieldName+' · '+(side?side+'의 ':'')+name, focus=side;
    const winner=axis==='p'?view.phosphorusLower:axis==='cost'?view.costLower:null;
    if(!side && covered===2 && !perArea && (winner==='A'||winner==='B')){
      const diff=axis==='cost'?view.differenceWon:view.differencePKg;
      title=winner+'의 '+name+(axis==='p'?'이 ':'가 ')+(known(diff)?(axis==='cost'?won(diff):pQuantity(diff))+' ':'')+'적어요';
      focus=winner;
    }else if(!side && covered===2 && winner==='tie') title='두 구매안의 '+name+(axis==='p'?'이':'가')+' 같아요';
    if(!lead && !side && !covered) lead='품목별 입력이 필요합니다. 확인할 항목은 다음과 같습니다.';
    if(axis==='p' && allSides(side).some(k=>view.plans[k]?.unknownP)) values.push('조사 범위는 특정 제품의 보장 구간이 아니어서 실제 순위가 달라질 수 있어요.');
    if(axis==='count' && mode==='om') values.push('필요한 양에 모자라지 않도록 온전한 포대로 올려 구입하고, 목표에 맞는 무게만 살포해요.');
    if(perArea) values.push('필지 전체 총인산량을 면적으로 나누고 1,000 m²에 맞춰 환산합니다.');
    const followups=axis==='cost'?['비용에 운반비도 포함돼?','총인산량도 비교해 줘']:axis==='p'?['같은 유기물량으로 바꾸면?','구입비도 비교해 줘']:['총 구입비는?'];
    return reply(topic,title,[lead,...values].filter(Boolean).join('\n'),origin(s)+' · '+fieldName,{focus,followups,comparisonMode:basis,metric:perArea&&axis==='p'?'p10a':axis,...(basis==='equalBags'&&known(view.plans.A?.buyBags)?{fixedBagCount:view.plans.A.buyBags}:{})});
  }
  function twoAxes(s,view) {
    if(!view?.plans) return compareChoices();
    const text=['인산을 덜 들이는 쪽과 돈이 덜 드는 쪽을 따로 볼게요.'];
    const grams = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:6});
    for (const side of ['A','B']) {
      const p=view.plans[side];
      const amount=s.basis==='perBag'&&known(p?.pKg)?grams.format(p.pKg*1000)+' g':planMetric(p,'p');
      text.push(side+'의 총인산은 '+(amount||'성분과 살포량 입력 필요')+', 포대 구입비는 '+(planMetric(p,'cost')||'가격과 구입 수량 입력 필요')+'입니다.');
    }
    if(['A','B'].includes(view.phosphorusLower)&&['A','B'].includes(view.costLower)) text.push(
      view.phosphorusLower===view.costLower?view.costLower+'가 두 항목 모두 적습니다.':'인산이 적은 쪽은 '+view.phosphorusLower+', 구입비가 적은 쪽은 '+view.costLower+'입니다. 필지의 인산 상태와 예산 중 어느 쪽을 우선할지 정해 보세요.');
    if(Object.values(view.plans).some(p=>p.unknownP))text.push('조사 함량으로 산출한 범위는 해당 제품의 실측값과 다를 수 있어요.');
    return reply('comparison',activeBasisName(s)+'에서 인산과 구입비를 함께 비교하면',text.join('\n'),origin(s)+' · '+activeBasisName(s),{comparisonMode:s.basis||s.mode,followups:['같은 유기물을 넣으면 차이가 있을까?','구입비만 따지면 어느 쪽이야?']});
  }
  function explainOrganic(s,side,axis='p') {
    const view=s.byMode?.om;
    const prefix='목표 유기물량을 제품의 유기물 비율로 나누면 실제로 뿌릴 무게가 나옵니다. 같은 목표라도 유기물 함량이 높은 제품은 더 적게 뿌리게 돼요.';
    if(!view?.plans||!(s.targetOmKg>0)||!allSides(side).every(k=>view.plans[k]?.omPct>0))
      return reply('organic','같은 양의 유기물을 넣으려면',prefix+'\n‘같은 유기물로 비교’에 목표 유기물량(kg)과 두 자재의 현물 유기물 실측값(%)을 입력하세요. ‘몇 % 이상’만 적혀 있으면 포대 수 비교를 이용해 주세요.',sources.product,{focus:side,followups:['왜 보증값만으로는 어려워?','포대 수로 비교하면?']});
    const answer=resultFor(s,view,axis,side,{mode:'om',lead:'목표 유기물 '+kg(s.targetOmKg)+'을 두 자재로 각각 공급한다고 계산했어요. '+prefix});
    return {...answer,topic:'organic'};
  }
  function modeContrast(s,axis='p',{fixed=false,count=null}={}) {
    const old=fixed?s.equalBags:s.byMode?.bags, newer=s.byMode?.om;
    const name=axis==='cost'?'포대 구입비':'총인산';
    const fixedLabel=fixed?(known(count)?'각 '+digits.format(count)+'포':'같은 포대 수'):'입력 포대 수';
    const lines=[axis==='cost'?'포대 수 기준은 입력한 수량에 포당 가격을 곱해요. 같은 유기물 기준에서는 목표에 맞춰 필요한 퇴비 무게를 구한 다음, 사야 하는 온전한 포대로 올려 가격을 계산해요.':
      '포대 수 기준은 정한 포대를 전부 뿌립니다. 같은 유기물 기준은 유기물 함량이 높은 쪽의 살포 무게를 줄여 목표량을 맞춥니다. 그래서 인산 함량(%)이 더 높아도 실제 들어오는 인산(kg)은 더 적을 수 있어요.'];
    let complete=true;
    for(const [label,view] of [[fixedLabel,old],['같은 유기물량',newer]]){
      const vals=['A','B'].map(k=>planMetric(view?.plans?.[k],axis));
      if(vals.every(Boolean))lines.push(label+' 기준 '+name+'은 A '+vals[0]+', B '+vals[1]+'입니다.');
      else {
        complete=false;
        lines.push(label+' 기준은 '+(fixed&&view===old?'같게 맞출 포대 수와 제품별 입력값':view===newer?'목표 유기물량·유기물 실측값과 제품별 입력값':'제품별 구매안 입력값')+'을 확인해야 비교할 수 있어요.');
      }
    }
    if(complete){
      const w0=axis==='cost'?old.costLower:old.phosphorusLower, w1=axis==='cost'?newer.costLower:newer.phosphorusLower;
      if(['A','B'].includes(w0)&&['A','B'].includes(w1))lines.push(w0===w1?'두 기준 모두 '+w0+'의 '+name+(axis==='cost'?'가':'이')+' 적어요.':name+(axis==='cost'?'가':'이')+' 적은 쪽이 '+w0+'에서 '+w1+'로 바뀝니다.');
      else if(!w0||!w1)lines.push('조사 함량을 적용한 범위가 있으면 제품 성분을 확인하기 전에는 순위를 확정할 수 없어요.');
    }
    return reply(axis==='cost'?'cost':'organic','두 비교 기준에서 '+name+'을 나란히 보세요',lines.join('\n'),origin(s)+' · 두 비교 방식',{metric:axis,followups:['같은 유기물 기준 비용은?','구입 포대와 살포량은 왜 다른가요?']});
  }
  function unknownAnswer(s,side) {
    const q=s.survey?.pQuartilesPct;
    const hasQuartiles=Array.isArray(q)&&q.length===3&&q.every(known);
    const intro=hasQuartiles?'공개 조사 퇴비의 함량 가운데 중간 절반이 '+pct(q[0])+'~'+pct(q[2])+'에 있었고 중앙값은 '+pct(q[1])+'였어요.':'조사에서 관찰한 퇴비 인산 함량의 중간 50%를 사용해요.';
    const lines=[intro,'구매안의 ‘인산 함량 모름’을 선택하면 그 범위와 살포 무게로 예상 투입량을 표시합니다. 실제 제품은 범위 밖에 있을 수 있어서 미확인 값을 0%로 쓰거나 중앙값으로 제품 순위를 확정하면 안 돼요.'];
    for(const k of allSides(side)){
      const p=s.current?.plans?.[k];
      if(p?.unknownP && p.pRangeKg?.length===3 && p.pRangeKg.every(known)) lines.push(k+'의 화면 조건에서는 '+kg(p.pRangeKg[0])+'~'+kg(p.pRangeKg[2])+'입니다.');
    }
    return reply('unknown','성분을 모를 때 볼 수 있는 범위',lines.join('\n'),sources.survey,{url:urls.survey,focus:side,followups:['실제 성분은 어디서 확인해?','중간 50% 밖일 수도 있나요?']});
  }
  function note(topic,title,text,source='soil',url=urls.sample,followups=[]) {
    return reply(topic,title,text,sources[source],{url,followups});
  }
  function measurementAnswer(topic) {
    if(topic==='texture'||topic==='textureMeasure') return fromApp('textureMeasure');
    if(topic==='composition') return soilChoices();
    if(topic==='soilLab'||topic==='sampling'||topic==='soil') return fromApp('soilLab');
    if(purchaseTopics.has(topic)) return fromApp('productTest');
    return measureChoices();
  }
  function whatNext(topic,s,side){
    if(topic==='comparison'||topic==='organic'){
      const base=s.current, other=s.mode==='om'?s.byMode?.bags:s.byMode?.om;
      if(!base?.plans) return fromApp(topic);
      const currentValues=['A','B'].map(k=>planMetric(base.plans[k],'p'));
      if(!currentValues.every(Boolean)) return resultFor(s,base,'p',null,{lead:'우선 두 제품의 포대 무게와 살포 계획을 채우세요. 인산 함량을 확인할 수 없는 제품은 ‘인산 함량 모름’을 선택하세요.'});
      const lines=['지금 '+activeBasisName(s)+'에서 밭에 들어오는 총인산은 A '+currentValues[0]+', B '+currentValues[1]+'입니다.'];
      if(base.phosphorusLower==='A'||base.phosphorusLower==='B')
        lines.push('이 계획에서 인산을 적게 들이는 것이 목표라면 '+base.phosphorusLower+'를 비교 후보로 고르세요.');
      else if(base.phosphorusLower==='tie') lines.push('두 값이 같으니 구입비나 공급하려는 유기물량을 함께 비교해 보세요.');
      else lines.push('함량을 모르는 쪽이 있으면 범위만으로 구매를 결정하기 전에 해당 제품의 현물 성분분석표를 확인하세요.');
      const altValues=other?.plans?['A','B'].map(k=>planMetric(other.plans[k],'p')):[];
      if(altValues.length===2&&altValues.every(Boolean)){
        const nextMode=s.mode==='om'?'bags':'om';
        const condition=nextMode==='om'&&s.targetOmKg>0?'유기물 '+kg(s.targetOmKg)+'을 똑같이 공급하는 조건':'입력한 포대를 전부 사용하는 조건';
        lines.push(condition+'에서는 A '+altValues[0]+', B '+altValues[1]+'입니다.'+
          (['A','B'].includes(other.phosphorusLower)?' 이 조건이면 '+other.phosphorusLower+'의 인산이 적어요.':''));
      }else if(s.mode!=='om') lines.push('목표가 유기물 보충이면 목표 유기물량과 제품별 유기물 실측값을 넣고 ‘같은 유기물로 비교’를 선택하세요.');
      lines.push('구매 전에 내 필지의 최근 검정표와 작물별 비료사용처방서에 맞는 계획인지 확인하세요.');
      return reply(topic,'목표에 따라 두 구매안을 이렇게 고르세요',lines.join('\n'),origin(s)+' · 살포 계획별 비교',{followups:['포대 구입비도 비교해 줘','내 검정표는 어디서 확인해?']});
    }
    if(topic==='cost') return resultFor(s,s.current,'cost',null,{lead:'두 제품 견적의 포당 가격을 입력하고, 실제로 살 포대 수에 맞춘 총액을 비교하세요. 별도 운반비가 있으면 견적서 총액도 함께 보세요.'});
    if(topic==='unknown') return unknownAnswer(s,side);
    if(topic==='productTest') return fromApp('productTest');
    if(topic==='sampling') return note('sampling','시료를 준비했으면 검정을 신청하세요','같이 관리한 구역별로 흙을 나눠 담고 필지와 작물을 표시하세요. 시·군 농업기술센터에 검정을 신청하고 재배·시비 이력을 함께 적으세요. 결과를 받으면 유기물과 유효인산 값을 앱의 토양검정 칸으로 옮기세요.');
    if(topic==='soilLab') return fromApp('soil');
    if(topic==='soil'){
      const values=s.soil||{};
      if(!known(values.omGkg)||!known(values.pMgkg)) return fromApp('soil');
      const wording=values.pMgkg>550?'이 필지는 일반 기준에서 유효인산이 높아요. 유기물을 보충하려면 제품별 총인산과 살포 무게를 함께 보고, 두 후보 중 인산이 덜 들어오는 쪽을 확인하세요.':'작물별 비료사용처방서의 필요량을 확인하고, 두 후보의 성분과 구입량을 비교하세요.';
      return note('soil','검정표를 구매 계획에 반영하려면',(values.sample?'예시 검정값':'화면 검정값')+'은 유기물 '+digits.format(values.omGkg)+' g/kg, 유효인산 '+digits.format(values.pMgkg)+' mg/kg입니다. '+wording,'soil',urls.ranges,['현재 두 구매안의 인산량은?']);
    }
    if(topic==='composition') return soilChoices();
    if(topic==='texture'||topic==='textureMeasure') return fromApp('textureMeasure');
    if(topic==='survey') return fromApp('soil');
    return null;
  }
  function respond(question,ctx={}) {
    const q=short(question);
    if(!q) return null;
    const prev=ctx.topic, last=short(ctx.previousQuestion);
    let screen=ctx.screen || window.compostDialogueSnapshot?.() || {};
    const activeRequest=q.split(/말고|대신|그건됐고|별개로/).pop();
    const wholeOrder=/통째로|견적(?:을|의|물량)?(?:전체|전부)|주문(?:서|량)?(?:을|의)?(?:전부|전체)|(?:전체|총)주문|포대(?:를|수)?전부/.test(activeRequest) || /(?:한|1)포.{0,9}(?:말고|대신|아니라).{0,24}(?:전체|전부|통째|견적|주문수량)/.test(q);
    const requested=wholeOrder ? screen.mode : askedBasis(activeRequest);
    const screenRequest=/화면에서선택|화면기준|화면상|실제화면|지금선택한|현재모드|현재화면|화면에표시|원래화면|원래입력|처음입력|현재입력/.test(q);
    const basis=requested||(!screenRequest&&previousBasis(ctx,screen))||screen.mode;
    let fixedCount=fixedBagCount(q);
    if(fixedCount===null&&basis==='equalBags'&&!requested){
      const past=[ctx.previousQuestion,...(Array.isArray(ctx.turns)?ctx.turns.slice().reverse().map(t=>t.question):[])];
      const preceding=past.map(short).find(q=>askedBasis(q));
      if(preceding)fixedCount=fixedBagCount(preceding);
      if(fixedCount===null&&Number.isSafeInteger(ctx.fixedBagCount))fixedCount=ctx.fixedBagCount;
      if(fixedCount===null&&Number.isSafeInteger(ctx.previousAnswer?.fixedBagCount))fixedCount=ctx.previousAnswer.fixedBagCount;
    }
    if(fixedCount!==null){
      const fixedSnapshot=window.compostDialogueSnapshot?.({equalBags:fixedCount});
      const existing=screen.equalBags?.plans;
      const matches=existing&&['A','B'].every(k=>existing[k]?.bagsEntered===fixedCount||existing[k]?.buyBags===fixedCount);
      screen={...screen,equalBags:fixedSnapshot?.equalBags||(matches?screen.equalBags:null)};
    }
    const s=withBasis(screen,basis);
    const side=sideReference(q,ctx);
    const follows=followWords.test(q)||followPivots.test(q)||/^(?:그|이)(?:값|숫자|걸|뜻|수치|범위|다음|뒤|중)|^좀더|^조금더|^다시|^결국|^그러면|^그다음|^그럼|^쉽게|^짧게|^손으로/.test(q);
    const isP=phosphorus.test(q), isOm=omWords.test(q);
    const isCost=costWords.test(q)||/지불|지급|얼마(?:나)?(?:를)?내야|결제|치러야|결잿값/.test(q)||
      /얼마(?:나)?(?:를)?줘야|얼마주면|얼마씩주|값이얼마/.test(q)&&!/(?:작물|채소|밭|토양|나무|땅)(?:에|에는|한테)|뿌려|살포|시비/.test(q)&&(!!side||ctx.topic==='cost');
    const soilTerm=soilWords.test(q), product=productWords.test(q);
    const selection=vaguePick.test(q), isSurvey=evidence.test(q);
    const prevPurchase=purchaseTopics.has(prev), prevSoil=soilTopics.has(prev);
    const preceding=Array.isArray(ctx.turns)?[...ctx.turns].reverse():[];
    const recentQuestion=last||short(preceding.find(t=>t.topic===prev)?.question);
    const lastMetric=ctx.metric||ctx.previousAnswer?.metric||preceding.find(t=>t.topic===prev)?.metric;
    const priorAxis=['p','cost','count','mass'].includes(lastMetric)?lastMetric:lastMetric==='p10a'?'p':prev==='cost'||prev==='organic'&&costWords.test(recentQuestion)?'cost':'p';
    const hasNewSubject=soilTerm||product||isP||isCost||isOm||isSurvey||textureWords.test(q);
    const boundary=window.CompostKnowledgeIntents?.scope(q,ctx,s);
    if(boundary) return boundary;
    const portion=window.CompostKnowledgeIntents?.productPortion?.(q,ctx,s);
    if(portion) return portion;
    const purchase=window.CompostPurchaseIntents?.respond(q,ctx,s,{
      askedBasis, resultFor, explainOrganic, planMetric, origin, activeBasisName, side, isP, isCost,
      prevPurchase, priorAxis, requested, reply, ask, kg, won, digits, short, withBasis, twoAxes
    });
    if(purchase) return purchase;
    const knowledge=window.CompostKnowledgeIntents?.respond(q,ctx,s);
    if(knowledge) return knowledge;
    // Old conversational context must not supply the subject of an unrelated new question.
    if (/교통|스마트폰가격|휴대폰가격|아파트|부동산|대출|연금|환율|여행|로또|고양이|반려견|자동차|주유|노트북|동물병원|비트코인|영화|축구|야구|오늘뉴스|날씨|일기예보|강수|주말에비|서리|병해충|살충|방제|농약|건축|자동차|주가|주식|축구|맛집|음악|노래|오늘몇|몇시|파종일|인증심사|지자체보조금|지원금|비료지원사업|보조사업/.test(q)) return null;
    const nextStep=/어떻게(?:해야|하면좋|하면될|대처|해결|조치|대응)|어떡|뭘(?:하면|해야|하지|할까)|뭐(?:하면|해야|하지|할까|부터)|무엇을(?:하면|해야|할까)|다음(?:단계|에는|으로|은|엔)|그다음|해결|후속조치|후속대응|무슨조치|대책|이럴(?:때|땐)|어찌해야|행동|어떻게하죠/.test(q);
    const explicitNew=(soilTerm&&!prevSoil||isCost&&prev!=='cost'||isOm&&prev!=='organic'||isSurvey&&prev!=='survey'||textureWords.test(q)&&!['texture','textureMeasure'].includes(prev)||collectWords.test(q)&&!['sampling','soilLab'].includes(prev));
    if(nextStep && prev && !explicitNew && (!hasNewSubject||/결과|이상황|지금상황|이럴|이경우|이상태|다음으로/.test(q))) {
      const action=whatNext(prev,s,side);
      if(action) return action;
    }
    if ((prevSoil && !product || soilTerm) && /검정비|검사비|수수료|분석비|(?:(?:검사|의뢰|검정|신청|센터).{0,12}(?:무료|유료|비용|돈))|^(?:그럼|그러면)?(?:돈이|비용이|무료|유료)/.test(q))
      return note('sampling','토양검정 접수 비용은 신청 기관 기준을 확인해요','이 화면에는 시·군별 검사 수수료가 들어 있지 않아요. 시료를 보낼 농업기술센터의 접수 안내에서 대상 필지와 의뢰 항목에 따른 비용을 확인하세요. 퇴비 구매안의 포대 가격과는 별개입니다.');
    if (/비교|계산|견적|구입비|가격/.test(q) && /배송|운반|택배|운송|부가세|인건비|작업비|살포비|배달/.test(q) ||
        prev==='cost' && /배송|운반|택배|운송|부가세|인건비|작업비|살포비|배달/.test(q))
      return reply('cost','화면 금액에 들어가는 비용','계산에는 입력한 한 포 가격과 구입 포대 수만 쓰입니다. 운반비·살포 작업비·부가세 등 별도 청구액은 견적서에서 확인해 더하세요. 포대 단가에 이미 들어간 비용은 두 번 더하지 않도록 보세요.',sources.calc,{followups:['그럼 현재 포대 구입비는?']});
    if(/보증.{0,9}(?:최소|실측|이상|실제)|(?:몇|[0-9.]+)?%이상|보증값|보증성분|최소함량/.test(q) && (isOm||product||prev==='organic'||prev==='productTest'))
      return reply('productTest','‘이상’은 최소 보증값이에요','‘유기물 …% 이상’은 실제 함량이 그 이상일 수 있다는 뜻입니다. 그 값으로 계산하면 두 퇴비가 공급하는 유기물량을 정확히 맞출 수 없어요. 같은 유기물량을 비교하려면 해당 제품·제조분의 현물 기준 실측값을 쓰고, 보증값만 있으면 포대 수 기준으로 비교하세요.',sources.product,{followups:['건물 기준과 현물 기준은 어떻게 달라?','그럼 포대 수로 비교해 줘']});
    if(/건물중|건물기준|건조기준|건조중|현물|습물|수분을?뺀|수분을?포함|수분함량|건물량/.test(q) && (product||prevPurchase||/기준|뜻|환산/.test(q)))
      return reply('productTest','실제 뿌리는 상태의 성분 비율을 써요','현물 기준은 수분을 포함한 퇴비 무게를 분모로 삼습니다. 건물 기준은 물을 제외한 건조 무게가 분모예요. 같은 시료의 수분 함량이 확인되면 현물 함량(%) = 건물 함량(%) × (1 − 수분 함량(%)/100)으로 환산할 수 있어요. 서로 다른 제품이나 제조분의 수분값을 섞어 쓰지 마세요.',sources.product,{followups:['제품 분석서에서 어느 항목을 찾아?']});
    if (/흡수|이용률|유효율|흡수율|바로쓸|바로이용|토양검정값.{0,6}(?:얼마|오르|바뀌)|몇mg\/kg|잔류|작물이쓰|수확량|수량이늘|양분유실/.test(q) && (isP||soilTerm||prevPurchase||prev==='soil'))
      return note('soil','들여온 인산과 작물이 쓰는 양은 구분해요','화면의 총인산(kg)은 퇴비에 담겨 들어오는 양입니다. 검정표의 유효인산(mg/kg)은 채취한 흙에서 분석한 농도예요. 둘은 단위와 대상이 달라 바로 더할 수 없어요. 실제 흡수량이나 살포 후 검정값의 변화는 이 두 값만으로 계산할 수 없습니다.','soil',urls.sample,['현재 구매안에 들어오는 총인산량은?']);
    if ((soilTerm||prev==='soil') && (/총인산|p2o5/.test(q) && /유효인산|토양인산|흙인산|mg\/kg/.test(q) || product&&isP&&/농도|검정표/.test(q)))
      return note('soil','흙의 농도와 퇴비로 들어가는 양을 따로 보세요','토양검정표의 유효인산(mg/kg)은 식물이 이용할 수 있는 인산을 추정한 흙의 농도이고, 구매안의 총인산(P₂O₅, kg)은 퇴비가 가져오는 양입니다. 두 값을 직접 비교해 비료를 얼마나 더 줄지 계산할 수는 없어요.','soil',urls.ranges,['검정표의 유효인산은 어디에 입력해?']);
    if ((isOm||soilTerm||prev==='soil') && /(?:g\/kg|그램퍼킬로|퍼센트|%).{0,8}(?:바꾸|바꿔|환산|단위|같|옮기)|(?:단위|환산).{0,8}(?:퍼센트|g\/kg|%)/.test(q))
      return note('soil','검정표의 농도 단위를 먼저 확인해 주세요','흙 유기물은 이 앱에서 g/kg로 입력합니다. %로 받은 유기물값이라면 10을 곱해 g/kg로 바꿉니다. 유효인산은 mg/kg 칸에 넣으세요. 퇴비 제품 성분란은 별도로 현물 함량(%)을 사용합니다.','soil',urls.ranges);
    if ((prevPurchase||product) && /계산식|산식|곱셈|계산근거|산정근거|숫자가어떻게나|수식/.test(q) && !/조사|데이터|표본/.test(q))
      return resultFor(s,s.current,isCost||priorAxis==='cost'?'cost':'p',side,{lead:isCost||priorAxis==='cost'?'총 구입비 = 구입 포대 수 × 포당 가격입니다.':'필지 전체 총인산(kg) = 살포할 퇴비 무게(kg) × 현물 기준 총인산(%) ÷ 100입니다.'});
    if (isSurvey || /(?:데이터|자료|통계).{0,10}(?:어디|어떤|몇|출처|믿|전국|지역|연도|언제)|(?:전국|모든농가|모든하우스).{0,10}(?:대표|해당|조사|전부)|(?:511|1366|1,366).{0,12}(?:농가|제품|지점|무슨|왜|의미)/.test(q)) {
      if(/내(?:밭|필지|농장)|실제제품|전수|전체|대표|우리밭|모든|모두|확률/.test(q)) {
        const count=s.survey?.soilCount, comp=s.survey?.compostCount;
        return note('survey','조사 지점의 통계를 내 밭과 구분해요',(known(count)&&known(comp)?'시설재배지 표토 '+digits.format(count)+'곳과 별도 비료사용 조사의 퇴비 기록 '+digits.format(comp)+'곳을 따로 집계했습니다. ':'두 독립된 조사를 각각 집계했습니다. ')+'표본에서 나온 비율을 모든 친환경 농가의 발생률이나 내 제품의 보장 함량으로 해석하기는 어렵습니다. 내 밭은 그 필지의 검정값, 내 제품은 그 제조분의 성분분석표로 확인해요.','survey',urls.survey,['내 필지 검정표는 어디서 조회해?']);
      }
      return {...fromApp('survey'),topic:'survey',url:urls.survey,followups:['이게 모든 친환경 농가를 대표하나요?','내 토양검정값은 어디서 확인해?']};
    }
    const soilFollow=prevSoil && !hasNewSubject;
    const samplingFocus=prev==='sampling'||prev==='soilLab';
    if (/예약|며칠|며칠걸|언제나|얼마나걸|소요기간|소요일|시점|검사시기/.test(q) && (samplingFocus||soilTerm||collectWords.test(q)))
      return note('sampling','재배 전에 검정을 의뢰해 두세요','흙토람은 토양검정 신청부터 처방서 발급까지 약 15일을 안내합니다. 접수 일정에 따라 달라질 수 있으니, 작물을 심기 전에 여유를 두고 시·군 농업기술센터에 흙 시료를 제출하세요.');
    if (/언제|무렵|전후|뿌리기전|밑거름전|비료주기전|거름주기전/.test(q) && (collectWords.test(q)||samplingFocus) && !isCost)
      return note('sampling','작물을 심기 전에 흙을 떠요','이번 작기에 거름을 주기 전 같은 관리구역의 여러 지점에서 흙을 채취하세요. 이미 비료를 넣었다면 채취일과 시비 이력을 함께 적어 분석 결과를 해석할 때 참고하도록 하세요.');
    if (/한곳|한군데|한번에|섞|혼합|봉투|봉지|구역|경사지|다른동|옆동|여러동|지그재그|몇곳|몇군데|몇군데서|지점/.test(q) && (collectWords.test(q)||samplingFocus||soilTerm&&/떠|뜨|파서|모으/.test(q)) && !(isSurvey||/조사|전국/.test(q)))
      return note('sampling','같이 관리한 구역 안에서만 섞으세요','한 필지에서 여러 지점을 지그재그로 골라 같은 깊이와 두께로 채취하고 골고루 섞습니다. 거름을 다르게 준 동이나 토양 상태가 다른 곳은 따로 담고, 경사지는 위·가운데·아래로 나눠 채취하세요. 봉투에 위치와 작물을 표시하면 결과를 구분할 수 있어요.','soil',urls.sample,['얼마나 깊이 떠야 해?','흙을 어디로 가져가?']);
    if (/깊|표면만|윗흙만|몇cm|몇센티|어디까지파|두께/.test(q) && (samplingFocus||soilTerm||collectWords.test(q)))
      return note('sampling','겉흙만 걷지 말고 뿌리가 분포하는 깊이까지 떠요','흙토람의 일반 채취 예시는 약 15 cm 깊이입니다. 필지의 여러 지점에서 같은 깊이와 일정한 두께로 떠서 섞으세요. 작물이나 심토 조사처럼 목적이 다른 경우에는 의뢰하려는 깊이를 구분해 담으세요.');
    if (/접수|가져가|제출|보내|맡기|가야|주소지|어디로|준비물|적어서/.test(q) && (samplingFocus||soilTerm||collectWords.test(q)) && !reportWords.test(q))
      return note('sampling','흙 시료를 시·군 농업기술센터에 내세요','봉투에 필지 위치와 작물을 적고 토양검정과 비료사용처방을 신청하세요. 같은 필지의 재배 이력, 최근 퇴비·비료 사용 이력도 알려 주면 결과를 해석하는 데 도움이 돼요.','soil',urls.sample,['센터에서는 어떤 성분을 분석해?']);
    if((soilTerm||samplingFocus||prev==='soil') && /센터|실험실|기관|분석실|거기서/.test(q) && /뭘|뭐|어떤|어떻게|방법|과정|재|측정|검사|분석|항목|절차/.test(q) && !/맡기|의뢰|가져/.test(q))
      return fromApp('soilLab');
    if((textureWords.test(q)||['texture','textureMeasure'].includes(prev)&&/손으로|만져|눈으로|감촉|몇퍼센트|정확한비율/.test(q))&&!isCost) {
      if(/손|만져|눈으로|감촉/.test(q))
        return note('textureMeasure','손으로 본 느낌은 대략적인 단서예요','모래처럼 거친지, 찰기가 있는지는 현장 추정에 쓸 수 있지만 정확한 비율은 알기 어렵습니다. 지도에서 필지의 표토토성을 조회하고, 내 시료의 모래·미사·점토 비율이 필요하면 입도분석을 의뢰하세요.','soil',urls.texture);
      return fromApp(measure.test(q)||/어떻게알|어디서알|%|비율|백분율|검정표|수치|얼마|몇|숫자/.test(q)?'textureMeasure':'texture');
    }
    if(soilTerm && /뭐로|무엇으로|구성|이루어|이뤄|어떤게들|뭐가들|안에는뭐/.test(q) && !/구성비|검정표/.test(q)) return fromApp('composition');
    if((soilTerm||soilFollow)&&/성분|영양분|양분/.test(q) && !reportWords.test(q)&&!collectWords.test(q)&&!isP&&!isOm) {
      if(/검사|검정|측정|알아보|알수/.test(q)) return fromApp('soilLab');
      return soilChoices();
    }
    if(reportWords.test(q) && unknownWords.test(q) && !/유효인산/.test(q)) return fromApp('sampling');
    if(collectWords.test(q) && !product&&!/실험실|연구실/.test(q)) return fromApp('sampling');
    if(reportWords.test(q)||soilTerm&&isOm&&!product||soilFollow&&/부족|적정|초과|높으면|낮으면|많으면|검정값|입력값|우리동네/.test(q)){
      if(/어디서|발급|찾|조회|어디로들어|다운로드/.test(q) && !/입력|근거/.test(q))
        return note('soil','흙토람에서 해당 지번의 검정결과를 찾아요','흙토람 ‘비료사용처방 → 토양검정정보’에서 지역과 지번을 조회하세요. 검사한 필지와 검사 날짜가 맞는지 확인한 뒤 유기물(g/kg)과 유효인산(mg/kg)을 옮겨 적으세요.');
      if(/기준|범위|경계|정상|적정|몇부터|몇이상/.test(q))
        return note('soil','시설재배지 일반 기준으로 검정표를 읽어요','흙토람 일반 기준은 시설재배지 유기물 25~35 g/kg, 유효인산 300~550 mg/kg입니다. 경계값도 적정 구간에 포함해요. 필지의 작물별 거름량은 검정처방서에서 확인하세요.','soil',urls.ranges);
      if (/(인산|유효인산).{0,5}(?:높|많|초과|넘)|(?:높|많|초과).{0,5}(?:인산|유효인산)/.test(q)&&!/내검정|현재/.test(q))
        return note('soil','유기물을 보충할 때 같이 들어오는 인산을 보세요','유효인산이 이미 높은 필지에서는 유기물을 보충하려고 넣는 퇴비에도 인산이 들어올 수 있어요. 두 후보의 총인산 함량과 실제 살포 무게를 비교하고, 작물별 검정처방서에 맞춰 투입 계획을 세우세요.','soil',urls.ranges,['같은 유기물량을 공급하면 어느 쪽의 인산이 적어?']);
      if (soilTerm&&measure.test(q)&&!reportWords.test(q))return fromApp('sampling');
      return fromApp('soil');
    }
    if(soilTerm&&!product&&!isCost&&!isP && (measure.test(q)||/검사|검정/.test(q))) return fromApp('sampling');
    if((isP||prev==='unknown'||prev==='productTest') && /범위|구간|그사이|사이에|평균|중앙|중간|백분위|사분위|최[대소]|보장|벗어|50%|정확한값|믿어|확실|얼마나퍼져/.test(q) && !soilTerm)
      return unknownAnswer(s,side);
    if(unknownWords.test(q) && (isP||product&&!isOm || prev==='unknown'&&(follows||/성분|영으로|0|비우|입력/.test(q))) && !isCost)
      return unknownAnswer(s,side);
    if(product && (/분석|실측|보증|성분표|라벨|어디서확인/.test(q)) && !isCost && !/비교|입력해놓|누가|서로|어느쪽/.test(q))
      return fromApp('productTest');
    if((prev==='unknown'||prev==='productTest')&&/어디서|어디에|어디를|어느칸|어떻게확인|업체|제조사|측정|검사|재나요|어떻게재|실제값/.test(q)&&!isCost)
      return fromApp('productTest');
    const fixedRequested=/같은포대수|포대수를?같|동일한포대수|같은수의포대/.test(q)||fixedCount!==null;
    const bothModes=omWords.test(q)&&/포대수|포대개수|포대기준|포씩|포대씩|몇포/.test(q) &&
      (fixedRequested||/기준|비교|둘다|각각|차이|결과|바꾸|바뀌|달라/.test(q));
    if(bothModes) return modeContrast(s,isCost?'cost':'p',{fixed:fixedRequested,count:fixedCount});
    const cashLeft=/(?:얼마|돈|금액|잔액|예산|비용).{0,14}(?:남|아끼|아껴|절약)|(?:남|남길|아낀|아끼|절약).{0,10}(?:돈|금액|비용|예산)|(?:잔액|절감액|차액)/.test(q);
    const materialLeft=/남은(?:퇴비|포대|자재|무게)|(?:퇴비|포대|자재|kg)(?:가|는|를|의|로)?남|몇(?:kg|포대)가?남|잔량/.test(q);
    const asksCostDifference=/보다.{0,22}(?:덜|더|적게|많이).{0,5}(?:내|들|지불|결제|줘)|얼마(?:나)?(?:덜|더)(?:내|들)/.test(q);
    if((isCost||prev==='cost')&&(cashLeft||asksCostDifference)&&!materialLeft){
      const savings=resultFor(s,s.current,'cost',null,{lead:'두 구매안 사이에서 아끼는 돈은 구입비 차액입니다. 정한 예산에서 얼마 남는지 보려면 그 예산에서 선택한 쪽의 구입비를 빼세요.'});
      return savings;
    }
    if(/기준|모드|바꿔|바꾸|바뀌|뒤집|역전|달라|뒤바뀌|결과가다른|반대로/.test(q) && /왜|이유|둘사이|역전|뒤집|반대가|다른이유/.test(q) && (isOm||/기준|모드|순위/.test(q)||prev==='organic'))
      return modeContrast(s,isCost?'cost':'p');
    const asksRounding=/올림|반올림|소수점|전부뿌려|다뿌려|나머지퇴비|온전한포대|구입.{0,8}살포|살포.{0,8}구입/.test(q);
    if((prevPurchase||product||/살포/.test(q)) && (!isCost||materialLeft) && (materialLeft||asksRounding)){
      const view=s.current;
      const details=[];
      for(const k of allSides(side)){
        const p=view?.plans?.[k];
        if(p&&[p.buyBags,p.weightKg,p.spreadKg].every(known)){
          const leftover=Math.max(0,p.buyBags*p.weightKg-p.spreadKg);
          details.push(k+'는 '+digits.format(p.buyBags)+'포('+kg(p.buyBags*p.weightKg)+')를 사고 '+kg(p.spreadKg)+'을 뿌려 '+quantity(leftover)+'이 남아요.');
        }
      }
      const method=s.mode==='om'?'필요한 무게를 포대 무게로 나눈 뒤 구입 수량만 올립니다. 마지막 포대의 남은 양은 보관할 수 있어요.':'이 계획은 입력한 수량의 포대를 모두 살포하는 조건이에요.';
      return reply('cost','구입 포대 수와 실제 살포 무게를 나눠 봐요',method+(details.length?'\n'+details.join('\n'):''),origin(s)+' · '+activeBasisName(s),{focus:side,comparisonMode:basis,followups:['현재 구입비는 얼마예요?']});
    }
    const wantsOm=requested==='om';
    const wantsBags=requested==='bags';
    const perBag=requested==='perBag';
    const equal=requested==='equalBags';
    const current=s.current;
    const axis=isCost?'cost':/몇포|몇자루|포대수량|구입포대수|포대몇|구입수량|포대를사|포대가필요/.test(q)?'count':/살포무게|얼마나무거|전체무게|실제무게|살포중량|실제살포량/.test(q)?'mass':'p';
    if(/가격|단가|구입비|포대값/.test(q)&&isP&&/영향|바뀌|달라|관계|상관/.test(q) && !/기준|모드/.test(q))
      return reply('comparison','가격과 인산량은 별도로 계산해요','포대 가격을 바꾸면 구입비가 달라집니다. 인산량은 살포 무게와 제품의 인산 함량으로 계산하므로, 가격만 바꾸면 같은 퇴비의 인산량은 그대로예요.',sources.calc,{followups:['두 구매안의 인산과 가격을 같이 보여줘']});
    if((isCost&&isP || /두기준다|두항목다|가격도인산도|둘다보여/.test(q) && prevPurchase) && !/대신|말고|는빼고/.test(q))
      return twoAxes(s,current);
    if(/말고|대신|그건됐고|그것보다는/.test(q)) {
      const pivot=q.split(/말고|대신|그건됐고|그것보다는/).pop();
      if(costWords.test(pivot)) return resultFor(s,s.current,'cost',side);
      if(phosphorus.test(pivot)) return resultFor(s,s.current,'p',side);
    }
    if(perBag && (isCost||isP||side||prevPurchase||product))
      return resultFor(s,s.perBag,axis,side,{perBag:true,mode:'bags',unitName:'각 한 포 기준'});
    if(equal && !s.equalBags) return reply('comparison','두 제품의 포대 수를 같은 값으로 맞춰 주세요','현재 두 구매안의 포대 수가 다르거나 비어 있어요. 같은 수 비교는 ‘포대 수로 비교’에서 두 제품에 같은 수량을 입력하세요. 한 포 질량이 다르면 포대 수가 같아도 살포하는 무게는 달라져요.',sources.calc,{followups:['한 포씩 비교하면 인산은 얼마야?']});
    if(equal) return resultFor(s,s.equalBags,axis,side,{equal:true,mode:'bags'});
    if(wantsOm) return explainOrganic(s,side,prev==='organic'&&!isCost&&!isP&&!isOm?priorAxis:axis);
    if(wantsBags) return resultFor(s,s.byMode?.bags,axis,side,{mode:'bags'});
    if(/10a|십아르|천제곱|1,?000(?:㎡|m2|m²|제곱)|면적당|단위면적/.test(q) && (isP||prevPurchase||/총량|환산|필지/.test(q)))
      return resultFor(s,s.current,'p',side,{perArea:true});
    if(/가격을?|포대값|단가/.test(q) && unknownWords.test(q))
      return reply('cost','가격이 비어 있으면 구입비만 계산을 기다려요','두 제품의 포당 견적을 입력하면 구입 수량과 곱해 총비용을 비교합니다. 가격을 몰라도 살포 무게와 총인산 함량으로 인산량은 계산할 수 있어요.',sources.calc,{focus:side});
    if(/차이가왜|왜.{0,12}(?:비싸|저렴|싸지|더싸|비용|가격)|(?:가격|비용|금액|총액).{0,10}(?:차이|달라|다르).{0,8}(?:이유|왜)/.test(q) && (prev==='cost'||isCost)){
      return resultFor(s,s.current,'cost',side,{lead:'포대 한 개의 가격과 구입 수량을 곱한 값이 총 구입비예요. 포당 단가가 낮아도 더 많은 포대를 사야 하면 총액은 높아질 수 있어요.'});
    }
    if(isCost || axis==='count'||axis==='mass') return resultFor(s,s.current,axis,side);
    if(isP && (compareWords.test(q)||side||/제품|퇴비|포대|견적/.test(q))&&!/무슨뜻|뜻이|무엇|뭐야|뭐예|하는일|역할/.test(q))
      return resultFor(s,s.current,'p',side);
    if(isP && /뭐야|뭐예|뜻|무엇|의미|역할|무슨/.test(q))
      return reply('comparison','퇴비 화면의 인산은 P₂O₅로 나타낸 양이에요','성분표의 총인산(%)은 퇴비 무게 중 인산으로 표시한 비율입니다. 앱에서는 이 비율에 살포 무게를 곱해 밭에 들어오는 총인산(kg)을 계산합니다. 토양검정표의 유효인산(mg/kg)과는 용도가 달라요.',sources.calc);
    if (isOm && /무엇|뭐야|뭐예|뜻|역할|뭔가|무슨/.test(q))
      return reply('organic','유기물 수치가 어느 자료에 있는지부터 보세요','토양검정표의 유기물은 흙에 들어 있는 유기물의 농도(g/kg)입니다. 퇴비 성분표의 유기물은 그 제품 중 유기물이 차지하는 비율(%)이에요. 구매안에서는 퇴비의 실측 비율을 써서 같은 양을 넣기 위해 필요한 무게를 구해요.',sources.product);
    if(/모바일|휴대폰|인터넷|오프라인|내정보|개인정보|서버|모델|설치|로그인/.test(q)) return null;
    if(/사용법|시작|뭐부터|어디부터|처음써|처음이|어떻게써|어떻게쓰|어떻게사용/.test(q) && !prevSoil) return fromApp('howto');
    const sideOnly=/^(?:(?:그럼|그러면|그런데|그렇다면|근데|그다음|그다음으로|그럼이번에는)[,]?)*(?:a|b|반대쪽|다른쪽|나머지쪽|첫번째|두번째|오른쪽|왼쪽)(?:안|쪽|제품|후보|은|는|요|도|은요|는요|보자|비교해|얼마야|얼마예요|어때요|알려줘)*$/i.test(q);
    if(prevPurchase && /(?:a.{0,4}b|b.{0,4}a|어느쪽|두쪽|두안|두후보|둘중)/.test(q) && /얼마|어디가|적어|적나|적지|많아|차이/.test(q) && !isP && !isCost && !isOm)
      return resultFor(s,s.current,priorAxis,null);
    if(sideOnly||followPivots.test(q)&&!hasNewSubject){
      if(!prevPurchase||!prev) return compareChoices();
      if(!side) return ask('어느 쪽을 따로 볼까요?', [['구매안 A','A의 '+(prev==='cost'?'구입비':'총인산')+'는?'],['구매안 B','B의 '+(prev==='cost'?'구입비':'총인산')+'는?']]);
      if(prev==='organic'&&s.mode==='om') return explainOrganic(s,side,priorAxis);
      if(prev==='unknown') return unknownAnswer(s,side);
      return resultFor(s,s.current,priorAxis,side);
    }
    if((selection||/뭐가나아|어떻게골라|어떤걸사|어떤게좋|하나만추천|무엇이유리/.test(q))&&(product||prevPurchase||/둘중|두안|두후보|a와b|a랑b/.test(q))) return compareChoices();
    if(!prev && measure.test(q) && !hasNewSubject) return measureChoices();
    if(!prev||!follows||hasNewSubject) return null;
    if(measure.test(q)) return measurementAnswer(prev);
    if(prev==='comparison' && /얼마|차이|합계|그럼|그수치/.test(q) && !/왜|무슨뜻|어떤뜻/.test(q))
      return resultFor(s,s.current,'p',side);
    if(prevPurchase && side && /얼마|차이|알려|어때|어떤데/.test(q)) return resultFor(s,s.current,priorAxis,side);
    if(prev==='comparison') return resultFor(s,s.current,'p',side,{lead:'퇴비가 얼마나 들어가는지 먼저 보고, 그 무게에 제품의 인산 비율을 곱해요. 함량이 같더라도 더 많이 뿌리면 더 많은 인산이 들어갑니다.'});
    if(prev==='cost') return resultFor(s,s.current,'cost',side,{lead:'한 포 가격에 살 포대 수를 곱해요. 같은 유기물을 넣는 조건이라면 온전한 포대로 올려 산다는 점도 함께 보세요.'});
    if(prev==='organic') return /왜|차이|바꾸|다시|쉽게/.test(q)?modeContrast(s):s.mode==='om'?explainOrganic(s,side,priorAxis):resultFor(s,s.current,priorAxis,side);
    if(prev==='unknown') return unknownAnswer(s,side);
    if(prev==='productTest') return fromApp('productTest');
    if(prev==='sampling') return /왜|이유|한줄|짧게|쉽게/.test(q)?
      note('sampling','여러 곳의 흙을 섞으면 필지 전체를 더 잘 대표해요','한 지점만 뜨면 그 자리의 거름 흔적이나 흙 상태가 결과를 좌우할 수 있어요. 같은 관리구역 여러 지점에서 고르게 뜨고 구역이 다르면 분리하세요.'):fromApp('sampling');
    if(prev==='soilLab') return fromApp(/다음|결과|뒤에는/.test(q)?'soil':'soilLab');
    if(prev==='soil') return fromApp('soil');
    if(prev==='composition') return /어떻게|알려|확인/.test(q)?soilChoices():fromApp('composition');
    if(prev==='texture'||prev==='textureMeasure') return fromApp('textureMeasure');
    if(prev==='survey') return note('survey','조사값과 내 값을 이렇게 구분해요','지역·전국 집계는 조사한 필지에서 얼마나 자주 관찰된 상태인지 보여줍니다. 개별 필지에 같은 결과를 가정하지 않고 검정표로 확인해요. 퇴비 조사 분포는 제품 함량이 비었을 때 범위를 비교하는 데 씁니다.','survey',urls.survey);
    if(prev==='howto') return fromApp('howto');
    return null;
  }
  window.CompostDialogue=Object.freeze({respond});
})();
