// Grounded explanations for reports and surveys. Dialogue hypotheses do not modify the form.
(() => {
  'use strict';
  const sources = {
    product: ['퇴비 비교실 · 제품 분석표와 현물 기준 계산'],
    ranges: ['농촌진흥청 흙토람 · 시설재배지 일반 기준', 'https://soil.rda.go.kr/soilact/composition.do'],
    sampling: ['농촌진흥청 흙토람 · 채취와 토양검정 신청', 'https://soil.rda.go.kr/sibi/sibiExamPick_pop.do'],
    survey: ['국립농업과학원 · 2024년 농업환경 실태조사', 'https://www.data.go.kr/data/15163798/fileData.do'],
    prescription: ['농촌진흥청 흙토람 · 작물별 비료사용처방', 'https://soil.rda.go.kr/sibi/sibiPrescript.do'],
    scope: ['퇴비 비교실 · 계산 범위']
  };
  const fmt = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:6});
  const roundedPct = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:1});
  const known = Number.isFinite;
  const hasP = /인산|p2o5/;
  const soil = /흙|토양|땅|검정표|검정치|검정값|필지|내밭|우리밭|유효인산/;
  const report = /검정표|토양검정|검사결과|검정결과|결과지|처방서/;
  const surveyed = /조사|통계|공공자료|표본|분포|사분위|백분위/;
  const missing = /(?:모르|몰라|모를|미상|미확인|불명|없|빠졌|누락|빈칸|비었|비어|공란|안보|안적|안써|안나|읽을수없|지워)/;
  const describesChoice = /선택|골라|고르|고를|고를때|추천|나은걸|뭐가나아/;
  const assess = /높|낮|부족|초과|과다|남는|적정|많|충분|적은|모자|신경|어떤상태|어때|괜찮|해석|범위|진단/;
  const soilFollow = new Set(['soil','sampling','soilLab','texture','textureMeasure']);
  const fieldRef = /(?:우리|내|제|저희|해당|이)(?:집)?(?:밭|땅|논|흙|토양|필지|하우스|농장|포장)|(?:밭|필지|하우스|토양|흙)(?:상태|수치|값)|(?:여기|이곳|이필지)(?:수치|숫자|값|상태)/;
  const localAggregate = /(?:시·?군(?:·?구)?|시군구|읍면(?:동)?|동네|지역|인근|전국|마을|주변|근처|관내|군내|도내|조사|읍내)(?:별|의|전체|검정|검사|유효인산|유기물|토양|농가|필지|대표|조사|표본|시설재배지)*(?:평균|중앙값|대표값|통계|집계|비율)/;
  const product = /자재|퇴비|제품|상품|성분표|분석지|성분분석|포대|포장|업체|보증/;
  const soilLookup = '흙토람 ‘비료사용처방 → 토양검정정보’에서 해당 필지 지번과 검사 날짜가 맞는 검정표를 찾아 유효인산(mg/kg)과 유기물(g/kg)을 확인하세요.';
  const soilSample = '최근 검정표가 없으면 퇴비나 비료를 주기 전, 같은 관리구역의 여러 지점에서 흙을 떠 섞고 농업기술센터에 토양검정을 의뢰하세요.';
  function answer(topic,title,text,source,knowledgeFocus=null,followups=[]) {
    const [name,url] = sources[source];
    return {topic,title,text,source:name,url,knowledgeFocus,followups};
  }
  function fromApp(topic) {
    const item = window.compostChatAnswer?.(topic);
    return item ? {...item,topic} : null;
  }
  function choose(title,options) {
    return {clarify:true,title,options:options.map(([label,question]) => ({label,question}))};
  }
  // Only the subject after a switch such as '인증 말고 …' should constrain an answer.
  const subject = q => q.split(/말고|얘기와별개로|이야기와별개로|(?:그건|그얘기는|그이야기는)?됐고(?:요)?/).pop();
  function scope(question,ctx={}) {
    const q = subject(question);
    if (/유출량|유실량|배수로.{0,16}(?:얼마|빠져|빠지|흘러)|(?:폭우|침수|큰비|강우|비가오).{0,22}(?:유실|씻겨|빠져|유출)|(?:얼마|얼마나).{0,12}(?:씻겨|유실|유출)/.test(q)) {
      return answer('boundary','배수로로 빠지는 양은 따로 측정해야 해요',
        '화면에서 구한 총인산(kg)은 퇴비로 밭에 들어오는 양입니다. 비가 올 때의 유출량은 이 숫자만으로 추정할 수 없어요. 유출된 물의 양과 그 물에 들어 있는 인의 농도를 같은 기간에 측정한 자료 등이 필요합니다.','scope',{type:'runoff'});
    }
    if (/수확량|수확무게|생산량|다수확|증수효과|소출/.test(q)
        && /차이|효과|늘|많|높|줄|예측|예상|보장|나아|낼수|알수|얼마/.test(q)) {
      return answer('boundary','구매안의 인산량과 비용으로 수확량을 예측할 수 없어요',
        '이 계산은 퇴비로 반입할 총인산량과 구매비를 비교합니다. 어느 안에서 작물 수확량이 더 많아지는지는 이 결과만으로 판단할 수 없습니다. 수확량 차이를 평가하려면 같은 재배 조건에서 각 처리의 실제 수확량을 측정해야 합니다.','scope',{type:'yield'});
    }
    if (/친환경인증|유기(?:농|농산물)?인증|인증.{0,10}(?:보장|통과|확정|되나|받아|받을|심사)/.test(q)) {
      const cost = /싼|싸게|가격|구입비|구매비|저렴|비용|예산/.test(q) || (ctx.topic==='cost' && !hasP.test(q));
      const input = cost ? '포대 가격이나 총구입비' : '퇴비의 총인산 반입량';
      return answer('boundary','구매 조건만으로 친환경 인증이 결정되지는 않아요',
        input+(cost?'를':'을')+' 비교해 후보를 고를 수 있지만, '+input+'만으로 친환경 인증 여부를 판단하거나 보장할 수 없습니다. 사용할 자재가 해당 인증 기준에서 허용되는지, 제품 정보와 사용·재배 기록이 인증 요건에 맞는지 별도로 확인하세요.','scope',{type:'certification'});
    }
    const dosage = /몇(?:포(?:대)?|자루|봉지|kg|킬로|키로)|얼마까지|얼마나|처방량|추천량|적정량|시비량|살포량/;
    const prescriptive = /줘야|주면좋|줄까|주면될|줄수있|뿌려야|뿌리면좋|넣어야|주어야|적정|적당|처방|추천|권장|정해줘|정해주/;
    if (dosage.test(q) && prescriptive.test(q) && !/비용|얼마를내|구입비/.test(q)) {
      return answer('boundary','작물에 적정한 포대 수는 검정처방서로 확인하세요',
        '이 화면만으로 해당 작물에 몇 포까지 줄지 정할 수 없습니다. 구매안의 인산량과 포대 수는 입력한 계획에 따른 계산값이에요. 해당 작물과 필지의 최근 토양검정표, 재배·시비 이력 및 작물별 비료사용처방서를 확인해야 실제 시비량을 정할 수 있습니다.','prescription',{type:'prescription'});
    }
    if (/(?:다른|나머지|모든|한가지|하나만).{0,12}(?:양분|성분)|질소.{0,10}칼[륨리]/.test(q) && /안봐|봐야|무시|만보|하나만|한가지|고려|보면돼/.test(q)) {
      return answer('boundary','목표 성분과 다른 양분도 함께 확인하세요',
        '인산 투입이 낮은 제품도 질소·칼리·유기물 공급량이 다를 수 있습니다. 제품 성분표와 계획한 살포량을 함께 보고, 필지의 토양검정표와 작물별 비료사용처방서에 맞는지 확인하세요.','prescription',{type:'prescription'});
    }
    return null;
  }

  // Recognize quantities only when attached to an actual unit, never numbers in an address or an A/B label.
  const decimal = '[-+]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.[0-9]+)?';
  const percentValue = '('+decimal+'(?:%|퍼센트|프로)|절반|반)';
  function valueFor(q, label) {
    const postfix = '(?:의|은|는|이|가|도|을|를|이요|약|대략|정도|값|비율|함량|기준|수치|:|=)*';
    const match = new RegExp('(?:'+label+')'+postfix+percentValue).exec(q);
    if (!match) return null;
    const raw = match[1];
    return raw === '절반' || raw === '반' ? 50 : Number.parseFloat(raw.replaceAll(',',''));
  }
  const massUnit = '(?:킬로그램|키로그램|킬로|키로|kg|톤|tonne|ton|t(?![a-z]))';
  const tonnes = /^(?:톤|t|ton|tonne)$/i;
  function massInput(q) {
    const range = new RegExp(decimal+'(?:'+massUnit+')?(?:~|∼|–|—|-(?=\\d)|에서|내지)'+decimal+massUnit);
    const bound = new RegExp(decimal+massUnit+'(?:이상|이하|초과|미만)|(?:최소|최대)'+decimal+massUnit);
    if (range.test(q) || bound.test(q)) return {ambiguous:true};
    const tokens = [...q.matchAll(new RegExp('('+decimal+'|반)('+massUnit+')(반)?(?![a-z/])','gi'))];
    if (!tokens.length) return {};
    if (tokens.length>1 && !(tokens.length===2 && tonnes.test(tokens[0][2]) && !tonnes.test(tokens[1][2]) &&
        q.slice(tokens[0].index+tokens[0][0].length,tokens[1].index)==='')) return {ambiguous:true};
    const kg = tokens.reduce((total,match)=>{
      const units=match[1]==='반'?0.5:Number(match[1].replaceAll(',',''));
      return total+(units+(match[3]?0.5:0))*(tonnes.test(match[2])?1000:1);
    },0);
    return {kg};
  }

  const dryBasis = /건물(?:중|량|기준|률|비율)|건조(?:기준|시료|중량|중)|말린(?:시료|상태|퇴비|무게)|수분을?뺀|건중량/;
  const wetBasis = /현물|습물|습중량|생중량|젖은(?:포대|퇴비|상태|무게)|수분을?포함/;
  const conversionPrompt = /몇(?:퍼센트|프로|%)|환산|바꾸|바꿔|바로곱|그대로곱|그대로넣|입력해|건물률|수분/;
  function conversion(q,ctx) {
    const old = ctx.knowledgeFocus?.type === 'dryBasis' ? ctx.knowledgeFocus : null;
    if (!(dryBasis.test(q) && (product.test(q) || hasP.test(q) || /유기물|성분|수분|현물/.test(q)) ||
          old && (conversionPrompt.test(q) || wetBasis.test(q)) ||
          wetBasis.test(q) && /건조|건물|수분/.test(q) && conversionPrompt.test(q))) return null;
    const limited = /(?:%|퍼센트|프로|절반|반)(?:이상|이하|초과|미만|넘|보다(?:크|작))|(?:최소|최대|보증)(?:치|값|함량|수분율|수분|인산|유기물|는|은|이|가|이상|에|약|:)*[-+]?\d|\d(?:%|퍼센트|프로)?(?:~|∼|–|—|-(?=\d)|에서|내지)\d/.test(q);
    const explicitMeasure = /실측|측정|실제함량|분석값/.test(q) && /[-+]?\d+(?:\.\d+)?(?:%|퍼센트|프로)/.test(q);
    if (limited || old?.limited && !explicitMeasure && !/다른제품|새제품|다른시료/.test(q)) {
      return answer('productTest','표시된 범위나 보증치는 하나의 실측값으로 환산할 수 없어요',
        '성분 또는 수분이 ‘이상·이하’나 구간으로 표시되면 현물 함량도 경계값이나 범위로만 설명할 수 있습니다. 같은 제조분의 성분 실측값과 현물 중 수분 실측값을 확인하세요.','product',{type:'dryBasis',limited:true});
    }
    const namedSide = /(?:^|[^a-z])([ab])(?:의|안|쪽|제품|퇴비|는|은)/.exec(q)?.[1];
    const fresh = /다른(?:제품|퇴비|자재|제조분|시료)|새(?:제품|시료)/.test(q) || namedSide && old?.side && namedSide !== old.side;
    const previous = fresh ? null : old;
    const analyte = /유기물/.test(q) ? '유기물' : hasP.test(q) ? '총인산' : previous?.analyte || '성분';
    const requestsDry = /(?:건물|건조)(?:기준|중량|중)(?:으로|로|은|이면|으로는|에선|에선몇)/.test(q) && !/현물(?:기준)?(?:으로|로)/.test(q);
    const explicitWet = valueFor(q, '현물(?:기준)?(?:의)?(?:총인산|인산|유기물|성분)|습물(?:기준)?(?:의)?(?:총인산|인산|유기물|성분)');
    const explicitDry = valueFor(q, '건물(?:기준|중량|중)(?:의)?(?:총인산|인산|유기물|성분)?|건조기준(?:의)?(?:총인산|인산|유기물|성분)?');
    const analyteValue = valueFor(q, '총인산|인산|p2o5|유기물|성분함량');
    const wetToDry = known(explicitWet) && (requestsDry || known(previous?.wetInputPct)) || previous?.direction==='toDry' && !known(explicitDry);
    const wetInputPct = explicitWet ?? (wetToDry ? previous?.wetInputPct : null);
    const dryPct = explicitDry ?? (!wetToDry && (dryBasis.test(q) || previous && !wetBasis.test(q)) ? analyteValue : null) ?? (previous?.analyte === analyte ? previous.dryPct : null);
    const dryFraction = valueFor(q, '건물률|건물비율|건조비율');
    const moisture = valueFor(q,'수분(?:율|률|함량)?|함수율|물의비율');
    const moisturePct = moisture ?? (known(dryFraction) ? 100-dryFraction : previous?.moisturePct ?? null);
    const estimated = /(?:대략|대충|약|추정)[-+]?\d+(?:\.\d+)?(?:%|퍼센트|프로)|(?:%|퍼센트|프로)(?:가량|내외|정도|쯤|예상|추정)/.test(q) || Boolean(previous?.estimated && !explicitMeasure);
    const approx = estimated ? '약 ' : '';
    const precisionNote = estimated ? ' 입력에 추정값이 있어 환산 결과도 추정치입니다.' : '';
    const focus = {type:'dryBasis',analyte,dryPct,moisturePct,wetInputPct,estimated,side:namedSide||previous?.side,direction:wetToDry?'toDry':'toWet'};
    if ([moisturePct,dryPct,wetInputPct].some(v=>known(v) && (v<0 || v>100)) ||
        known(dryFraction) && known(moisture) && Math.abs(dryFraction+moisture-100)>0.000001) {
      return answer('productTest','같은 시료의 수분값과 단위를 확인해 주세요',
        '함량과 현물 중 수분은 각각 0~100%이며, 현물에서 건물률과 수분율을 합하면 100%입니다. 분석표의 기준과 숫자를 다시 알려 주세요.','product');
    }
    if (moisturePct === 100) return answer('productTest','수분 측정값과 무게 기준을 다시 확인하세요',
      '현물 중 수분이 100%라면 남는 건물 무게가 없어 이 시료의 건물 기준 함량을 정의할 수 없습니다. 분석표의 수분율과 단위를 확인해 주세요.','product');
    if (wetToDry) {
      if (!known(moisturePct)) return answer('productTest','현물값을 건물 기준으로 바꾸려면 수분율이 필요해요',
        '현물 기준 함량을 건물 비율로 나눕니다. 같은 제조분에서 현물 중 수분이 몇 %인지 알려 주세요.','product',focus);
      const dryFractionValue = 1-moisturePct/100;
      if (dryFractionValue <= 0 || wetInputPct > 100*dryFractionValue) return answer('productTest','분석표의 성분·수분 기준을 다시 확인하세요',
        '건물 기준으로 환산하려면 물을 제외한 무게가 있어야 하고, 성분 무게는 전체 건물 무게를 넘을 수 없습니다.','product');
      const result = wetInputPct/dryFractionValue;
      return answer('productTest','건물 기준 '+analyte+'은 '+approx+fmt.format(result)+'%예요',
        '현물 기준 '+fmt.format(wetInputPct)+'%를 수분 '+fmt.format(moisturePct)+'%에서의 건물 비율 '+fmt.format(dryFractionValue)+'로 나누면 '+fmt.format(result)+'%입니다. 앱에는 처음 받은 현물 기준 '+fmt.format(wetInputPct)+'%를 입력하세요.'+precisionNote,'product',focus);
    }
    const formula = '현물 함량(%) = 건물 기준 함량(%) × (1 − 수분율(%)/100)입니다.';
    if (known(dryPct) && known(moisturePct)) {
      const wetPct = dryPct * (1 - moisturePct/100);
      return answer('productTest','현물 기준 '+analyte+'은 '+approx+fmt.format(wetPct)+'%예요',
        '말씀하신 같은 시료의 건물 기준 '+analyte+' '+fmt.format(dryPct)+'%, 수분 '+fmt.format(moisturePct)+'%를 사용하면 '+fmt.format(dryPct)+'% × '+fmt.format((100-moisturePct)/100)+' = '+fmt.format(wetPct)+'%입니다. 젖은 퇴비의 살포 무게에는 이 현물 비율을 적용하세요.'+precisionNote,'product',focus);
    }
    const pending = !known(moisturePct) ? '해당 제조분에서 현물 중 수분이 몇 %인지 또는 건물률이 몇 %인지 확인해 주세요.' : '같은 시료의 건물 기준 '+analyte+' 실측값(%)을 알려 주세요.';
    return answer('productTest','말린 시료와 실제 포대는 무게 기준이 달라요',
      '말린 시료의 비율을 젖은 포대 무게에 바로 곱하면 수분까지 건물로 계산하게 됩니다. '+pending+' '+formula,'product',focus);
  }

  function productPortion(q,ctx={}) {
    let prior=ctx.knowledgeFocus?.type==='productPortion'?ctx.knowledgeFocus:null;
    // Use only a concentration the user actually supplied. The assistant's previous answer can include example values.
    if (!prior && ctx.topic==='productTest' && ctx.previousQuestion) {
      const last=String(ctx.previousQuestion).normalize('NFKC').toLowerCase().replace(/\s/g,'');
      const namedP=hasP.test(last), namedOm=/유기물/.test(last);
      const percentages=[...last.matchAll(new RegExp('('+decimal+')(?:%|퍼센트|프로)','g'))];
      if (namedP!==namedOm && percentages.length===1 && wetBasis.test(last) && !dryBasis.test(last) &&
          !/미만|이하|이상|초과|보증|최소|최대|범위|모르|미상|수분율|습도|산도|질소|칼리|칼륨|동네평균/.test(last)) {
        prior={analyte:namedP?'총인산':'유기물',percentage:Number(percentages[0][1].replaceAll(',','')),wetStated:true,estimated:/(?:약|대략)\d|%정도/.test(last)};
      }
    }
    if (/흙|토양|검정표|유효인산|시비량|처방|보장|모름|미상|구입비|가격|결제|조사|평균/.test(q) || dryBasis.test(q)) return null;
    const p=hasP.test(q), om=/유기물|부식질/.test(q);
    const newProduct=/다른(?:제품|퇴비|자재|포대)|새(?:제품|시료)|반대쪽|다른쪽|(?<![a-z0-9])[ab](?![a-z0-9])/.test(q);
    const namedAnalyte=p?'총인산':om?'유기물':null;
    const portionReference=/그제품|그퇴비|같은제품|같은퇴비|그럼|그러면|포대|한포|각포|봉지|제품|퇴비|^[0-9.,]+(?:kg|킬로|키로|톤|g|그램)/.test(q);
    const follows=Boolean(prior && portionReference && !newProduct && (!namedAnalyte || namedAnalyte===prior.analyte));
    const analyte=namedAnalyte || (follows?prior.analyte:null);
    if (!analyte || p && om) return null;
    const declared=[...q.matchAll(new RegExp('('+decimal+')(?:%|퍼센트|프로)','g'))];
    if (declared.length>1 || /질소|칼리|칼륨|칼슘|염분|산도|미네랄/.test(q) || (/수분|함수율/.test(q) && !/수분을?포함|수분포함/.test(q))) return null;
    const percentage=declared.length===1?Number(declared[0][1].replaceAll(',','')):follows?prior.percentage:null;
    if (!known(percentage)) return null;
    if (/(?:유기물|총인산|인산)(?:을|이|은|는|으로)?[0-9.,]+(?:kg|킬로그램|킬로|키로|그램|g)(?:을|를|씩)?(?:공급|채우|넣|추가)|(?:공급|넣|필요).{0,10}(?:퇴비|제품)(?:의)?(?:무게|양|몇)/.test(q)) {
      return answer('productTest','필요한 퇴비 무게는 성분 공급 목표에서 거꾸로 계산해요',
        '공급하려는 성분 무게(kg)를 해당 제품의 현물 실측 비율(함량 % ÷ 100)로 나누세요. 비율이 0이면 그 제품으로는 해당 성분을 추가 공급할 수 없습니다.','product');
    }
    const explicitUnitMass=/1(?:kg|킬로그램|킬로|키로그램|키로)당|(?:kg|킬로그램|키로그램)당|g\/kg|한(?:킬로그램|킬로|키로)/.test(q);
    const portion=massInput(q);
    const gramWeight=/(?:퇴비|제품|포대|포장)(?:무게|중량|가|는|의)?([0-9]+(?:\.[0-9]+)?)(?:그램|g)(?![a-z])|([0-9]+(?:\.[0-9]+)?)(?:그램|g)(?:짜리)?(?:포대|봉지|퇴비|제품)/.exec(q);
    const weightKg=portion.kg ?? (gramWeight?Number(gramWeight[1]||gramWeight[2])/1000:explicitUnitMass?1:null);
    if (!known(weightKg) && !portion.ambiguous) return null;
    if (!follows && (!declared.length || !/몇|얼마|그램|g\/kg|g이|g인|g으|g나|g정도|계산|환산|포함량|들어|들었|함유/.test(q))) return null;
    if (portion.ambiguous || /(?:%|퍼센트|프로)(?:이상|이하|초과|미만)|(?:%|퍼센트|프로|[0-9])(?:~|∼|–|—|내지)[0-9]/.test(q)) {
      return answer('productTest','실측 함량과 한 가지 퇴비 무게로 계산할 수 있어요',
        '보증치나 범위만 있으면 제품에 들어 있는 성분 무게를 한 값으로 확정할 수 없습니다. 현물 기준 실측 함량(%)과 계산할 퇴비 무게(kg)를 알려 주세요.','product');
    }
    if (percentage<0 || percentage>100 || weightKg<0) return answer('productTest','입력한 무게와 함량 단위를 확인하세요',
      '퇴비 무게는 0 kg 이상, 성분 함량은 현물 무게의 0~100%로 입력하세요.','product');
    const countMatch=/(?:([0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)포(?:대)?|포대(하나|둘|셋|넷|[0-9]+개))/.exec(q);
    const countToken=countMatch?.[1]||countMatch?.[2]?.replace('개','');
    const counts={한:1,하나:1,두:2,둘:2,세:3,셋:3,네:4,넷:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10};
    const count=countToken ? counts[countToken]??Number(countToken) : 1;
    // Multiple bags require a stated per-bag weight. A stated total already includes the bag count.
    const total=/총(?:퇴비)?무게|전체무게|총중량|전체중량|합(?:한|친)무게|도합/.test(q);
    const perBag=/포대당|한포(?:대)?(?:가|에|무게|당|는)|(?:kg|킬로그램|킬로|키로)(?:짜리)?(?:포대|포씩|한포)/.test(q);
    if (count>1 && !total && !perBag) return answer('productTest','그 무게가 한 포 무게인지 전체 무게인지 확인해 주세요',
      '한 포의 무게라면 포대 수를 곱하고, 이미 합산한 퇴비 무게라면 그 무게에 현물 성분 비율을 적용합니다.','product',{type:'productPortion',percentage,analyte});
    const materialKg=total?weightKg:weightKg*count;
    const nutrientKg=materialKg*percentage/100;
    if (!known(nutrientKg) || !known(nutrientKg*1000)) return null;
    const quantity=v=>v && fmt.format(v)==='0'?v.toExponential(2):fmt.format(v);
    const asGrams=quantity(nutrientKg*1000)+' g';
    const asKg=quantity(nutrientKg)+' kg';
    const approx=/(?:약|대략)\d|(?:%|퍼센트|프로|kg)(?:정도|쯤|가량)/.test(q) || follows && Boolean(prior.estimated);
    const prefix=approx?'약 ':'';
    const wetStated=wetBasis.test(q) || follows && Boolean(prior.wetStated);
    const focus={type:'productPortion',analyte,percentage,estimated:Boolean(approx),wetStated};
    const mass=quantity(materialKg)+' kg';
    const basisNote=wetStated?'말씀하신 제품의 현물 기준 ':'제품에 적힌 수치가 현물 기준일 때 ';
    return answer('productTest','퇴비 '+mass+' 중 '+analyte+'은 '+prefix+asGrams+'입니다',
      basisNote+analyte+' '+quantity(percentage)+'%를 적용하면 '+mass+' × '+quantity(percentage)+' ÷ 100 = '+asKg+'입니다. 이를 g으로 바꾸면 '+prefix+asGrams+'입니다.','product',focus);
  }

  function incompleteComparison(q,ctx,s) {
    const previous = ctx.knowledgeFocus?.type === 'missingProduct';
    const generalGap = /빈칸|미입력|아직입력|아무것도|아직비어|모든칸|값이없/.test(q);
    const compares = /양쪽|두(?:후보|종류|제품|퇴비|자재|견적)|둘중|어느게|어느쪽|어떤쪽|비교|고르|골라/.test(q);
    const specificallyMissingP = /(?:인산|함량)(?:의?값|함량|칸|값|이|은|는|을|이아직|은아직)*.{0,2}(?:모르|미상|빈칸|비어|없|몰라)/.test(q);
    if (!(hasP.test(q) && compares && generalGap && !specificallyMissingP ||
          previous && compares && /짜리|무게|킬로|키로|kg|수량|만알|만정/.test(q))) return null;
    const plans = s.current?.plans;
    if (!plans || ['A','B'].every(k=>known(plans[k]?.pKg))) return null;
    const suppliedWeight = /무게|짜리|한포/.test(q) ? massInput(q).kg : null;
    const bothWeight = known(suppliedWeight) && suppliedWeight > 0 && /양쪽|둘다|두(?:제품|자재|퇴비|견적)|모두|각각/.test(q);
    const items=[];
    for (const key of ['A','B']) {
      const p=plans[key] || {};
      const fields=[];
      if (s.mode==='om') {
        if (!(s.targetOmKg>0)) fields.push('목표 유기물량');
        if (!(p.omPct>0)) fields.push('현물 유기물 실측값(%)');
      } else {
        if (!(p.weightKg>0) && !bothWeight) fields.push('포대 무게');
        if (!known(p.bagsEntered)) fields.push('살포할 포대 수');
      }
      if (!known(p.pPct) && !p.unknownP) fields.push('현물 총인산 함량(%)');
      if (fields.length) items.push(key+'에서 확인할 값은 '+fields.join('·')+'입니다.');
    }
    if (!items.length) return null;
    const weightNote=bothWeight?'말씀하신 조건에서는 양쪽 한 포가 '+fmt.format(suppliedWeight)+' kg이지만 같은 포대 무게만으로는 총인산량을 비교할 수 없어요. ':'';
    return answer('comparison','두 구매안의 총인산량을 비교하려면 입력값이 더 필요해요',
      weightNote+items.join(' ')+' 성분을 아직 모르는 쪽은 ‘인산 함량 모름’으로 조사 범위를 볼 수 있습니다.','product',{type:'missingProduct'});
  }

  function productDistribution(q,ctx,s) {
    const previous = ctx.topic === 'unknown' && ctx.knowledgeFocus?.type === 'distribution' ? ctx.knowledgeFocus : null;
    const sideTokens=[...q.matchAll(/(?:^|[^a-z0-9])([ab])(?=$|[^a-z0-9])/g)].map(match=>match[1].toUpperCase());
    const side=[...new Set(sideTokens)].length===1?sideTokens[0]:null;
    const checkUnknown = /모름.{0,7}(?:체크|선택|표시|눌)|체크.{0,8}모름|함량미상|함량불명/.test(q);
    const planSide = side ? s.current?.plans?.[side] : null;
    const asksChecked = checkUnknown && (Boolean(planSide?.unknownP) || /퇴비|제품|성분|인산|조사/.test(q));
    const askUnknown = (hasP.test(q) || /성분|함량/.test(q)) && missing.test(q) && (product.test(q)||surveyed.test(q)||/인산함량/.test(q));
    const askDistribution = /흔한함량|조사(?:표|범위|함량)|표본|분포|중앙값|평균값|중간구간|사분위/.test(q) && (product.test(q)||hasP.test(q));
    const continuing = ctx.topic === 'unknown' && /구간|범위|벗어나|가짜|허위|보장|확정|실제|그버튼|중간|숫자|몇kg|성분표|분석표|시나리오|살포|넣는다면|뿌리면|톤|^[0-9.]+kg/.test(q);
    if (soil.test(q) || !hasP.test(q) && /유기물|질소|칼리|칼륨|수분|나트륨|칼슘/.test(q) || /구입비|가격|견적비|포당가격/.test(q) || !(askUnknown || askDistribution || continuing || asksChecked)) return null;
    if (/어디|어떻게확인|업체|제조번호|어느칸/.test(q) && /분석표|실제값|실측|성분표/.test(q) && !missing.test(q)) return fromApp('productTest');
    const quantiles = s.survey?.pQuartilesPct;
    if (!Array.isArray(quantiles) || quantiles.length !== 3 || !quantiles.every(known)) return fromApp('unknown');
    const [lower,median,upper]=quantiles;
    // A stated nutrient result is not an as-applied weight. A follow-up can quote that result while switching products.
    const mentionsNutrientResult = /[0-9](?:kg|킬로그램|킬로)(?:으로|로)?(?:확정|결론|판정|보면|보아|봐도|인셈)|(?:총인산|인산량)(?:은|는|이|이한|한|약|만)?[0-9.,]+(?:kg|킬로그램)|(?:같은|똑같은)[0-9.,]+kg이/.test(q);
    const input = mentionsNutrientResult ? {} : massInput(q);
    if (input.ambiguous) return answer('unknown','살포 무게를 하나 정해 주시면 그 조건의 인산 범위를 계산할게요',
      '말씀하신 퇴비 무게가 범위이거나 여러 값이어서 하나의 살포량으로 확정할 수 없어요. 비교할 살포 무게를 kg 또는 톤으로 한 번에 한 가지씩 알려 주세요.','product',{type:'distribution'});
    const mass = input.kg;
    if (known(mass) && mass < 0) return answer('unknown','살포할 퇴비 무게를 확인해 주세요','살포량은 0 이상의 kg이나 톤으로 알려 주세요.','product',{type:'distribution'});
    const usePrevious = previous && !/(?:다른|새)(?:제품|시료|퇴비)|^(?:다음|별개)/.test(q) && /그대로|그경우|그조건|아까|그때/.test(q);
    const massKg = mass ?? (usePrevious ? previous.massKg : null);
    const lines = ['비료사용 조사 '+(known(s.survey?.compostCount)?fmt.format(s.survey.compostCount)+'곳의 ':'')+'퇴비 총인산 함량의 중간 50%는 '+fmt.format(lower)+'~'+fmt.format(upper)+'%, 중앙값은 '+fmt.format(median)+'%입니다.'];
    if (known(massKg)) {
      const amounts=quantiles.map(v=>fmt.format(massKg*v/100));
      lines.push('말씀하신 살포 무게 '+fmt.format(massKg)+' kg에 이 함량을 적용하면 총인산은 '+amounts[0]+'~'+amounts[2]+' kg이고, 중앙값을 적용한 경우 '+amounts[1]+' kg입니다.');
    } else {
      const plans = s.current?.plans || {};
      for (const key of side?[side]:['A','B']) {
        const p=plans[key];
        if (p?.unknownP && p.pRangeKg?.length===3 && p.pRangeKg.every(known)) {
          lines.push('화면에서 '+key+'의 살포 무게 '+fmt.format(p.spreadKg)+' kg에 적용한 범위는 '+fmt.format(p.pRangeKg[0])+'~'+fmt.format(p.pRangeKg[2])+' kg입니다.');
        }
      }
    }
    if (askUnknown || asksChecked || /0|영|빈칸|그버튼/.test(q)) lines.push('값이 없으면 ‘인산 함량 모름’을 선택하세요. 실측하지 않은 칸에 0%를 넣으면 실제로 인산이 없다고 계산됩니다.');
    lines.push('표시한 범위는 조사 시나리오입니다. 해당 제품의 실제 함량은 범위 밖에 있을 수 있고, 이 결과만으로 함량이나 성분표의 진위를 확정할 수 없어요. 해당 제조분의 현물 기준 성분분석표를 확인하세요.');
    return answer('unknown','미확인 제품은 조사 분포로 범위만 비교해요',lines.join('\n'),'survey',{type:'distribution',massKg},['실제 성분은 어디서 확인해?']);
  }

  const statusWords = ['(?:부족|낮|적은|모자)', '(?:적정|보통|정상)', '(?:높|초과|과다|많은|많았)'];
  function category(q,term) {
    return statusWords.findIndex(word=>new RegExp(term+'(?:값|수치|농도|함량|구간|이|가|은|는|도|만|이었던|이었|보다|오히려|상대적으로|아주|너무|일반기준보다)*'+word+'|'+word+'(?:은|았던|했던|한|게나온|은편인)?'+term).test(q));
  }
  function conditionalSurvey(q,s) {
    if (!surveyed.test(q) || !/유기물/.test(q) || !hasP.test(q)) return null;
    const row = category(q,'유기물');
    const column = category(q,'(?:유효)?인산');
    if (row < 0 || column < 0) return null;
    const state = s.soil || {};
    const national = /전국/.test(q);
    const region = national?'전국':state.region || '전국';
    const namedRegion = /경기|강원|충(?:청)?[남북]|전(?:라)?[남북]|경(?:상)?[남북]|제주/.exec(q)?.[0];
    const compactRegion = term => term.replace(/(충)청|(전)라|(경)상/g,'$1$2$3');
    if (namedRegion && !national && !compactRegion(region).includes(compactRegion(namedRegion))) {
      return answer('survey','토양검정 화면에서 조사 지역을 선택하세요',
        '현재 선택은 '+region+'입니다. 궁금한 지역으로 바꾼 뒤 유기물과 유효인산 구간을 다시 물어보시면 그 지역의 조사 지점 수와 비율을 계산할게요.','survey');
    }
    const matrix = national ? s.survey?.soilMatrix : state.matrix;
    if (!matrix?.[row]?.every(known) || !matrix?.[column]) return null;
    const whole = /전체(?:표토|조사|지점|중)|전국조사전체|전체를분모|전체대비/.test(q);
    const firstP = /(?:유효)?인산.*(?:가운데|중에서|중에|중|조건).{0,20}유기물/.test(q);
    const count = matrix[row][column];
    const denom = whole ? matrix.flat().reduce((a,b)=>a+b,0) : firstP ? matrix.reduce((a,r)=>a+r[column],0) : matrix[row].reduce((a,b)=>a+b,0);
    const labels = ['부족','적정','초과'];
    const group = whole ? '전체 표토 지점' : (firstP?'유효인산 '+labels[column]:'유기물 '+labels[row])+' 구간';
    const result = denom ? fmt.format(denom)+'곳 중 '+fmt.format(count)+'곳('+roundedPct.format(count*100/denom)+'%)' : '조사 지점이 없어 비율을 계산할 수 없습니다';
    return answer('survey',region+' 조사에서 두 조건이 겹치는 지점',
      '유기물 '+labels[row]+'이면서 유효인산 '+labels[column]+'인 곳은 '+region+' '+group+' '+result+(denom?'입니다.':'.')+' 이 집단의 관찰 비율로 내 하우스의 인산 상태나 확률을 정할 수 없습니다. 내 필지의 최근 토양검정표에서 유효인산(mg/kg)을 확인하세요.','survey',{type:'conditional',region,row,column});
  }
  function surveyEvidence(q,ctx,s) {
    const conditional = conditionalSurvey(q,s);
    if (conditional) return conditional;
    const previous = ctx.topic === 'survey';
    const cause = /때문|탓|원인|인과|영향을.?(?:주|미)|높아졌|증가시켰|결론|높였/.test(q);
    if ((surveyed.test(q)||previous) && cause && product.test(q) && (soil.test(q)||hasP.test(q))) {
      return answer('survey','퇴비 조사와 토양 조사는 개별 필지의 원인을 설명하지 않아요',
        '이 앱은 시설재배지 표토의 토양화학성 조사와 비료사용 실태조사를 각각 집계했습니다. 같은 필지에 어떤 퇴비를 얼마나 넣었는지와 전후 토양검정값을 연결한 자료가 없어, 특정 농가의 퇴비가 인산 상승의 원인이라고 결론낼 수 없습니다.','survey',{type:'surveyOrigin'});
    }
    const applyingStatistic = /그대로|옮기|옮겨|대신|대체|써도|넣어도|입력|확정|단정|정해도|정하면|봐도|보면|그확률|그비율/.test(q);
    const namedField = fieldRef.test(q) || /내숫자|검정(?:값|표)(?:이|가|을|를)?(?:없|대신)|검정없이/.test(q);
    const referringToField = namedField || (previous || ctx.knowledgeFocus?.type==='lookup') && applyingStatistic;
    if (referringToField && (localAggregate.test(q) || (surveyed.test(q)||previous) &&
        /확률|그대로|대신|평균|도높|로높|옮겨도|우리밭도|우리하우스도/.test(q))) {
      return answer('soil','지역의 관찰값과 해당 필지의 검정값을 구분하세요',
        '시·군 평균은 여러 조사 지점의 참고값입니다. 그 평균으로 내 필지의 검정값을 확정할 수 없어요. 조사 지점의 비율도 개별 하우스의 확률을 뜻하지 않습니다. '+soilLookup+' '+soilSample,'sampling',{type:'lookup'});
    }
    if (!product.test(q) && localAggregate.test(q) && /평균|중앙값/.test(q) && /얼마|몇|수치|숫자/.test(q) && (hasP.test(q)||/유기물/.test(q))) {
      return answer('survey','지역 표에는 농도 구간별 조사 지점 수가 표시돼요',
        '이 앱의 토양조사 표에는 유기물과 유효인산의 부족·적정·초과 구간별 지점 수가 있습니다. 구간별 개수만으로는 정확한 평균 농도나 중앙값을 계산할 수 없어요. 내 밭의 농도는 해당 필지의 최근 토양검정표에서 확인하세요.','survey',{type:'surveyOrigin'});
    }
    if (surveyed.test(q) && product.test(q) && /어디서|어디의|출처|무슨자료|기준으로|집계|어떤자료|표본|몇곳|조사대상/.test(q)) {
      const stats=s.survey||{};
      return answer('survey','퇴비 성분 분포의 출처는 비료사용 실태조사예요',
        '국립농업과학원 2024년 농업환경 실태조사의 ‘비료사용 실태’ 기록에서 반복 주소·좌표를 제외하고, 퇴비 사용량이 양수이며 인산 함량이 기재된 '+(known(stats.compostCount)?fmt.format(stats.compostCount)+'곳':'지점')+'을 집계했습니다. 시중 제품 수가 아니라 조사 지점 수예요. 시설재배지 표토의 토양화학성 '+(known(stats.soilCount)?fmt.format(stats.soilCount)+'곳의 ':'')+'자료는 별도로 분석했습니다.','survey',{type:'surveyOrigin'});
    }
    return null;
  }
  function soilKnowledge(q,ctx,s) {
    const previous = soilFollow.has(ctx.topic);
    const texture = /모래|진흙|미사|점토|토성|사양토|식양토|입도/.test(q);
    const texturePrior = ctx.topic==='texture'||ctx.topic==='textureMeasure';
    if ((texture||texturePrior) && (hasP.test(q) || /양분|유기물/.test(q)) &&
        /알수|알아|나오|예측|추정|계산|짐작|농도|역산/.test(q)) {
      return answer('soil','토성만으로 유효인산 농도를 알 수 없어요',
        '모래·미사·점토 비율로 구분하는 토성은 흙의 물리적 성질입니다. 유효인산(mg/kg)은 화학적으로 분석하는 항목이므로 내 필지의 토양검정표로 확인해야 해요. '+soilSample,'sampling',{type:'lookup'});
    }
    if (texture && /우선|어떻게|살펴|찾아|확인|비율|재나|측정/.test(q) && !/손으로|만져|감촉|눈으로/.test(q)) return fromApp('textureMeasure');
    const betweenMatrices = (soil.test(q) || (ctx.knowledgeFocus?.type==='soilUnit' && /그(?:수치|숫자|값|농도)|그[0-9]/.test(q))) &&
      (product.test(q) || /총인산|반입량|투입량|살포량/.test(q) ||
       /(?:인산|인산량)(?:을|를|만|이|은|는|으로|값)?(?:[0-9.,]+)?(?:kg|킬로그램|킬로)(?!당|당량|\/)|(?:kg|킬로그램)(?:단위)?(?:의|로표시한)?인산/.test(q));
    const arithmetic = /빼(?:면|도|서|고|나|주|야|는|기|겠습니다)|빼줄|빼버|차감|뺄|더하|더했|더해|더할|보태|가산|합치|합쳐|합산|더한|빼낸|뺀값/.test(q);
    const predictedTest = /내년|이듬해|다음(?:해|작기|번검[사정])|살포후|뿌린후|검[사정](?:치|값|결과)|농도|mg\/kg/.test(q) && /예측|예상|미리알|오르|올라|변화|추정|내면|계산/.test(q);
    if ((betweenMatrices && hasP.test(q) && (arithmetic || predictedTest || /같은|잣대|비교가능|직접비교|환산/.test(q))) ||
        (ctx.knowledgeFocus?.type==='soilProduct' && (arithmetic || predictedTest))) {
      return answer('soil','흙의 유효인산과 퇴비의 총인산은 용도와 단위가 달라요',
        '검정표의 유효인산은 흙에서 분석한 농도(mg/kg)입니다. 제품의 현물 총인산(P₂O₅, %)은 퇴비 무게 중 함량이에요. 밭에 들여오는 총인산(kg)은 살포 무게(kg) × 제품 함량(%) ÷ 100으로 구합니다. 두 수치를 직접 더하거나 빼서 다음 작기의 토양검정값을 예측할 수 없어요. 실제 변화는 같은 필지를 다시 검정해 확인하세요.','ranges',{type:'soilProduct'});
    }
    const reportUnit = /단위|mg\/kg|g\/kg|밀리그램|킬로그램당|kg당|그램당/.test(q);
    if (!product.test(q) && soil.test(q) && reportUnit && /유효인산|유기물|검정표/.test(q) &&
        !/환산|바꿔|바꾸|%|퍼센트|백분율/.test(q)) {
      const wantP = hasP.test(q) || !/유기물/.test(q);
      const wantOm = /유기물/.test(q) || !hasP.test(q);
      const lines = [];
      if (wantP) lines.push('토양검정표의 유효인산은 흙 1 kg마다 분석된 농도를 mg/kg(밀리그램/킬로그램)으로 표시합니다.');
      if (wantOm) lines.push('토양검정표의 유기물은 흙 1 kg에 들어 있는 유기물 무게를 g으로 표시합니다. 입력 단위는 g/kg입니다.');
      lines.push('퇴비 제품의 현물 함량(%)이나 한 필지에 들여오는 총량(kg)은 제품과 살포 계획을 나타내는 별도의 값입니다.');
      return answer('soil','검정표에서 읽는 것은 흙의 농도예요',lines.join(' '),'ranges',{type:'soilUnit'});
    }
    const samplingPrior = ctx.topic==='sampling'||ctx.topic==='soilLab';
    if ((samplingPrior || /채취|검정할흙|시료|검사할흙|흙.{0,12}검사/.test(q)) && /시비이력|관리이력|다른(?:동|구역)|두동|여러동|저쪽동|지난해|한봉[투지]|섞을|같이담/.test(q) && /따로|섞|구역|같이|합쳐|합치|봉[투지]|다르게|더줬/.test(q)) {
      return answer('sampling','거름을 다르게 준 동은 별도로 채취하세요',
        '관리 이력이 다른 동의 흙을 한 봉투에 섞으면 어느 동의 상태인지 구분하기 어렵습니다. 같은 관리구역 안에서만 여러 지점을 고르게 떠 섞고, 동마다 봉투를 나눠 필지 위치·작물·시비 이력을 적어 농업기술센터에 제출하세요.','sampling',{type:'sampling'});
    }
    if (/채취|검정할흙|검사할흙|흙.{0,6}(?:떠|뜨|모아|모으)/.test(q) && /언제|작기전|거름주기전|비료주기전|퇴비넣기전/.test(q)) {
      return answer('sampling','작기 전에 같은 구역의 여러 지점에서 흙을 뜨세요',
        soilSample+' 뿌리가 주로 분포하는 깊이에서 지그재그로 여러 지점을 고르고 같은 깊이·두께로 채취하세요. 서로 다른 관리구역은 봉투를 나눠 필지와 작물을 표시하세요.','sampling',{type:'sampling'});
    }
    const wantsOwn = fieldRef.test(q);
    if ((wantsOwn||report.test(q)||ctx.knowledgeFocus?.type==='lookup') && /준비|어디서|어디에서|확인하|알려면|조회|옮겨도|동네평균|지역평균|어떤자료|무슨자료|뭘봐|뭘보|어떤(?:기록|검정|결과)/.test(q) && !/구입비|포당|가격|견적/.test(q)) {
      return answer('soil','해당 필지의 최근 검정표를 확인하세요',soilLookup+' '+soilSample,'sampling',{type:'lookup'});
    }
    if (previous && describesChoice.test(q) && /퇴비|자재|구매|성분/.test(q)) {
      const field=s.soil||{};
      const note=field.pClass==='인산 초과'?'유효인산이 높은 구간이어서 유기물을 보충할 때 같이 들어오는 인산도 살펴보세요. ':'';
      return answer('soil','보충할 유기물과 추가로 들어오는 인산을 함께 보세요',
        note+'각 제품의 현물 유기물 실측값과 총인산 함량(%)을 확인하고, 같은 유기물 공급 목표에서 실제 살포 무게와 총인산(kg)을 비교하세요. 같은 목표에서 총인산이 적은 구매안은 인산 반입을 줄이는 후보입니다. 실제 투입량은 작물별 검정처방서에 맞춰 정하세요.','prescription',{type:'soilAction'});
    }
    const asksOm=/유기물/.test(q), asksP=hasP.test(q);
    const explicitReading=/예시|화면|검정표|입력한|검정한|검정결과|측정한/.test(q) || fieldRef.test(q) || ctx.knowledgeFocus?.type==='soilState';
    if ((soil.test(q)||previous||fieldRef.test(q)) && !product.test(q) && !surveyed.test(q) &&
        (asksOm&&asksP || explicitReading&&(asksOm||asksP)) && assess.test(q) &&
        !/일반기준|적정범위는|기준범위|정상범위|몇부터|상한|하한|정확한범위|높으면|낮으면|부족하면|과다하면/.test(q)) {
      const field = s.soil || {};
      if (wantsOwn && field.sample && !/예시/.test(q)) return answer('soil','예시 검정표와 내 필지의 결과를 구분하세요',
        '화면에는 예시 검정값이 표시되어 있어요. '+soilLookup+' '+soilSample,'sampling',{type:'lookup'});
      if (asksOm && (!known(field.omGkg)||!field.omClass) || asksP && (!known(field.pMgkg)||!field.pClass)) return fromApp('soil');
      const source = field.sample || field.provenance==='demo' ? '화면의 예시 검정표' : field.provenance==='editedDemo' ? '예시에서 수정한 검정표' : '화면에 입력한 검정표';
      const classes=[], values=[];
      if (asksOm) {classes.push(field.omClass);values.push('유기물 '+fmt.format(field.omGkg)+' g/kg은 '+field.omClass);}
      if (asksP) {classes.push(field.pClass);values.push('유효인산 '+fmt.format(field.pMgkg)+' mg/kg은 '+field.pClass);}
      const plan = field.pClass === '인산 초과' ? '유기물을 보충하려면 각 구매안이 함께 들여오는 총인산(kg)도 확인하세요.' : '작물별 검정처방서를 함께 보면서 필요한 양분과 구매안을 확인하세요.';
      return answer('soil','시설재배지 일반 기준에서 '+classes.join(' · '),
        source+'의 '+values.join(', ')+' 구간입니다. '+plan,'ranges',{type:'soilState'});
    }
    return null;
  }

  function respond(question,ctx={},s={}) {
    const q=subject(question);
    const portion=productPortion(q,ctx);
    if (portion) return portion;
    const dry=conversion(q,ctx);
    if (dry) return dry;
    if (ctx.knowledgeFocus?.type==='guarantee' && /없|모르|대신|다른기준|어느기준|어떤기준|포대수/.test(q) && !/날씨|병해충|토양검정/.test(q)) {
      return answer('productTest','유기물 실측값이 없으면 포대 수로 비교하세요',
        '‘포대 수로 비교’에서 포대 무게와 뿌릴 포대 수, 현물 총인산 함량을 넣어 구매안별 인산 반입량을 비교하세요. 인산 함량도 모르면 ‘인산 함량 모름’을 선택해 조사 범위를 봅니다. 같은 유기물량을 맞추려면 해당 제조분의 현물 유기물 실측값(%)이 필요합니다.','product');
    }
    if ((/유기물/.test(q)||ctx.topic==='organic') && /(?:%|퍼센트|프로)이상|보증값|보증성분|보증치|최소보증|최소함량/.test(q)) {
      return answer('productTest','포대의 보증 최소함량과 실측값을 구분하세요',
        '‘유기물 ○% 이상’은 그 아래로 내려가지 않는다는 보증 최소치입니다. 실제 유기물 함량은 더 높을 수 있어 같은 유기물 공급량을 맞출 때는 해당 제품·제조분의 현물 유기물 실측값(%)이 필요합니다. 실측값이 없으면 각 포대의 무게와 수량을 넣어 포대 수 기준으로 비교하세요.','product',{type:'guarantee'},['실제 수치가 없으면 어떤 기준으로 비교해?']);
    }
    const evidence = surveyEvidence(q,ctx,s);
    if (evidence) return evidence;
    const missingPlan = incompleteComparison(q,ctx,s);
    if (missingPlan) return missingPlan;
    const unknown = productDistribution(q,ctx,s);
    if (unknown) return unknown;
    if (describesChoice.test(q) && missing.test(q) && report.test(q) && product.test(q)) {
      return choose('무엇을 기준으로 고를까요? 인산량에는 포대 성분과 살포량, 구입비에는 포당 가격과 구입 수량이 필요해요.',[
        ['인산 반입량','포대 성분과 살포량이 없으면 총인산을 어떻게 비교해?'],
        ['구입비','두 제품의 구입비를 알려면 어떤 값이 필요해?'],
        ['필지 검정표','내 필지 검정표는 어디서 확인해?']
      ]);
    }
    const field = soilKnowledge(q,ctx,s);
    if (field) return field;
    if (!ctx.topic && /^(?:(?:이|그)정도(?:면|로)|이거(?:면|는)?|지금(?:이면)?|이대로|괜찮|괜찮은지|적당한지|맞는지).{0,8}(?:괜찮|적당|맞나|맞아|되나|될까|괜찮나요|한가요)/.test(q)) {
      return choose('어떤 값이 괜찮은지 살펴볼까요?',[
        ['토양검정값','유기물과 유효인산 검정값은 적정한가요?'],
        ['퇴비 인산량','두 퇴비의 총인산량을 비교하려면 무엇이 필요해?'],
        ['상품 구입비','두 제품 구입비 비교에 필요한 값은?']
      ]);
    }
    return null;
  }
  window.CompostKnowledgeIntents = Object.freeze({respond,scope,productPortion});
})();
