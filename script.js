/* أدوات المونتير — Vanilla JS، بدون أي مكتبات */
'use strict';

/* =====================================================================
   1) Timecode
   ===================================================================== */

// nominal = العدّ الاسمي للفريمات في الثانية، real = الـ FPS الحقيقي،
// drop = عدد الفريمات اللي بتتخطى في الدقيقة لو Drop Frame مفعّل.
const FPS_TABLE = {
  '23.976': { nominal: 24, real: 24000 / 1001, drop: 0 },
  '24':     { nominal: 24, real: 24,           drop: 0 },
  '25':     { nominal: 25, real: 25,           drop: 0 },
  '29.97':  { nominal: 30, real: 30000 / 1001, drop: 2 },
  '30':     { nominal: 30, real: 30,           drop: 0 },
  '50':     { nominal: 50, real: 50,           drop: 0 },
  '59.94':  { nominal: 60, real: 60000 / 1001, drop: 4 },
  '60':     { nominal: 60, real: 60,           drop: 0 },
};

function pad(n, width = 2) {
  return String(n).padStart(width, '0');
}

function framesToTimecode(frames, nominal, drop = 0) {
  let f = Math.max(0, Math.floor(frames));
  let sep = ':';

  if (drop > 0) {
    const per10Min = nominal * 600 - 9 * drop;
    const perMin = nominal * 60 - drop;
    const d = Math.floor(f / per10Min);
    const m = f % per10Min;
    f += 9 * drop * d;
    if (m > drop) f += drop * Math.floor((m - drop) / perMin);
    sep = ';';
  }

  const ff = f % nominal;
  const totalSec = Math.floor(f / nominal);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}${sep}${pad(ff)}`;
}

function timecodeToFrames(input, nominal, drop = 0) {
  const raw = String(input).trim();
  if (!raw) return { error: 'اكتب التايم كود.' };

  let parts;
  if (/^\d{1,8}$/.test(raw)) {
    // كتابة سريعة: 00011200 → 00:01:12:00
    const p = raw.padStart(8, '0');
    parts = [p.slice(0, 2), p.slice(2, 4), p.slice(4, 6), p.slice(6, 8)].map(Number);
  } else {
    const split = raw.split(/[:;.,]/);
    if (split.length !== 4 || split.some((x) => !/^\d+$/.test(x))) {
      return { error: 'الصيغة المطلوبة HH:MM:SS:FF' };
    }
    parts = split.map(Number);
  }

  const [hh, mm, ss, ff] = parts;
  if (mm > 59 || ss > 59) return { error: 'الدقائق والثواني لازم تكون من 0 لـ 59.' };
  if (ff >= nominal) return { error: `الفريمات لازم تكون من 0 لـ ${nominal - 1} على الـ FPS ده.` };
  if (drop && ss === 0 && mm % 10 !== 0 && ff < drop) {
    return { error: `التايم كود ده مش موجود في الـ Drop Frame (بيتخطى أول ${drop} فريمات في كل دقيقة ما عدا كل 10 دقايق).` };
  }

  const totalMin = 60 * hh + mm;
  const frames =
    nominal * 3600 * hh + nominal * 60 * mm + nominal * ss + ff -
    drop * (totalMin - Math.floor(totalMin / 10));
  return { frames };
}

function secondsToFrames(seconds, realFps) {
  return Math.round(seconds * realFps);
}

/* =====================================================================
   2) Bitrate / حجم الفيديو
   ===================================================================== */

function calcSizeBytes({ videoKbps, audioKbps, seconds, overheadPct }) {
  const bits = (videoKbps + audioKbps) * 1000 * seconds;
  return (bits / 8) * (1 + overheadPct / 100);
}

// بترجع kbps للفيديو (ممكن تطلع صفر أو سالب لو الحجم صغير أوي)
function calcVideoKbps({ targetBytes, audioKbps, seconds, overheadPct }) {
  const payloadBits = (targetBytes / (1 + overheadPct / 100)) * 8;
  const videoBps = payloadBits / seconds - audioKbps * 1000;
  return videoBps / 1000;
}

/* =====================================================================
   3) Safe Zones
   ===================================================================== */

// الهوامش على مقاس 1080×1920 (تقريبية ومجمّعة من إرشادات منشورة).
const SAFE_PRESETS = {
  tiktok: { top: 130, bottom: 480, left: 60, right: 150 },
  reels:  { top: 269, bottom: 672, left: 65, right: 120 },
  shorts: { top: 288, bottom: 672, left: 48, right: 192 },
};
// "كل المنصات" = أكبر هامش في كل اتجاه
SAFE_PRESETS.all = ['top', 'bottom', 'left', 'right'].reduce((acc, k) => {
  acc[k] = Math.max(SAFE_PRESETS.tiktok[k], SAFE_PRESETS.reels[k], SAFE_PRESETS.shorts[k]);
  return acc;
}, {});

function scaleMargins(margins, width) {
  const factor = width / 1080;
  return {
    top: Math.round(margins.top * factor),
    bottom: Math.round(margins.bottom * factor),
    left: Math.round(margins.left * factor),
    right: Math.round(margins.right * factor),
  };
}

function safeRect(w, h, m) {
  return {
    x: m.left,
    y: m.top,
    w: Math.max(0, w - m.left - m.right),
    h: Math.max(0, h - m.top - m.bottom),
  };
}

/* =====================================================================
   واجهة المستخدم (DOM)
   ===================================================================== */

const $ = (id) => document.getElementById(id);
const fmt = (n, d = 2) => n.toLocaleString('en-US', { maximumFractionDigits: d });
const stat = (label, value, main = false) =>
  `<div class="stat${main ? ' main' : ''}"><span>${label}</span><strong>${value}</strong></div>`;

function initTabs() {
  const buttons = document.querySelectorAll('.tab');
  const panels = document.querySelectorAll('.panel');

  function show(name) {
    if (!document.getElementById(name)) name = 'timecode';
    buttons.forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    panels.forEach((p) => p.classList.toggle('active', p.id === name));
  }

  buttons.forEach((b) =>
    b.addEventListener('click', () => {
      try { history.replaceState(null, '', '#' + b.dataset.tab); } catch (e) { /* file:// */ }
      show(b.dataset.tab);
    })
  );
  show(location.hash.slice(1));
}

function initTimecode() {
  const fpsEl = $('tc-fps');
  const dropEl = $('tc-drop');
  const framesEl = $('tc-frames');
  const codeEl = $('tc-code');
  const secEl = $('tc-seconds');
  const msgEl = $('tc-msg');
  const copyBtn = $('tc-copy');

  const cfg = () => {
    const f = FPS_TABLE[fpsEl.value];
    return { f, drop: dropEl.checked && f.drop ? f.drop : 0 };
  };

  function showError(text) {
    msgEl.textContent = text;
    msgEl.classList.add('error');
  }

  // بيحدّث الخانتين التانيتين وما بيلمسش الخانة اللي المستخدم بيكتب فيها
  function setOthers(source, frames) {
    const { f, drop } = cfg();
    if (source !== 'frames') framesEl.value = frames;
    if (source !== 'code') codeEl.value = framesToTimecode(frames, f.nominal, drop);
    if (source !== 'seconds') secEl.value = (frames / f.real).toFixed(3);
    msgEl.textContent = '';
    msgEl.classList.remove('error');
  }

  framesEl.addEventListener('input', () => {
    const v = Number(framesEl.value);
    if (framesEl.value.trim() === '' || !Number.isInteger(v) || v < 0) {
      return showError('اكتب عدد فريمات صحيح (0 أو أكبر).');
    }
    setOthers('frames', v);
  });

  codeEl.addEventListener('input', () => {
    const { f, drop } = cfg();
    const r = timecodeToFrames(codeEl.value, f.nominal, drop);
    if (r.error) return showError(r.error);
    setOthers('code', r.frames);
  });

  secEl.addEventListener('input', () => {
    const v = Number(secEl.value);
    if (secEl.value.trim() === '' || !Number.isFinite(v) || v < 0) {
      return showError('اكتب عدد ثواني صحيح.');
    }
    setOthers('seconds', secondsToFrames(v, cfg().f.real));
  });

  function onFpsChange() {
    const f = FPS_TABLE[fpsEl.value];
    dropEl.disabled = !f.drop;
    if (!f.drop) dropEl.checked = false;
    const v = Number(framesEl.value);
    setOthers('none', Number.isInteger(v) && v >= 0 ? v : 0);
  }
  fpsEl.addEventListener('change', onFpsChange);
  dropEl.addEventListener('change', onFpsChange);

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codeEl.value);
      copyBtn.textContent = 'تم ✓';
    } catch (e) {
      codeEl.select();
      copyBtn.textContent = 'اتحدد';
    }
    setTimeout(() => { copyBtn.textContent = 'نسخ'; }, 1200);
  });

  onFpsChange();
}

function initBitrate() {
  const modeEl = $('br-mode');
  const sizeFields = $('br-size-fields');
  const targetFields = $('br-target-fields');
  const out = $('br-result');

  const num = (id) => Number($(id).value) || 0;
  const duration = () => num('br-h') * 3600 + num('br-m') * 60 + num('br-s');

  function render() {
    const isSize = modeEl.value === 'size';
    sizeFields.hidden = !isSize;
    targetFields.hidden = isSize;

    const seconds = duration();
    const audioKbps = Math.max(0, num('br-audio'));
    const overheadPct = Math.max(0, num('br-overhead'));

    if (seconds <= 0) {
      out.innerHTML = '<p class="muted">اكتب مدة الفيديو عشان تظهر النتيجة.</p>';
      return;
    }

    if (isSize) {
      const v = num('br-video');
      if (v <= 0) {
        out.innerHTML = '<p class="muted">اكتب بيت ريت الفيديو.</p>';
        return;
      }
      const videoKbps = $('br-video-unit').value === 'mbps' ? v * 1000 : v;
      const bytes = calcSizeBytes({ videoKbps, audioKbps, seconds, overheadPct });
      const mb = bytes / 1e6;
      const main = mb >= 1000 ? `${fmt(bytes / 1e9)} GB` : `${fmt(mb)} MB`;
      const gib = bytes / 1024 ** 3;
      const mib = bytes / 1024 ** 2;
      const totalMbps = (videoKbps + audioKbps) / 1000;
      out.innerHTML =
        stat('الحجم التقريبي', main, true) +
        stat('كما يظهر في ويندوز', gib >= 1 ? `${fmt(gib)} GiB` : `${fmt(mib)} MiB`) +
        stat('البيت ريت الكلي', `${fmt(totalMbps, 3)} Mbps`) +
        stat('حجم الدقيقة', `${fmt(bytes / (seconds / 60) / 1e6)} MB`);
    } else {
      const t = num('br-target');
      if (t <= 0) {
        out.innerHTML = '<p class="muted">اكتب الحجم المطلوب.</p>';
        return;
      }
      const targetBytes = $('br-target-unit').value === 'gb' ? t * 1e9 : t * 1e6;
      const videoKbps = calcVideoKbps({ targetBytes, audioKbps, seconds, overheadPct });
      if (videoKbps <= 0) {
        out.innerHTML = '<p class="error">الحجم ده صغير جدًا بالنسبة للمدة وبيت ريت الصوت. كبّر الحجم أو قلّل بيت ريت الصوت.</p>';
        return;
      }
      out.innerHTML =
        stat('بيت ريت الفيديو المطلوب', `${fmt(videoKbps / 1000, 3)} Mbps`, true) +
        stat('بالـ kbps', `${fmt(videoKbps, 0)} kbps`) +
        stat('البيت ريت الكلي', `${fmt((videoKbps + audioKbps) / 1000, 3)} Mbps`);
    }
  }

  document.querySelectorAll('#bitrate input, #bitrate select').forEach((el) => {
    el.addEventListener('input', render);
    el.addEventListener('change', render);
  });

  $('br-presets').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    $('br-video').value = btn.dataset.mbps;
    $('br-video-unit').value = 'mbps';
    render();
  });

  render();
}

function initSafeZones() {
  const platformEl = $('sz-platform');
  const resEl = $('sz-res');
  const inputs = { top: $('sz-top'), bottom: $('sz-bottom'), left: $('sz-left'), right: $('sz-right') };
  const canvas = $('sz-canvas');
  const info = $('sz-info');
  const keys = Object.keys(inputs);

  const dims = () => {
    const [w, h] = resEl.value.split('x').map(Number);
    return { w, h };
  };
  let prevW = dims().w;

  function readMargins() {
    const m = {};
    keys.forEach((k) => { m[k] = Math.max(0, Math.round(Number(inputs[k].value) || 0)); });
    return m;
  }

  function applyPreset() {
    const { w } = dims();
    if (platformEl.value === 'custom') {
      // نحافظ على نفس النسب لما المقاس يتغير
      const factor = w / prevW;
      keys.forEach((k) => { inputs[k].value = Math.round(Number(inputs[k].value || 0) * factor); });
    } else {
      const m = scaleMargins(SAFE_PRESETS[platformEl.value], w);
      keys.forEach((k) => { inputs[k].value = m[k]; });
    }
    prevW = w;
  }

  function label(ctx, text, x, y, size) {
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillText(text, x, y);
  }

  function draw() {
    const { w, h } = dims();
    const m = readMargins();
    const r = safeRect(w, h, m);

    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    // المناطق الممنوعة
    ctx.fillStyle = 'rgba(239, 68, 68, 0.38)';
    const midH = Math.max(0, h - m.top - m.bottom);
    ctx.fillRect(0, 0, w, Math.min(m.top, h));
    ctx.fillRect(0, Math.max(0, h - m.bottom), w, Math.min(m.bottom, h));
    ctx.fillRect(0, m.top, Math.min(m.left, w), midH);
    ctx.fillRect(Math.max(0, w - m.right), m.top, Math.min(m.right, w), midH);

    // إطار المنطقة الآمنة
    if (r.w > 0 && r.h > 0) {
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = Math.max(3, Math.round(w / 270));
      ctx.setLineDash([w / 36, w / 72]);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
    }

    // نصوص إرشادية
    const size = Math.round(w / 34);
    if (m.top > size * 1.6) label(ctx, `TOP ${m.top}px`, w / 2, m.top / 2, size);
    if (m.bottom > size * 1.6) label(ctx, `BOTTOM ${m.bottom}px`, w / 2, h - m.bottom / 2, size);
    if (r.w > 0 && r.h > 0) label(ctx, `SAFE AREA ${r.w}×${r.h}`, w / 2, h / 2, size * 1.2);

    // معلومات تحت الإعدادات
    if (r.w === 0 || r.h === 0) {
      info.innerHTML = '<p class="error">الهوامش أكبر من الفريم! قلّلها.</p>';
    } else {
      const pct = (v, total) => `${fmt((v / total) * 100, 1)}%`;
      info.innerHTML =
        stat('المنطقة الآمنة', `${r.w}×${r.h}`, true) +
        stat('تبدأ من', `x:${r.x}, y:${r.y}`) +
        stat('فوق / تحت', `${pct(m.top, h)} / ${pct(m.bottom, h)}`) +
        stat('شمال / يمين', `${pct(m.left, w)} / ${pct(m.right, w)}`);
    }
  }

  platformEl.addEventListener('change', () => { applyPreset(); draw(); });
  resEl.addEventListener('change', () => { applyPreset(); draw(); });
  keys.forEach((k) =>
    inputs[k].addEventListener('input', () => {
      platformEl.value = 'custom';
      draw();
    })
  );

  $('sz-download').addEventListener('click', () => {
    const { w, h } = dims();
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `safe-zone-${platformEl.value}-${w}x${h}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  });

  applyPreset();
  draw();
}


