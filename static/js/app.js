/* Godrej Fastener Vision - shared helpers, polling, overall result, event timeline */
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
let lastEventId = -1, offline = false, lastOverall = null;

function toast(m) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2800);
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, body, method) {
  const r = await fetch(path, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body || {}),
    cache: 'no-store'
  });
  let d = {};
  try { d = await r.json(); } catch (e) { /* non-JSON error page */ }
  d._status = r.status;
  return d;
}

setInterval(() => { const c = $('#clock'); if (c) c.textContent = new Date().toLocaleTimeString(); }, 1000);

/* short beep when the overall result turns FAIL / CAMERA ERROR */
let audioCtx;
function beep() {
  if (!$('#sndOn') || !$('#sndOn').checked) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.08;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.35);
  } catch (e) { /* audio blocked until first click - ignore */ }
}

const OV_CLASS = { PASS: 'pass', FAIL: 'fail', WAITING: 'wait', CAMERA_ERROR: 'err', NO_STATIONS: 'off' };

function renderOverall(d) {
  const o = d.overall, ov = $('#overall');
  ov.className = 'overall ' + (OV_CLASS[o.status] || 'wait');
  $('#ovLabel').textContent = o.label;
  $('#ovReason').textContent = o.reasons.length ? o.reasons.join('  ·  ') : '';
  const c = o.counts || {};
  $('#kEnabled').textContent = o.enabled;
  $('#kPass').textContent = c.PASS || 0;
  $('#kFail').textContent = c.FAIL || 0;
  $('#kWait').textContent = (c.WAITING || 0) + (c.STOPPED || 0);
  $('#kErr').textContent = c.CAMERA_ERROR || 0;
  if (lastOverall !== null && lastOverall !== o.status && (o.status === 'FAIL' || o.status === 'CAMERA_ERROR')) beep();
  lastOverall = o.status;
}

function renderEvents(d) {
  const topId = d.events.length ? d.events[0].id : 0;
  if (topId === lastEventId) return;
  const first = lastEventId === -1;
  lastEventId = topId;
  $('#timeline').innerHTML = d.events.length
    ? d.events.map(e => `<li class="${e.level}"><i></i><div><b>${esc(e.msg)}</b><small>${e.t}</small></div></li>`).join('')
    : '<li class="empty">No events yet</li>';
  if (!first) { const f = $('#timeline li'); if (f) f.classList.add('new'); }
}
function renderActiveMotor(d) {
  const panel = $('#barcodePanel');

  if (!panel) return;

  if (!d.barcode_enabled) {
    panel.style.display = 'none';
    return;
  }

  panel.style.display = '';

  const motor = d.active_motor;

  const barcodeText = $('#motorBarcode');
  const messageText = $('#motorMessage');
  const barcodeInput = $('#barcodeInput');
  const scanButton = $('#btnScanBarcode');
  const cancelButton = $('#btnCancelMotor');
  const closeButton = $('#btnCloseMotor');

  const frontResult = $('#frontMotorResult');
  const frontCount = $('#frontMotorCount');
  const frontStage = $('#frontMotorStage');

  const endResult = $('#endMotorResult');
  const endCount = $('#endMotorCount');
  const endStage = $('#endMotorStage');

  const overallResult = $('#motorOverallResult');
  const overallStage = $('#motorOverallStage');
  const sessionStatus = $('#motorSessionStatus');

  if (!motor) {
    barcodeText.textContent = 'No motor scanned';

    messageText.textContent =
      'Scan the motor barcode to begin inspection.';

    frontResult.textContent = 'WAITING';
    frontCount.textContent = '-- / --';

    endResult.textContent = 'WAITING';
    endCount.textContent = '-- / --';

    overallResult.textContent = 'INCOMPLETE';
    sessionStatus.textContent = 'Waiting for barcode';

    frontStage.dataset.result = 'WAITING';
    endStage.dataset.result = 'WAITING';
    overallStage.dataset.result = 'INCOMPLETE';

    barcodeInput.disabled = false;
    scanButton.disabled = false;
    cancelButton.disabled = true;
    closeButton.disabled = true;

    return;
  }

  barcodeText.textContent = motor.barcode;

  const front = motor.front || {};
  const end = motor.end || {};

  frontResult.textContent = front.result || 'WAITING';

  frontCount.textContent = front.complete
    ? `${front.detected} / ${front.reference}`
    : '-- / --';

  endResult.textContent = end.result || 'WAITING';

  endCount.textContent = end.complete
    ? `${end.detected} / ${end.reference}`
    : '-- / --';

  overallResult.textContent =
    motor.overall_result || 'INCOMPLETE';

  sessionStatus.textContent =
    String(motor.status || '')
      .replaceAll('_', ' ');

  frontStage.dataset.result =
    front.result || 'WAITING';

  endStage.dataset.result =
    end.result || 'WAITING';

  overallStage.dataset.result =
    motor.overall_result || 'INCOMPLETE';

  if (motor.status === 'WAITING_FOR_FRONT') {
  messageText.textContent =
    'Waiting for Front Shield inspection.';

  } else if (motor.status === 'WAITING_FOR_END') {
    messageText.textContent =
      'Front Shield complete. Waiting for End Shield.';

  } else if (motor.status === 'COMPLETED') {
    messageText.textContent =
      'Inspection complete. Save and close this motor.';

  } else {
    messageText.textContent = motor.status;
  }

  barcodeInput.disabled = true;
  scanButton.disabled = true;
  cancelButton.disabled = false;

  closeButton.disabled =
    motor.status !== 'COMPLETED';

  barcodeInput.placeholder =
    'Scan motor serial number';

  scanButton.textContent =
    'Start Motor';
}

