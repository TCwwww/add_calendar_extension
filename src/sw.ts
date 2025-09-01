import { callLLM } from './lib/llm-client';
import { validateAndNormalise } from './lib/validator';
import { dedupeEvents, groupEventsByAction } from './lib/dedupe';
import { createEvent, updateEvent, getCalendarList, getAuthToken } from './lib/calendar';
import { ExtractionResult, EventItem } from './types';

// Cache for storing extraction results per tab
const extractionCache = new Map<number, any>();

// Helper function to safely parse JSON
function safeJSON(jsonString: string): any {
  try {
    return JSON.parse(jsonString);
  } catch {
    return null;
  }
}

function guessTitleFromHeuristics(h: ExtractionResult): string | undefined {
  const candidates: string[] = [];
  const push = (s?: string) => { if (s && s.trim().length > 2) candidates.push(s.trim()); };
  const scored: Array<{ t: string; score: number }> = [];
  const keywords: Array<[RegExp, string, number]> = [
    [/\bteam\s+meeting\b/i, 'Team Meeting', 5],
    [/\bconference\s+call\b/i, 'Conference Call', 5],
    [/\bworkshop\b/i, 'Workshop', 4],
    [/\bappointment\b/i, 'Appointment', 4],
    [/\btraining\s+session\b/i, 'Training Session', 4],
    [/(final\s+)?project\s+(submission|due)/i, 'Project Submission', 6],
    [/performance\s+review/i, 'Performance Review', 5],
    [/team\s+lunch/i, 'Team Lunch', 3],
    [/budget\s+approval/i, 'Budget Approval', 5],
    [/expense\s+reports?/i, 'Expense Reports', 4]
  ];
  (h.textSnippets || []).slice(0, 10).forEach(s => push(s));
  (h.deadlineCandidates || []).forEach(d => push(d.title));
  for (const s of candidates) {
    for (const [re, label, score] of keywords) {
      if (re.test(s)) scored.push({ t: label, score });
    }
    // Heading-like lines
    if (s.length <= 40 && /[A-Z]/.test(s[0]) && !/:\s*$/.test(s)) scored.push({ t: s, score: 2 });
  }
  if (!scored.length) return undefined;
  scored.sort((a, b) => b.score - a.score);
  return scored[0].t;
}

// Helper function to request data from content script
async function requestFromContent(tabId: number): Promise<ExtractionResult> {
  return new Promise((resolve, reject) => {
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        reject(new Error(`Tab not accessible: ${chrome.runtime.lastError.message}`));
        return;
      }
      if (!tab) {
        reject(new Error('Tab not found'));
        return;
      }

      const trySend = () => {
        chrome.tabs.sendMessage(tabId, { type: 'REQUEST_PAGE_CANDIDATES' }, (response) => {
          const err = chrome.runtime.lastError;
          if (!err && response?.ok) {
            resolve(response.payload);
            return;
          }

          // Attempt to inject the content script, then retry once
          chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }, () => {
            const injErr = chrome.runtime.lastError;
            if (injErr) {
              const isFile = (tab.url || '').startsWith('file://');
              const hint = isFile
                ? ' Enable "Allow access to file URLs" for this extension in chrome://extensions, then refresh the page.'
                : ' Try refreshing the page.';
              reject(new Error(`Content script injection failed: ${injErr.message}.${hint}`));
              return;
            }

            // Retry once after injection
            chrome.tabs.sendMessage(tabId, { type: 'REQUEST_PAGE_CANDIDATES' }, (resp2) => {
              const err2 = chrome.runtime.lastError;
              if (!err2 && resp2?.ok) {
                resolve(resp2.payload);
              } else {
                const isFile = (tab.url || '').startsWith('file://');
                const hint = isFile
                  ? ' Enable "Allow access to file URLs" and refresh the page.'
                  : ' Please refresh the page and try again.';
                reject(new Error(`Content script not available.${hint}`));
              }
            });
          });
        });
      };

      trySend();
    });
  });
}

// Helper function to cache extraction results
async function cacheResults(tabId: number, results: any) {
  extractionCache.set(tabId, results);
  await chrome.storage.local.set({ [`extraction_${tabId}`]: results });
}

