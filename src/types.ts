export type Attendee = { 
  email: string; 
  name?: string; 
};

export type EventItem = {
  id?: string;
  sourceUrl: string;
  title: string;
  description?: string;
  location?: string;
  start: string;   // ISO 8601 with timezone
  end?: string;    // ISO 8601 with timezone
  allDay?: boolean;
  timezone?: string;
  attendees?: Attendee[];
  labels?: string[];
  confidence?: number;     // 0–1
  rawSnippets?: string[];  // provenance
};

export type ExtractionResult = {
  url: string;
  pageTitle: string;
  timeTags: string[];
  jsonLdEvents: any[];
  textSnippets: string[];
  deadlineCandidates?: Array<{
    title: string;
    text: string;
    dateText?: string;
    resolvedISO?: string;
  }>;
};

export type ValidationResult = {
  ok: true;
  data: EventItem[];
} | {
  ok: false;
  errors: string[];
  partial: EventItem[];
};

export type CalendarEvent = {
  id?: string;
  summary: string;
  description?: string;
  location?: string;
  start: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  attendees?: Array<{
    email: string;
    displayName?: string;
  }>;
};

export type DedupeResult = {
  action: 'create' | 'update';
  eventId?: string;
  event: EventItem;
  confidence: number;
};
