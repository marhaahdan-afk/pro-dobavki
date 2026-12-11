// Разбор протокола: только находит кандидатов. Дозы не придумываются и не меняются,
// каждый пункт клиент подтверждает сам.
(function (root) {
  'use strict';
  const UNIT = '(?:мкг|мг|г|гр|мл|МЕ|ME|IU|капсул[аыуе]?|капс\\.?|кап(?:л[яиюе]|ель)|таблет(?:к[аиуе]|ок)|таб\\.?|ч\\.\\s?л\\.?|ст\\.\\s?л\\.?|чайн\\S*\\s+ложк\\S*|столов\\S*\\s+ложк\\S*|мерн\\S*\\s+ложк\\S*|саше|пакетик\\S*|стик\\S*|драже|пастилк\\S*|порци\\S*|ампул\\S*|впрыск\\S*|пшик\\S*)';
  const NUM = '(?:\\d+(?:[.,]\\d+)?|\\d+\\/\\d+|½|¼)';
  const DOSE_SRC = '(?<![\\p{L}\\d])' + NUM + '(?:\\s*[–-]\\s*' + NUM + ')?\\s*' + UNIT + '(?![\\p{L}])';
  const doseRe = () => new RegExp(DOSE_SRC, 'giu');
  const COURSE_SRC = '(\\d+(?:[.,]\\d+)?)(?:\\s*[–-]\\s*(\\d+(?:[.,]\\d+)?))?\\s*(месяц(?:а|ев)?|мес\\.?|недел(?:я|и|ь|ю)|нед\\.?|д(?:ень|ня|ней)|дн\\.?)(?![\\p{L}])';
  const courseRe = () => new RegExp(COURSE_SRC, 'giu');
  const FREQ_RE = /(\d+)\s*(?:раза?|р\.)\s*в\s*(день|сутки|д\.|неделю)/giu;
  const WORD_FREQ = [[/(?:один|1)\s*раз\s*в\s*день|однократно/iu, 1], [/дважды|два\s*раза\s*в\s*день/iu, 2], [/трижды|три\s*раза\s*в\s*день/iu, 3]];
  const HEAD_SKIP = /^(№|n|рекомендаци\S*|добавк\S*|название|как\s+принимать|способ\s+при[её]ма|срок\S*|дозировк\S*|курс)$/iu;
  const STAGE_RE = /^(?:этап\s*([1-4])|([1-4])\s*(?:-?й\s*)?этап)\b(.*)$/iu;
  const FIELDS = [['dose', /^(?:доза|дозировка|разовая\s+доза)/iu], ['times', /^(?:сколько\s+раз|кратность|раз\s+в\s+день|частота)/iu], ['when', /^(?:когда|время\s+при[её]ма|в\s+какое\s+время)/iu], ['method', /^(?:как\s+принимать|способ(?:\s+при[её]ма)?)/iu], ['course', /^(?:срок(?:\s+при[её]ма)?|курс|длительность)/iu], ['start', /^(?:начать|начало|ввод(?:ить)?|подключение)/iu], ['purpose', /^(?:зачем|для\s+чего|назначение|цель)/iu], ['notes', /^(?:особенност\S*|важно)/iu], ['inter', /^(?:не\s+совмещать|совместимость|взаимодействи\S*|сочетание)/iu]];
  function field(line) { const m = line.match(/^([^:]{3,40}):\s*(.*)$/u); if (!m) return null; for (const [k, re] of FIELDS) if (re.test(m[1].trim())) return [k, m[2].trim()]; return null; }
  const PURPOSE_START = /^(необходим\S*|нуж[еняо]н\S*|для\s|помогает|поддерж\S*)/iu;

  const clean = s => s.replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(').trim();
  const hasDose = s => doseRe().test(s);
  const hasCourse = s => courseRe().test(s);
  function isChapter(line) {
    const letters = line.replace(/[^\p{L}]/gu, '');
    return letters.length >= 3 && letters === letters.toUpperCase() && !/\d/.test(line) && line.length < 90 && !HEAD_SKIP.test(line.trim());
  }
  const isTitle = l => l.length < 80 && /^[A-ZА-ЯЁ«"]/u.test(l) && !/[.:;!?]$/.test(l) && !hasDose(l) && !/\d+\s*раз/iu.test(l) && !PURPOSE_START.test(l) && !/^срок/iu.test(l);
  function course(text) {
    const m = courseRe().exec(text); if (!m) return null;
    const u = m[3].toLowerCase(); let n = Number(m[1].replace(',', '.')), unit = /^мес/.test(u) ? 'month' : /^нед/.test(u) ? 'week' : 'day';
    if (!Number.isInteger(n)) { n = Math.round(n * (unit === 'month' ? 30 : unit === 'week' ? 7 : 1)); unit = 'day'; }
    return { n, unit, range: !!m[2], raw: m[0] };
  }

  function parsePlan(text) {
    const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/ /g, ' ').replace(/^•\s*/, '').trim());
    const hasStages = lines.some(l => STAGE_RE.test(l));
    const pm = String(text).match(/каждые\s+(\d+)(?:\s*[–-]\s*\d+)?\s*(?:дн|день|дня)/iu) || String(text).match(/пауз\S*\s+(\d+)(?:\s*[–-]\s*\d+)?\s*(?:дн|день|дня)/iu);
    const settings = pm ? { pause: Number(pm[1]) } : {};
    let mode = hasStages ? null : 'stage', stage = 1, stageCourse = null, current = null, scheme = [];
    const raw = [], unassigned = [];
    const start = (first, viorgon) => { current = { stage, stageCourse, viorgon, parts: first ? [first] : [], purpose: [], fields: {}, fieldLines: [] }; raw.push(current); };
    const schemeFields = {}, compactV = []; let vRule = null;
    for (const line of lines) {
      if (!line) continue;
      const st = line.match(STAGE_RE);
      if (st) { stage = Number(st[1] || st[2]); stageCourse = course(st[3] || ''); mode = 'stage'; current = null; continue; }
      if (/^виоргон\S*/iu.test(line) && /правил/iu.test(line) && XRE.test(line)) { vRule = rule(line.slice(line.indexOf(':') + 1)); mode = 'vcompact'; current = null; continue; }
      if (mode === 'vcompact' && /№\s*\d/.test(line)) { compactV.push(...viorgonEntries(line, vRule, 1)); continue; }
      if (/виоргон/iu.test(line) && /схем|биорегулятор/iu.test(line) && !/^\d/.test(line) && line.length < 70) { mode = 'viorgon'; scheme = []; current = null; continue; }
      if (HEAD_SKIP.test(line)) continue;
      if (mode && (isChapter(line) || (/:$/.test(line) && line.length < 60 && !/^срок/iu.test(line)))) { mode = null; current = null; continue; }
      if (!mode) continue;
      const bare = line.match(/^(\d{1,2})[.)]?$/);
      const numbered = line.match(/^(\d{1,2})(?:[.)]\s*|\s+(?=[A-ZА-ЯЁ«"]))(\S.*)$/u);
      if (bare) { start(null, mode === 'viorgon'); continue; }
      if (numbered) { start(numbered[2], mode === 'viorgon'); continue; }
      const fl = field(line);
      if (fl && mode === 'viorgon' && !raw.some(r => r.viorgon)) { schemeFields[fl[0]] = fl[1]; continue; }
      if (fl && current) { current.fields[fl[0]] = (current.fields[fl[0]] ? current.fields[fl[0]] + ' ' : '') + fl[1]; current.fieldLines.push(line); continue; }
      if (mode === 'viorgon' && !raw.some(r => r.viorgon)) { scheme.push(line); continue; }
      if (current && PURPOSE_START.test(line)) { current.purpose.push(line); continue; }
      const joined = current ? current.parts.join(' ') : '';
      if (current && current.parts.length && !hasCourse(joined) && line.length < 260 && !(mode === 'stage' && isTitle(line) && hasDose(joined))) { current.parts.push(line); continue; }
      if (mode === 'stage' && isTitle(line)) { start(line, false); continue; }
      if (current && /^срок/iu.test(line)) { current.parts.push(line); continue; }
      unassigned.push({ stage, text: line });
    }
    const schemeText = scheme.join(' ');
    let items = raw.filter(r => r.parts.join('').trim()).map(r => { const f = r.viorgon ? { ...schemeFields, ...r.fields } : r.fields; if (XRE.test(r.parts.join(' '))) { const c = compact(r); if (c) return c; } if (Object.keys(f).length >= 2) return structured(r, f); r.parts = r.parts.concat(r.fieldLines); return extract(r, schemeText); });
    // Внутри этапа сначала основные добавки, затем Виоргоны
    items = items.filter(i => !i.viorgon).concat(items.filter(i => i.viorgon), compactV);
    return { items, unassigned, hasStages, settings };
  }

  function extract(r, schemeText) {
    const parts = r.parts.map(clean);
    let flat = clean(parts.join(' | ').replace(/\s*\|\s*/g, ' | ')).replace(/ \| /g, ' – ');
    const source = clean(parts.join(' ') + (r.purpose.length ? ' ' + r.purpose.join(' ') : ''));
    // Название
    let name = null, body = flat;
    const p0 = parts[0] || '';
    const colon = flat.match(/^([^:]{2,110}?):\s*(.+)$/u);
    if (parts.length > 1 && p0.length <= 80 && !hasDose(p0) && !hasCourse(p0) && !/\d+\s*раз/iu.test(p0) && !colon) { name = p0; body = parts.slice(1).join(' – '); }
    else if (colon && !hasDose(colon[1]) && !/срок/iu.test(colon[1])) { name = colon[1]; body = colon[2]; }
    else if (!hasDose(flat) && !hasCourse(flat) && !/\d+\s*раз/iu.test(flat) && flat.length <= 90) { name = flat; body = ''; }
    else {
      const bySep = flat.split(/\s+[—–]\s+/u);
      if (bySep.length > 1 && bySep[0].length <= 80 && !hasDose(bySep[0]) && !hasCourse(bySep[0])) { name = bySep[0]; body = bySep.slice(1).join(' – '); }
      else { const m = flat.match(/^(.{2,70}?)(?=\s+(?:по\s+)?\d|,|\s\(?срок|$)/iu); if (m) { name = m[1]; body = flat.slice(m[0].length); } }
    }
    name = clean((name || '').replace(/[:,–—-]+$/u, ''));
    const onWhen = name.match(/\s*\(подключа\S*\s+на\s+(\d+)\S*\s+месяц\S*\)\.?/iu) || body.match(/\(?подключа\S*\s+на\s+(\d+)\S*\s+месяц\S*\)?\.?/iu);
    const delayMonths = onWhen ? Math.max(0, Number(onWhen[1]) - 1) : 0;
    if (onWhen) { name = clean(name.replace(onWhen[0], '')); body = clean(body.replace(onWhen[0], '')); }
    // Назначение после длинного тире
    const purpose = [...r.purpose];
    const pd = body.match(/\s—\s+(.+)$/u) || body.match(/\s[–-]\s+((?:для|поддержк|органическ|комплексн)\S*.*)$/iu);
    if (pd) { purpose.unshift(pd[1]); body = body.slice(0, pd.index); }
    // Срок: сначала «(Срок приёма: …)», затем любое упоминание
    let courseNote = '';
    const ct = body.match(/\(?\s*срок\s+при[её]ма:?\s*([^)|]*)\)?\.?/iu);
    let crs = null;
    if (ct) { crs = course(ct[1]); courseNote = clean(ct[1].replace(crs ? crs.raw : '', '').replace(/^[\s,.;–-]+|[\s,.;–-]+$/gu, '')); body = body.replace(ct[0], ' '); }
    if (!crs) { crs = course(body); if (crs) body = body.replace(crs.raw, ' '); }
    // В схеме Виоргонов общие доза, кратность, способ и срок
    const work = r.viorgon && schemeText ? body + ' ' + schemeText : body;
    const doses = [...work.matchAll(doseRe())].map(m => clean(m[0]));
    if (r.viorgon && !crs && schemeText) { const sc = schemeText.match(/курс[^.]*?—?\s*–?\s*(\d+\s*месяц\S*)/iu); crs = course(sc ? sc[1] : schemeText); }
    const freqs = [...work.matchAll(FREQ_RE)];
    let times = null, interval = 1, labels = null;
    if (freqs.length) { const f = freqs[0]; if (/неделю/iu.test(f[2])) { interval = 7; times = 1; } else times = Number(f[1]); }
    else for (const [re, n] of WORD_FREQ) if (re.test(work)) { times = n; break; }
    if (/через\s+день/iu.test(work)) interval = 2;
    const between = /между\s+завтраком\s+и\s+обедом/iu.test(work);
    const morning = !between && /утр(?:ом|о)|натощак|завтрак/iu.test(work), evening = /вечер(?:ом)?|перед\s+сном|на\s+ночь|ужин/iu.test(work), day = between || /днём|днем|в\s+обед|после\s+обеда/iu.test(work);
    if (!times) { const c = [morning, day, evening].filter(Boolean).length; if (c) times = c; }
    if (times && times <= 3 && morning + day + evening === times) labels = [morning && 'Утро', day && 'День', evening && 'Вечер'].filter(Boolean);
    if (times === 1 && evening && !morning && !day) labels = ['Вечер'];
    if (times === 1 && day && !morning && !evening) labels = ['День'];
    // Способ приёма – всё, что осталось, ничего не выбрасываем молча
    let rest = work;
    if (doses.length < 2) for (const d of doses) rest = rest.replace(d, '§');
    for (const f of freqs) rest = rest.replace(f[0], '§');
    const sc2 = r.viorgon ? rest.match(/\.?\s*курс[^.]*\.?/iu) : null; if (sc2) rest = rest.replace(sc2[0], ' ');
    rest = rest.replace(/(^|\s)(?:по|курсом|курс|дозировка)\s*§/giu, '$1§').replace(/\bдозировка\b/giu, ' ').replace(/схема\s+для\s+всех\s+номеров/iu, ' ').replace(/принимаются\s+на\s+обоих\s+этапах[^.]*\./iu, ' ').replace(/§/g, ' ').replace(/\(\s*\)/g, ' ');
    const method = rest.split(/[;|]|\s[–—-]\s|,(?=\s)|\.\s/u).map(s => clean(s.replace(/^[\s,.:–-]+|[\s,:–-]+$/gu, ''))).filter(s => /\p{L}{3,}/u.test(s) && !/^(?:курс(?:ом)?|по|в\s+день|в\s+сутки)$/iu.test(s)).join(', ');
    let usedStage = false;
    if (!crs && r.stageCourse) { crs = r.stageCourse; usedStage = true; }
    const viorgon = /виоргон/iu.test(name || flat);
    const issues = [];
    if (!name) issues.push('Проверьте название');
    if (!doses.length) issues.push('Уточните дозировку');
    if (!times) issues.push('Уточните, сколько раз в день');
    if (!freqs.length && times && !r.viorgon && !/раз/iu.test(work)) issues.push('Кратность определена по словам «утром/вечером» – проверьте');
    if (!crs) issues.push('Уточните срок курса');
    if (usedStage) issues.push('Срок не указан – подставлена длительность этапа, проверьте');
    if (doses.length > 1) issues.push('Несколько дозировок в описании (например, «начинать с…») – укажите текущую');
    if (crs && crs.range) issues.push('Срок указан диапазоном – взято меньшее значение, проверьте');
    if (/\d\s*[–-]\s*\d/.test(doses[0] || '')) issues.push('Доза указана диапазоном – уточните у специалиста');
    if (/\sили\s|либо/iu.test(name)) issues.push('В названии несколько вариантов – оставьте тот, что купили');
    if (!method) issues.push('Уточните способ приёма');
    if (viorgon && !r.viorgon) issues.push('Сверьте схему Виоргонов с протоколом');
    if (delayMonths) issues.push('Подключается на ' + (delayMonths + 1) + '-м месяце – дата начала поставлена с учётом этого');
    return { stage: r.stage, name, dose: doses[0] || '', times: times || 1, labels, interval, course: crs ? { n: crs.n, unit: crs.unit } : null, courseNote, method, purpose: clean(purpose.join(' ')), source, issues, viorgon: r.viorgon, delayMonths };
  }

  function structured(r, f) {
    const name = clean(r.parts.join(' ').replace(/[:–—-]+$/u, ''));
    const issues = [];
    const dose = clean(f.dose || '');
    let times = null, labels = null, interval = 1;
    const t = f.times || '';
    const tm = t.match(/(\d+)/); if (tm) times = Number(tm[1]);
    const ws = { 'Утро': /утр|натощак|завтрак/iu, 'День': /д[её]н|обед/iu, 'Вечер': /вечер|ужин/iu, 'Перед сном': /сном|на\s+ночь/iu };
    const found = Object.keys(ws).filter(k => ws[k].test(t + ' ' + (f.when || '')));
    if (!times && found.length) times = found.length;
    if (times && found.length === times) labels = found;
    if (/через\s+день/iu.test(t)) interval = 2; if (/в\s+неделю/iu.test(t)) { interval = 7; times = times || 1; }
    const crs = course(f.course || '');
    const courseNote = crs ? clean((f.course || '').replace(crs.raw, '').replace(/^[\s,.;–-]+|[\s,.;–-]+$/gu, '')) : '';
    const sm = (f.start || '').match(/на\s+(\d+)\S*\s+месяц/iu);
    const delayMonths = sm ? Math.max(0, Number(sm[1]) - 1) : 0;
    if (!dose) issues.push('Не указана доза');
    if (!times) issues.push('Не указано, сколько раз в день');
    if (!crs) issues.push('Не указан срок');
    if (crs && crs.range) issues.push('Срок указан диапазоном – взято меньшее значение, проверьте');
    return { stage: r.stage, name, dose, times: times || 1, labels, interval, course: crs ? { n: crs.n, unit: crs.unit } : r.stageCourse ? { n: r.stageCourse.n, unit: r.stageCourse.unit } : null, courseNote, when: clean(f.when || ''), method: clean(f.method || ''), purpose: clean(f.purpose || r.purpose.join(' ')), notes: clean(f.notes || ''), inter: clean(f.inter || ''), source: clean([name, ...Object.entries(f).map(([k, v]) => v)].join(' · ')), issues, viorgon: r.viorgon, delayMonths, structured: true };
  }

  const XRE = /\s[×xх]\s*(\d)\b/u;
  const WORDS = { 'Утро': /утр|натощак|завтрак/iu, 'День': /д[её]н|обед/iu, 'Вечер': /вечер|ужин/iu, 'Перед сном': /сном|на\s+ночь/iu };
  // «доза × 2 (утро, вечер) · когда · срок»
  function rule(rest) {
    const dm = rest.match(/^(.*?)\s*[×xх]\s*(\d)\s*(?:р(?:аз[а]?)?\.?\s*(?:в\s*день)?)?\s*(?:\(([^)]*)\))?/u);
    if (!dm) return null;
    const o = { dose: clean(dm[1]), times: Number(dm[2]), labels: null, interval: 1, when: '', course: null, courseNote: '', delayMonths: 0 };
    const lt = dm[3] || ''; const found = Object.keys(WORDS).filter(k => WORDS[k].test(lt)); if (found.length === o.times) o.labels = found;
    if (/через\s+день/iu.test(lt)) o.interval = 2;
    const when = [];
    for (const seg of rest.slice(dm[0].length).split(/\s*[·|]\s*/u).map(clean).filter(Boolean)) {
      const dl = seg.match(/^\(?с\s*(\d+)\S*\s*мес\S*\)?$/iu);
      const c = !dl && course(seg);
      if (dl) o.delayMonths = Math.max(0, Number(dl[1]) - 1);
      else if (c && !o.course && seg.replace(c.raw, '').replace(/[\s,.;()–-]/g, '').length < 25) { o.course = { n: c.n, unit: c.unit }; o.range = c.range; o.courseNote = clean(seg.replace(c.raw, '').replace(/^[\s,.;–-]+|[\s,.;–-]+$/gu, '')); }
      else if (/^через\s+день$/iu.test(seg)) o.interval = 2;
      else when.push(seg);
    }
    o.when = when.join(', ');
    return o;
  }
  function extraFields(r) { const f = {}; for (const l of r.fieldLines) for (const seg of l.split(/\s*·\s*/u)) { const fl = field(seg); if (fl && /\p{L}/u.test(fl[1])) f[fl[0]] = fl[1]; } return f; }
  function compact(r, base) {
    const line = clean(r.parts.join(' '));
    const m = line.match(/^(.+?)\s[–—-]\s(.+)$/u); if (!m) return null;
    const o = rule(m[2]); if (!o) return null;
    const f = extraFields(r);
    const issues = [];
    if (!o.dose) issues.push('Не указана доза');
    if (!o.course) issues.push('Не указан срок');
    if (o.range) issues.push('Срок указан диапазоном – взято меньшее значение, проверьте');
    const sm = (f.start || '').match(/(\d+)\S*\s*мес/iu);
    return { stage: r.stage, name: clean(m[1]), dose: o.dose, times: o.times, labels: o.labels, interval: o.interval, course: o.course, courseNote: o.courseNote, when: o.when, method: clean(f.method || ''), purpose: clean(f.purpose || ''), notes: clean(f.notes || ''), inter: clean(f.inter || ''), source: line + (r.fieldLines.length ? ' · ' + r.fieldLines.join(' · ') : ''), issues, viorgon: false, delayMonths: sm ? Math.max(0, Number(sm[1]) - 1) : o.delayMonths, structured: true };
  }
  // «№ 1 – слизистые ЖКТ (с 3-го мес.)», «№ 34 – гипоксия, индивидуально: 5 капель × 1 (утро) · 2 мес.»
  function viorgonEntries(line, base, stage) {
    const out = [], pieces = [];
    for (const p of line.split(/\s*;\s*/u)) { if (/^индивидуально/iu.test(p) && pieces.length) pieces[pieces.length - 1] += ', ' + p; else pieces.push(p); }
    for (const p of pieces) {
      const m = p.match(/^(?:виоргон\s*)?№\s*(\d+)\s*(?:[–—-]\s*)?(.*)$/iu); if (!m) continue;
      let txt = m[2], delay = base.delayMonths || 0, own = null;
      const dl = txt.match(/\(?\s*с\s*(\d+)\S*\s*мес\S*\s*\)?/iu); if (dl) { delay = Math.max(0, Number(dl[1]) - 1); txt = txt.replace(dl[0], ' '); }
      const ind = txt.match(/,?\s*индивидуально:?\s*(.+)$/iu); if (ind) { own = rule(ind[1]); txt = txt.slice(0, ind.index); }
      const r = own || base, purpose = clean(txt.replace(/[,.;:–-]+$/u, ''));
      const issues = []; if (!r.dose) issues.push('Не найдено общее правило приёма Виоргонов'); if (!r.course) issues.push('Не указан срок');
      out.push({ stage, name: 'Виоргон № ' + m[1] + (purpose && purpose.length <= 40 ? ' (' + purpose + ')' : ''), dose: r.dose || '', times: r.times || 2, labels: r.labels, interval: r.interval || 1, course: r.course, courseNote: r.courseNote || '', when: r.when || '', method: '', purpose, notes: own ? 'Индивидуальная схема' : '', inter: '', source: p, issues, viorgon: true, delayMonths: delay, structured: true });
    }
    return out;
  }

  const api = { parsePlan };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PDParse = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