// Helper function to get cached results
async function getCachedResults(tabId: number): Promise<any> {
  // Try memory cache first
  if (extractionCache.has(tabId)) {
    return extractionCache.get(tabId);
  }
  
  // Try storage cache
  try {
    const result = await chrome.storage.local.get(`extraction_${tabId}`);
    return result[`extraction_${tabId}`];
  } catch {
    return null;
  }
}

async function getDefaultTimezone(): Promise<string> {
  try {
    const { defaultTimezone } = await chrome.storage.sync.get({ defaultTimezone: 'Europe/Amsterdam' });
    return defaultTimezone || 'Europe/Amsterdam';
  } catch {
    return 'Europe/Amsterdam';
  }
}

function dateInTimezone(now: Date, tz: string): Date {
  // Convert current instant to the target timezone by round-tripping through locale string
  return new Date(now.toLocaleString('en-US', { timeZone: tz }));
}

function ymdInTimezone(d: Date, tz: string): { y: number; m: number; day: number } {
  const t = dateInTimezone(d, tz);
  return { y: t.getFullYear(), m: t.getMonth(), day: t.getDate() };
}

function formatYMD(y: number, m: number, d: number): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

function endOfMonthYMD(base: Date, tz: string): string {
  const { y, m } = ymdInTimezone(base, tz);
  const last = new Date(y, m + 1, 0);
  const { y: yy, m: mm, day: dd } = ymdInTimezone(last, tz);
  return formatYMD(yy, mm, dd);
}