/* =====================================================================
   4) Problem Analyst - secure server-side AI integration
   ===================================================================== */
function initDiagnosis() {
  const issue = $('da-issue');
  const app = $('da-app');
  const device = $('da-device');
  const details = $('da-details');
  const result = $('da-result');
  const button = $('da-analyze');
  if (!issue || !button || !result) return;

  const issueLabels = {
    export: 'التصدير أو الرندر بيفشل',
    missing: 'ملفات أو صور أو صوت مش ظاهر',
    performance: 'بطء أو تهنيج أثناء المونتاج',
    other: 'مشكلة أخرى'
  };

  function showMessage(title, body, isError = false) {
    result.replaceChildren();
    const heading = document.createElement('h3');
    heading.textContent = title;
    const content = document.createElement('pre');
    content.className = 'ai-answer';
    content.textContent = body;
    result.append(heading, content);
    result.hidden = false;
    result.classList.toggle('error-state', isError);
  }

  button.addEventListener('click', async () => {
    const description = details.value.trim();
    if (description.length < 12) {
      showMessage('محتاجين تفاصيل أكتر', 'اكتب وصفًا من 12 حرفًا على الأقل، ويفضل إضافة رسالة الخطأ أو المرحلة التي تظهر عندها المشكلة.', true);
      return;
    }

    // GitHub Pages serves static files only. The same repository must also be
    // deployed to Vercel so /api/analyze can run as a server-side function.
    if (location.hostname.endsWith('github.io')) {
      showMessage('الذكاء الاصطناعي لم يُفعّل على هذا الرابط بعد', 'الموقع الحالي مستضاف على GitHub Pages، وهو يشغّل ملفات الواجهة فقط. انشر نفس المستودع على Vercel وأضف مفتاح API في Environment Variables هناك، ثم افتح رابط Vercel لاستخدام التحليل الذكي. لا تضع المفتاح داخل GitHub أو في هذه الصفحة.', true);
      return;
    }

    button.disabled = true;
    const originalLabel = button.textContent;
    button.textContent = 'جاري تحليل المشكلة…';
    result.hidden = true;
    result.classList.remove('error-state');

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          issue: issue.value,
          issueLabel: issueLabels[issue.value] || issueLabels.other,
          app: app.value,
          device: device.value,
          details: description
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || `حدث خطأ في الخادم (${response.status}).`);
      }
      if (!payload.analysis) throw new Error('الخادم لم يرجع نتيجة تحليل صالحة.');
      showMessage('نتيجة تحليل الذكاء الاصطناعي', payload.analysis);
    } catch (error) {
      showMessage('تعذر إكمال التحليل', error.message || 'حصل خطأ غير متوقع. حاول مرة أخرى لاحقًا.', true);
    } finally {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    initTimecode();
    initBitrate();
    initSafeZones();
    initDiagnosis();
  });
}

// للاختبار بـ Node فقط (مش بيأثر على المتصفح)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FPS_TABLE, framesToTimecode, timecodeToFrames, secondsToFrames,
    calcSizeBytes, calcVideoKbps, SAFE_PRESETS, scaleMargins, safeRect,
  };
}
