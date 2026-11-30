/* Desktop pairing controls. The launcher serves this script only on loopback. */
(() => {
  'use strict';
  const mast = document.querySelector('.mast');
  if (!mast || document.getElementById('farmPhoneDialog')) return;
  const ns = 'http://www.w3.org/2000/svg';
  const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path d="M10 5h4m-2.5 13.3h1"/></svg>';
  const actions = document.createElement('div');
  actions.className = 'farm-phone-actions noprint';
  const guide = mast.querySelector('.guide-link');
  mast.append(actions);
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'farm-phone-open';
  open.setAttribute('aria-haspopup', 'dialog');
  open.setAttribute('aria-controls', 'farmPhoneDialog');
  open.innerHTML = icon + '<span>휴대폰 연결</span>';
  actions.append(open);
  if (guide) actions.append(guide);

  const dialog = document.createElement('dialog');
  dialog.id = 'farmPhoneDialog';
  dialog.className = 'farm-phone-dialog noprint';
  dialog.setAttribute('aria-labelledby', 'farmPhoneTitle');
  dialog.innerHTML = `
    <div class="farm-phone-heading">
      <div class="farm-phone-title"><span class="farm-phone-mark">${icon}</span><h2 id="farmPhoneTitle" tabindex="-1">휴대폰 연결</h2></div>
      <button type="button" class="farm-phone-close" aria-label="휴대폰 연결 창 닫기">닫기</button>
    </div>
    <div class="farm-phone-body" aria-busy="false">
      <p class="farm-phone-lead">같은 Wi-Fi나 핫스팟에서 내 휴대폰으로 퇴비 도우미를 이용할 수 있어요. 답변은 이 PC에서 만듭니다.</p>
      <p class="farm-phone-status" role="status">연결 상태를 확인하고 있어요.</p>
      <div class="farm-phone-start" hidden>
        <label class="farm-phone-label" for="farmPhoneAddress">PC의 연결 주소</label>
        <select id="farmPhoneAddress"></select>
        <p class="farm-phone-hint">PC와 휴대폰을 같은 네트워크에 연결하고 초대장을 만드세요.</p>
        <button type="button" class="farm-phone-primary" data-phone="enable">휴대폰 초대장 만들기</button>
      </div>
      <div class="farm-phone-invite" hidden>
        <div class="farm-phone-scan" hidden>
          <div class="farm-phone-qr" aria-hidden="true"></div>
          <div><h3>휴대폰 카메라로 스캔하세요</h3><p>카메라에 뜨는 주소를 열고 ‘이 휴대폰 연결하기’를 누르세요. 한 번에 한 대만 연결할 수 있어요.</p><p class="farm-phone-expiry"></p></div>
        </div>
        <details class="farm-phone-manual" hidden>
          <summary>주소를 직접 입력하려면</summary>
          <label for="farmPhoneLink">휴대폰 브라우저 주소창에 아래 주소 전체를 입력하세요.</label>
          <div class="farm-phone-copyrow"><textarea id="farmPhoneLink" readonly rows="2" autocomplete="off" spellcheck="false"></textarea><button type="button" data-phone="copy">복사</button></div>
        </details>
        <button type="button" class="farm-phone-stop" data-phone="disable">연결 종료</button>
      </div>
      <button type="button" class="farm-phone-retry" data-phone="refresh" hidden>다시 확인</button>
      <p class="farm-phone-error" role="alert" hidden></p>
    </div>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const start = $('.farm-phone-start');
  const invite = $('.farm-phone-invite');
  const select = $('#farmPhoneAddress');
  const link = $('#farmPhoneLink');
  const manual = $('.farm-phone-manual');
  const scan = $('.farm-phone-scan');
  const qr = $('.farm-phone-qr');
  const statusText = $('.farm-phone-status');
  const errorText = $('.farm-phone-error');
  const retry = $('[data-phone="refresh"]');
  let pending = false;
  let poll = 0;
  let lastCode = '';
  let active = false;
  let serverTimer = 0;

  function renderQR(value) {
    if (typeof qrcode !== 'function') return false;
    const code = qrcode(0, 'M');
    code.addData(value, 'Byte');
    code.make();
    const size = code.getModuleCount();
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `-4 -4 ${size + 8} ${size + 8}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    const paths = [];
    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        if (code.isDark(row, column)) paths.push(`M${column} ${row}h1v1h-1z`);
      }
    }
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths.join(''));
    svg.append(path);
    qr.replaceChildren(svg);
    return true;
  }

  function update(state) {
    active = Boolean(state.enabled);
    open.dataset.active = active ? 'true' : 'false';
    start.hidden = active;
    invite.hidden = !active;
    retry.hidden = true;
    if (!active) {
      const keep = select.value;
      select.replaceChildren();
      for (const entry of state.addresses || []) {
        const option = document.createElement('option');
        option.value = entry.address;
        option.textContent = entry.label && !entry.label.includes(entry.address)
          ? `${entry.label} · ${entry.address}` : entry.label || entry.address;
        select.append(option);
      }
      if (Array.from(select.options).some(o => o.value === keep)) select.value = keep;
      else if (state.address && Array.from(select.options).some(o => o.value === state.address)) select.value = state.address;
      const available = select.options.length > 0;
      $('[data-phone="enable"]').disabled = !available;
      select.disabled = !available;
      retry.hidden = available;
      statusText.textContent = available ? '초대할 준비가 됐어요.' : 'PC의 네트워크 주소를 찾을 수 없어요. Wi-Fi나 핫스팟에 연결한 뒤 다시 확인하세요.';
      $('.farm-phone-hint').hidden = !available;
    }
    const end = Date.parse(state.expiresAt);
    const expired = Number.isFinite(end) && end <= Date.now();
    let url = '';
    if (active && !state.paired && !expired && state.url) {
      try {
        const target = new URL(state.url);
        if (target.protocol === 'http:' && !target.username && !target.password && (!state.address || target.hostname === state.address)) url = target.href;
      } catch { /* Wait for a new valid invitation. */ }
    }
    if (lastCode !== url) {
      qr.replaceChildren();
      link.value = url;
      manual.open = false;
      lastCode = url;
      if (url) {
        let made = false;
        try { made = renderQR(url); } catch { /* The address remains available. */ }
        manual.open = !made;
      }
    }
    scan.hidden = !url || !qr.firstChild;
    manual.hidden = !url;
    if (active) {
      const time = Number.isFinite(end) ? new Intl.DateTimeFormat('ko-KR', {hour:'numeric', minute:'2-digit'}).format(new Date(end)) : '';
      if (state.paired) statusText.textContent = '휴대폰이 연결됐어요. 이 PC와 프로그램을 켜 두세요.' + (time ? ' ' + time + '에 연결이 끝나요.' : '');
      else if (!url) statusText.textContent = expired ? '초대 시간이 지났어요. 연결을 종료한 뒤 새 초대장을 만드세요.' : '초대장을 읽을 수 없어요. 연결을 종료한 뒤 다시 시도하세요.';
      else statusText.textContent = '휴대폰 연결을 기다리고 있어요.';
      $('.farm-phone-expiry').textContent = url && time ? time + '까지 사용할 수 있어요.' : '';
    }
  }

  async function request(action, quiet = false) {
    if (pending) return;
    pending = true;
    if (!quiet) { errorText.hidden = true; $('.farm-phone-body').setAttribute('aria-busy','true'); }
    [open, $('[data-phone="enable"]'), $('[data-phone="disable"]'), retry].forEach(button => {
      if (button !== open && !quiet) button.setAttribute('aria-disabled','true');
    });
    const aborter = new AbortController();
    serverTimer = setTimeout(() => aborter.abort(), 10000);
    try {
      const body = {action};
      if (action === 'enable') body.address = select.value;
      const res = await fetch('/phone-sharing', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'same-origin',signal:aborter.signal});
      if (!res.ok) throw new Error('request');
      const state = await res.json();
      if (typeof state.enabled !== 'boolean') throw new Error('state');
      update(state);
      errorText.hidden = true;
    } catch {
      errorText.textContent = action === 'enable' ? '초대장을 만들지 못했어요. PC 주소와 네트워크 연결을 확인하고 다시 시도하세요.'
        : action === 'disable' ? '종료 여부를 확인하지 못했어요. 다시 확인해 주세요.' : 'PC 연결 상태를 읽지 못했어요. 잠시 뒤 다시 확인해 주세요.';
      errorText.hidden = false;
      retry.hidden = false;
      if (action === 'disable') { scan.hidden = true; manual.hidden = true; }
    } finally {
      clearTimeout(serverTimer);
      pending = false;
      $('.farm-phone-body').setAttribute('aria-busy','false');
      dialog.querySelectorAll('[aria-disabled]').forEach(b => b.removeAttribute('aria-disabled'));
    }
  }

  open.addEventListener('click', () => {
    if (!dialog.open) dialog.showModal();
    $('#farmPhoneTitle').focus();
    request('status');
    clearInterval(poll);
    poll = setInterval(() => { if (active && !document.hidden) request('status', true); }, 2500);
  });
  $('.farm-phone-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { clearInterval(poll); open.focus(); });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
    const button = event.target.closest('[data-phone]');
    if (!button) return;
    const action = button.dataset.phone;
    if (action === 'copy') {
      const original = '복사';
      const copied = () => { button.textContent = '복사됨'; setTimeout(() => { button.textContent = original; }, 1800); };
      const selectText = () => { link.focus(); link.select(); };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link.value).then(copied, selectText);
      else selectText();
    } else request(action === 'refresh' ? 'status' : action);
  });
})();
