import { EventItem, ValidationResult } from '../types';

export function isISODate(s: string): boolean {
  if (!s || typeof s !== 'string') return false;
  const date = new Date(s);
  return !isNaN(date.getTime());
}

export function validateAndNormalise(raw: any): ValidationResult {
  if (!Array.isArray(raw)) {
    return { ok: false, errors: ["Input must be an array"], partial: [] };
  }

  const errors: string[] = [];
  const validEvents: EventItem[] = [];
  const partialEvents: EventItem[] = [];

  raw.forEach((item, index) => {
    const itemErrors: string[] = [];
    
    // Required fields
    if (!item.sourceUrl || typeof item.sourceUrl !== 'string') {
      itemErrors.push(`Item ${index}: Missing or invalid sourceUrl`);
    }
    
    if (!item.title || typeof item.title !== 'string') {
      itemErrors.push(`Item ${index}: Missing or invalid title`);
    }
    
    if (!item.start || !isISODate(item.start)) {
      itemErrors.push(`Item ${index}: Missing or invalid start date`);
    }

    // Optional field validation
    if (item.end && !isISODate(item.end)) {
      itemErrors.push(`Item ${index}: Invalid end date`);
    }

    if (item.start && item.end) {
      const startDate = new Date(item.start);
      const endDate = new Date(item.end);
      if (endDate <= startDate) {
        itemErrors.push(`Item ${index}: End date must be after start date`);
      }
    }

    // Normalize and clean the event
    const normalizedEvent: EventItem = {
      sourceUrl: item.sourceUrl || '',
      title: (item.title || '').trim(),
      description: item.description?.trim() || '',
      location: item.location?.trim() || '',
      start: item.start || '',
      timezone: item.timezone || 'Europe/Amsterdam',
      allDay: item.allDay || false,
      confidence: Math.max(0, Math.min(1, item.confidence || 0.5)),
      rawSnippets: Array.isArray(item.rawSnippets) ? item.rawSnippets : [],
      labels: Array.isArray(item.labels) ? item.labels : [],
      attendees: Array.isArray(item.attendees) ? item.attendees.filter((a: any) => a.email) : []
    };

    // Handle missing end date
    if (!item.end) {
      if (normalizedEvent.allDay) {
        // For all-day events, set end to 23:59 of the same day
        const startDate = new Date(item.start);
        const endDate = new Date(startDate);
        endDate.setHours(23, 59, 59, 999);
        normalizedEvent.end = endDate.toISOString();
      } else {
        // For timed events, set end to start + 1 hour
        const startDate = new Date(item.start);
        const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);
        normalizedEvent.end = endDate.toISOString();
      }
    } else {
      normalizedEvent.end = item.end;
    }

    // Check if this is a deadline/due date (all-day event)
    const deadlineKeywords = ['deadline', 'due', 'submission', 'cutoff'];
    const hasDeadlineKeyword = deadlineKeywords.some(keyword => 
      normalizedEvent.title.toLowerCase().includes(keyword) ||
      (normalizedEvent.description && normalizedEvent.description.toLowerCase().includes(keyword))
    );

    if (hasDeadlineKeyword && !normalizedEvent.allDay) {
      normalizedEvent.allDay = true;
      const startDate = new Date(normalizedEvent.start);
      const endDate = new Date(startDate);
      endDate.setHours(23, 59, 59, 999);
      normalizedEvent.end = endDate.toISOString();
    }

    if (itemErrors.length === 0) {
      validEvents.push(normalizedEvent);
    } else {
      partialEvents.push(normalizedEvent);
      errors.push(...itemErrors);
    }
  });

  if (validEvents.length === 0 && partialEvents.length === 0) {
    return { ok: false, errors: ["No valid events found"], partial: [] };
  }

  if (partialEvents.length === 0) {
    return { ok: true, data: validEvents };
  } else {
    return { 
      ok: false, 
      errors, 
      partial: [...validEvents, ...partialEvents] 
    };
  }
}
