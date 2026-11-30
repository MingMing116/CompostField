(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const dialog = get('compostChat');
  const log = get('chatLog');
  const field = get('chatQuestion');
  const sendButton = get('chatSend');
  const status = get('chatStatus');
  const subjects = {
    sampling:'검정 전 흙 채취·의뢰', soil:'토양검정표 읽기', composition:'흙의 구성', texture:'토성 확인',
    comparison:'두 퇴비의 인산량', cost:'포대 수와 구입비', organic:'같은 유기물량으로 비교',
    productTest:'퇴비 성분분석표 읽기', unknown:'인산 함량을 모를 때', survey:'공공조사 표본과 출처', howto:'앱 사용 방법'
  };
  const topicLabels = {...subjects, soilLab:'센터에서 측정하는 방법', textureMeasure:'토성을 측정하는 방법',
    capabilities:'도움받을 수 있는 주제', outside:'지원하는 질문 범위', accuracy:'답변과 수치의 근거'};
  const modelTopics = new Set(['comparison','cost','organic','unknown','soil','survey','howto','outside']);
  const followups = {
    greet:['sampling','cost','capabilities'], sampling:['soilLab','soil'], soilLab:['sampling','soil'],
    soil:['sampling','comparison'], composition:['texture','sampling'], texture:['textureMeasure','soil'],
    textureMeasure:['composition','soil'], productTest:['unknown','organic'], unknown:['productTest','comparison'],
    cost:['comparison','howto'], survey:['soil','unknown'], outside:['capabilities'], accuracy:['survey','capabilities']
  };
  const pairedPhone = location.protocol === 'http:' &&
    Boolean(document.querySelector('meta[name="compost-phone-chat"][content="1"]'));
  const native = pairedPhone || (location.protocol === 'http:' && location.hostname === '127.0.0.1' &&
    Boolean(document.querySelector('meta[name="compost-native-chat"][content="1"]')));
  const phone = window.CompostPhoneSetup;
  const embedded = !native && window.CompostEmbedded;
  const modelName = embedded && typeof embedded.classify === 'function' ? embedded.modelName :
    native ? document.querySelector('meta[name="compost-chat-model"]')?.content : '';
  let trigger = null;
  let previousTopic = null;
  let activeChoices = null;
  let pendingClarification = null;
  const recentTurns = [];
  function rememberTurn(question, topic, answer, focus) {
    if (['greet','thanks'].includes(topic)) return;
    if (['accuracy','outside','capabilities','howto'].includes(topic)) recentTurns.length = 0;
    const prior = recentTurns[recentTurns.length-1];
    recentTurns.push({question, topic, answer:answer.title+' '+answer.text,
      focus:focus === undefined && prior?.topic === topic ? prior.focus : focus ?? null,
      comparisonMode:answer.comparisonMode ?? null, metric:answer.metric ?? null,
      fixedBagCount:answer.fixedBagCount ?? null, budgetWon:answer.budgetWon ?? null, purchaseScenario:answer.purchaseScenario ?? null,
      knowledgeFocus:answer.knowledgeFocus ?? null});
    if (recentTurns.length > 3) recentTurns.shift();
  }

  function askRelated(question) {
    stopRequest();
    field.value = question;
    get('chatForm').requestSubmit();
  }

  function addQuestionButtons(reply, items) {
    const group = makeElement('div','chat-quick','');
    group.setAttribute('role','group');
    group.setAttribute('aria-label','이어서 물어보기');
    group.dataset.contextual = 'true';
    for (const item of items) {
      const option = typeof item === 'string' ? {label:item,question:item} : item;
      const button = makeElement('button','',option.label);
      button.type = 'button';
      button.addEventListener('click', () => askRelated(option.question));
      group.append(button);
    }
    reply.append(group);
  }

  function showClarification(question, result) {
    activeChoices = null;
    pendingClarification = result;
    const reply = makeElement('div','chat-answer','');
    reply.dataset.method='clarification';
    reply.append(makeElement('strong','chat-answer-title',result.title));
    addQuestionButtons(reply,result.options);
    appendTurn(question,reply);
  }

  function clarifiedQuestion(text) {
    if (!pendingClarification) return text;
    const {options} = pendingClarification;
    const q = normalize(text).replace(/[?.!]+$/, '');
    const ordinal = /^(?:([1-9])(?:번|번째)?|(첫|두|세|네)번째)(?:요|예요|요로|로|로할게요)?$/.exec(q);
    const index = ordinal ? (ordinal[1] ? Number(ordinal[1])-1 : ['첫','두','세','네'].indexOf(ordinal[2])) : -1;
    const brief = q.replace(/(?:으로|로|이요|이예요|예요|요|입니다|기준)$/,'');
    const topicWord = [
      [/^(?:비용|가격|금액|구입비|구매비|돈|싼쪽)$/, /구입비|구매비|가격|싼쪽|비용/],
      [/^(?:총인산|인산|인산량|인산투입량)$/, /인산/],
      [/^(?:유기물|유기물량|동일유기물)$/, /유기물/],
      [/^(?:채취|의뢰|시료)$/, /채취|의뢰/],
    ].find(([utterance])=>utterance.test(brief));
    const matches = topicWord ? options.filter(o=>topicWord[1].test(normalize(o.label))) : [];
    const selected = options[index] || options.find(o=>normalize(o.label).replace(/[?.!]+$/,'')===q)
      || (matches.length===1 ? matches[0] : null);
    pendingClarification = null;
    return selected?.question || text;
  }
  let openingPanel = false;
  let focusAfterBack = null;
  function restoreOpener(opener) {
    if (!opener) return;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if (!dialog.open && opener.isConnected && opener.getClientRects().length) opener.focus({preventScroll:true});
    }));
  }
  let pending = null;

  get('chatForm').hidden = false;
  get('chatSetup').hidden = Boolean(modelName);
  get('chatSetup').querySelector('summary').textContent = '내장 모델로 더 묻기';
  get('chatIntro').textContent = '궁금한 점을 적거나 아래 질문을 눌러 보세요. 흙을 채취하는 법부터 내 검정표와 퇴비 구매안까지 함께 살펴볼 수 있습니다.';
  function modelReady() { return Boolean(modelName && (!phone || phone.ready)); }
  function syncMode() {
    get('chatMode').textContent = pairedPhone ? '연결한 PC의 내장 모델'
      : modelReady() ? (phone ? '이 휴대폰의 내장 모델' : '내장 언어모델 · ' + modelName) : '기본 질문 안내';
  }
  window.addEventListener('compost-phone-state', syncMode);
  syncMode();

  function makeElement(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function answerFor(topic) {
    if (topic === 'greet') return {title:'안녕하세요!',text:'퇴비 도우미입니다. 지금 무엇을 알아보고 계세요? 흙을 어떻게 검사하는지, 두 퇴비 중 어느 쪽이 인산을 덜 넣는지 물어보세요.'};
    if (topic === 'thanks') return {title:'도움이 되었기를 바랍니다.',text:'궁금한 점이 생기면 이어서 물어보세요.'};
    if (topic === 'capabilities') return {title:'현재 '+Object.keys(subjects).length+'가지 주제를 안내해요',
      text:'검정 전 흙 채취, 퇴비 견적 비교처럼 아래 주제 중 하나를 고르거나 궁금한 내용을 편하게 적어 주세요. 질문 문장을 외울 필요는 없습니다.'};
    if (topic === 'accuracy') return {title:'답변에 사용한 수치와 근거를 함께 표시해요',
      text:'구입비와 인산량은 화면에 입력한 값으로 계산합니다. 조사 통계는 조사 대상에 대한 결과이고, 내 밭의 양분 상태는 직접 받은 토양검정표로 확인합니다. 내장 모델은 질문의 주제를 고르는 데 쓰이며 표현에 따라 잘못 연결할 수 있습니다. 농가 현장에서의 질문 분류 정확도는 아직 검증되지 않았습니다.',
      source:'퇴비 비교실 · 계산 기준과 질문 처리 방식'};
    return window.compostChatAnswer(topic);
  }

  function addTopicButtons(parent, choices, onSelect) {
    const group = makeElement('div','chat-quick','');
    group.setAttribute('role','group');
    group.setAttribute('aria-label','관련 질문');
    choices.forEach(topic=>{
      const button=makeElement('button','',topicLabels[topic]);
      button.type='button';
      button.addEventListener('click',()=>onSelect(topic));
      group.append(button);
    });
    parent.append(group);
    return group;
  }

  function appendTurn(question, reply) {
    const turn=makeElement('div','chat-turn','');
    turn.append(makeElement('p','chat-user',question),reply);
    log.querySelectorAll('[data-contextual] button:not([disabled])').forEach(button => { button.disabled = true; });
    log.append(turn);
    if (log.children.length>8) log.firstElementChild.remove();
    get('chatClear').hidden=false;
    turn.scrollIntoView({block:'nearest'});
    return turn;
  }

  function openPanelFromChat(panel) {
    const nav=document.querySelector('.main-nav [data-link="'+panel+'"]');
    if (!nav) return;
    if (history.state?.compostChat) {
      try { history.replaceState(null,'','#'+panel); } catch { /* go() handles local-file navigation. */ }
    }
    openingPanel=true;
    dialog.close();
    nav.click();
  }

  function addExchange(question, topic, method, suppliedAnswer) {
    activeChoices=null;
    pendingClarification=null;
    const answer=suppliedAnswer || answerFor(topic);
    rememberTurn(question,topic,answer,suppliedAnswer?.focus);
    const reply=makeElement('div','chat-answer','');
    reply.dataset.method=method;
    reply.append(makeElement('strong','chat-answer-title',answer.title),makeElement('p','chat-answer-body',answer.text));
    if (answer.source) {
      const source=makeElement('p','chat-source','근거 · '+answer.source);
      if (answer.url) {
        const link=makeElement('a','','원문 보기');
        link.href=answer.url;link.target='_blank';link.rel='noopener noreferrer';
        link.setAttribute('aria-label',answer.source+' 원문 보기 (인터넷 연결 필요)');
        source.append(document.createTextNode(' · '),link);
      }
      reply.append(source);
    }
    if (method==='model') reply.append(makeElement('p','chat-model-credit','질문 분류 · '+modelName));
    if (method==='confirmed') reply.append(makeElement('p','chat-model-credit','선택하신 주제에 대한 안내입니다.'));
    if (!['greet','thanks'].includes(topic)) previousTopic = ['capabilities','accuracy','outside'].includes(topic) ? null : topic;
    if (answer.followups?.length) addQuestionButtons(reply,answer.followups);
    const next=answer.followups?.length ? null : topic==='capabilities'?Object.keys(subjects):followups[topic];
    if (next) addTopicButtons(reply,next,key=>{stopRequest();status.textContent='';addExchange(topicLabels[key],key,'quick');});
    const destinations={soil:['soil','내 검정값 입력하기'],cost:['compare','구매안 입력 화면 열기'],
      unknown:['compare','퇴비 인산 함량 입력하기'],howto:['compare','퇴비 비교 시작하기']};
    const destination=destinations[topic];
    if (destination) {
      const group=reply.querySelector('.chat-quick')||makeElement('div','chat-quick','');
      const button=makeElement('button','',destination[1]);
      button.type='button';button.addEventListener('click',()=>openPanelFromChat(destination[0]));
      group.append(button);if(!group.parentNode)reply.append(group);
    }
    appendTurn(question,reply);
  }

  function stopRequest() {
    if (!pending) return;
    const request = pending;
    pending = null;
    request.abort();
    field.readOnly = false;
    sendButton.disabled = false;
    get('chatCancel').hidden = true;
    status.textContent = '';
  }

  const normalize = text => text.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  const guide = topic => ({topic,method:'guide'});
  const choice = (text,choices) => ({text,choices});
  const measureChoices = () => choice('무엇을 측정하려는지 알려 주시겠어요?', ['sampling','textureMeasure','productTest']);

  function financialTerms(q) {
    return /구입비|구매비|비용|가격|싼가|더싸|비싸|저렴|할인|결제|예산|지갑|금액|총액|금전|대금|구매부담|비용부담|원가|지출|실제치르|값을치|결제액|값을다치|자재상에서.{0,6}치|몇원|원씩|원짜리|합계금|포당|포대값|포댓값|돈|경비|경제적|견적(?:서)?.{0,10}(부담|이득|비용)|주문.{0,10}(절약|이득)/.test(q);
  }

  function phosphateTerms(q) {
    return /p2o5|총인산|인산|인이(?:많|적|덜|더|얼마)|인을(?:많|적|덜|더|몇|얼마)/.test(q);
  }

  function modelHasEvidence(topic, q) {
    switch (topic) {
      case 'cost': return financialTerms(q) || previousTopic==='cost' && /^(그럼|그러면|그래서)?(합계|총합|총얼마|다합하면|두쪽다)(는|가|요|예요|나요|인가요|죠|얼마예요)*[?!.]*$/.test(q);
      case 'comparison': return phosphateTerms(q) || /양분|덜넣|투입량|두퇴비|밭에들어|살포무게|인성분|(?:인의|인)무게|포장에반입|인의중량/.test(q);
      case 'organic': return /유기물|부식질|유기질|유기성분|같은공급량|같은유기/.test(q);
      case 'soil': return /토양|흙|유효인산|검정표|토지|밭검사|밭상태|농지성적표|검정지|농지검사/.test(q);
      case 'survey': return /표본|조사|공공|통계|데이터|자료|출처|모집단|분모|어느연도/.test(q);
      case 'unknown': return /범위|실측|성분표|모르|몰라|안보|누락|없는|없는데|미상|안적|구간|공란|확인불가|표시가.{0,5}(?:닳|지워)/.test(q);
      case 'howto': return /화면|입력|작성|버튼|어디서|어떻게|순서|시작|메뉴|조작법|탭을열|초기화/.test(q);
      default: return false;
    }
  }

  function matchQuestion(question) {
    const q=normalize(question);
    if (activeChoices) {
      const selected = /^(?:([1-9])(?:번|번째)?|(첫|두|세)번째)(?:로|요|이요|예요|할게요)?[.!?]*$/.exec(q);
      if (selected) {
        const index=selected[1]?Number(selected[1])-1:['첫','두','세'].indexOf(selected[2]);
        if (activeChoices[index]) return guide(activeChoices[index]);
      }
      const named=activeChoices.find(topic=>q===normalize(topicLabels[topic]));
      if (named) return guide(named);
    }
    if (/^(안녕(?:하세요|하십니까|하세용|하셔요)?|반가워요|반갑습니다|하이|hello|hi)[.!?~ㅋㅎ]*$/.test(q)) return guide('greet');
    if (/^(네[,.]?)?(고맙(?:습니다|네요)|고마워(?:요)?|감사(?:합니다|해요))[.!?~]*$/.test(q)) return guide('thanks');
    const asksAboutAssistant=/(도우미|챗봇|모델|이앱|답변|이대답|너의답|분류|계산결과)/.test(q);
    if ((asksAboutAssistant && /정확|신뢰|믿|성능|근거|맞을확률/.test(q)) ||
        /^(?:그럼)?(?:정확도|신뢰도)(?:는|가)?(?:어때요|얼마예요|얼마나되나요|요)?[?!.]*$/.test(q)) return guide('accuracy');
    if (/(무슨|어떤|뭘|무엇|뭐).{0,14}(도와|도움|물어|물으|물으면|질문|해줄|해주|할수|가능|기능|답해|대답)|(?:무엇|뭘|뭐)(?:을|를)?(?:해요|하나요|하는앱|하는도우미)|(?:몇|개수|갯수|종류|목록|주제).{0,15}(질문|기능|대답|답변|주제)|(?:질문|기능|주제|답변|대답).{0,16}(몇|개수|갯수|종류|목록|가능한가)|(?:답변|질문|대답).{0,10}(?:얼마나|어디까지)|할수있는(?:일|것)|도움말|기능소개/.test(q)) return guide('capabilities');
    const prescription=/(?:몇(?:포대|봉지|자루|킬로|키로|kg)|적정량|권장량|얼마나).{0,15}(?:뿌려야|뿌릴까|줘야|넣어야|시비해야)|(?:몇포대가|살포량|시비량).{0,8}(?:적당|적정|추천|처방|정해)|(?:살포|시비)처방해/;
    const outsideApp=/건축|신축|인허가|건립|건설허가|농지전용|건물신고|세금계산서|병해충|병충해|살충제|살균제|농약|방제약|병을진단|잎.{0,12}(말리|반점|시들|누렇)|무슨약|어떤약|바이러스|인증심사|친환경인증을받|(?:질소|웃거름).{0,18}(몇번|간격|처방)/.test(q);
    if (outsideApp || prescription.test(q) || /일기예보|(?:내일|모레|주말).{0,9}(?:강수|날씨|기온|서리|눈이올|비가올)|주식종목/.test(q)) return {topic:'outside',method:'guard'};
    if (previousTopic && /^(?:그럼|그러면)?(?:a|b|다른쪽|반대쪽)(?:는|은)(?:요)?[?.!]*$/.test(q) && ['comparison','cost','organic'].includes(previousTopic)) return guide(previousTopic);
    const soil=/(흙|토양|토지|검정표|검정지|하우스땅|밭땅|유효인산)/.test(q);
    const report=/(검정표|검사표|검정지|검사결과|검정결과|결과지|결과표|성적표|검사한|검정한|검사받은|검정받은)/.test(q);
    const certificate=/(퇴비|제품|자재|업체|제조사|포대|봉투|성분표|성적서|성분분석표)/.test(q);
    const dryBasis=/(건조기준|건물기준|건물량|건물중|건조중|수분제외|수분을뺀|수분뺀|현물기준|습물기준|수분기준)/.test(q);
    const texture=/(?:토성|입도|점토|사질토|사양토|식양토|미사|모래|찰흙|흙종류|무슨흙|어떤흙|알갱이(?:의)?크기|입자(?:의)?크기|입경)/.test(q);
    const measurement=/(?:측정|재는|재나요|재요|재야|재지|재면|재고|재볼|재려|잴|분석법)/.test(q);
    const sampling=/(?:시료|샘플|채취|흙뜨|흙떠|흙을떠|흙을뜨|흙퍼|흙을퍼|흙을파|흙파서|검정신청|검사의뢰|검정의뢰|검정받|검사받|검사를받|검정을받)/.test(q);
    if (/(데이터|자료|조사|표본|통계)/.test(q) && /(출처|자료|전국|지역|지점|농가|언제|년도|몇곳|몇개|몇군데|몇년|개수|표본|어디서|규모|전수|대표성|빠짐없이|전체를|조사대상|전부|모든농가)/.test(q)) return guide('survey');
    if (texture) {
      const quantify=measurement || /퍼센트|몇%|백분율|역산|입도분석|비율|함량|비중/.test(q);
      return guide(quantify?'textureMeasure':'texture');
    }
    if (certificate && /분석값|분석치|성분값/.test(q) && /없|모르|안적|미상|누락/.test(q)) return guide('unknown');
    if (certificate && dryBasis) return guide('productTest');
    if (certificate && /실측|실제함량|측정값/.test(q) && /보증|이상|최저/.test(q) && !/맞추|맞출|같게|똑같/.test(q)) return guide('productTest');
    if (/범위|구간|사이/.test(q) && /실제제품|해당제품|내퇴비|꼭|보장|벗어/.test(q)) return guide('unknown');
    if (/(?:511|1,?366)(?:개|곳|점|농가|지점|개소|이라는|은|는)/.test(q) && /조사|표본|숫자|자료|제품|상품|대상|농가/.test(q)) return guide('survey');
    if (soil && /(구성|조성|이루어|이뤄|이루어진)/.test(q)) return guide('composition');
    const reportAbsent=/(검정표|검사표|결과표|검정결과).{0,9}(없|받기전|받기전에|아직)|(?:아직|처음).{0,7}(검사전|검정전|검사안|검정안)/.test(q);
    if (reportAbsent) return guide('sampling');
    if (soil && report && /입력|옮[겨기]|어느칸|어디에|어디다|어떤칸|읽|해석|숫자|수치|적으|적어|의미|사용|활용/.test(q)) return guide('soil');
    const collecting=soil && /떠가|떠서|떠요|뜬흙|뜨면|뜨나|뜨는|어느부분|어느지점|윗부분|어느깊이|모아가|거름.{0,6}뿌리기전|퍼서|퍼가|파서|파나요|파요|몇군데|몇곳|여러곳|한곳|지그재그|표본|한봉투|혼합|골고루|같이섞|같이담|섞어|동마다|옆동/.test(q);
    if ((soil || (/시료/.test(q) && !certificate)) && /(센터|실험실|기관)/.test(q) && /시료처리|분석절차|체질|말리|건조|측정방법|측정항목/.test(q)) return guide('soilLab');
    if (sampling || collecting || (soil && /검[사정].{0,9}(어디|어떻게|절차|준비|맡기)|(?:어디|어떻게).{0,6}검[사정]/.test(q) && !/(검정표|검사표|결과표)/.test(q))) return guide('sampling');
    if (soil && measurement && /(센터|실험실|기관|분석법)/.test(q)) return guide('soilLab');
    if (soil && measurement) return guide('sampling');
    if ((soil || /유효인산|검사표/.test(q)) && /(검정표|검사표|검정지|결과지|결과표|높|낮|많|적정|기준|단위|mg\/kg|밀리그램|읽|수치|농도)/.test(q)) return guide('soil');
    if (soil && /(성분|양분|영양).{0,12}(무엇|어떻|어떤|어찌|알고|궁금|뭐)|무슨성분/.test(q)) return choice('흙의 성분 중 어떤 점이 궁금하세요?', ['composition','sampling','soil']);
    if (/(인산|성분표|성분분석)/.test(q) && /(모르|몰라|모를|없|미상|안보|비었|비어|빈칸|안적|안써|안쓰|흐려|지워|읽을수없|번졌|추정범위|추정치)/.test(q)) return guide('unknown');
    if (/유기물/.test(q) && /(같게|같은|동일|똑같|보증|실측|맞추|맞출)/.test(q)) return guide('organic');
    if (/(퇴비|제품|포대|성분표|성분분석표)/.test(q) && /(측정|실측|재는법|성분표읽|성분분석표|분석의뢰)/.test(q)) return guide('productTest');
    const phosphorus=phosphateTerms(q);
    const alternatives=/(두제품|두퇴비|두자재|두안|두견적|두가지|어느쪽|어느퇴비|어떤퇴비|어디가|어느게|왼쪽|오른쪽|a.{0,4}b|b.{0,4}a|a안|b안|a제품|b제품)/.test(q);
    const phosphateAmount=phosphorus && /양|유입|투입|비교|적|덜|차이|들어|많|더넣|몇킬로/.test(q);
    if (phosphateAmount && financialTerms(q)) return choice('비교하실 항목을 골라 주세요.', ['comparison','cost']);
    if (phosphateAmount && (alternatives || /유입|투입|총인산량|p2o5양/.test(q))) return guide('comparison');
    const priceHint=/(구입비|구매비|비용|포대값|포댓값|얼마짜리|포당|한포에|가격|예산|더싸|저렴|원씩|지갑|구입금액|구매금액|합계금액|결제|몇원|총액)/.test(q);
    const quote=/(견적|주문|구매|구입|계산서)/.test(q) && /(금액|이득|절약|비싸|싸게|단가|돈|원$)/.test(q);
    if (!phosphorus && (priceHint || quote)) return guide('cost');
    if (/(어느메뉴|어디부터|무슨버튼|어느버튼|사용방법|사용법|어떻게시작|뭐부터누|입력순서|작성순서|처음.{0,15}(칸|작성|입력|누르))/.test(q)) return guide('howto');
    if (measurement) {
      if (['soil','sampling','soilLab'].includes(previousTopic)) return guide(previousTopic==='sampling'?'soilLab':'sampling');
      if (['texture','textureMeasure'].includes(previousTopic)) return guide('textureMeasure');
      if (['unknown','organic','productTest'].includes(previousTopic)) return guide('productTest');
      return measureChoices();
    }
    if (soil && /검정|토양검사|흙검사/.test(q)) return choice('흙을 검사하는 단계와 검정표를 받은 뒤의 단계 중 어디에 해당하세요?', ['sampling','soil']);
    return null;
  }

  function contextChoices(question) {
    const q=normalize(question);
    const soil=/(토양|검정표|검정지|밭흙|하우스흙|흙|토성|입도|유효인산)/.test(q);
    const product=/(퇴비|포대|비교안|구매안|구입비|가격|제품|견적|원씩|자재|자루)/.test(q);
    if (soil && !product) return {choices:['sampling','soil','texture'], allowed:['soil','survey']};
    if (!soil && product) return {choices:['cost','comparison','productTest'], allowed:['cost','comparison','organic','unknown','howto']};
    return null;
  }

  function plausibleQuestion(q) {
    const words = normalize(q);
    return /퇴비|토양|흙|성분|검정|검사표|하우스|포대|자루|가격|구입|돈|싼|저렴|인산|유기물|비료|농가|시설재배|조사|데이터|비교|이앱|이화면|메뉴|재배지|한포|천원|만원|자재|유기질|성적표|살포|모집단|포장에반입/.test(words) || financialTerms(words);
  }

  function confirmTopic(question, choices, title='어떤 내용이 궁금하세요?') {
    activeChoices=[...choices];
    const reply=makeElement('div','chat-answer','');
    reply.append(makeElement('strong','chat-answer-title',title));
    const select=topic=>{stopRequest();turn.remove();addExchange(question,topic,'confirmed');};
    const buttons=addTopicButtons(reply,choices,select);
    buttons.dataset.contextual='true';
    const remaining=Object.keys(subjects).filter(topic=>!choices.includes(topic));
    if (remaining.length) {
      const more=makeElement('button','','다른 주제 보기');
      more.type='button';
      more.addEventListener('click',()=>{
        more.remove();activeChoices=[...choices,...remaining];
        const additional=addTopicButtons(reply,remaining,select);
        additional.dataset.contextual='true';
        additional.firstElementChild.focus();
      },{once:true});
      buttons.append(more);
    }
    const turn=appendTurn(question,reply);
  }

  get('chatCancel').addEventListener('click', () => {
    stopRequest();
    status.textContent = '질문 처리를 멈췄습니다.';
    field.focus();
  });

  function show(source) {
    trigger = source;
    dialog.showModal();
    get('chatTitle').focus({preventScroll:true});
    if (source.dataset.openChat === 'result') {
      addExchange('현재 비교 결과를 설명해 주세요.', 'comparison', 'quick');
    }
  }

  document.querySelectorAll('[data-open-chat]').forEach(button => {
    button.addEventListener('click', () => {
      show(button);
      // A history entry with the same URL lets the phone's Back button close the sheet.
      try {
        if (!history.state || history.state.compostChat !== true) {
          history.pushState({compostChat:true}, '');
        }
      } catch { /* The native close button remains available in restricted file viewers. */ }
    });
  });
  window.addEventListener('popstate', () => {
    if (focusAfterBack && !dialog.open) {
      restoreOpener(focusAfterBack);
      focusAfterBack=null;
    }
    if (history.state && history.state.compostChat === true) {
      if (!dialog.open) {
        const source = document.querySelector('.panel:not([hidden]) [data-open-chat]');
        if (source) show(source);
        else { const opener=document.querySelector('[data-open-chat]'); if(opener) show(opener); }
      }
    } else if (dialog.open) dialog.close();
  });
  dialog.addEventListener('close', () => {
    stopRequest();
    if (openingPanel) { openingPanel=false; trigger=null;return; }
    const opener=trigger;
    trigger=null;
    if (history.state?.compostChat) { focusAfterBack=opener;history.back(); }
    else restoreOpener(opener);
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });

  dialog.querySelectorAll('[data-chat-topic]').forEach(button => {
    button.addEventListener('click', () => {
      stopRequest();
      status.textContent = '';
      addExchange(button.textContent.trim(), button.dataset.chatTopic, 'quick');
    });
  });
  get('chatClear').addEventListener('click', () => {
    stopRequest();
    log.textContent = '';
    previousTopic = null;
    recentTurns.length = 0;
    pendingClarification = null;
    activeChoices = null;
    field.value = '';
    get('chatClear').hidden = true;
    status.textContent = '대화를 지웠습니다.';
    dialog.querySelector('[data-chat-topic]').focus();
  });
  get('chatForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    const typed = field.value.trim();
    if (pendingClarification && /^(?:(?:그래서|그럼|그러면|그러니까|그중|그중에서|그냥))*(?:(?:하나|하나만|둘중하나|나은걸|더나은쪽|나은쪽|좋은걸|뭐가나은지|어떤게나은지)(?:만|로|으로|을|를)?)(?:그냥)?(?:골라|고르|알려|정해)(?:봐|줘|줘요|주세요|줄래요|주시겠어요)[?!.]*$/.test(normalize(typed))) {
      const clarification = pendingClarification;
      const labels = clarification.options.map(item=>item.label);
      showClarification(typed, {...clarification, title:'어느 기준을 우선할지 정해야 고를 수 있어요. '+labels.join(' / ')+' 중에서 골라 주세요.'});
      field.value='';
      status.textContent='';
      return;
    }
    const question = typed ? clarifiedQuestion(typed) : '';
    if (!question) {
      field.focus();
      return;
    }
    const request = new AbortController();
    pending = request;
    field.readOnly = true;
    sendButton.disabled = true;
    get('chatCancel').hidden = false;
    status.textContent = pairedPhone ? '연결한 PC에서 질문을 읽고 있습니다.' : '이 기기에서 질문을 읽고 있습니다. 첫 질문에는 모델을 여는 시간이 걸립니다.';
    const timeout = setTimeout(() => request.abort(), 360000);
    try {
      let result = matchQuestion(question);
      const explicitChoice = activeChoices && (activeChoices.some(key => normalize(topicLabels[key]) === normalize(question)) ||
        /^(?:[1-9]|첫|두|세)(?:번|번째)?(?:로|요|이요|예요|할게요)?[.!?]*$/.test(normalize(question)));
      const reserved = result?.method === 'guard' || ['greet','thanks','capabilities','accuracy'].includes(result?.topic);
      const last = recentTurns[recentTurns.length-1];
      if ((!reserved || result?.method === 'guard') && !explicitChoice && window.CompostDialogue) {
        const context = {
          topic:previousTopic, previousQuestion:last?.question, previousAnswer:last?.answer,
          focus:last?.focus, comparisonMode:last?.comparisonMode, metric:last?.metric, fixedBagCount:last?.fixedBagCount,
          knowledgeFocus:last?.knowledgeFocus, purchaseScenario:last?.purchaseScenario, budgetWon:last?.budgetWon,
          turns:recentTurns.slice(), screen:window.compostDialogueSnapshot()
        };
        const reply = result?.method === 'guard' ? window.CompostKnowledgeIntents?.scope(normalize(question),context,context.screen)
          : window.CompostDialogue.respond(question,context);
        if (reply) {
          if (reply.clarify) showClarification(typed,reply);
          else addExchange(typed,reply.topic,'dialogue',reply);
          field.value='';status.textContent='';return;
        }
      }
      if (result?.choices) {
        confirmTopic(question,result.choices,result.text);
        field.value='';status.textContent='';return;
      }
      // Resolve an explicit reference to our last answer before the domain-word filter.
      // A new standalone question never acquires the previous topic implicitly.
      const refersBack = Boolean(previousTopic && last && modelTopics.has(previousTopic) &&
        !/그건됐|그건알겠|그얘기말고|그거말고|그판단말고|별개로|제쳐두고|우선접어/.test(normalize(question)) &&
        /방금(?:말씀|보여|말한|답|본|표|설명)|앞(?:의|에서)(?:답|말|결과|설명)|(?:그|이)(?:수치|결과|설명|숫자|경우|방법)|아까(?:말씀|그|말한|본)/.test(normalize(question)));
      const lookup = refersBack
        ? (question+' · 앞선 주제 '+topicLabels[previousTopic]+' · '+last.question).slice(0,260)
        : question;
      if (!result && !refersBack && !plausibleQuestion(question)) {
        confirmTopic(question,['capabilities','howto'],'질문을 조금 더 설명해 주시겠어요? 도우미가 다루는 주제도 확인할 수 있습니다.');
        field.value='';status.textContent='';return;
      }
      const context = result ? null : contextChoices(question);
      if (!result && refersBack && !modelReady()) {
        const alternatives = [previousTopic, ...(followups[previousTopic] || ['howto','capabilities'])];
        confirmTopic(question,[...new Set(alternatives)].slice(0,3),'방금 본 '+topicLabels[previousTopic]+'에서 어떤 부분이 궁금하세요?');
        field.value='';status.textContent='';return;
      }
      if (!result && !modelReady()) {
        confirmTopic(question,context?.choices||['soil','comparison','productTest'],'어떤 도움이 필요하세요? 가장 가까운 주제를 선택해 주세요.');
        field.value='';status.textContent='';return;
      }
      if (!result && embedded && typeof embedded.classify === 'function') {
        result = await embedded.classify(lookup, refersBack?previousTopic:null, {
          signal: request.signal,
          onProgress: message => {
            if (request === pending && typeof message === 'string') status.textContent = message;
          }
        });
      } else if (!result) {
        const response = await fetch('/local-chat/ask', {
          method:'POST', credentials:pairedPhone ? 'same-origin' : 'omit', cache:'no-store', redirect:'error', signal:request.signal,
          headers:{'Content-Type':'application/json', Accept:'application/json'},
          body:JSON.stringify({question:lookup,previousTopic:refersBack?previousTopic:null})
        });
        if (pairedPhone && (response.status === 401 || response.status === 403)) throw new Error('휴대폰 연결이 끝났습니다. PC에서 새 초대 코드를 여세요.');
        result = await response.json();
        if (!response.ok) throw new Error(result.error || '내장 모델에 연결하지 못했습니다.');
      }
      if (request !== pending) return;
      const method = result.method || 'model';
      const recognized = method==='guide' || method==='guard' && result.topic==='outside'
        || method==='model' && modelTopics.has(result.topic) && result.model===modelName;
      if (!recognized) throw new Error('질문을 분류하지 못했습니다. 아래 빠른 질문에서 주제를 골라 주세요.');
      const q=normalize(question);
      const hasEvidence = topic => modelHasEvidence(topic,q) || (refersBack && topic === previousTopic);
      const candidates=Array.isArray(result.alternatives)
        ? [...new Set([result.topic,...result.alternatives].filter(t=>modelTopics.has(t) && hasEvidence(t)))] : [];
      const closeChoices=context?.choices.filter(t=>t!=='cost' || financialTerms(q))||[];
      if (method==='model' && (!hasEvidence(result.topic) || (context && !context.allowed.includes(result.topic)))) {
        const options=[...new Set([...closeChoices,...candidates])];
        confirmTopic(question,options.length?options.slice(0,3):['capabilities','howto'],'질문의 뜻을 한 번 확인할게요. 어떤 도움이 필요하세요?');
      } else if (method==='model' && Number.isFinite(result.margin) && result.margin<0.05) {
        const relevant = context ? candidates.filter(t=>context.allowed.includes(t)) : candidates;
        const choices = [...new Set([...relevant,...closeChoices])].slice(0,2);
        confirmTopic(question,choices.length ? choices : [result.topic], '어떤 항목을 말씀하시는지 확인해 주세요.');
      } else if (method==='model' && result.topic==='outside') {
        confirmTopic(question,['sampling','cost','capabilities'],'어떤 도움을 찾으시나요? 가까운 주제를 골라 주세요.');
      } else {
        addExchange(question,result.topic,method);
      }
      field.value = '';
      status.textContent = '';
    } catch (error) {
      if (request !== pending) return;
      if (error.name === 'AbortError') status.textContent = '응답 시간이 길어졌습니다. 다른 탭을 닫고 다시 묻거나 빠른 질문을 이용하세요.';
      else if (pairedPhone && (error instanceof TypeError || error instanceof SyntaxError)) status.textContent = '연결한 PC와 통신할 수 없습니다. 같은 Wi-Fi인지 확인한 뒤 PC에서 ‘휴대폰 연결’을 다시 여세요.';
      else if (error instanceof TypeError || error instanceof SyntaxError) status.textContent = phone
        ? '휴대폰에서 모델을 열 수 없습니다. 다른 탭을 닫거나 PC의 ‘휴대폰 연결’을 이용하세요.'
        : '내장 모델을 열 수 없습니다. ZIP 전체를 압축 해제한 뒤 다시 열어 주세요.';
      else status.textContent = error.message || '응답을 읽지 못했습니다. 빠른 질문은 계속 쓸 수 있습니다.';
    } finally {
      clearTimeout(timeout);
      if (request === pending) {
        pending = null;
        field.readOnly = false;
        sendButton.disabled = false;
        get('chatCancel').hidden = true;
      }
    }
  });
})();
