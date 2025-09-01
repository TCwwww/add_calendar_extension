import { EventItem, DedupeResult } from '../types';
import { listEvents } from './calendar';

// Simple string similarity function (Levenshtein distance based)
function calculateSimilarity(str1: string, str2: string): number {
  if (!str1 || !str2) return 0;
  
  const s1 = str1.toLowerCase().trim();
  const s2 = str2.toLowerCase().trim();
  
  if (s1 === s2) return 1;
  
  const longer = s1.length > s2.length ? s1 : s2;
  const shorter = s1.length > s2.length ? s2 : s1;
  
  if (longer.length === 0) return 1;
  
  const distance = levenshteinDistance(longer, shorter);
  return (longer.length - distance) / longer.length;
}

function levenshteinDistance(str1: string, str2: string): number {
  const matrix = Array(str2.length + 1).fill(null).map(() => Array(str1.length + 1).fill(null));
  
  for (let i = 0; i <= str1.length; i++) matrix[0][i] = i;
  for (let j = 0; j <= str2.length; j++) matrix[j][0] = j;
  
  for (let j = 1; j <= str2.length; j++) {
    for (let i = 1; i <= str1.length; i++) {
      const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
      matrix[j][i] = Math.min(
        matrix[j][i - 1] + 1, // deletion
        matrix[j - 1][i] + 1, // insertion
        matrix[j - 1][i - 1] + indicator // substitution
      );
    }
  }
  
  return matrix[str2.length][str1.length];
}

export async function dedupeEvents(
  events: EventItem[],
  calendarId: string = 'primary'
): Promise<DedupeResult[]> {
  const results: DedupeResult[] = [];
  
  for (const event of events) {
    try {
      // Calculate time range for search (±3 days)
      const startDate = new Date(event.start);
      const timeMin = new Date(startDate.getTime() - 3 * 24 * 60 * 60 * 1000);
      const timeMax = new Date(startDate.getTime() + 3 * 24 * 60 * 60 * 1000);
      
      // Search for existing events in the time range
      const existingEvents = await listEvents(calendarId, timeMin.toISOString(), timeMax.toISOString());
      
      let bestMatch: { eventId: string; confidence: number } | null = null;
      
      for (const existing of existingEvents) {
        // Calculate similarity scores
        const titleSimilarity = calculateSimilarity(event.title, existing.summary || '');
        const locationSimilarity = event.location && existing.location ? 
          calculateSimilarity(event.location, existing.location) : 0;
        
        // Weighted confidence score
        const confidence = (titleSimilarity * 0.7) + (locationSimilarity * 0.3);
        
        if (confidence >= 0.8 && (!bestMatch || confidence > bestMatch.confidence)) {
          bestMatch = {
            eventId: existing.id!,
            confidence
          };
        }
      }
      
      if (bestMatch) {
        results.push({
          action: 'update',
          eventId: bestMatch.eventId,
          event,
          confidence: bestMatch.confidence
        });
      } else {
        results.push({
          action: 'create',
          event,
          confidence: 1.0
        });
      }
    } catch (error) {
      console.error('Error during deduplication for event:', event.title, error);
      // If deduplication fails, default to create
      results.push({
        action: 'create',
        event,
        confidence: 1.0
      });
    }
  }
  
  return results;
}

export function groupEventsByAction(results: DedupeResult[]): {
  toCreate: EventItem[];
  toUpdate: Array<{ eventId: string; event: EventItem }>;
} {
  const toCreate: EventItem[] = [];
  const toUpdate: Array<{ eventId: string; event: EventItem }> = [];
  
  results.forEach(result => {
    if (result.action === 'create') {
      toCreate.push(result.event);
    } else if (result.action === 'update' && result.eventId) {
      toUpdate.push({ eventId: result.eventId, event: result.event });
    }
  });
  
  return { toCreate, toUpdate };
}
