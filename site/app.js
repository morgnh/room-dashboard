/*
  The Evening Catalog: a room dashboard for an old Android photo frame.

  Written in plain ES5 on purpose. The frame's browser is from 2015
  (Chrome/WebView 44), so: no let/const, no arrow functions, no template
  strings, no fetch, no CSS variables, no flexbox "gap".

  Page settings go in the link, for example:
    index.html?lat=..&lon=..                 where the weather is for
    &palette=earth | olive                    pin one colour scheme (default: swap daily)
    &at=19:42  &wx=61  &temp=48               preview a time / weather code / temperature
*/
(function () {
  'use strict';

  var W = 1280, H = 800;
  var MIN = 60000, HOUR = 3600000, DAY = 86400000;

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pad(n, w) { var s = String(n); while (s.length < w) { s = '0' + s; } return s; }
  function each(arr, fn) { for (var i = 0; i < arr.length; i++) { fn(arr[i], i); } }

  /* ---------- settings from the link, remembered on this device ---------- */

  var Q = (function () {
    var out = {}, s = window.location.search.replace(/^\?/, '');
    if (!s) { return out; }
    each(s.split('&'), function (kv) {
      var p = kv.split('=');
      if (p[0]) { out[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' ')); }
    });
    return out;
  })();

  var store = {
    get: function (k, d) {
      try { var v = window.localStorage.getItem('rd.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set: function (k, v) {
      try { window.localStorage.setItem('rd.' + k, JSON.stringify(v)); } catch (e) { /* storage off */ }
    }
  };

  if (Q.lat && Q.lon && !isNaN(+Q.lat) && !isNaN(+Q.lon)) { store.set('loc', { lat: +Q.lat, lon: +Q.lon }); }
  var DEMO = window.DEMO_DATA || null;
  var LOC = store.get('loc', null) || (DEMO && DEMO.loc) || null;

  /* ---------- time at the frame's location ---------- */

  var AT = null; // preview a fixed time of day with &at=HH:MM (minutes after midnight)
  var tzOff = store.get('tzOff', null); // minutes east of UTC, from the weather service

  function offAt(ms) { return tzOff !== null ? tzOff : -new Date(ms).getTimezoneOffset(); }
  function now() {
    var real = new Date().getTime();
    return AT === null ? real : dayStart(dayIndex(real)) + AT * MIN;
  }
  function local(ms) {
    var t = new Date(ms + offAt(ms) * MIN);
    return { y: t.getUTCFullYear(), mo: t.getUTCMonth(), d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), dow: t.getUTCDay() };
  }
  function dayIndex(ms) { return Math.floor((ms + offAt(ms) * MIN) / DAY); }
  function dayStart(idx) { var ms = idx * DAY; return ms - offAt(ms) * MIN; }
  function parseLocal(str) { // "2026-12-10T07:14" in the location's own time
    var m = /(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(str || '');
    if (!m) { return null; }
    var ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    return ms - offAt(ms) * MIN;
  }

  function setAt(v) {
    AT = (v && /^\d{1,2}:\d{2}$/.test(v)) ? (+v.split(':')[0]) * 60 + (+v.split(':')[1]) : null;
  }
  setAt(Q.at);

  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function fmtTime(ms, withAmPm) {
    var t = local(ms), h = t.h % 12;
    if (h === 0) { h = 12; }
    return h + ':' + pad(t.mi, 2) + (withAmPm === false ? '' : (t.h < 12 ? ' AM' : ' PM'));
  }
  function fmtHour(ms) {
    var h = local(ms).h, h12 = h % 12;
    return (h12 === 0 ? 12 : h12) + (h < 12 ? ' AM' : ' PM');
  }

  /* ---------- sunrise and sunset (adapted from suncalc, BSD licence, Vladimir Agafonkin) ---------- */

  var rad = Math.PI / 180, J1970 = 2440588, J2000 = 2451545, J0 = 0.0009, OBL = rad * 23.4397;
  function toDays(ms) { return ms / DAY - 0.5 + J1970 - J2000; }
  function fromJulian(j) { return (j + 0.5 - J1970) * DAY; }
  function sunTimes(ms, lat, lon) {
    var lw = rad * -lon, phi = rad * lat, d = toDays(ms);
    var n = Math.round(d - J0 - lw / (2 * Math.PI));
    var ds = J0 + lw / (2 * Math.PI) + n;
    var M = rad * (357.5291 + 0.98560028 * ds);
    var C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    var L = M + C + rad * 102.9372 + Math.PI;
    var dec = Math.asin(Math.sin(0) * Math.cos(OBL) + Math.cos(0) * Math.sin(OBL) * Math.sin(L));
    var Jnoon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    var w = Math.acos((Math.sin(rad * -0.833) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)));
    var a = J0 + (w + lw) / (2 * Math.PI) + n;
    var Jset = J2000 + a + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    return { rise: fromJulian(Jnoon - (Jset - Jnoon)), set: fromJulian(Jset) };
  }
  function sunFor(idx) { // sunrise/sunset for a local day
    if (LOC) { return sunTimes(dayStart(idx) + 12 * HOUR, LOC.lat, LOC.lon); }
    return { rise: dayStart(idx) + 7 * HOUR, set: dayStart(idx) + 17.5 * HOUR };
  }

  /* ---------- weather ---------- */

  var WX = store.get('wx', null);

  function wxInfo(code, isDay) {
    var c = +code;
    if (c === 0) { return { text: isDay ? 'Clear and sunny' : 'Clear', kind: isDay ? 'sun' : 'moon', cloud: 0, wet: 0 }; }
    if (c === 1) { return { text: 'Mostly clear', kind: isDay ? 'sun' : 'moon', cloud: 0, wet: 0 }; }
    if (c === 2) { return { text: 'Partly cloudy', kind: isDay ? 'partsun' : 'partmoon', cloud: 1, wet: 0 }; }
    if (c === 3) { return { text: 'Overcast', kind: 'cloud', cloud: 2, wet: 0 }; }
    if (c === 45 || c === 48) { return { text: 'Foggy', kind: 'fog', cloud: 2, wet: 0 }; }
    if (c >= 51 && c <= 57) { return { text: c >= 56 ? 'Freezing drizzle' : 'Drizzle', kind: 'rain', cloud: 2, wet: 1, word: 'Drizzle' }; }
    if (c === 61 || c === 80) { return { text: 'Light rain', kind: 'rain', cloud: 2, wet: 1, word: 'Rain' }; }
    if (c === 63 || c === 81) { return { text: 'Rain', kind: 'rain', cloud: 2, wet: 2, word: 'Rain' }; }
    if (c === 65 || c === 82) { return { text: 'Heavy rain', kind: 'rain', cloud: 2, wet: 3, word: 'Rain' }; }
    if (c === 66 || c === 67) { return { text: 'Freezing rain', kind: 'rain', cloud: 2, wet: 2, word: 'Freezing rain' }; }
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) { return { text: 'Snow', kind: 'snow', cloud: 2, wet: 2, word: 'Snow' }; }
    if (c >= 95) { return { text: 'Thunderstorms', kind: 'storm', cloud: 2, wet: 3, word: 'Storms' }; }
    return { text: 'Unsettled', kind: 'cloud', cloud: 1, wet: 0 };
  }

  function wxUrl() {
    return 'https://api.open-meteo.com/v1/forecast?latitude=' + LOC.lat + '&longitude=' + LOC.lon +
      '&current=temperature_2m,weather_code,is_day' +
      '&hourly=temperature_2m,weather_code,precipitation_probability' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min' +
      '&temperature_unit=fahrenheit&timezone=auto&forecast_days=3';
  }

  function takeWeather(j) {
    if (!j || !j.current || !j.hourly || !j.daily) { return; }
    tzOff = Math.round((j.utc_offset_seconds || 0) / 60);
    store.set('tzOff', tzOff);
    var w = { at: new Date().getTime(), cur: { temp: j.current.temperature_2m, code: j.current.weather_code, isDay: j.current.is_day }, hours: [], days: [] };
    each(j.hourly.time, function (t, i) {
      w.hours.push({ t: parseLocal(t), code: j.hourly.weather_code[i], pp: j.hourly.precipitation_probability ? j.hourly.precipitation_probability[i] : 0, temp: j.hourly.temperature_2m[i] });
    });
    each(j.daily.time, function (t, i) {
      w.days.push({ day: dayIndex(parseLocal(t + 'T12:00')), max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i], code: j.daily.weather_code[i] });
    });
    WX = w;
    store.set('wx', w);
  }

  /* ---------- the two palettes (899 Earth, 853 Olive) ---------- */

  var PAL = {
    earth: {
      panel: '#efe3c8', ink: '#3a2414', title: '#82441d', muted: '#6b5038', border: '#6b4a2a',
      accent: '#d8a878', sub: '#efd8c4', bar: '#2a201c',
      leaf: ['#59755f', '#8fae90', '#3f5444'], dry: '#a8925a', rope: '#dcc7a0', knot: '#b89c70', pot: ['#82441d', '#5e2f16', '#a2582a'],
      phase: {
        dawn: { sky: ['#2a2629', '#56474a', '#a07a6e', '#d8ab8a'], glow: 'rgba(236,170,140,0.45)', sun: ['#f2d6b4', '#c89478'], cloud: '#62585a', rain: '#bcaaa6', haze: '#e8d6cc', hills: ['#5f7a64', '#43584a', '#2c2320'] },
        day: { sky: ['#55615a', '#7f8a7e', '#b8ad98', '#d9c6a6'], glow: 'rgba(246,226,190,0.45)', sun: ['#f8eed8', '#e4cfa8'], cloud: '#cfc4b8', rain: '#8f8580', haze: '#f2e6da', hills: ['#6f8c74', '#59755f', '#3f5444'] },
        dusk: { sky: ['#242220', '#4d443f', '#8a6a58', '#c99a70'], glow: 'rgba(240,150,90,0.55)', sun: ['#ecc89a', '#b88058'], cloud: '#58504a', rain: '#bcaaa6', haze: '#e0cfc4', hills: ['#59755f', '#3f5444', '#2a201c'] },
        night: { sky: ['#121110', '#1e1c1a', '#2e2a27', '#433a33'], glow: 'rgba(188,170,166,0.16)', sun: ['#ece4da', '#bcaaa6'], cloud: '#34302d', rain: '#8a7c78', haze: '#9a8a84', hills: ['#35463a', '#27352c', '#171210'] }
      }
    },
    olive: {
      panel: '#e7d6a5', ink: '#3a2414', title: '#5b2510', muted: '#6b5038', border: '#6b4a2a',
      accent: '#f2cc15', sub: '#e7d6a5', bar: '#24261d',
      leaf: ['#7f7d3f', '#b9b46e', '#565430'], dry: '#b39a4e', rope: '#e7d6a5', knot: '#c2ae7a', pot: ['#d9ad17', '#5b2510', '#f2cc15'],
      phase: {
        dawn: { sky: ['#26271f', '#4a4a39', '#8f7f48', '#d8b44a'], glow: 'rgba(242,204,21,0.30)', sun: ['#f8e27a', '#e0b820'], cloud: '#55553f', rain: '#aba666', haze: '#ece0b4', hills: ['#6f6a3e', '#45483a', '#26281f'] },
        day: { sky: ['#5a5d45', '#85865a', '#bcb478', '#e2d396'], glow: 'rgba(250,236,170,0.40)', sun: ['#fcf2c0', '#f2d860'], cloud: '#d8d2b0', rain: '#8a8660', haze: '#f0e6c0', hills: ['#8a8248', '#6a6238', '#3f4235'] },
        dusk: { sky: ['#202219', '#3f4235', '#786d40', '#c9a32a'], glow: 'rgba(240,150,90,0.55)', sun: ['#f5d84a', '#d9b020'], cloud: '#4c4d3c', rain: '#aba666', haze: '#e7d6a5', hills: ['#6a6238', '#3f4235', '#24261d'] },
        night: { sky: ['#11120e', '#1b1c16', '#2a2a20', '#3d3a28'], glow: 'rgba(171,166,102,0.14)', sun: ['#efe8c8', '#aba666'], cloud: '#2f3025', rain: '#7a7650', haze: '#8a8660', hills: ['#3a3824', '#2a2c22', '#15160f'] }
      }
    }
  };
  var GREY = { dawn: '#5a5652', day: '#8a8682', dusk: '#4e4a47', night: '#232221' };

  function hex(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
  function mix(a, b, t) {
    var x = hex(a), y = hex(b), o = '#';
    for (var i = 0; i < 3; i++) { o += pad(Math.round(x[i] + (y[i] - x[i]) * t).toString(16), 2); }
    return o;
  }

  function paletteName() {
    if (Q.palette && PAL[Q.palette]) { return Q.palette; }
    return dayIndex(now()) % 2 === 0 ? 'earth' : 'olive';
  }

  /* ---------- time of day ---------- */

  function phaseAt(ms) {
    var idx = dayIndex(ms), s = sunFor(idx), h = local(ms).h;
    var p;
    if (ms < s.rise - 60 * MIN) { p = 'night'; }
    else if (ms < s.rise + 45 * MIN) { p = 'dawn'; }
    else if (ms < s.set - 60 * MIN) { p = 'day'; }
    else if (ms < s.set + 70 * MIN) { p = 'dusk'; }
    else { p = 'night'; }
    var part = (p === 'night' && h < 12) ? 'late' : ((p === 'dawn' || (p === 'day' && h < 12)) ? 'morning' : (p === 'day' ? 'afternoon' : 'evening'));
    var label = { night: part === 'late' ? 'LATE NIGHT' : 'NIGHT', dawn: ms < s.rise ? 'FIRST LIGHT' : 'SUNRISE', day: h < 12 ? 'MORNING' : 'AFTERNOON', dusk: ms < s.set ? 'GOLDEN HOUR' : 'DUSK' }[p];
    return { p: p, part: part, label: label, sun: s, golden: p === 'dusk' && ms < s.set };
  }

  /* ---------- current conditions (real or previewed) ---------- */

  function currentWx(ms) {
    var code = null, temp = null, isDay = true;
    var previewing = AT !== null || DEMO;
    if (WX && WX.cur && (previewing || Math.abs(ms - WX.at) < 6 * HOUR)) {
      code = WX.cur.code; temp = WX.cur.temp; isDay = !!WX.cur.isDay;
      // a newer hourly value beats the stored "current" one once we're an hour past it
      each(WX.hours, function (hr) { if (hr.t <= ms && ms - hr.t < HOUR && (previewing || ms - WX.at > HOUR)) { code = hr.code; temp = hr.temp; } });
    }
    if (Q.wx) { code = +Q.wx; }
    if (Q.temp) { temp = +Q.temp; }
    var ph = phaseAt(ms);
    isDay = ph.p === 'day' || ph.p === 'dawn' || ph.golden;
    return { code: code, temp: temp, info: code === null ? null : wxInfo(code, isDay), isDay: isDay };
  }

  /* ---------- drawing: sky and hills ---------- */

  function rng(seed) { // small repeatable random numbers
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul ? Math.imul(t ^ (t >>> 15), t | 1) : ((t ^ (t >>> 15)) * (t | 1)) >>> 0;
      t ^= t + (Math.imul ? Math.imul(t ^ (t >>> 7), t | 61) : ((t ^ (t >>> 7)) * (t | 61)) >>> 0);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var lastSceneKey = '';

  function drawScene(palName, ph, wx) {
    var P = PAL[palName], S = P.phase[ph.p];
    var cloud = wx.info ? wx.info.cloud : 0, wet = wx.info ? wx.info.wet : 0, kind = wx.info ? wx.info.kind : '';
    var key = palName + ph.p + cloud + wet + kind;
    if (key === lastSceneKey) { return; }
    lastSceneKey = key;

    var grey = cloud === 2 ? (wet ? 0.45 : 0.35) : (cloud === 1 ? 0.1 : 0);
    var sky = [];
    each(S.sky, function (c) { sky.push(mix(c, GREY[ph.p], grey)); });
    var glowPos = ph.p === 'day' ? '40% 46%' : (ph.p === 'night' ? '42% 52%' : '34% 72%');
    var glow = cloud === 2 ? 'rgba(0,0,0,0)' : S.glow;
    $('sky').style.backgroundImage = 'radial-gradient(ellipse 50% 32% at ' + glowPos + ', ' + glow + ', rgba(0,0,0,0) 70%), ' +
      'linear-gradient(180deg, ' + sky[0] + ' 0%, ' + sky[1] + ' 38%, ' + sky[2] + ' 70%, ' + sky[3] + ' 100%)';
    $('sky').style.backgroundColor = sky[0];

    // sun / moon
    var sun = $('sun').style;
    if (ph.p === 'night') {
      sun.left = '440px'; sun.top = '330px'; sun.width = sun.height = '96px';
      sun.background = 'radial-gradient(circle, ' + S.sun[0] + ' 0%, ' + S.sun[0] + ' 36%, ' + mix(S.sun[1], sky[1], 0.4) + ' 44%, rgba(0,0,0,0) 70%)';
      sun.opacity = cloud === 2 ? '0.25' : '1';
    } else if (ph.p === 'day') {
      sun.left = '330px'; sun.top = '330px'; sun.width = sun.height = '170px';
      sun.background = 'radial-gradient(circle, ' + S.sun[0] + ' 0%, ' + S.sun[1] + ' 50%, rgba(0,0,0,0) 72%)';
      sun.opacity = cloud === 2 ? '0' : (cloud === 1 ? '0.7' : '1');
    } else {
      sun.left = '250px'; sun.top = '520px'; sun.width = sun.height = '220px';
      sun.background = 'radial-gradient(circle, ' + S.sun[0] + ' 0%, ' + S.sun[1] + ' 55%, rgba(0,0,0,0) 72%)';
      sun.opacity = cloud === 2 ? '0.15' : '1';
    }

    // clouds, rain, haze, stars, hills
    var svg = '<svg width="1280" height="800" viewBox="0 0 1280 800">';
    if (ph.p === 'night' && cloud < 2) {
      var r = rng(42), stars = cloud === 1 ? 26 : 52;
      svg += '<g fill="' + S.sun[0] + '">';
      for (var i = 0; i < stars; i++) {
        var sx = r() * 1280, sy = 14 + r() * 520;
        if (sx > 800 && sy < 720) { sx = r() * 800; } // keep them out from behind the cards
        svg += '<circle cx="' + sx.toFixed(1) + '" cy="' + sy.toFixed(1) + '" r="' + (0.7 + r() * 1.1).toFixed(2) + '" opacity="' + (0.25 + r() * 0.6).toFixed(2) + '"/>';
      }
      svg += '</g>';
    }
    var clouds = [[300, 370, 150, 26], [420, 360, 110, 22], [900, 350, 160, 24]];
    if (cloud === 2) { clouds = clouds.concat([[620, 342, 180, 22], [150, 322, 140, 18], [1100, 330, 150, 20], [520, 300, 130, 14], [60, 386, 120, 18]]); }
    if (cloud > 0 || wet) {
      svg += '<g fill="' + S.cloud + '" opacity="' + (cloud === 2 ? 0.75 : 0.6) + '">';
      each(clouds, function (c) { svg += '<ellipse cx="' + c[0] + '" cy="' + c[1] + '" rx="' + c[2] + '" ry="' + c[3] + '"/>'; });
      svg += '</g>';
    } else if (ph.p !== 'night') {
      svg += '<g fill="' + S.cloud + '" opacity="0.35"><ellipse cx="900" cy="350" rx="160" ry="16"/><ellipse cx="380" cy="362" rx="120" ry="12"/></g>';
    }
    if (wet) {
      var col = kind === 'snow' ? '#f4efe6' : S.rain, rr = rng(7);
      svg += '<g stroke="' + col + '" stroke-width="1.5" stroke-linecap="round" opacity="0.5" fill="' + col + '">';
      each(clouds, function (c) {
        var step = wet === 1 ? 34 : (wet === 2 ? 24 : 16);
        for (var x = c[0] - c[2] * 0.7; x < c[0] + c[2] * 0.7; x += step) {
          var y = c[1] + c[3] - 2 + rr() * 14;
          if (kind === 'snow') { svg += '<circle cx="' + x.toFixed(0) + '" cy="' + (y + 10).toFixed(0) + '" r="2"/>'; }
          else { svg += '<line x1="' + x.toFixed(0) + '" y1="' + y.toFixed(0) + '" x2="' + (x - 10).toFixed(0) + '" y2="' + (y + 28).toFixed(0) + '"/>'; }
        }
      });
      svg += '</g>';
    }
    svg += '<g fill="none" stroke="' + S.haze + '" stroke-width="2" opacity="' + (ph.p === 'night' ? 0.18 : 0.35) + '"><path d="M40 500C120 480 200 520 280 500S440 480 520 500"/><path d="M60 530C140 510 220 550 300 530S460 510 540 530"/></g>';
    var hills = [];
    each(S.hills, function (c) { hills.push(mix(c, GREY[ph.p], grey * 0.5)); });
    svg += '<path d="M-20 630C100 560 220 550 340 590C440 622 520 610 640 580C760 550 860 580 1300 560V750H-20Z" fill="' + hills[0] + '"/>';
    svg += '<path d="M-20 670C140 620 300 630 460 660C600 686 760 650 1300 630V750H-20Z" fill="' + hills[1] + '"/>';
    svg += '<path d="M-20 710C200 680 420 700 640 710C860 720 1080 690 1300 690V750H-20Z" fill="' + hills[2] + '"/>';
    svg += '</svg>';
    $('scene').innerHTML = svg;

    // the page's colours
    var css = '.pn{background-color:' + P.panel + ';color:' + P.ink + ';border-color:' + P.border + ';box-shadow:inset 0 0 0 4px ' + P.panel + ',inset 0 0 0 5px rgba(107,74,42,0.45),6px 6px 0 rgba(30,18,24,0.45)}' +
      '.pt{color:' + P.title + '}.mu{color:' + P.muted + '}.ob{border-color:' + P.title + ';color:' + P.title + '}' +
      '#kicker,#ampm{color:' + P.accent + '}#line{color:' + P.sub + '}' +
      '#tl{background:' + P.bar + ';border-color:' + P.accent + '}.tick,.bar{background:' + P.accent + '}.tlab{color:' + P.sub + '}.evlab{color:' + P.accent + '}' +
      '#podNew{color:' + P.title + ';border-color:' + P.title + '}#soilDots i{border-color:' + P.title + '}#soilDots i.on{background:' + P.title + '}' +
      '#photo{background:linear-gradient(180deg,' + hills[0] + ',' + sky[3] + ')}';
    var st = $('themeCss');
    if (!st) { st = document.createElement('style'); st.id = 'themeCss'; document.getElementsByTagName('head')[0].appendChild(st); }
    st.innerHTML = css;

    $('dim').style.opacity = ph.p === 'night' ? '0.22' : '0';
    lastPlantKey = ''; // plant colours follow the palette
  }

  /* ---------- weather card ---------- */

  var ICONS = {
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
    moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
    partsun: '<path d="M8.5 3.2v1.6M3.2 8.5h1.6M4.8 4.8l1.1 1.1M12.2 4.8l-1.1 1.1"/><path d="M5.6 10.4a3.4 3.4 0 0 1 6.3-2.6"/><path d="M8 19a3.6 3.6 0 1 1 .8-7.1A4.6 4.6 0 0 1 17.6 13 3 3 0 0 1 17 19H8"/>',
    partmoon: '<path d="M11.8 8.8A4.6 4.6 0 0 1 6.4 3.4a4.6 4.6 0 1 0 5.4 5.4z"/><path d="M8 19a3.6 3.6 0 1 1 .8-7.1A4.6 4.6 0 0 1 17.6 13 3 3 0 0 1 17 19H8"/>',
    cloud: '<path d="M7 17a4 4 0 1 1 .9-7.9A5 5 0 0 1 17.6 11 3.5 3.5 0 0 1 17 18H7"/>',
    fog: '<path d="M7 13a4 4 0 1 1 .9-7.9A5 5 0 0 1 17.6 7 3.5 3.5 0 0 1 17 14"/><path d="M4 17h16M6 20.5h12"/>',
    rain: '<path d="M7 15a4 4 0 1 1 .9-7.9A5 5 0 0 1 17.6 9 3.5 3.5 0 0 1 17 16H7"/><path d="M9 19l-1 2M13 19l-1 2M17 19l-1 2"/>',
    storm: '<path d="M7 15a4 4 0 1 1 .9-7.9A5 5 0 0 1 17.6 9 3.5 3.5 0 0 1 17 16h-1"/><path d="M12.5 13l-2.5 4h3.5l-2 4.5"/>',
    snow: '<path d="M7 15a4 4 0 1 1 .9-7.9A5 5 0 0 1 17.6 9 3.5 3.5 0 0 1 17 16H7"/><path d="M9 19.5h.01M13 19.5h.01M17 19.5h.01M11 22h.01M15 22h.01"/>'
  };

  function moodFor(temp, info) {
    if (info && info.kind === 'storm') { return 'Stay-in weather'; }
    if (temp === null) { return ''; }
    if (temp < 32) { return 'Bundle-up weather'; }
    if (temp < 45) { return 'Coat weather'; }
    if (temp < 58) { return 'Sweater weather'; }
    if (temp < 68) { return 'Light-jacket weather'; }
    if (temp < 80) { return 'Windows-open weather'; }
    if (temp < 90) { return 'Sticky out there'; }
    return 'Stay-inside weather';
  }

  function outlook(ms, wx, ph) {
    if (!WX || !WX.hours) { return null; }
    var hrs = [];
    each(WX.hours, function (h) { if (h.t > ms - HOUR && h.t < ms + 14 * HOUR) { hrs.push(h); } });
    if (!hrs.length) { return null; }
    var wetNow = wx.info && wx.info.wet;
    var i, h, inf;
    if (wetNow) {
      for (i = 1; i < hrs.length; i++) {
        inf = wxInfo(hrs[i].code, true);
        if (!inf.wet && hrs[i].pp < 40) { return { text: wx.info.word + ' until about ' + fmtHour(hrs[i].t), soon: false }; }
      }
      return { text: wx.info.word + ' on and off for a while', soon: false };
    }
    for (i = 1; i < hrs.length; i++) {
      h = hrs[i]; inf = wxInfo(h.code, true);
      if (inf.wet || h.pp >= 55) {
        var word = inf.word || 'Rain';
        if (h.t - ms < 75 * MIN) { return { text: word + ' on the way', soon: true, word: word }; }
        return { text: word + ' from about ' + fmtHour(h.t), soon: h.t - ms < 3.5 * HOUR, word: word };
      }
    }
    var rest = ph.part === 'morning' ? 'Dry all day' : (ph.part === 'afternoon' ? 'Dry the rest of the day' : 'Dry through the night');
    return { text: rest, soon: false };
  }

  function drawWeather(ms, wx, ph) {
    if (!LOC && !DEMO) {
      $('wxCond').innerHTML = 'No town set yet';
      $('wxHiLo').innerHTML = 'Add ?lat=..&amp;lon=.. to the link';
      return;
    }
    if (!wx.info) { return; }
    var kind = wx.info.kind;
    if (!wx.isDay && kind === 'sun') { kind = 'moon'; }
    if (!wx.isDay && kind === 'partsun') { kind = 'partmoon'; }
    var P = PAL[paletteName()];
    $('wxIcon').innerHTML = '<svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="' + P.title + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICONS[kind] + '</svg>';
    $('wxTemp').innerHTML = (wx.temp === null ? '--' : Math.round(wx.temp)) + '&deg;';
    $('wxCond').innerHTML = wx.info.text;
    var today = null, idx = dayIndex(ms);
    if (WX && WX.days) { each(WX.days, function (d) { if (d.day === idx) { today = d; } }); }
    $('wxHiLo').innerHTML = today ? 'High ' + Math.round(today.max) + '&deg; &middot; Low ' + Math.round(today.min) + '&deg;' : '&nbsp;';
    var o = outlook(ms, wx, ph);
    $('wxNext').innerHTML = o ? o.text : '&nbsp;';
    $('wxMood').innerHTML = moodFor(wx.temp, wx.info);
    var stale = WX && ms - WX.at > 2 * HOUR && !DEMO && AT === null;
    if (stale) { $('wxNext').innerHTML = 'Last report ' + fmtTime(WX.at); }
  }

  /* ---------- the line under the clock, the header, the suggestion ---------- */

  var CLOSERS = {
    morning: ['Take it slow.', 'Coffee first.', 'Nothing urgent yet.'],
    afternoon: ['Plenty of day left.', 'Halfway there.', 'A good hour for a walk.'],
    evening: ['Nowhere to be tonight.', 'Lamps on soon.', 'Time to wind down.'],
    late: ['The house is quiet.', 'Everyone else is asleep.', 'Rest when you can.']
  };

  var TIPS = {
    morning: [
      'Open the blinds and let the room wake up slowly.',
      'Coffee or tea, and five minutes before the phone.',
      'Put a record on while you get ready.',
      'Make the bed. Future you will be glad.',
      'Step outside for a minute and see what the air is doing.',
      'Something warm to eat before the day gets going.',
      'Check on the pothos. Is the soil dry?',
      'Write down one thing you want from today.'
    ],
    afternoon: [
      'A short walk, even just around the block.',
      'Refill your water glass.',
      'Stretch your back and look at something far away.',
      'A snack and ten quiet minutes.',
      'Tidy one small corner of the room.',
      'Text someone you haven’t talked to in a while.',
      'Open a window if the weather’s kind.',
      'Catch up on an episode while you do chores.'
    ],
    evening: [
      'Kettle on, lamp low, and something slow playing in the background.',
      'Switch off the big light and live by lamplight.',
      'A Historically High episode and a blanket.',
      'Lay out tomorrow’s clothes, then do nothing at all.',
      'Something warm to drink and a few pages of a book.',
      'Light a candle and leave the phone in another room.',
      'Cook something simple and eat it slowly.',
      'Ten minutes of stretching on the floor.'
    ],
    late: [
      'Phone down. The internet will still be there tomorrow.',
      'A glass of water, then bed.',
      'Turn the lamps off one by one.',
      'Rain sounds and lights out.',
      'Can’t sleep? Read something boring.',
      'Let the room go quiet.'
    ],
    wet: [
      'Rain’s on. Good night for a blanket and a long episode.',
      'Crack the window an inch and listen to the rain.',
      'Leave the umbrella by the door.'
    ],
    hot: ['Close the blinds and keep the room cool.', 'Something cold to drink.'],
    cold: ['Thick socks and something warm to drink.', 'An extra blanket on the bed tonight.']
  };

  function lineFor(ms, ph, wx, o) {
    var lead = { dawn: 'Daybreak', day: ph.part === 'morning' ? 'Morning' : 'Afternoon', dusk: ph.golden ? 'Golden hour' : 'Dusk', night: ph.part === 'late' ? 'Late night' : 'Evening' }[ph.p];
    var cond = '';
    var inf = wx.info;
    if (inf && inf.wet) {
      cond = inf.kind === 'storm' ? 'and thunder close by' : (inf.kind === 'snow' ? 'and snow falling' : (inf.wet === 1 ? 'and a soft rain' : (inf.wet === 2 ? 'and a steady rain' : 'and a heavy rain')));
    } else if (o && o.soon) {
      cond = o.word === 'Storms' ? 'then storms' : (o.word === 'Snow' ? 'then snow' : 'then a soft rain');
    } else if (inf) {
      if (inf.kind === 'fog') { cond = 'and a low fog'; }
      else if (inf.cloud === 2) { cond = 'grey and quiet'; }
      else if (inf.cloud === 1) { cond = 'a few clouds drifting'; }
      else if (ph.p === 'night') { cond = 'clear and still'; }
      else if (ph.p === 'dusk' || ph.p === 'dawn') { cond = 'clear and going gold'; }
      else { cond = 'clear and bright'; }
    }
    var cl = CLOSERS[ph.part], pick = cl[(dayIndex(ms) + local(ms).h) % cl.length];
    return lead + (cond ? ', ' + cond : '') + '. ' + pick;
  }

  function tipFor(ms, ph, wx, o) {
    var list = TIPS[ph.part].slice(0);
    if ((wx.info && wx.info.wet) || (o && o.soon)) { list = list.concat(TIPS.wet, TIPS.wet); }
    if (wx.temp !== null && wx.temp >= 86) { list = list.concat(TIPS.hot); }
    if (wx.temp !== null && wx.temp <= 42) { list = list.concat(TIPS.cold); }
    return list[(dayIndex(ms) * 7 + local(ms).h) % list.length];
  }

  /* ---------- timeline along the bottom ---------- */

  function drawTimeline(ms, ph) {
    var t0 = Math.floor(ms / HOUR) * HOUR - 3 * HOUR; // hours line up with whole hours in every US time zone
    var x0 = 64, px = 144;
    function X(t) { return x0 + (t - t0) / HOUR * px; }
    var html = '<span style="left:64px;width:1152px;top:26px;height:1px;opacity:0.5" class="bar"></span>';
    var nx = X(ms);
    html += '<span style="left:64px;width:' + Math.round(nx - 64) + 'px;top:25px;height:3px" class="bar"></span>';
    for (var i = 0; i <= 8; i++) {
      var t = t0 + i * HOUR, x = Math.round(X(t));
      html += '<span class="tick" style="left:' + x + 'px"></span><span class="tlab" style="left:' + (x - 50) + 'px">' + fmtHour(t) + '</span>';
    }
    var idx = dayIndex(ms), ev = [];
    for (var d = idx - 1; d <= idx + 1; d++) {
      var s = sunFor(d);
      ev.push({ t: s.rise, name: 'SUNRISE' }, { t: s.set, name: 'SUNSET' });
    }
    each(ev, function (e) {
      if (e.t < t0 || e.t > t0 + 8 * HOUR) { return; }
      var ex = Math.round(X(e.t));
      html += '<span class="bar" style="left:' + (ex - 4) + 'px;top:22px;width:9px;height:9px;border-radius:5px"></span>';
      if (Math.abs(ex - nx) > 215) {
        html += '<span class="evlab lb" style="left:' + clamp(ex - 90, 0, 1100) + 'px">' + e.name + ' ' + fmtTime(e.t, false) + '</span>';
      }
    });
    html += '<span style="left:' + Math.round(nx - 6) + 'px;top:20px;width:13px;height:13px;border-radius:7px;background:#f6e6c8;box-shadow:0 0 0 4px rgba(107,74,42,0.35)"></span>';
    html += '<span class="evlab lb" style="left:' + clamp(Math.round(nx - 120), 0, 1040) + 'px;top:4px;width:240px">NOW ' + fmtTime(ms, false) + ' &middot; ' + ph.label + '</span>';
    $('tl').innerHTML = html;
  }

  /* ---------- podcast ---------- */

  var FEEDS = store.get('feeds', null);

  function takeFeeds(j) {
    if (j && j.podcasts) { FEEDS = j; store.set('feeds', j); }
  }

  function fmtDur(sec) {
    if (!sec) { return ''; }
    var m = Math.round(sec / 60);
    if (m < 60) { return m + ' min'; }
    return Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  }

  function drawPodcast(ms) {
    var pod = FEEDS && FEEDS.podcasts && FEEDS.podcasts[0];
    var P = PAL[paletteName()];
    if (!pod || !pod.episodes || !pod.episodes.length) {
      $('podTitle').innerHTML = 'Waiting on the newest episode';
      return;
    }
    $('podLabel').innerHTML = 'NO. 002 &middot; ' + esc(pod.name.toUpperCase());
    var ep = pod.episodes[0], t = Date.parse(ep.date), L = local(t);
    $('podTitle').innerHTML = esc(ep.title);
    var age = ms - t;
    var when = age < DAY && dayIndex(t) === dayIndex(ms) ? 'Out today' : (dayIndex(ms) - dayIndex(t) === 1 ? 'Out yesterday' : 'Out ' + DAYS[L.dow] + ', ' + MONTHS[L.mo].substr(0, 3) + ' ' + L.d);
    $('podMeta').innerHTML = when + (ep.duration ? ' &middot; ' + fmtDur(ep.duration) : '');
    $('podNew').style.display = age < 7 * DAY ? 'block' : 'none';

    // when's the next one? (the show says every Wednesday)
    var rd = typeof pod.releaseDay === 'number' ? pod.releaseDay : -1, foot = '', frac = 0;
    if (rd >= 0) {
      var d = dayIndex(t) + 1;
      while (local(dayStart(d) + 12 * HOUR).dow !== rd) { d++; }
      var due = dayStart(d), today = dayIndex(ms);
      frac = clamp((ms - t) / (due + 12 * HOUR - t), 0, 1);
      if (today === d) { foot = 'New episode due today'; }
      else if (today > d) { foot = 'Next one is running a little late'; frac = 1; }
      else if (d - today === 1) { foot = 'Next one tomorrow'; }
      else { var dl = local(due + 12 * HOUR); foot = 'Next one ' + DAYS[dl.dow] + ', ' + MONTHS[dl.mo].substr(0, 3) + ' ' + dl.d; }
    }
    if (pod.episodes[1]) { foot += (foot ? ' &middot; ' : '') + 'before: ' + esc(pod.episodes[1].title); }
    $('podFoot').innerHTML = foot || '&nbsp;';

    // the record groove: fills up as the week runs toward the next episode
    var r = rng(hash(ep.title)), bars = 46, done = Math.round(frac * bars), svg = '<svg width="360" height="30" viewBox="0 0 360 30">';
    for (var i = 0; i < bars; i++) {
      var h = 8 + Math.round(r() * 20);
      svg += '<rect x="' + (i * 8 - 0) + '" y="' + ((30 - h) / 2) + '" width="4" height="' + h + '" rx="2" fill="' + (i < done ? P.title : 'rgba(58,36,20,0.2)') + '"/>';
    }
    $('podWave').innerHTML = svg + '</svg>';
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h; }

  /* ---------- the hanging plant ---------- */

  var MAX_LEAVES = 80;
  var plant = store.get('plant', null);
  var lastPlantKey = '';
  var waterFlash = 0;

  function plantInit(ms) {
    if (!plant || typeof plant.leaves !== 'number') {
      plant = { born: dayIndex(ms), leaves: 8, watered: ms, grownTo: dayIndex(ms) };
      store.set('plant', plant);
    }
    if (Q.plant === 'reset') { plant = { born: dayIndex(ms), leaves: 8, watered: ms, grownTo: dayIndex(ms) }; store.set('plant', plant); }
  }

  function plantGrow(ms) {
    var today = dayIndex(ms), steps = 0, changed = false;
    while (plant.grownTo < today && steps < 400) {
      plant.grownTo++; steps++;
      var dry = (dayStart(plant.grownTo) - plant.watered) / DAY;
      if (dry <= 3.5) { if (plant.leaves < MAX_LEAVES) { plant.leaves++; } }
      else if (dry > 7 && plant.leaves > 3) { plant.leaves--; }
      changed = true;
    }
    if (changed) { store.set('plant', plant); }
  }

  function soil(ms) {
    var d = Q.dry ? +Q.dry : (ms - plant.watered) / DAY; // &dry=5 previews a thirsty plant
    if (d < 1) { return { dots: 5, word: 'damp', d: d }; }
    if (d < 2) { return { dots: 4, word: 'just right', d: d }; }
    if (d < 3) { return { dots: 3, word: 'drying out', d: d }; }
    if (d < 4.5) { return { dots: 2, word: 'thirsty', d: d }; }
    if (d < 7) { return { dots: 1, word: 'very thirsty', d: d }; }
    return { dots: 0, word: 'parched', d: d };
  }

  // a heart-shaped pothos leaf, tip pointing along +x
  var LEAF = 'M0 0C3 -7 11 -9 17 -2C19 0 19 0 21 0C19 0 19 0 17 2C11 9 3 7 0 0Z';

  function leafSvg(x, y, ang, sc, fill, vein) {
    return '<g transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + ang.toFixed(1) + ') scale(' + sc.toFixed(2) + ')">' +
      '<path d="' + LEAF + '" fill="' + fill + '"/><path d="M1 0H15" stroke="' + vein + '" stroke-width="1" fill="none" opacity="0.7"/></g>';
  }

  var VINE_ORDER = [0, 1, 2, 0, 1, 2, 3, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 5];
  var VINES = [ // start x on the rim, which way it leans, how wavy
    { x: -30, dir: -1, sway: 16 }, { x: 26, dir: 1, sway: 14 }, { x: -8, dir: -1, sway: 9 },
    { x: 12, dir: 1, sway: 12 }, { x: -40, dir: -1, sway: 22 }, { x: 38, dir: 1, sway: 20 }
  ];

  function drawPlant(ms) {
    var palName = paletteName(), P = PAL[palName], so = soil(ms);
    var droop = clamp((so.d - 3) / 4, 0, 1);
    var key = palName + plant.leaves + (Q.leaves || '') + so.dots + Math.round(droop * 10) + (waterFlash > ms ? 'w' : '');
    if (key === lastPlantKey) { return; }
    lastPlantKey = key;

    var cx = 140, rimY = 152;
    var leafCol = mix(P.leaf[0], P.dry, droop * 0.65), leafDark = mix(P.leaf[2], P.dry, droop * 0.5), vein = mix(P.leaf[1], P.dry, droop * 0.4);
    var s = '<svg width="260" height="470" viewBox="0 0 260 470">';

    // macrame hanger
    var rp = 'stroke="' + P.rope + '" stroke-width="2.2" fill="none" stroke-linecap="round"';
    s += '<path d="M140 -4V22" ' + rp + '/>';
    s += '<circle cx="140" cy="8" r="6" fill="none" stroke="' + P.knot + '" stroke-width="2.5"/>';
    s += '<rect x="135" y="20" width="10" height="16" rx="3" fill="' + P.knot + '"/>';
    s += '<path d="M138 36L106 84M140 36L128 84M140 36L152 84M142 36L174 84" ' + rp + '/>';
    s += '<path d="M106 84L118 116L104 148M128 84L118 116L132 148M152 84L162 116L148 148M174 84L162 116L176 148" ' + rp + '/>';
    each([[106, 84], [128, 84], [152, 84], [174, 84], [118, 116], [162, 116]], function (k) { s += '<circle cx="' + k[0] + '" cy="' + k[1] + '" r="3.6" fill="' + P.knot + '"/>'; });
    // tassel under the pot
    s += '<circle cx="140" cy="203" r="5" fill="' + P.knot + '"/>';
    s += '<path d="M140 206L132 238M140 206L137 240M140 206L143 240M140 206L148 238M140 206L140 242" ' + rp + ' stroke-width="1.6"/>';

    // vines first, so the pot sits on top of where they start
    var nLeaves = Q.leaves ? clamp(+Q.leaves, 3, MAX_LEAVES) : plant.leaves; // &leaves=40 previews an older plant
    var counts = [0, 0, 0, 0, 0, 0], crown = Math.min(6, 3 + Math.floor(nLeaves / 10));
    var vineLeaves = nLeaves - crown, assign = [];
    for (var i = 0; i < vineLeaves; i++) { var v = VINE_ORDER[i % VINE_ORDER.length]; assign.push({ v: v, k: counts[v] }); counts[v]++; }
    var leaves = '';
    each(VINES, function (V, vi) {
      if (!counts[vi]) { return; }
      var len = Math.min(300, 30 + counts[vi] * 19);
      var sx = cx + V.x, sy = rimY + 6, sway = V.sway * (1 - droop * 0.6);
      var c1x = sx + V.dir * (sway + 10), c1y = sy + len * 0.35, ex = sx + V.dir * (sway * 0.4), ey = sy + len;
      s += '<path d="M' + sx + ' ' + sy + 'Q' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1) + '" stroke="' + leafDark + '" stroke-width="1.6" fill="none"/>';
      V.geom = { sx: sx, sy: sy, c1x: c1x, c1y: c1y, ex: ex, ey: ey, n: counts[vi] };
    });
    each(assign, function (a, i) {
      var g = VINES[a.v].geom, t = (a.k + 0.7) / (g.n + 0.4), u = 1 - t;
      var x = u * u * g.sx + 2 * u * t * g.c1x + t * t * g.ex, y = u * u * g.sy + 2 * u * t * g.c1y + t * t * g.ey;
      var r = rng(i * 977 + 13), side = (a.k % 2 === 0 ? 1 : -1);
      var ang = 90 - side * (38 + r() * 24) + droop * side * 24;
      var sc = (1.45 - t * 0.5) * (0.9 + r() * 0.25);
      var col = r() < 0.3 ? mix(leafCol, P.leaf[1], 0.35) : leafCol;
      leaves += leafSvg(x, y, ang, sc, col, vein);
    });
    s += leaves;

    // pot
    s += '<path d="M98 156C101 194 120 200 140 200C160 200 179 194 182 156Z" fill="' + P.pot[0] + '"/>';
    s += '<path d="M104 172C112 192 126 196 140 196" stroke="' + P.pot[2] + '" stroke-width="3" fill="none" opacity="0.55" stroke-linecap="round"/>';
    s += '<rect x="94" y="146" width="92" height="13" rx="4" fill="' + P.pot[1] + '"/>';

    // leaves sitting up in the pot
    var cr = rng(99);
    for (var j = 0; j < crown; j++) {
      var a = -150 + (120 * (j + 0.5) / crown) + (cr() * 14 - 7) + droop * (j < crown / 2 ? -1 : 1) * 30;
      var bx = cx - 26 + 52 * (j + 0.5) / crown;
      s += leafSvg(bx, rimY - 2, a + droop * 20, 1.5 + cr() * 0.25, j % 2 ? leafCol : mix(leafCol, P.leaf[1], 0.25), vein);
    }

    // a few drops right after watering
    if (waterFlash > ms) {
      s += '<g fill="#cfe3e8" opacity="0.85"><path d="M120 214q3 6 0 8q-3 -2 0 -8z"/><path d="M152 222q3 6 0 8q-3 -2 0 -8z"/><path d="M136 232q3 6 0 8q-3 -2 0 -8z"/></g>';
    }
    s += '</svg>';
    $('plant').innerHTML = s;
  }

  function drawPlantCard(ms) {
    var so = soil(ms), dots = '';
    for (var i = 0; i < 5; i++) { dots += '<i' + (i < so.dots ? ' class="on"' : '') + '></i>'; }
    $('soilDots').innerHTML = dots;
    $('soilWord').innerHTML = so.word;
    var days = Math.max(1, dayIndex(ms) - plant.born + 1);
    $('plantAge').innerHTML = 'Day ' + days + ' in your care &middot; ' + plant.leaves + ' leaves';
    var wd = dayIndex(ms) - dayIndex(plant.watered), when;
    if (ms - plant.watered < 10 * MIN) { when = 'Watered just now'; }
    else if (wd === 0) { when = 'Watered today, ' + fmtTime(plant.watered); }
    else if (wd === 1) { when = 'Watered yesterday'; }
    else { when = 'Watered ' + wd + ' days ago'; }
    if (!btnBusy) { $('watered').innerHTML = when; }
  }

  var btnBusy = 0;
  function water() {
    var ms = now(), so = soil(ms), btn = $('waterBtn');
    if (btnBusy) { return; }
    if (so.d < 0.5) {
      btn.innerHTML = 'Still damp';
      $('watered').innerHTML = 'Too soon. Try again tomorrow.';
    } else {
      plant.watered = ms; store.set('plant', plant);
      waterFlash = ms + 4000;
      btn.innerHTML = 'Glug, glug';
      $('watered').innerHTML = 'That hit the spot.';
    }
    btnBusy = 1;
    lastPlantKey = '';
    drawPlant(ms);
    drawPlantCard(ms);
    setTimeout(function () { btnBusy = 0; btn.innerHTML = 'Water it'; lastPlantKey = ''; render(); }, 4200);
  }

  /* ---------- little drawings for the photo box (170 x 160) ---------- */

  var CREAM = '#f6eedc', INK = '#2e2219';

  var PICS = {
    record: { cap: 'Record player', when: 'evening late', draw: function (c) {
      return bg(c.green) +
        '<rect x="22" y="66" width="126" height="62" rx="6" fill="' + c.rust + '"/><rect x="22" y="120" width="126" height="8" rx="3" fill="' + INK + '" opacity="0.35"/>' +
        '<circle cx="72" cy="95" r="27" fill="' + INK + '"/><circle cx="72" cy="95" r="20" fill="none" stroke="#5a4a40" stroke-width="1"/><circle cx="72" cy="95" r="14" fill="none" stroke="#5a4a40" stroke-width="1"/>' +
        '<circle cx="72" cy="95" r="8" fill="' + c.gold + '"/><circle cx="72" cy="95" r="1.6" fill="' + INK + '"/>' +
        '<circle cx="128" cy="78" r="6" fill="' + CREAM + '"/><path d="M128 78L118 104L96 106" stroke="' + CREAM + '" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<circle cx="131" cy="112" r="3.5" fill="' + CREAM + '"/><circle cx="141" cy="112" r="3.5" fill="' + CREAM + '"/>' + notes(c);
    } },
    lava: { cap: 'Lava lamp, amber', when: 'evening late', draw: function (c) {
      return bg(c.dark) + '<circle cx="85" cy="72" r="46" fill="' + c.gold + '" opacity="0.18"/>' +
        '<path d="M76 40L94 40L104 108L66 108Z" fill="' + c.gold + '" opacity="0.9"/>' +
        '<ellipse cx="84" cy="58" rx="6" ry="8" fill="' + c.rust + '"/><ellipse cx="90" cy="82" rx="8" ry="10" fill="' + c.rust + '"/><ellipse cx="78" cy="98" rx="9" ry="6" fill="' + c.rust + '"/>' +
        '<path d="M78 26L92 26L95 40L75 40Z" fill="' + c.rust + '"/><path d="M66 108L104 108L112 136L58 136Z" fill="' + c.rust + '"/><rect x="58" y="134" width="54" height="5" rx="2" fill="' + INK + '" opacity="0.5"/>';
    } },
    tea: { cap: 'Tea, steeped long', when: 'morning late afternoon', draw: function (c) {
      return bg(c.gold) +
        '<path d="M70 44C64 36 76 32 70 24M86 44C80 36 92 32 86 24M102 44C96 36 108 32 102 24" stroke="' + CREAM + '" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.85"/>' +
        '<ellipse cx="86" cy="122" rx="56" ry="12" fill="' + CREAM + '"/><ellipse cx="86" cy="120" rx="40" ry="7" fill="' + INK + '" opacity="0.12"/>' +
        '<path d="M50 60H122C122 98 108 118 86 118C64 118 50 98 50 60Z" fill="' + CREAM + '"/>' +
        '<path d="M121 70C138 68 140 92 116 96" stroke="' + CREAM + '" stroke-width="6" fill="none" stroke-linecap="round"/>' +
        '<ellipse cx="86" cy="61" rx="36" ry="6" fill="' + c.rust + '"/><path d="M60 82H112" stroke="' + c.green + '" stroke-width="4"/>';
    } },
    cassette: { cap: 'Mixtape, side B', when: 'morning afternoon evening', draw: function (c) {
      return bg(c.rust) +
        '<g transform="rotate(-6 85 80)"><rect x="25" y="44" width="120" height="76" rx="7" fill="' + CREAM + '"/>' +
        '<rect x="34" y="52" width="102" height="24" rx="3" fill="' + c.gold + '"/><path d="M40 64H98" stroke="' + INK + '" stroke-width="1.5" opacity="0.5"/>' +
        '<rect x="50" y="82" width="70" height="22" rx="11" fill="' + INK + '"/>' +
        '<circle cx="63" cy="93" r="7" fill="' + CREAM + '"/><circle cx="107" cy="93" r="7" fill="' + CREAM + '"/>' +
        '<circle cx="63" cy="93" r="2.5" fill="' + INK + '"/><circle cx="107" cy="93" r="2.5" fill="' + INK + '"/>' +
        '<path d="M48 120L56 108H114L122 120Z" fill="' + INK + '" opacity="0.18"/></g>';
    } },
    mushrooms: { cap: 'Field mushrooms', when: 'morning afternoon', draw: function (c) {
      var cap = function (x, y, r, col) {
        return '<rect x="' + (x - r * 0.28) + '" y="' + y + '" width="' + (r * 0.56) + '" height="' + (128 - y) + '" rx="4" fill="' + CREAM + '"/>' +
          '<path d="M' + (x - r) + ' ' + (y + 4) + 'C' + (x - r) + ' ' + (y - r * 1.1) + ' ' + (x + r) + ' ' + (y - r * 1.1) + ' ' + (x + r) + ' ' + (y + 4) + 'Z" fill="' + col + '"/>' +
          '<circle cx="' + (x - r * 0.4) + '" cy="' + (y - r * 0.35) + '" r="' + (r * 0.13) + '" fill="' + CREAM + '"/><circle cx="' + (x + r * 0.3) + '" cy="' + (y - r * 0.5) + '" r="' + (r * 0.1) + '" fill="' + CREAM + '"/>';
      };
      return bg(c.green) + cap(56, 86, 26, c.rust) + cap(112, 98, 18, c.gold) + cap(88, 108, 12, c.rust) +
        '<path d="M0 128H170V160H0Z" fill="' + c.dark + '" opacity="0.35"/><path d="M30 128l4-10 3 10M132 128l3-9 4 9M150 128l3-12 3 12" stroke="' + c.light + '" stroke-width="2" fill="none"/>';
    } },
    moon: { cap: 'The moon, waning', when: 'late evening', draw: function (c) {
      var s = bg(c.night) + stars(c, 12);
      s += '<circle cx="96" cy="58" r="30" fill="' + CREAM + '"/><circle cx="110" cy="50" r="27" fill="' + c.night + '"/>';
      s += '<path d="M0 112H170V160H0Z" fill="' + c.dark + '"/>';
      s += '<path d="M60 120H118M70 130H108M80 140H98" stroke="' + CREAM + '" stroke-width="2.5" stroke-linecap="round" opacity="0.7"/>';
      return s;
    } },
    planet: { cap: 'Ringed planet', when: 'late evening', draw: function (c) {
      return bg(c.night) + stars(c, 16) +
        '<ellipse cx="85" cy="82" rx="64" ry="15" fill="none" stroke="' + CREAM + '" stroke-width="5" transform="rotate(-14 85 82)" opacity="0.55"/>' +
        '<circle cx="85" cy="82" r="32" fill="' + c.gold + '"/><path d="M57 70C70 74 100 74 114 68M55 86C72 92 98 92 115 84" stroke="' + c.rust + '" stroke-width="4" fill="none" opacity="0.6"/>' +
        '<path d="M22 98A64 15 -14 0 0 148 66" stroke="' + CREAM + '" stroke-width="5" fill="none" opacity="0.9"/>';
    } },
    tv: { cap: 'Television set', when: 'evening afternoon', draw: function (c) {
      return bg(c.gold) +
        '<path d="M70 50L54 26M100 50L118 22" stroke="' + INK + '" stroke-width="2.5" stroke-linecap="round"/>' +
        '<rect x="26" y="48" width="118" height="80" rx="12" fill="' + c.rust + '"/>' +
        '<rect x="36" y="58" width="78" height="60" rx="14" fill="' + c.dark + '"/>' +
        '<circle cx="64" cy="98" r="13" fill="' + c.gold + '" opacity="0.8"/><path d="M36 104C52 94 70 96 84 102C98 108 106 102 114 98V118H36Z" fill="' + c.green + '"/>' +
        '<circle cx="129" cy="70" r="6" fill="' + CREAM + '"/><circle cx="129" cy="90" r="6" fill="' + CREAM + '"/><path d="M122 106H136M122 112H136" stroke="' + CREAM + '" stroke-width="2"/>' +
        '<path d="M40 128L36 138M130 128L134 138" stroke="' + INK + '" stroke-width="4" stroke-linecap="round"/>';
    } },
    sunrise: { cap: 'Sunrise, somewhere', when: 'morning afternoon', draw: function (c) {
      return bg(c.sky) +
        '<circle cx="85" cy="104" r="50" fill="' + c.gold + '"/>' +
        '<path d="M30 86H140M30 96H140M30 104H140" stroke="' + c.sky + '" stroke-width="' + 3 + '"/>' +
        '<path d="M0 112C40 96 80 100 120 108C140 112 158 108 170 104V160H0Z" fill="' + c.green + '"/>' +
        '<path d="M0 130C50 118 110 126 170 120V160H0Z" fill="' + c.dark + '" opacity="0.6"/>';
    } },
    phone: { cap: 'Telephone, rotary', when: 'afternoon morning', draw: function (c) {
      var holes = '';
      for (var i = 0; i < 10; i++) {
        var a = (-60 + i * 28) * rad;
        holes += '<circle cx="' + (85 + Math.cos(a) * 19).toFixed(1) + '" cy="' + (98 + Math.sin(a) * 19).toFixed(1) + '" r="4.2" fill="' + c.rust + '"/>';
      }
      return bg(c.green) +
        '<path d="M34 128L46 76H124L136 128Z" fill="' + c.rust + '"/>' +
        '<path d="M30 70C30 52 46 46 56 56L60 64H110L114 56C124 46 140 52 140 70C140 76 132 78 126 74L120 66H50L44 74C38 78 30 76 30 70Z" fill="' + INK + '"/>' +
        '<circle cx="85" cy="98" r="27" fill="' + CREAM + '"/>' + holes + '<circle cx="85" cy="98" r="8" fill="' + c.gold + '"/>';
    } },
    umbrella: { cap: 'Take an umbrella', when: 'wet', draw: function (c) {
      var rain = '';
      for (var i = 0; i < 9; i++) { rain += '<path d="M' + (12 + i * 19) + ' ' + (10 + (i % 3) * 9) + 'l-5 14" stroke="' + CREAM + '" stroke-width="2" stroke-linecap="round" opacity="0.6"/>'; }
      return bg(c.storm) + rain +
        '<path d="M30 82C30 46 140 46 140 82C132 74 122 74 112 82C104 74 94 74 85 82C76 74 66 74 58 82C48 74 38 74 30 82Z" fill="' + c.rust + '"/>' +
        '<path d="M85 46V40" stroke="' + INK + '" stroke-width="3"/><path d="M85 82V128C85 138 72 138 72 128" stroke="' + INK + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
    } },
    candle: { cap: 'Candle, unscented', when: 'late', draw: function (c) {
      return bg(c.dark) + '<circle cx="85" cy="58" r="44" fill="' + c.gold + '" opacity="0.14"/><circle cx="85" cy="58" r="24" fill="' + c.gold + '" opacity="0.16"/>' +
        '<path d="M85 40C78 50 78 62 85 66C92 62 92 50 85 40Z" fill="' + c.gold + '"/><path d="M85 52C82 57 82 62 85 64C88 62 88 57 85 52Z" fill="' + CREAM + '"/>' +
        '<path d="M85 66V72" stroke="' + INK + '" stroke-width="2"/>' +
        '<rect x="70" y="72" width="30" height="58" rx="3" fill="' + CREAM + '"/><path d="M70 80C76 84 80 78 84 86V92" stroke="' + c.light + '" stroke-width="3" fill="none" opacity="0.6"/>' +
        '<ellipse cx="85" cy="132" rx="30" ry="6" fill="' + c.rust + '"/>';
    } }
  };

  function bg(col) { return '<rect width="170" height="160" fill="' + col + '"/>'; }
  function stars(c, n) {
    var r = rng(n * 31), s = '';
    for (var i = 0; i < n; i++) { s += '<circle cx="' + (r() * 170).toFixed(0) + '" cy="' + (r() * 100).toFixed(0) + '" r="' + (0.8 + r()).toFixed(1) + '" fill="' + CREAM + '" opacity="0.7"/>'; }
    return s;
  }
  function notes(c) {
    return '<g fill="' + CREAM + '" opacity="0.8"><circle cx="120" cy="44" r="4"/><path d="M123 44V28L130 31" stroke="' + CREAM + '" stroke-width="2" fill="none"/>' +
      '<circle cx="140" cy="36" r="3.4"/><path d="M142.6 36V22" stroke="' + CREAM + '" stroke-width="2"/></g>';
  }

  var lastPhotoKey = '';
  function drawPhoto(ms, ph, wx) {
    var palName = paletteName(), P = PAL[palName];
    var wet = (wx.info && wx.info.wet) ? 1 : 0;
    var names = [];
    for (var k in PICS) { if (PICS.hasOwnProperty(k) && (' ' + PICS[k].when + ' ').indexOf(' ' + ph.part + ' ') >= 0) { names.push(k); } }
    if (wet) { names.push('umbrella', 'umbrella'); }
    var slot = Math.floor(dayIndex(ms) * 24 / 3) + Math.floor(local(ms).h / 3); // a new drawing every 3 hours
    var name = Q.pic && PICS[Q.pic] ? Q.pic : names[slot % names.length];
    var key = palName + name + slot;
    if (key === lastPhotoKey) { return; }
    lastPhotoKey = key;
    var c = { rust: P.title, green: P.leaf[0], light: P.leaf[1], gold: palName === 'olive' ? '#f2cc15' : '#d8a878',
      dark: P.bar, night: P.phase.night.sky[1], sky: P.phase.day.sky[2], storm: mix(P.phase.dusk.sky[1], '#6b6862', 0.4) };
    $('photo').innerHTML = '<svg width="170" height="160" viewBox="0 0 170 160">' + PICS[name].draw(c) + '</svg>';
    var L = local(ms), doy = dayIndex(ms) - dayIndex(Date.UTC(L.y, 0, 1, 12)) + 1;
    $('figcap').innerHTML = 'Fig. ' + doy + '. ' + PICS[name].cap;
  }

  /* ---------- putting it together ---------- */

  function render() {
    var ms = now(), L = local(ms), ph = phaseAt(ms), wx = currentWx(ms), pal = paletteName();
    var o = outlook(ms, wx, ph);

    drawScene(pal, ph, wx);

    var h12 = L.h % 12; if (h12 === 0) { h12 = 12; }
    $('hm').innerHTML = h12 + ':' + pad(L.mi, 2);
    $('ampm').innerHTML = L.h < 12 ? 'AM' : 'PM';
    var partName = { morning: 'MORNING', afternoon: 'AFTERNOON', evening: 'EVENING', late: 'LATE-NIGHT' }[ph.part];
    $('kicker').innerHTML = 'THE ' + partName + ' CATALOG &middot; ' + DAYS[L.dow].toUpperCase() + ', ' + MONTHS[L.mo].toUpperCase() + ' ' + L.d;
    $('line').innerHTML = lineFor(ms, ph, wx, o);
    document.title = 'The ' + partName.charAt(0) + partName.substr(1).toLowerCase() + ' Catalog';

    drawPhoto(ms, ph, wx);
    var evening = ph.part === 'evening' || ph.part === 'late';

    $('tipLabel').innerHTML = evening ? 'TONIGHT&rsquo;S SUGGESTION' : (ph.part === 'morning' ? 'THIS MORNING&rsquo;S SUGGESTION' : 'THIS AFTERNOON&rsquo;S SUGGESTION');
    $('tipText').innerHTML = tipFor(ms, ph, wx, o);

    drawWeather(ms, wx, ph);
    drawTimeline(ms, ph);
    drawPodcast(ms);
    plantGrow(ms);
    drawPlant(ms);
    drawPlantCard(ms);
  }

  /* ---------- fetching ---------- */

  function getJSON(url, ok, fail) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.timeout = 20000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) { return; }
      if (x.status >= 200 && x.status < 300) {
        var d = null;
        try { d = JSON.parse(x.responseText); } catch (e) { if (fail) { fail(e); } return; }
        ok(d);
      } else if (fail) { fail(x.status); }
    };
    x.send();
  }

  function loadWeather() {
    if (DEMO && DEMO.weather) { takeWeather(DEMO.weather); render(); return; }
    if (!LOC) { return; }
    getJSON(wxUrl(), function (j) { takeWeather(j); render(); }, function () { /* keep the last report */ });
  }
  function loadFeeds() {
    if (DEMO && DEMO.feeds) { takeFeeds(DEMO.feeds); render(); return; }
    getJSON('data/feeds.json?t=' + Math.floor(new Date().getTime() / 600000), function (j) { takeFeeds(j); render(); });
  }

  /* ---------- fit the 1280x800 page to whatever screen it's on ---------- */

  function fit() {
    var w = window.innerWidth || document.documentElement.clientWidth, h = window.innerHeight || document.documentElement.clientHeight;
    h -= (window.RD_RESERVE || 0); // room kept free under the page (used by the preview controls)
    var sc = Math.min(w / W, h / H), st = $('stage').style;
    st.webkitTransform = st.transform = 'scale(' + sc + ')';
    st.left = Math.round((w - W * sc) / 2) + 'px';
    st.top = window.RD_ALIGN_TOP ? '0px' : Math.round((h - H * sc) / 2) + 'px';
  }

  /* ---------- all-lowercase option (&case=lower) ---------- */

  function applyCase() { $('stage').className = Q['case'] === 'lower' ? 'lower' : ''; }

  /* ---------- hooks for the preview page ---------- */

  window.roomDashboard = {
    set: function (o) {
      for (var k in o) {
        if (!o.hasOwnProperty(k)) { continue; }
        if (o[k] === null || o[k] === '') { delete Q[k]; } else { Q[k] = String(o[k]); }
      }
      setAt(Q.at); applyCase();
      lastSceneKey = ''; lastPlantKey = ''; lastPhotoKey = '';
      render();
    },
    weather: function (j) { takeWeather(j); lastSceneKey = ''; render(); },
    fit: function () { fit(); }
  };

  /* ---------- start ---------- */

  var started = new Date().getTime();
  fit();
  window.addEventListener('resize', fit);
  plantInit(now());
  applyCase();
  render();
  loadWeather();
  loadFeeds();

  $('waterBtn').addEventListener('click', water);
  $('plantHit').addEventListener('click', water);

  function everyMinute() {
    render();
    var t = new Date().getTime();
    if (t - started > 4 * HOUR && local(now()).mi === 3) { window.location.reload(); return; } // pick up any changes to the page
    setTimeout(everyMinute, MIN - (t % MIN) + 250);
  }
  setTimeout(everyMinute, MIN - (new Date().getTime() % MIN) + 250);
  setInterval(loadWeather, 15 * MIN);
  setInterval(loadFeeds, 30 * MIN);
})();
