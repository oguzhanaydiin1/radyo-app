'use strict';

/*
 * Sabah radyosu: seçilen saatte (ya da "Şimdi dinle" ile) favori istasyon kısık sesle çalarken
 * günün özeti okunur (tarih, özel gün, hava, döviz); bitince ses yavaşça eski seviyesine döner.
 * Hava: Open-Meteo, döviz: Frankfurter (ikisi de anahtarsız). Okuma: Windows'un Türkçe sesi.
 * app.js'teki genel değişkenleri kullanır (state, store, $, play, setVolume, toast, register).
 */

(function () {
  const KEY = 'morning';
  const DEFAULTS = { on: false, time: '07:30', days: 'all', city: '', geo: null, stationId: '', weather: true, fx: true, day: true, last: '' };
  const DUCK = 0.22; // bülten sırasında müziğin ses oranı
  let running = null; // { cancel }

  const cfg = () => Object.assign({}, DEFAULTS, store.get(KEY, {}));
  const save = (patch) => { store.set(KEY, Object.assign(cfg(), patch)); return cfg(); };

  // Çökme olursa kısık ses kalıcı olmasın: açılışta eski ses düzeyini geri getir.
  const pending = store.get('morningRestoreVol', null);
  if (typeof pending === 'number') {
    store.set('morningRestoreVol', null);
    setVolume(pending);
  }

  const pad = (n) => String(n).padStart(2, '0');
  const todayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function getJSON(url, ms = 8000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error(String(r.status));
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  }

  // ---------- Metin ----------

  const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

  function havaAdi(code) {
    if (code === 0) return 'açık';
    if (code <= 2) return 'az bulutlu';
    if (code === 3) return 'kapalı';
    if (code === 45 || code === 48) return 'sisli';
    if (code >= 51 && code <= 57) return 'çiseleyen yağmurlu';
    if ((code >= 61 && code <= 65) || (code >= 80 && code <= 82)) return 'yağmurlu';
    if (code === 66 || code === 67) return 'dondurucu yağmurlu';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'karlı';
    if (code >= 95) return 'gök gürültülü fırtınalı';
    return 'değişken';
  }

  const derece = (n) => `${n < 0 ? 'eksi ' : ''}${Math.abs(Math.round(n))} derece`;

  function liraSoyle(v) {
    const lira = Math.floor(v);
    const kurus = Math.round((v - lira) * 100);
    return kurus ? `${lira} lira ${kurus} kuruş` : `${lira} lira`;
  }

  /** Okunacak cümleler (liste). Bölümler kendi hata durumunu yönetir. */
  async function buildBulletin(c, now) {
    const out = [];
    const h = now.getHours();
    out.push(h < 11 ? 'Günaydın.' : h < 18 ? 'Merhaba.' : 'İyi akşamlar.');

    if (c.day) {
      out.push(`Bugün ${now.getDate()} ${AYLAR[now.getMonth()]} ${GUNLER[now.getDay()]}.`);
      try {
        const hol = window.PitiHolidays ? window.PitiHolidays.active(now, {}, null) : [];
        if (hol.length) out.push(hol[0].greeting);
      } catch { /* özel gün okunamadıysa geç */ }
    }

    const tasks = [];
    if (c.weather && c.city) tasks.push(weatherLine(c).then((l) => l && out.push(l)).catch(() => out.push('Hava durumuna ulaşılamadı.')));
    if (c.fx) tasks.push(fxLine().then((l) => l && out.push(l)).catch(() => out.push('Döviz kurlarına ulaşılamadı.')));
    await Promise.all(tasks);
    // Paralel çalıştıkları için sıra karışmasın: hava önce, döviz sonra.
    const order = (s) => (/hava|derece/i.test(s) ? 1 : /lira|Döviz/.test(s) ? 2 : 0);
    const head = out.filter((s) => order(s) === 0);
    const rest = out.filter((s) => order(s) !== 0).sort((a, b) => order(a) - order(b));
    return [...head, ...rest, 'İyi günler.'];
  }

  async function geocode(name) {
    const j = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=tr`);
    const r = j.results && j.results[0];
    if (!r) return null;
    return { lat: r.latitude, lon: r.longitude, name: r.name, country: r.country || '' };
  }

  async function weatherLine(c) {
    let geo = c.geo;
    if (!geo || geo.q !== c.city) {
      const g = await geocode(c.city);
      if (!g) return `${c.city} için hava durumu bulunamadı.`;
      geo = Object.assign(g, { q: c.city });
      save({ geo });
    }
    const j = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto&forecast_days=1`);
    const d = j.daily;
    if (!d || !d.temperature_2m_max) return '';
    const parts = [`${geo.name}'da bugün hava ${havaAdi(d.weather_code[0])}, en yüksek ${derece(d.temperature_2m_max[0])}, en düşük ${derece(d.temperature_2m_min[0])}.`];
    const p = d.precipitation_probability_max && d.precipitation_probability_max[0];
    if (typeof p === 'number' && p >= 30) parts.push(`Yağış ihtimali yüzde ${Math.round(p)}.`);
    return parts.join(' ');
  }

  async function rate(base) {
    try {
      const j = await getJSON(`https://api.frankfurter.dev/v1/latest?base=${base}&symbols=TRY`);
      if (j.rates && j.rates.TRY) return j.rates.TRY;
    } catch { /* yedeğe geç */ }
    const j = await getJSON(`https://open.er-api.com/v6/latest/${base}`);
    return j.rates && j.rates.TRY;
  }

  async function fxLine() {
    const [usd, eur] = await Promise.all([rate('USD'), rate('EUR')]);
    const parts = [];
    if (usd) parts.push(`Dolar ${liraSoyle(usd)}`);
    if (eur) parts.push(`euro ${liraSoyle(eur)}`);
    return parts.length ? `${parts.join(', ')}.` : '';
  }

  // ---------- Konuşma ----------

  function voices() {
    return new Promise((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth) return resolve([]);
      const have = synth.getVoices();
      if (have.length) return resolve(have);
      const done = () => resolve(synth.getVoices());
      synth.addEventListener('voiceschanged', done, { once: true });
      setTimeout(done, 1500);
    });
  }

  /** Cümleleri sırayla okur; iptal edilirse erken döner. Türkçe ses yoksa false. */
  async function speak(lines, token) {
    const synth = window.speechSynthesis;
    if (!synth) return false;
    const all = await voices();
    const voice = all.find((v) => /^tr(-|_|$)/i.test(v.lang)) || null;
    if (!voice) return false;
    for (const line of lines) {
      if (token.cancelled) break;
      await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(line);
        u.voice = voice;
        u.lang = voice.lang;
        u.rate = 1;
        // Ses motoru bitti haberini vermezse bülten takılı kalmasın.
        const guard = setTimeout(resolve, 8000 + line.length * 180);
        const done = () => { clearTimeout(guard); resolve(); };
        u.onend = done;
        u.onerror = done;
        synth.speak(u);
      });
      await sleep(250);
    }
    return true;
  }

  // ---------- Çalıştırma ----------

  async function rampVolume(from, to, ms, token) {
    const t0 = Date.now();
    while (!token.cancelled) {
      const k = Math.min(1, (Date.now() - t0) / ms);
      setVolume(from + (to - from) * k);
      if (k >= 1) break;
      await sleep(100);
    }
  }

  function stationById(id) {
    return state.favorites.find((f) => f.id === id) || null;
  }

  async function run(manual) {
    if (running) return;
    const token = { cancelled: false };
    running = token;
    const c = cfg();
    const now = new Date();
    if (!manual) save({ last: todayKey(now) });
    const original = state.volume > 0 ? state.volume : state.lastVolume || 70;
    const station = stationById(c.stationId);
    let ducked = false;
    const finish = () => {
      window.speechSynthesis && window.speechSynthesis.cancel();
    };
    const stop = () => { token.cancelled = true; finish(); };
    toast('Sabah bülteni hazırlanıyor…', { actionLabel: 'Durdur', onAction: stop, ms: 60000 });
    setStatus('Bülten hazırlanıyor…');
    try {
      const lines = await buildBulletin(c, now);
      if (token.cancelled) return;
      if (station) {
        store.set('morningRestoreVol', original);
        ducked = true;
        setVolume(Math.max(6, original * DUCK));
        play(station);
        await sleep(4000); // müzik biraz girsin
      } else if (state.playing) {
        store.set('morningRestoreVol', original);
        ducked = true;
        await rampVolume(state.volume, Math.max(6, original * DUCK), 800, token);
      }
      if (token.cancelled) return;
      toast('Sabah bülteni okunuyor', { actionLabel: 'Durdur', onAction: stop, ms: 90000 });
      setStatus('Bülten okunuyor…');
      const ok = await speak(lines, token);
      if (!ok) toast('Türkçe ses bulunamadı. Windows Ayarları’ndan Türkçe konuşma sesi ekleyebilirsin.', { error: true, ms: 9000 });
    } catch {
      toast('Sabah bülteni hazırlanamadı.', { error: true });
    } finally {
      if (ducked) await rampVolume(state.volume, original, 4000, { cancelled: false });
      if (ducked) store.set('morningRestoreVol', null);
      running = null;
      setStatus();
      const tt = $('#toast');
      if (tt && /^Sabah bülteni/.test($('#toast-text').textContent)) tt.hidden = true;
    }
  }

  // ---------- Zamanlama ----------

  function dayOk(c, d) {
    const wd = d.getDay();
    if (c.days === 'week') return wd >= 1 && wd <= 5;
    if (c.days === 'end') return wd === 0 || wd === 6;
    return true;
  }

  let offered = false;
  function tick(startup) {
    const c = cfg();
    if (!c.on || running) return;
    const now = new Date();
    if (!dayOk(c, now) || c.last === todayKey(now)) return;
    const [hh, mm] = String(c.time).split(':').map((x) => parseInt(x, 10));
    if (isNaN(hh) || isNaN(mm)) return;
    const late = (now.getHours() * 60 + now.getMinutes()) - (hh * 60 + mm);
    if (late >= 0 && late <= 2) run(false);
    else if (startup && late > 2 && late <= 180 && !offered) {
      offered = true;
      toast('Sabah bülteni için geç kaldın. Şimdi dinleyelim mi?', { actionLabel: 'Dinle', onAction: () => run(false), ms: 20000 });
    }
  }
  setInterval(() => tick(false), 15000);
  setTimeout(() => tick(true), 4000);

  // ---------- Ayarlar ekranı ----------

  function setStatus(text) {
    const el = $('#mr-status');
    if (!el) return;
    if (text) { el.textContent = text; return; }
    const c = cfg();
    el.textContent = c.on ? `Her ${c.days === 'week' ? 'hafta içi' : c.days === 'end' ? 'hafta sonu' : 'gün'} ${c.time}` : 'Kapalı';
  }

  function fillStations() {
    const sel = $('#mr-station');
    if (!sel) return;
    const c = cfg();
    const favs = state.favorites;
    sel.innerHTML = '<option value="">Hiçbiri (sadece bülten)</option>' +
      favs.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('');
    sel.value = favs.some((f) => f.id === c.stationId) ? c.stationId : '';
  }

  function fillForm() {
    const c = cfg();
    $('#mr-on').checked = !!c.on;
    $('#mr-time').value = c.time;
    $('#mr-days').value = c.days;
    $('#mr-city').value = c.city;
    $('#mr-weather').checked = !!c.weather;
    $('#mr-fx').checked = !!c.fx;
    $('#mr-day').checked = !!c.day;
    fillStations();
    setStatus();
  }

  const bind = (id, key, get) => $(id).addEventListener('change', (e) => { save({ [key]: get(e.target) }); setStatus(); });
  bind('#mr-on', 'on', (el) => el.checked);
  bind('#mr-time', 'time', (el) => el.value || '07:30');
  bind('#mr-days', 'days', (el) => el.value);
  bind('#mr-station', 'stationId', (el) => el.value);
  bind('#mr-weather', 'weather', (el) => el.checked);
  bind('#mr-fx', 'fx', (el) => el.checked);
  bind('#mr-day', 'day', (el) => el.checked);
  $('#mr-city').addEventListener('change', (e) => save({ city: e.target.value.trim(), geo: null }));

  document.querySelectorAll('[data-action="settings-open"]').forEach((b) => b.addEventListener('click', fillForm));
  $('#mr-now').addEventListener('click', () => {
    if (running) { running.cancelled = true; window.speechSynthesis && window.speechSynthesis.cancel(); return; }
    // Şehir kutusundaki değer değişmeden basıldıysa da güncel olsun.
    save({ city: $('#mr-city').value.trim() });
    $('#settings-dialog').close();
    run(true);
  });
  $('#mr-nav').addEventListener('click', () => run(true));
  fillForm();

  // Deneme/test için.
  window.MorningRadio = { buildBulletin, run, tick, cfg };
})();
