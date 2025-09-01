import { ExtractionResult } from '../types';

export function extractFromDOM(doc: Document): ExtractionResult {
  const url = location.href;
  const pageTitle = document.title;
  
  return {
    url,
    pageTitle,
    timeTags: extractTimeTags(doc),
    jsonLdEvents: extractJsonLdEvents(doc),
    textSnippets: getTopSnippets(doc)
  };
}

function extractTimeTags(doc: Document): string[] {
  const timeElements = doc.querySelectorAll('time[datetime]');
  return Array.from(timeElements).map(el => {
    const datetime = el.getAttribute('datetime');
    const text = el.textContent?.trim();
    return { datetime, text, element: el };
  }).filter(item => item.datetime).map(item => `${item.text} (${item.datetime})`);
}

function extractJsonLdEvents(doc: Document): any[] {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  const events: any[] = [];
  
  scripts.forEach(script => {
    try {
      const data = JSON.parse(script.textContent || '');
      if (data['@type'] === 'Event') {
        events.push(data);
      } else if (Array.isArray(data)) {
        data.forEach(item => {
          if (item['@type'] === 'Event') {
            events.push(item);
          }
        });
      }
    } catch (e) {
      // Ignore invalid JSON
    }
  });
  
  return events;
}

function getTopSnippets(doc: Document): string[] {
  const text = doc.body?.innerText || "";
  const snippets: string[] = [];
  
  // Date/time regex patterns
  const datePatterns = [
    /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g,  // MM/DD/YYYY
    /\b\d{1,2}-\d{1,2}-\d{2,4}\b/g,    // MM-DD-YYYY
    /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g,  // MM.DD.YYYY
    /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2},? \d{2,4}\b/gi, // Month DD, YYYY
    /\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM|am|pm)?\b/g, // Time patterns
    /\b(?:deadline|due|submission|meeting|event|conference|workshop)\b/gi // Event keywords
  ];
  
  // Split text into lines and find lines with date/time patterns
  const lines = text.split('\n').filter(line => line.trim().length > 0);
  
  datePatterns.forEach(pattern => {
    lines.forEach((line, index) => {
      if (pattern.test(line)) {
        // Get context around the line (previous and next lines)
        const start = Math.max(0, index - 1);
        const end = Math.min(lines.length, index + 2);
        const context = lines.slice(start, end).join(' ').trim();
        
        if (context.length > 10 && context.length < 500) {
          snippets.push(context);
        }
      }
    });
  });
  
  // Remove duplicates and limit to top snippets
  const uniqueSnippets = [...new Set(snippets)];
  return uniqueSnippets.slice(0, 10);
}