function render(d) {
  renderOverall(d);
  renderEvents(d);
  renderActiveMotor(d);
  const run = d.stations.filter(s => s.enabled && s.running);
  $('#fps').textContent = Math.round(run.reduce((a, s) => a + (s.det_fps || 0), 0));
  $('#fpsPill').title = 'Total AI detection FPS (shared by all running stations)';
  $('#liveText').textContent = offline ? 'OFFLINE' : run.length ? 'LIVE' : 'IDLE';
  $('#livePill').classList.toggle('off', offline || !run.length);
  const wb = $('#warnBar');
  const html = d.warnings.map(w => `<div>⚠ ${esc(w)}</div>`).join('');
  if (wb.dataset.h !== html) { wb.dataset.h = html; wb.innerHTML = html; }
  if (window.stationsRender) window.stationsRender(d);
}

async function poll() {
  try {
    const r = await fetch('/status', { cache: 'no-store' });
    render(await r.json());
    offline = false;
  } catch (e) {
    offline = true;
    $('#liveText').textContent = 'OFFLINE';
    $('#livePill').classList.add('off');
  }
  setTimeout(poll, 300);
}
function initializeBarcodeControls() {
  const input = $('#barcodeInput');
  const scanButton = $('#btnScanBarcode');
  const cancelButton = $('#btnCancelMotor');
  const closeButton = $('#btnCloseMotor');

  if (
    !input ||
    !scanButton ||
    !cancelButton ||
    !closeButton
  ) {
    return;
  }

  async function scanBarcode() {
    const barcode = input.value.trim();

    if (!barcode) {
      toast('Scan or enter a motor barcode.');
      input.focus();
      return;
    }

    scanButton.disabled = true;

    try {
      const result = await api(
        '/api/barcode/scan',
        { barcode: barcode }
      );

      toast(result.message || 'Barcode processed.');

      if (result.ok) {
        input.value = '';
      }
    } catch (error) {
      toast('Unable to scan barcode.');
    } finally {
      if (!input.disabled) {
        scanButton.disabled = false;
      }
    }
  }

  scanButton.addEventListener(
    'click',
    scanBarcode
  );

  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      scanBarcode();
    }
  });

  cancelButton.addEventListener(
    'click',
    async () => {
      const confirmed = window.confirm(
        'Cancel the current motor inspection?'
      );

      if (!confirmed) return;

      const result = await api(
        '/api/barcode/cancel',
        {}
      );

      toast(result.message || 'Motor cancelled.');

      if (result.ok) {
        input.disabled = false;
        input.value = '';
        input.focus();
      }
    }
  );

  closeButton.addEventListener(
    'click',
    async () => {
      const result = await api(
        '/api/barcode/close',
        {}
      );

      toast(
        result.message ||
        'Motor record saved and closed.'
      );

      if (result.ok) {
        input.disabled = false;
        input.value = '';
        input.focus();
      }
    }
  );

  input.focus();
}
window.addEventListener(
  'DOMContentLoaded',
  () => {
    initializeBarcodeControls();
    setTimeout(poll, 50);
  }
);