// Main message handler
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  let tabId = sender.tab?.id;
  // Allow popup to pass tabId explicitly for actions that need it
  if (msg.tabId && typeof msg.tabId === 'number') {
    tabId = msg.tabId;
  }

  const requiresTabId = (type: string) =>
    type === 'RUN_EXTRACTION' || type === 'GET_CACHED_RESULTS' || type === 'CLEAR_CACHE';

  // Handle RUN_EXTRACTION asynchronously
  if (msg.type === "RUN_EXTRACTION") {
    if (!tabId) {
      sendResponse({ ok: false, error: 'No tab ID' });
      return;
    }
    (async () => {
      try {
        // Run extraction on the current page
        const heuristics = await requestFromContent(tabId);

        // Check if user wants AI processing
        const { useHeuristicsOnly } = await chrome.storage.sync.get({ useHeuristicsOnly: false });

        let validatedResults;

        if (useHeuristicsOnly) {
          // Heuristics-only mode - construct events from <time> tags and detected deadlines
          const timeTagEvents = heuristics.timeTags.map((tag: string, idx: number) => {
            // Expect format: "<text> (<datetime>)" from extractor
            const match = tag.match(/\(([^)]+)\)$/);
            const dt = match ? match[1] : '';
            const startISO = new Date(dt).toString() !== 'Invalid Date' ? new Date(dt).toISOString() : new Date().toISOString();
            const titleBase = tag.replace(/\s*\([^)]*\)\s*$/, '').trim();
            const fallbackTitle = titleBase || heuristics.pageTitle || 'Untitled';
            return {
              sourceUrl: heuristics.url,
              title: fallbackTitle,
              start: startISO,
              confidence: 0.5,
              rawSnippets: [tag]
            };
          });

          const dl = Array.isArray(heuristics.deadlineCandidates) ? heuristics.deadlineCandidates : [];
          const tz = await getDefaultTimezone();
          const now = new Date();
          const deadlineEventsRaw = dl.map((d: any, i: number) => {
            let startDate: string | undefined;
            if (d.resolvedISO) {
              // If we already resolved to ISO, convert to date-only in TZ
              const rd = new Date(d.resolvedISO);
              const { y, m, day } = ymdInTimezone(rd, tz);
              startDate = formatYMD(y, m, day);
            } else if (/tomorrow/i.test(d.text || '')) {
              const tzNow = dateInTimezone(now, tz);
              const tmr = new Date(tzNow.getFullYear(), tzNow.getMonth(), tzNow.getDate() + 1);
              const { y, m, day } = ymdInTimezone(tmr, tz);
              startDate = formatYMD(y, m, day);
            } else if (/end\s+of\s+the\s+month/i.test(d.text || '') || /end\s+of\s+month/i.test(d.text || '')) {
              startDate = endOfMonthYMD(now, tz);
            } else {
              const tzNow = dateInTimezone(now, tz);
              const { y, m, day } = ymdInTimezone(tzNow, tz);
              startDate = formatYMD(y, m, day);
            }
            const title = d.title && d.title.length > 2 ? d.title : 'Deadline';
            return {
              sourceUrl: heuristics.url,
              title,
              description: d.text,
              start: startDate,
              allDay: true,
              confidence: 0.6,
              rawSnippets: [d.text]
            };
          });
          // Deduplicate deadlines by date (YYYY-MM-DD)
          const byDate = new Map<string, any>();
          for (const ev of deadlineEventsRaw) {
            const dayKey = new Date(ev.start).toISOString().slice(0, 10);
            const existing = byDate.get(dayKey);
            if (!existing) {
              byDate.set(dayKey, ev);
            } else {
              // Prefer non-generic titles
              const isGeneric = (t: string) => /^deadline$/i.test(t) || /^untitled$/i.test(t);
              if (isGeneric(existing.title) && !isGeneric(ev.title)) byDate.set(dayKey, ev);
            }
          }
          const deadlineEvents = Array.from(byDate.values());

          const simpleEvents = [...timeTagEvents, ...deadlineEvents];
          validatedResults = validateAndNormalise(simpleEvents);
        } else {
          // AI processing mode
          const llmJson = await callLLM(heuristics);
          const parsed = Array.isArray(safeJSON(llmJson)) ? safeJSON(llmJson) : [];
          // Ensure required fields are present using page context
          const enriched = parsed.map((item: any) => {
            const titleCandidate = (item.title ?? item.summary ?? item.name ?? '').toString().trim();
            // Avoid numbered fallbacks; prefer page title or generic label
            const guessed = guessTitleFromHeuristics(heuristics);
            const derivedTitle = titleCandidate || guessed || heuristics.pageTitle || 'Untitled';
            return {
              ...item,
              sourceUrl: item.sourceUrl || heuristics.url,
              title: derivedTitle
            };
          });
          // Merge detected deadlines as a safety net when AI misses them
          const tz2 = await getDefaultTimezone();
          const now2 = new Date();
          const dl = Array.isArray(heuristics.deadlineCandidates) ? heuristics.deadlineCandidates : [];
          const deadlineEvents = dl.map((d: any) => {
            let startDate: string | undefined;
            if (d.resolvedISO) {
              const rd = new Date(d.resolvedISO);
              const { y, m, day } = ymdInTimezone(rd, tz2);
              startDate = formatYMD(y, m, day);
            } else if (/tomorrow/i.test(d.text || '')) {
              const tzNow = dateInTimezone(now2, tz2);
              const tmr = new Date(tzNow.getFullYear(), tzNow.getMonth(), tzNow.getDate() + 1);
              const { y, m, day } = ymdInTimezone(tmr, tz2);
              startDate = formatYMD(y, m, day);
            } else if (/end\s+of\s+the\s+month/i.test(d.text || '') || /end\s+of\s+month/i.test(d.text || '')) {
              startDate = endOfMonthYMD(now2, tz2);
            } else {
              const tzNow = dateInTimezone(now2, tz2);
              const { y, m, day } = ymdInTimezone(tzNow, tz2);
              startDate = formatYMD(y, m, day);
            }
            return {
              sourceUrl: heuristics.url,
              title: d.title && d.title.length > 2 ? d.title : 'Deadline',
              description: d.text,
              start: startDate,
              allDay: true,
              confidence: 0.6,
              rawSnippets: [d.text]
            };
          });
          // Deduplicate by date for AI path as well
          const byDate2 = new Map<string, any>();
          for (const ev of deadlineEvents) {
            const dayKey = new Date(ev.start).toISOString().slice(0, 10);
            const existing = byDate2.get(dayKey);
            if (!existing) byDate2.set(dayKey, ev);
            else {
              const isGeneric = (t: string) => /^deadline$/i.test(t) || /^untitled$/i.test(t);
              if (isGeneric(existing.title) && !isGeneric(ev.title)) byDate2.set(dayKey, ev);
            }
          }
          const deadlineEventsDedup = Array.from(byDate2.values());
          const combined = [...enriched, ...deadlineEventsDedup];
          validatedResults = validateAndNormalise(combined);
        }
        
        await cacheResults(tabId, validatedResults);
        // Send results to the tab console for quick inspection
        try { chrome.tabs.sendMessage(tabId, { type: 'LOG_RESULTS', results: validatedResults }); } catch {}
        sendResponse({ ok: true, results: validatedResults });
      } catch (error) {
        console.error('Service worker error:', error);
        sendResponse({ 
          ok: false, 
          error: error instanceof Error ? error.message : 'Unknown error' 
        });
      }
    })();
    return true; // Keep message channel open
  }
  
  // Handle GET_CACHED_RESULTS asynchronously
  else if (msg.type === "GET_CACHED_RESULTS") {
    if (!tabId) {
      sendResponse({ ok: false, error: 'No tab ID' });
      return;
    }
    (async () => {
      try {
        const results = await getCachedResults(tabId);
        sendResponse({ ok: true, results });
      } catch (error) {
        console.error('Service worker error:', error);
        sendResponse({ 
          ok: false, 
          error: error instanceof Error ? error.message : 'Unknown error' 
        });
      }
    })();
    return true; // Keep message channel open
  }
  
  // Handle WRITE_EVENTS asynchronously
  else if (msg.type === "WRITE_EVENTS") {
    (async () => {
      try {
        const { items, calendarId } = msg;
        
        if (!Array.isArray(items)) {
          sendResponse({ ok: false, error: 'Invalid items array' });
          return;
        }
        
        // Perform deduplication
        const dedupeResults = await dedupeEvents(items, calendarId);
        const { toCreate, toUpdate } = groupEventsByAction(dedupeResults);
        
        const results = {
          created: [] as Array<{ event: EventItem; result: any }>,
          updated: [] as Array<{ event: EventItem; result: any }>,
          errors: [] as Array<{ event: EventItem; error: string }>
        };
        
        // Create new events
        for (const event of toCreate) {
          try {
            const result = await createEvent(calendarId, event);
            results.created.push({ event, result });
          } catch (error) {
            results.errors.push({ 
              event, 
              error: error instanceof Error ? error.message : 'Unknown error' 
            });
          }
        }
        
        // Update existing events
        for (const { eventId, event } of toUpdate) {
          try {
            const result = await updateEvent(calendarId, eventId, event);
            results.updated.push({ event, result });
          } catch (error) {
            results.errors.push({ 
              event, 
              error: error instanceof Error ? error.message : 'Unknown error' 
            });
          }
        }
        
        sendResponse({ ok: true, results });
      } catch (error) {
        console.error('Service worker error:', error);
        sendResponse({ 
          ok: false, 
          error: error instanceof Error ? error.message : 'Unknown error' 
        });
      }
    })();
    return true; // Keep message channel open
  }
  
  // Handle CLEAR_CACHE asynchronously
  else if (msg.type === "CLEAR_CACHE") {
    if (!tabId) {
      sendResponse({ ok: false, error: 'No tab ID' });
      return true;
    }
    (async () => {
      try {
        extractionCache.delete(tabId);
        await chrome.storage.local.remove(`extraction_${tabId}`);
        sendResponse({ ok: true });
      } catch (error) {
        console.error('Service worker error:', error);
        sendResponse({ 
          ok: false, 
          error: error instanceof Error ? error.message : 'Unknown error' 
        });
      }
    })();
    return true; // Keep message channel open
  }

  // List calendars (prompts auth if needed)
  else if (msg.type === 'LIST_CALENDARS') {
    (async () => {
      try {
        const list = await getCalendarList();
        sendResponse({ ok: true, calendars: list });
      } catch (error) {
        sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Failed to list calendars' });
      }
    })();
    return true;
  }

  // Ensure auth (trigger consent if not authenticated)
  else if (msg.type === 'ENSURE_AUTH') {
    (async () => {
      try {
        await getAuthToken();
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Auth failed' });
      }
    })();
    return true;
  }
  
  // Unknown message type
  else {
    sendResponse({ ok: false, error: 'Unknown message type' });
  }
});

// Clean up cache when tabs are closed
chrome.tabs.onRemoved.addListener((tabId) => {
  extractionCache.delete(tabId);
  chrome.storage.local.remove(`extraction_${tabId}`);
});

// Handle extension installation
chrome.runtime.onInstalled.addListener(() => {
  console.log('Event Scraper extension installed');
});

// Handle extension startup
chrome.runtime.onStartup.addListener(() => {
  console.log('Event Scraper extension started');
});
