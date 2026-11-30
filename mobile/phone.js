/* Mobile model setup. Only a user action downloads or imports the model. */
(() => {
  'use strict';
  if (!document.querySelector('meta[name="compost-phone-standalone"][content="1"]')) return;
  const get = id => document.getElementById(id);
  const panel = get('phoneModel');
  const picker = get('phoneFile');
  const folder = get('phoneFolder');
  const start = get('phoneDownload');
  const stop = get('phoneStop');
  const progress = get('phoneProgress');
  const info = get('phoneModelStatus');
  const help = get('phoneHelp');
  const store = window.CompostMobileModel;
  const fileOnly = Boolean(document.querySelector('meta[name="compost-file-only"][content="1"]'));
  const opaqueFrame = window.top !== window.self && window.origin === 'null';
  let supported = false;
  let checked = false;
  let checking = null;
  let shell = 'pending';
  let model = {ready:false, savedParts:0};
  let active = null;
  let retry = false;

  window.CompostPhoneSetup = {get ready() { return supported && model.ready; }};
  panel.hidden = false;
  if (fileOnly) get('phonePick').open = true;
  if (opaqueFrame) {
    help.open = true;
    panel.insertBefore(help, get('phoneActions'));
  }
  get('phoneFolderLabel').hidden = !('webkitdirectory' in folder);
  const publicAddress = document.querySelector('meta[name="compost-public-mobile-url"]')?.content;
  const url = new URL(publicAddress || location.href, location.href);
  url.search = '';
  url.hash = 'model';
  get('phoneShareUrl').value = url.href;
  if (url.protocol === 'https:' || url.protocol === 'http:') {
    const external = get('phoneExternalLink');
    external.href = url.href;
    external.hidden = false;
  }

  function updateOffline() {
    const target = get('phoneOfflineStatus');
    if (model.ready && model.storage === 'session') {
      target.textContent = '이 탭에서만 모델을 쓸 수 있습니다. 탭을 닫으면 다시 불러오세요.' + (shell === 'failed' ? ' 다음 접속에는 인터넷이 필요합니다.' : '');
    } else if (shell === 'failed') {
      target.textContent = model.ready
        ? '화면을 오프라인용으로 저장하지 못해 다음 접속에는 인터넷이 필요합니다.'
        : '오프라인용 화면 저장이 제한됩니다. 인터넷에 연결된 지금은 사용할 수 있습니다.';
    } else if (shell === 'ready' && model.ready) {
      target.textContent = '오프라인 준비 완료 · 다음에도 같은 브라우저에서 이 주소를 여세요.';
    } else if (shell === 'pending' && model.ready) {
      target.textContent = '오프라인에서 다시 열 수 있도록 화면을 저장하는 중입니다.';
    } else {
      target.textContent = '';
    }
  }

  function render() {
    const someSaved = !model.ready && model.savedParts > 0;
    panel.classList.toggle('is-ready', model.ready);
    start.hidden = opaqueFrame || fileOnly || model.ready;
    start.disabled = opaqueFrame || fileOnly || !supported || !store?.download || Boolean(active);
    stop.hidden = !active;
    get('phonePick').hidden = model.ready || (checked && !supported);
    picker.disabled = folder.disabled = !supported || Boolean(active);
    get('phoneManage').hidden = !model.ready && !someSaved;
    get('phoneRemove').disabled = Boolean(active);
    get('phoneModelTitle').textContent = model.ready ? '질문 모델 준비 완료' : '휴대폰에 질문 모델 저장';
    if (model.ready) {
      get('phoneCopy').textContent = '아래 입력칸에 내 말로 질문해 보세요.';
    } else if (opaqueFrame && !fileOnly) {
      get('phoneCopy').textContent = '이 앱 안에서는 모델을 직접 받을 수 없습니다. 아래에서 휴대폰용 화면을 열거나 주소를 복사하세요.';
    } else if (checked && !supported) {
      get('phoneCopy').textContent = '이 브라우저에서 모델을 실행하기 어렵습니다. 아래 주소를 Safari나 Chrome에서 열어 보세요. 기본 질문은 여기서 바로 쓸 수 있습니다.';
    } else if (fileOnly) {
      get('phoneCopy').textContent = '이 배포본에서는 가지고 있는 파일로 모델을 준비합니다. 아래에서 퇴비 비교실 실행본 ZIP을 선택하세요.';
    } else {
      get('phoneCopy').textContent = '계산과 기본 질문은 바로 쓸 수 있습니다. 자유 질문용 모델은 처음 한 번 약 347 MB를 받습니다. Wi-Fi에서 받으면 중간에 멈춰도 저장된 조각부터 이어받을 수 있습니다.';
    }
    get('phoneDownloadText').textContent = active?.kind === 'download' ? '모델 받는 중…'
      : someSaved ? '이 휴대폰에 모델 이어받기' : retry ? '모델 다시 받기' : '이 휴대폰에 모델 받기';
    if (!active) {
      progress.hidden = !someSaved;
      progress.value = someSaved ? 100 * (model.savedBytes || 0) / 347127488 : 0;
    }
    updateOffline();
    window.dispatchEvent(new Event('compost-phone-state'));
  }

  async function readStatus() {
    if (active) return;
    try {
      if (!store || typeof window.CompostEmbedded?.checkSupport !== 'function') throw new Error();
      if (!checking) checking = window.CompostEmbedded.checkSupport();
      supported = Boolean(await checking);
      if (supported && !active) {
        model = await store.status();
        if (!info.textContent && !model.ready && model.savedParts) {
          info.textContent = '저장한 조각 ' + model.savedParts + '/' + model.totalParts + '개 · 이어받을 수 있습니다.';
        }
      }
    } catch {
      checking = null;
      // Storage can fail in an embedded viewer even when the runtime itself works.
      info.textContent = '이 화면에서 모델 준비 상태를 확인하지 못했습니다. 다른 브라우저로 열 수 있습니다.';
    }
    checked = true;
    if (!supported || (!model.ready && !store?.download)) help.open = true;
    render();
  }

  async function prepareShell() {
    // Some sandboxed viewers throw as soon as navigator.serviceWorker is read.
    try {
      const service = navigator.serviceWorker;
      if (!service || !window.isSecureContext) throw new Error();
      const update = () => {
        if (service.controller?.scriptURL === new URL('./sw.js', document.baseURI).href) {
          shell = 'ready';
          updateOffline();
        }
      };
      service.addEventListener('controllerchange', update);
      update();
      const registration = await service.register('./sw.js', {scope:'./'});
      const watch = () => {
        const worker = registration.installing;
        if (!worker) return;
        const changed = () => {
          if (worker.state === 'redundant' && !service.controller) { shell = 'failed'; updateOffline(); }
        };
        worker.addEventListener('statechange', changed);
        changed();
      };
      registration.addEventListener('updatefound', watch);
      watch();
      await service.ready;
      update();
    } catch {
      shell = 'failed';
      updateOffline();
    }
  }

  async function prepare(kind, file) {
    if (active || !supported || !store) return;
    const controller = new AbortController();
    active = {kind, controller};
    stop.textContent = kind === 'download' ? '받기 중단' : '파일 읽기 중단';
    progress.value = kind === 'download' ? 100 * (model.savedBytes || 0) / 347127488 : 0;
    progress.hidden = false;
    info.textContent = kind === 'download' ? '저장한 조각을 확인합니다.' : '선택한 파일을 확인합니다.';
    render();
    let completed = false;
    const options = {signal:controller.signal, onProgress(percent, phase, transfer) {
      if (active?.controller !== controller) return;
      progress.value = percent;
      const detail = [phase, Math.round(percent) + '%'];
      if (transfer) {
        detail.push(Math.floor(transfer.bytes / 1e6) + ' / ' + Math.round(transfer.total / 1e6) + ' MB');
        if (transfer.bytesPerSecond > 0 && transfer.bytes < transfer.total) {
          detail.push((transfer.bytesPerSecond / 1e6).toFixed(2) + ' MB/s');
          const seconds = Math.ceil((transfer.total - transfer.bytes) / transfer.bytesPerSecond);
          detail.push('약 ' + (seconds >= 60 ? Math.ceil(seconds / 60) + '분' : seconds + '초') + ' 남음');
        }
      }
      info.textContent = detail.join(' · ');
    }};
    try {
      info.textContent = '질문 모델 실행 파일을 준비합니다.';
      await window.CompostRuntimeCache.prepare(controller.signal);
      const result = kind === 'download' ? await store.download(options) : await store.importFile(file, options);
      model = result?.ready ? result : await store.status();
      if (!model.ready) throw new Error('모델을 끝까지 저장하지 못했습니다.');
      retry = false;
      info.textContent = '';
      completed = true;
    } catch (error) {
      try { model = await store.status(); } catch { /* Preserve last known state. */ }
      retry = kind === 'download';
      const sessionNote = model.savedParts && model.storage === 'session' ? ' 이 탭을 열어 두세요.' : '';
      if (controller.signal.aborted || error?.name === 'AbortError') {
        const saved = model.savedParts > 0 ? '저장한 조각 ' + model.savedParts + '/' + model.totalParts + '개에서 이어받을 수 있습니다.' : '준비되면 다시 시도하세요.';
        info.textContent = kind === 'download' ? '받기를 중단했습니다. ' + saved + sessionNote : '파일 읽기를 중단했습니다.';
      } else {
        info.textContent = (error?.message || '모델을 준비하지 못했습니다.') + (model.savedParts ? ' 확인이 끝난 조각은 다시 받을 필요가 없습니다.' + sessionNote : '');
        help.open = true;
      }
    } finally {
      picker.value = folder.value = '';
      active = null;
      render();
      if (get('compostChat').open) {
        if (completed) get('chatQuestion').focus({preventScroll:true});
        else if (document.activeElement === stop) (fileOnly ? picker : start).focus({preventScroll:true});
      }
    }
  }

  start.addEventListener('click', () => prepare('download'));
  picker.addEventListener('change', () => { if (picker.files?.[0]) prepare('file', picker.files[0]); });
  folder.addEventListener('change', () => { if (folder.files.length) prepare('file', Array.from(folder.files)); });
  stop.addEventListener('click', () => active?.controller.abort());
  get('phoneBasic').addEventListener('click', () => {
    const first = document.querySelector('.chat-quick button');
    first.focus({preventScroll:true});
    first.scrollIntoView({block:'center'});
  });
  get('phoneCopyUrl').addEventListener('click', async () => {
    const address = get('phoneShareUrl');
    const note = get('phoneCopyStatus');
    try {
      await navigator.clipboard.writeText(address.value);
      note.textContent = '주소를 복사했습니다.';
    } catch {
      address.focus();
      address.select();
      address.setSelectionRange(0, address.value.length);
      try { if (document.execCommand('copy')) { note.textContent = '주소를 복사했습니다.'; return; }} catch { /* Manual selection is available. */ }
      note.textContent = '주소를 길게 눌러 복사하세요.';
    }
  });
  get('phoneRemove').addEventListener('click', () => {
    get('phoneRemove').hidden = true;
    get('phoneConfirm').hidden = false;
    get('phoneRemoveNo').focus();
  });
  function resetConfirm() {
    get('phoneConfirm').hidden = true;
    get('phoneRemove').hidden = false;
  }
  get('phoneRemoveNo').addEventListener('click', () => { resetConfirm(); get('phoneRemove').focus(); });
  get('phoneRemoveYes').addEventListener('click', async () => {
    try {
      if (active) return;
      get('chatCancel').click();
      await store.clear();
      model = {ready:false, savedParts:0};
      retry = false;
      resetConfirm();
      get('phoneManage').open = false;
      info.textContent = '이 브라우저에서 모델을 지웠습니다.';
      render();
      (opaqueFrame ? get('phoneShareUrl') : fileOnly ? picker : start).focus();
    } catch (error) {
      info.textContent = error.message || '모델을 지우지 못했습니다.';
    }
  });

  function scrollToSettings() {
    if (!get('compostChat').open) return;
    panel.scrollIntoView({block:'start'});
    get('phoneModelTitle').focus({preventScroll:true});
  }
  const entry = document.querySelector('.hero [data-phone-model]');
  document.querySelectorAll('[data-phone-model]').forEach(button => {
    if (button.closest('#compostChat')) { button.hidden = true; return; }
    button.addEventListener('click', () => requestAnimationFrame(scrollToSettings));
  });
  document.addEventListener('DOMContentLoaded', () => {
    if (location.hash === '#chat') {
      if (!get('compostChat').open) document.querySelector('[data-open-chat="header"]')?.click();
      requestAnimationFrame(() => get('chatIntro').scrollIntoView({block:'start'}));
    } else if (location.hash === '#model') {
      if (!get('compostChat').open) (entry || document.querySelector('[data-open-chat="header"]'))?.click();
      requestAnimationFrame(scrollToSettings);
    }
  }, {once:true});
  window.addEventListener('pageshow', event => { if (event.persisted && !active) readStatus(); });
  render();
  readStatus();
  prepareShell();
})();
