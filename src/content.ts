// Inline extraction to keep content script as a single classic script (no ESM imports)
import type { ExtractionResult } from './types';

function extractFromDOM(doc: Document): ExtractionResult {
  const url = location.href;
  const pageTitle = document.title;
  const deadlineCandidates = extractDeadlines(doc);
  return {
    url,
    pageTitle,
    timeTags: extractTimeTags(doc),
    jsonLdEvents: extractJsonLdEvents(doc),
    textSnippets: getTopSnippets(doc),
    deadlineCandidates
  };
}

function extractTimeTags(doc: Document): string[] {
  const timeElements = doc.querySelectorAll('time[datetime]');
  return Array.from(timeElements)
    .map((el) => {
      const datetime = el.getAttribute('datetime');
      const text = el.textContent?.trim();
      return { datetime, text };
    })
    .filter((item) => item.datetime)
    .map((item) => `${item.text} (${item.datetime})`);
}

function extractJsonLdEvents(doc: Document): any[] {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  const events: any[] = [];
  scripts.forEach((script) => {
    try {
      const data = JSON.parse(script.textContent || '');
      if (data['@type'] === 'Event') {
        events.push(data);
      } else if (Array.isArray(data)) {
        data.forEach((item) => {
          if (item['@type'] === 'Event') {
            events.push(item);
          }
        });
      }
    } catch {
      // ignore invalid JSON
    }
  });
  return events;
}

function getTopSnippets(doc: Document): string[] {
  const text = doc.body?.innerText || '';
  const snippets: string[] = [];
  const datePatterns = [
    /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, // MM/DD/YYYY
    /\b\d{1,2}-\d{1,2}-\d{2,4}\b/g, // MM-DD-YYYY
    /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, // MM.DD.YYYY
    /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2},? \d{2,4}\b/gi, // Month DD, YYYY
    /\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM|am|pm)?\b/g, // Time patterns
    /\b(?:deadline|due|submission|meeting|event|conference|workshop)\b/gi // Event keywords
  ];

  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  datePatterns.forEach((pattern) => {
    lines.forEach((line, index) => {
      if (pattern.test(line)) {
        const start = Math.max(0, index - 1);
        const end = Math.min(lines.length, index + 2);
        const context = lines.slice(start, end).join(' ').trim();
        if (context.length > 10 && context.length < 500) {
          snippets.push(context);
        }
      }
    });
  });

  const uniqueSnippets = [...new Set(snippets)];
  return uniqueSnippets.slice(0, 10);
}

// --- Full-page serialization (preserve structure, kill noise) ---
export function serializePageForLLM() {
  // Clone and prune
  const doc = document.cloneNode(true) as Document;
  doc.querySelectorAll('script,style,template,noscript').forEach(n => n.remove());
  doc.querySelectorAll('[role="navigation"], header, footer, .ads, .cookie, nav').forEach(n => n.remove());

  // Mark <time datetime>
  doc.querySelectorAll('time[datetime]').forEach(t => {
    const el = t as HTMLTimeElement;
    if (el.dateTime) {
      el.textContent = `${(el.textContent || '').trim()} [TIME:${el.dateTime}]`;
    }
  });

  // Flatten into markdown-ish text
  const parts: string[] = [];
  const sel = doc.body?.querySelectorAll('h1,h2,h3,p,li,dt,dd,th,td,caption,blockquote,article,section') || [];
  sel.forEach(el => {
    const tag = el.tagName.toLowerCase();
    let line = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!line) return;
    if (tag === 'h1') line = `# ${line}`;
    else if (tag === 'h2') line = `## ${line}`;
    else if (tag === 'h3') line = `### ${line}`;
    parts.push(line);
  });

  // Collect JSON-LD @type Event
  const jsonld = Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
    .flatMap(s => {
      try {
        const v = JSON.parse(s.textContent || 'null');
        return Array.isArray(v) ? v : [v];
      } catch { return []; }
    })
    .filter(x => {
      if (!x) return false;
      const t = (x as any)['@type'];
      return t === 'Event' || (Array.isArray(t) && t.includes('Event'));
    });

  const serialized = parts.join('\n').replace(/\n{3,}/g, '\n\n');
  return {
    url: location.href,
    title: document.title,
    serialized,
    jsonld
  };
}

