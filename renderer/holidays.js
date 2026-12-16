/* Türkiye'nin bayramları ve önemli günleri.
   Dini günler Hicri takvimden (Umm al-Qura) hesaplanır; 2026 ve 2027 için Diyanet takvimiyle
   birebir örtüştüğü doğrulandı. Sonraki yıllarda Diyanet'in ilanıyla bir gün sapabilir.
   Pıtı bu günlerde kıyafetini giyer ve kutlar. */
(function () {
  'use strict';

  let fmt = null;
  function hijri(date) {
    try {
      if (!fmt) fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric' });
      const p = {};
      fmt.formatToParts(date).forEach((x) => { p[x.type] = x.value; });
      const r = { y: parseInt(p.year, 10), m: parseInt(p.month, 10), d: parseInt(p.day, 10) };
      return isNaN(r.m) || isNaN(r.d) ? null : r;
    } catch (_) { return null; }
  }

  function nthWeekday(date, month, weekday, n) {
    if (date.getMonth() !== month || date.getDay() !== weekday) return false;
    return Math.ceil(date.getDate() / 7) === n;
  }

  /* [ay(1-12), gün, id, grup, ad, tebrik, sakin mi] */
  const FIXED = [
    [1, 1, 'yilbasi', 'yilbasi', 'Yılbaşı', 'Mutlu yıllar!', false],
    [3, 18, 'canakkale', 'milli', '18 Mart Çanakkale Zaferi', 'Çanakkale Zaferi. Şehitlerimizi saygıyla anıyoruz.', true],
    [3, 21, 'nevruz', 'gelenek', 'Nevruz', 'Nevruz Bayramı kutlu olsun!', false],
    [4, 23, 'nisan23', 'milli', '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı', '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı kutlu olsun!', false],
    [5, 5, 'hidirellez', 'gelenek', 'Hıdırellez', 'Hıdırellez kutlu olsun! Bir dilek tutmak ister misin?', false],
    [5, 6, 'hidirellez', 'gelenek', 'Hıdırellez', 'Hıdırellez kutlu olsun! Bir dilek tutmak ister misin?', false],
    [5, 19, 'mayis19', 'milli', '19 Mayıs Gençlik ve Spor Bayramı', "19 Mayıs Atatürk'ü Anma, Gençlik ve Spor Bayramı kutlu olsun!", false],
    [7, 15, 'temmuz15', 'milli', '15 Temmuz Demokrasi ve Milli Birlik Günü', '15 Temmuz Demokrasi ve Milli Birlik Günü. Şehitlerimizi saygıyla anıyoruz.', true],
    [8, 30, 'agustos30', 'milli', '30 Ağustos Zafer Bayramı', '30 Ağustos Zafer Bayramı kutlu olsun!', false],
    [10, 29, 'ekim29', 'milli', '29 Ekim Cumhuriyet Bayramı', 'Cumhuriyet Bayramı kutlu olsun!', false],
    [11, 10, 'kasim10', 'milli', "10 Kasım Atatürk'ü Anma Günü", "Atatürk'ü saygıyla anıyoruz.", true],
    [11, 24, 'ogretmen', 'gelenek', 'Öğretmenler Günü', 'Öğretmenler Günü kutlu olsun!', false],
    [12, 25, 'noel', 'noel', 'Noel', 'Noeliniz kutlu olsun!', false],
    [12, 31, 'yilbasi', 'yilbasi', 'Yılbaşı gecesi', 'Mutlu yıllar! Yeni yıl çok yakında.', false]
  ];

  function mk(id, group, name, greeting, calm, extra) {
    return Object.assign({ id, costume: id, group, name, greeting, calm: !!calm, key: id }, extra || {});
  }

  /* Verilen günde geçerli olan günler (öncelik sırasıyla). */
  function active(date, cfg, state) {
    const on = (cfg && cfg.hol) || {};
    const out = [];
    const m = date.getMonth() + 1, d = date.getDate();
    const add = (h) => { if (on[h.group] !== false) out.push(h); };

    // Kişisel
    if (cfg && cfg.birthday) {
      const mm = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      if (cfg.birthday === mm) {
        const who = cfg.userName ? ', ' + cfg.userName : '';
        add(mk('dogumgunu', 'kisisel', 'Doğum günün', 'Doğum günün kutlu olsun' + who + '!'));
      }
    }
    if (state && state.installed) {
      const mm = state.installed.slice(5);
      const cur = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      if (mm === cur && state.installed.slice(0, 4) !== String(date.getFullYear())) {
        add(mk('dogumgunu', 'kisisel', 'Pıtı’nın doğum günü', 'Bugün benim doğum günüm! Pasta bana, mum sana.', false, { key: 'pitibirthday' }));
      }
    }

    // Sabit tarihliler
    FIXED.forEach((f) => {
      if (f[0] === m && f[1] === d) add(mk(f[2], f[3], f[4], f[5], f[6], { key: f[2] + (f[2] === 'yilbasi' ? (m === 12 ? '-eve' : '') : '') }));
    });

    // Anneler Günü (Mayıs'ın 2. pazarı) ve Babalar Günü (Haziran'ın 3. pazarı)
    if (nthWeekday(date, 4, 0, 2)) add(mk('anneler', 'gelenek', 'Anneler Günü', 'Anneler Günü kutlu olsun! Annen’i aramayı unutma.'));
    if (nthWeekday(date, 5, 0, 3)) add(mk('babalar', 'gelenek', 'Babalar Günü', 'Babalar Günü kutlu olsun!'));

    // Hicri takvimli dini günler
    const h = hijri(date);
    if (h) {
      if (h.m === 10 && h.d >= 1 && h.d <= 3) add(mk('ramazan', 'dini', 'Ramazan Bayramı', 'Ramazan Bayramınız mübarek olsun!', false, { key: 'ramazan' }));
      if (h.m === 12 && h.d >= 10 && h.d <= 13) add(mk('kurban', 'dini', 'Kurban Bayramı', 'Kurban Bayramınız mübarek olsun! Büyüklerinizi aramayı unutmayın.', false, { key: 'kurban' }));
      if (h.m === 9 && h.d === 1) add(mk('ramazanbasi', 'dini', 'Ramazan ayının başı', 'Hayırlı Ramazanlar!'));
      if (h.m === 1 && h.d === 10) add(mk('asure', 'dini', 'Aşure Günü', 'Aşure Günü mübarek olsun.'));
      // Kandil geceleri, gecenin bulunduğu takvim gününde (Hicri gün akşam başlar)
      if (h.m === 3 && h.d === 11) add(mk('kandil', 'dini', 'Mevlid Kandili', 'Mevlid Kandiliniz mübarek olsun.'));
      if (h.m === 7 && h.d === 26) add(mk('kandil', 'dini', 'Miraç Kandili', 'Miraç Kandiliniz mübarek olsun.'));
      if (h.m === 8 && h.d === 14) add(mk('kandil', 'dini', 'Berat Kandili', 'Berat Kandiliniz mübarek olsun.'));
      if (h.m === 9 && h.d === 26) add(mk('kandil', 'dini', 'Kadir Gecesi', 'Kadir Geceniz mübarek olsun.'));
      // Regaip: Recep ayının ilk Cuma gecesi = o Cuma'dan önceki Perşembe
      if (date.getDay() === 4) {
        const t = hijri(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12));
        if (t && t.m === 7 && t.d <= 7) add(mk('kandil', 'dini', 'Regaip Kandili', 'Regaip Kandiliniz mübarek olsun.'));
      }
    }
    return out;
  }

  /* Ayarlar penceresindeki "yaklaşan günler" listesi. */
  function upcoming(cfg, state, from, count) {
    const list = [];
    const seen = {};
    for (let i = 0; i < 420 && list.length < count; i++) {
      const dt = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, 12);
      const a = active(dt, cfg, state);
      if (a.length) {
        const k = a[0].name;
        if (!seen[k] || i - seen[k] > 5) { list.push({ date: dt, h: a[0] }); }
        seen[k] = i;
      }
    }
    return list;
  }

  window.PitiHolidays = { active, upcoming, hijri };
})();
