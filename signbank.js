// NMG Tolk – gebaren opzoeken in NGT Signbank (Radboud Universiteit & UvA, licentie CC BY 4.0)
// Draait volledig in de browser: Signbank staat verzoeken van andere websites toe.
(function () {
  const SB = 'https://signbank.cls.ru.nl';
  const CACHE_KEY = 'nmg-sb-cache-v1';

  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch {}
  let saveTimer;
  function saveCache() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); }
      catch { cache = {}; localStorage.removeItem(CACHE_KEY); }   // opslag vol: opnieuw beginnen
    }, 800);
  }

  /* ---------- Nederlandse woordvormen → mogelijke grondvormen ---------- */
  const V = 'aeiou';
  function infinitives(s) {
    // stam (loop, werk, zit, geef, lees) → infinitief (lopen, werken, zitten, geven, lezen)
    const out = [], last = s.slice(-1), prev2 = s.slice(-3, -1);
    let soft = s;
    if (last === 'f') soft = s.slice(0, -1) + 'v';
    if (last === 's') soft = s.slice(0, -1) + 'z';
    if (/^(aa|ee|oo|uu)$/.test(prev2)) {
      out.push(soft.slice(0, -3) + prev2[0] + soft.slice(-1) + 'en');
      out.push(s.slice(0, -3) + prev2[0] + last + 'en');
    }
    if (s.length >= 2 && V.includes(s.slice(-2, -1)) && !V.includes(last) && !V.includes(s.slice(-3, -2) || 'x'))
      out.push(s + last + 'en');
    out.push(soft + 'en', s + 'en', s + 'n');
    return out;
  }
  function candidates(w) {
    const c = [w];
    const add = x => { if (x && x.length > 1 && !c.includes(x)) c.push(x); };
    if (w.endsWith('t') && w.length > 3) { const s = w.slice(0, -1); add(s); infinitives(s).forEach(add); }
    if (!w.endsWith('en')) infinitives(w).forEach(add);
    if (w.endsWith('tjes')) add(w.slice(0, -4));
    if (w.endsWith('jes')) add(w.slice(0, -3));
    if (w.endsWith('tje')) add(w.slice(0, -3));
    if (w.endsWith('je')) add(w.slice(0, -2));
    if (w.endsWith('eren')) add(w.slice(0, -4));
    if (w.endsWith('en')) {
      const b = w.slice(0, -2);
      if (/(.)\1$/.test(b)) add(b.slice(0, -1));
      add(b.replace(/z$/, 's').replace(/v$/, 'f'));
      add(b.replace(/([^aeiou])([aeiou])([^aeiou])$/, '$1$2$2$3').replace(/z$/, 's').replace(/v$/, 'f'));
      add(b);
    }
    if (w.endsWith('s')) add(w.slice(0, -1));
    if (w.endsWith('e') && w.length > 3) {
      const b = w.slice(0, -1);
      add(b.replace(/([^aeiou])([aeiou])([^aeiou])$/, '$1$2$2$3'));
      add(b);
    }
    if (w.startsWith('ge') && w.length > 5) {
      const b = w.slice(2);
      add(b);
      if (b.endsWith('t') || b.endsWith('d')) { const s = b.slice(0, -1); add(s); infinitives(s).forEach(add); }
    }
    return c.slice(0, 8);
  }

  // Veelgebruikte uitdrukkingen die in Signbank onder een ander woord staan
  const SYNONYMS = {
    'dank je wel': 'bedankt', 'dank u wel': 'bedankt', 'dankjewel': 'bedankt', 'dankuwel': 'bedankt', 'dank je': 'bedankt',
    'goede morgen': 'goedemorgen', 'hoi': 'hallo', 'doei': 'dag'
  };

  /* ---------- Signbank ---------- */
  let active = 0; const waiting = [];
  async function limited(fn) {                     // niet meer dan 6 verzoeken tegelijk
    if (active >= 6) await new Promise(r => waiting.push(r));
    active++;
    try { return await fn(); } finally { active--; waiting.shift()?.(); }
  }
  async function getText(path) {
    const r = await fetch(SB + path, { credentials: 'omit' });
    if (!r.ok) throw new Error('Signbank ' + r.status);
    return r.text();
  }
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  async function searchIds(form) {
    const h = await getText(`/signs/search/?keyword_nl=${encodeURIComponent('^' + reEsc(form) + '$')}`);
    const m = h.match(/objects_on_this_page = \[([^\]]*)\]/);
    return m ? m[1].split(',').map(s => parseInt(s)).filter(Boolean) : [];
  }
  const rowCache = new Map();
  function glossRow(id) {
    if (rowCache.has(id)) return rowCache.get(id);
    const p = getText(`/dictionary/ajax/glossrow/${id}/`).then(h => {
      const pick = re => (h.match(re) || [])[1] || '';
      const video = pick(/<video[^>]*src="([^"]+)"/);
      if (!video) return null;
      const meanings = pick(/class="translation_nl"[^>]*>([\s\S]*?)<\/td>/)
        .split(/<br\s*\/?>/).map(s => s.replace(/<[^>]+>/g, '').replace(/^\s*\d+\.\s*/, '').trim()).filter(Boolean);
      return {
        id, gloss: pick(/class="annotation_nl">[\s\S]*?<a[^>]*>([^<]+)<\/a>/).trim(),
        video: SB + video, image: SB + pick(/<img class="thumbnail" src="([^"]+)"/),
        page: `${SB}/dictionary/gloss/${id}.html`, meanings
      };
    }).catch(() => { rowCache.delete(id); return null; });
    rowCache.set(id, p);
    return p;
  }
  function score(g, form) {
    const base = g.gloss.toLowerCase().replace(/-[a-z]$/, '');
    const variant = (g.gloss.match(/-([A-Z])$/) || [])[1];
    let s = 0;
    if (base === form) s += 20;
    else if (base.replace(/-/g, ' ') === form) s += 15;
    const first = (g.meanings[0] || '').split(/,\s*/);
    const pos = first.indexOf(form);
    if (pos === 0) s += 14; else if (pos > 0) s += 10 - Math.min(pos, 5);
    s -= Math.min(8, first.length - 1) * 0.4;
    if (!variant) s += 3; else s += Math.max(0, 3 - (variant.charCodeAt(0) - 65));
    s -= Math.min(5, g.meanings.length - 1) * 0.5;
    return s;
  }

  const pending = new Map();
  async function lookup(word) {
    if (cache[word]) return cache[word];
    const target = SYNONYMS[word] || word;
    const forms = target.includes(' ') ? [target] : candidates(target);
    let failed = 0;
    const idLists = await Promise.all(forms.map(f => limited(() => searchIds(f)).catch(() => { failed++; return []; })));
    for (let i = 0; i < forms.length; i++) {
      if (!idLists[i].length) continue;
      const rows = (await Promise.all(idLists[i].slice(0, 15).map(id => limited(() => glossRow(id))))).filter(Boolean);
      if (!rows.length) continue;
      rows.sort((a, b) => score(b, forms[i]) - score(a, forms[i]));
      return (cache[word] = { word, found: true, form: forms[i], options: rows.slice(0, 8) }, saveCache(), cache[word]);
    }
    if (failed === forms.length) return { word, found: false, error: true };   // offline: niet onthouden
    cache[word] = { word, found: false }; saveCache();
    return cache[word];
  }

  /** Zoek het gebaar voor een woord of zinsdeel. Geeft { found, options: [{gloss, video, meanings, page}] } */
  window.sbLookup = function (word) {
    word = word.toLowerCase().trim();
    if (!pending.has(word)) {
      const p = lookup(word).catch(() => ({ word, found: false, error: true }));
      pending.set(word, p);
      p.then(r => { if (r.error) pending.delete(word); });
    }
    return pending.get(word);
  };
})();