// Extract deadline-like statements and attempt to resolve dates
function extractDeadlines(doc: Document): Array<{ title: string; text: string; dateText?: string; resolvedISO?: string }> {
  const rawText = doc.body?.innerText || '';
  const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
  const results: Array<{ title: string; text: string; dateText?: string; resolvedISO?: string }> = [];

  const monthRegex = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/i;
  const datePhraseRegex = new RegExp(
    String.raw`(?:(?:on|by)\s+)?(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?` + // optional on/by and day of week
    String.raw`((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,\s*\d{4})?)`,
    'i'
  );

  function monthIndex(name: string): number | undefined {
    const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
    const i = months.findIndex(m => name.toLowerCase().startsWith(m));
    return i >= 0 ? i : undefined;
  }

  function resolveDate(dateText?: string): string | undefined {
    if (!dateText) return undefined;
    const cleaned = dateText.replace(/(st|nd|rd|th)/gi, '').trim();
    // Try to parse components ourselves to avoid 2001 default
    const m = cleaned.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})(?:,\s*(\d{4}))?/i);
    if (m) {
      const mon = monthIndex(m[1]);
      const day = parseInt(m[2], 10);
      const now = new Date();
      let year = m[3] ? parseInt(m[3], 10) : now.getFullYear();
      if (mon === undefined || !day) return undefined;
      const candidate = new Date(year, mon, day, 0, 0, 0, 0);
      // If this date is > 6 months in the past, bump to next year
      const sixMonthsMs = 1000 * 60 * 60 * 24 * 30 * 6;
      if (candidate.getTime() < now.getTime() - sixMonthsMs && !m[3]) {
        candidate.setFullYear(year + 1);
      }
      return candidate.toISOString();
    }
    const d = new Date(cleaned);
    if (!isNaN(d.getTime())) return d.toISOString();
    return undefined;
  }

  function endOfThisMonthISO(): string {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    return d.toISOString();
  }

  function pickTitleFromContext(idx: number): string {
    const keywords: Array<[RegExp, string]> = [
      [/team\s+meeting/i, 'Team Meeting'],
      [/conference\s+call/i, 'Conference Call'],
      [/workshop/i, 'Workshop'],
      [/appointment/i, 'Appointment'],
      [/training\s+session/i, 'Training Session'],
      [/(final\s+)?project\s+(submission|due)/i, 'Project Submission'],
      [/performance\s+review/i, 'Performance Review'],
      [/team\s+lunch/i, 'Team Lunch'],
      [/budget\s+approval/i, 'Budget Approval'],
      [/expense\s+reports?/i, 'Expense Reports']
    ];
    const disallow = [/^location:/i, /^topic:/i, /^please/i];
    for (let back = 1; back <= 3; back++) {
      const line = lines[idx - back];
      if (!line) continue;
      if (disallow.some(r => r.test(line))) continue;
      for (const [re, label] of keywords) {
        if (re.test(line)) return label;
      }
      // Heuristic: short, title-cased lines
      if (line.length <= 40 && /[A-Z]/.test(line[0])) return line;
    }
    return 'Deadline';
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = i > 0 ? lines[i - 1] : '';
    const title = monthRegex.test(prev) ? prev : pickTitleFromContext(i);

    const isDeadline = /(deadline|due|must\s+be\s+(?:submitted|approved)|cut\s*off|homework|assignment|project\s+submission|submission)/i.test(line);
    if (!isDeadline) continue;

    let dateText: string | undefined;
    let resolvedISO: string | undefined;

    const dateMatch = line.match(datePhraseRegex);
    if (dateMatch) {
      dateText = dateMatch[1];
      resolvedISO = resolveDate(dateText);
    } else if (/end\s+of\s+the\s+month/i.test(line)) {
      dateText = 'End of the month';
      resolvedISO = endOfThisMonthISO();
    }

    results.push({ title, text: line, dateText, resolvedISO });
  }

  return results;
}

// Listen for messages from the service worker
let __lastExtractTs = 0;
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "REQUEST_PAGE_CANDIDATES") {
    try {
      const now = Date.now();
      if (now - __lastExtractTs < 800) {
        sendResponse({ ok: true, payload: extractFromDOM(document) });
        return true;
      }
      __lastExtractTs = now;
      const payload = extractFromDOM(document);
      try {
        console.groupCollapsed('%cEvent Scraper%c Extracted candidates', 'color:#93c5fd', 'color:inherit');
        console.log('URL:', payload.url);
        console.log('Title:', payload.pageTitle);
        console.log('Counts:', {
          timeTags: payload.timeTags.length,
          jsonLdEvents: payload.jsonLdEvents.length,
          textSnippets: payload.textSnippets.length
        });
        if (payload.timeTags.length) console.log('Sample timeTags:', payload.timeTags.slice(0, 3));
        if (payload.jsonLdEvents.length) console.log('Sample jsonLdEvents:', payload.jsonLdEvents.slice(0, 2));
        if (payload.textSnippets.length) console.log('Sample textSnippets:', payload.textSnippets.slice(0, 3));
        console.groupEnd();
      } catch {}
      sendResponse({ ok: true, payload });
    } catch (error) {
      console.error('Error extracting from DOM:', error);
      sendResponse({ 
        ok: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
    return true; // Keep the message channel open for async response
  }
});

// Also listen for direct extraction requests
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "EXTRACT_EVENTS") {
    try {
      const payload = extractFromDOM(document);
      sendResponse({ ok: true, payload });
    } catch (error) {
      console.error('Error extracting from DOM:', error);
      sendResponse({ 
        ok: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
    return true;
  }
  if (msg?.type === 'REQUEST_PAGE_FULL_DOC') {
    try {
      const payload = serializePageForLLM();
      sendResponse({ ok: true, payload });
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
    return true;
  }
});

// Log that content script is loaded
console.log('Event Scraper content script loaded');

// Receive and log final detections from the service worker
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'LOG_RESULTS') {
    const results = msg.results;
    try {
      console.group('%cEvent Scraper%c Detections', 'color:#34d399', 'color:inherit');
      if (results?.ok) {
        console.log(`Valid events: ${results.data.length}`);
        results.data.forEach((ev: any, i: number) => {
          console.log(`#${i + 1}:`, {
            title: ev.title,
            start: ev.start,
            end: ev.end,
            allDay: !!ev.allDay,
            confidence: ev.confidence ?? null,
            sourceUrl: ev.sourceUrl
          });
        });
      } else if (results) {
        console.warn(`Partial events: ${results.partial.length}`);
        if (results.errors?.length) console.warn('Validation errors:', results.errors);
        results.partial.forEach((ev: any, i: number) => {
          console.log(`#${i + 1}:`, {
            title: ev.title,
            start: ev.start,
            end: ev.end,
            allDay: !!ev.allDay,
            confidence: ev.confidence ?? null,
            sourceUrl: ev.sourceUrl
          });
        });
      }
      console.groupEnd();
    } catch {}
  }
});
