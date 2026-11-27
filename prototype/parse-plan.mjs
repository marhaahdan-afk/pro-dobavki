// Prototype: extraction candidates only; never generates or changes doses.
export function parsePlan(text) {
  let stage = null, current = null;
  const items = [], unassigned = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.match(/^ЭТАП\s*([123])\b/iu);
    if (heading) { stage = Number(heading[1]); current = null; continue; }
    const numbered = line.match(/^\d+[.)]\s+(.+)$/u);
    if (numbered && stage !== null) {
      current = {stage, source: numbered[1]};
      items.push(current);
    } else {
      // Unclassified lines are retained, never silently applied to a product.
      unassigned.push({stage, text:line});
      current = null;
    }
  }
  return {items:items.map(item => {
    const s = item.source;
    const split = s.split(/\s+[—–-]\s+/u);
    const name = split.length > 1 ? split.shift() : null;
    const body = split.length ? split.join(' — ') : s;
    const doses = [...body.matchAll(/\b(?<![\d.,])\d+(?:[.,]\d+)?(?:\s*[–-]\s*\d+(?:[.,]\d+)?)?\s*(?:мкг|мг|МЕ|IU|кап(?:ля|ли|ель|сул[аы]?|с\.)|мл|г)(?![\p{L}])/giu)].map(m=>m[0]);
    const frequencies = [...body.matchAll(/\d+\s*(?:раза?|раз)\s+в\s+(?:день|сутки)/giu)].map(m=>m[0]);
    const courses = [...body.matchAll(/\d+(?:\s*[–-]\s*\d+)?\s*(?:месяц(?:а|ев)?|недел(?:я|и|ь)|д(?:ень|ня|ней))(?![\p{L}])/giu)].map(m=>m[0]);
    const vi = (name ?? s).match(/^Виоргон\s+(\d+)(?!\d)/iu);
    return {...item,name,viorgonNumber:vi?vi[1]:null,doseCandidates:doses,frequencyCandidates:frequencies,courseCandidates:courses,requiresConfirmation:true,issues:[...(!name?['Проверьте границу названия']:[]),...(!doses.length&&!vi?['Уточните дозировку']:[]),...(!frequencies.length&&!vi?['Уточните кратность']:[]),...(!courses.length?['Уточните срок курса']:[]),...(doses.length>1?['Различите дозу, концентрацию и объём разведения']:[]),...(courses.length>1?['Проверьте срок курса']:[]),...(vi?['Подтвердите индивидуальные или общие правила Виоргонов']:[])]};
  }),unassigned};
}
