// Timezone abbreviations mapping
const TIMEZONE_MAP: Record<string, string> = {
  'HKT': 'Asia/Hong_Kong',
  'PST': 'America/Los_Angeles',
  'PDT': 'America/Los_Angeles',
  'EST': 'America/New_York',
  'EDT': 'America/New_York',
  'CST': 'America/Chicago',
  'CDT': 'America/Chicago',
  'MST': 'America/Denver',
  'MDT': 'America/Denver',
  'GMT': 'Europe/London',
  'BST': 'Europe/London',
  'CET': 'Europe/Paris',
  'CEST': 'Europe/Paris',
  'JST': 'Asia/Tokyo',
  'IST': 'Asia/Kolkata',
  'AEST': 'Australia/Sydney',
  'AEDT': 'Australia/Sydney'
};

export const DEFAULT_TIMEZONE = 'Europe/Amsterdam';

export function normalizeTimezone(timezone: string): string {
  if (!timezone) return DEFAULT_TIMEZONE;
  
  // Check if it's already a full timezone name
  if (timezone.includes('/')) {
    return timezone;
  }
  
  // Check if it's a known abbreviation
  const normalized = TIMEZONE_MAP[timezone.toUpperCase()];
  if (normalized) {
    return normalized;
  }
  
  // Try to parse as offset (e.g., +05:30, -08:00)
  if (/^[+-]\d{2}:\d{2}$/.test(timezone)) {
    // Convert offset to a reasonable timezone
    const hours = parseInt(timezone.substring(1, 3));
    const minutes = parseInt(timezone.substring(4, 6));
    const totalMinutes = hours * 60 + minutes;
    
    if (timezone.startsWith('+')) {
      if (totalMinutes === 330) return 'Asia/Kolkata'; // +05:30
      if (totalMinutes === 480) return 'Asia/Shanghai'; // +08:00
      if (totalMinutes === 540) return 'Asia/Tokyo'; // +09:00
    } else {
      if (totalMinutes === 300) return 'America/New_York'; // -05:00
      if (totalMinutes === 480) return 'America/Los_Angeles'; // -08:00
    }
  }
  
  return DEFAULT_TIMEZONE;
}

export function addYearIfMissing(dateStr: string, contextDate?: Date): string {
  if (!dateStr) return dateStr;
  
  const context = contextDate || new Date();
  const currentYear = context.getFullYear();
  
  // Check if the date string already has a year
  if (/\d{4}/.test(dateStr)) {
    return dateStr;
  }
  
  // Try to parse the date without year
  const monthNames = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];
  
  let month = -1;
  let day = -1;
  
  // Try to extract month and day
  const monthMatch = dateStr.match(new RegExp(`(${monthNames.join('|')})`, 'i'));
  if (monthMatch) {
    month = monthNames.indexOf(monthMatch[1].toLowerCase());
    const dayMatch = dateStr.match(/\b(\d{1,2})\b/);
    if (dayMatch) {
      day = parseInt(dayMatch[1]);
    }
  }
  
  if (month !== -1 && day !== -1) {
    // Create a date with the current year
    let testDate = new Date(currentYear, month, day);
    
    // If the date has already passed this year, use next year
    if (testDate < context) {
      testDate = new Date(currentYear + 1, month, day);
    }
    
    // Format the date
    const year = testDate.getFullYear();
    const monthName = monthNames[month];
    return dateStr.replace(/\b\d{1,2}\b/, `${monthName} ${day}, ${year}`);
  }
  
  return dateStr;
}

export function formatDateTime(date: Date, timezone: string = DEFAULT_TIMEZONE): string {
  try {
    return date.toLocaleString('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short'
    });
  } catch {
    // Fallback to ISO string if timezone is invalid
    return date.toISOString();
  }
}

export function parseDateTime(dateStr: string): Date | null {
  try {
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) {
      return null;
    }
    return date;
  } catch {
    return null;
  }
}
