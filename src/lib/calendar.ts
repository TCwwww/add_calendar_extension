import { EventItem, CalendarEvent } from '../types';

export async function getAuthToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: true }, (token) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else if (token) {
        resolve(token);
      } else {
        reject(new Error('No token received'));
      }
    });
  });
}

export async function listEvents(
  calendarId: string = 'primary',
  timeMin: string,
  timeMax: string
): Promise<CalendarEvent[]> {
  const token = await getAuthToken();
  
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: 'true',
    orderBy: 'startTime'
  });

  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
    {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to list events: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  return data.items || [];
}

function addDays(dateYMD: string, days: number): string {
  const [y, m, d] = dateYMD.split('-').map(Number);
  const dt = new Date(y, (m - 1), d + days, 0, 0, 0, 0);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

export async function createEvent(
  calendarId: string = 'primary',
  event: EventItem
): Promise<{ id: string; htmlLink: string }> {
  const token = await getAuthToken();
  
  const startDateOnly = event.allDay
    ? (event.start.includes('T') ? new Date(event.start).toISOString().split('T')[0] : event.start)
    : undefined;
  const endDateOnly = event.allDay
    ? (event.end && (event.end.includes('T') ? new Date(event.end).toISOString().split('T')[0] : event.end))
    : undefined;
  const endExclusive = event.allDay ? addDays(endDateOnly || startDateOnly!, 1) : undefined;

  const calendarEvent: CalendarEvent = {
    summary: event.title,
    description: event.description,
    location: event.location,
    start: event.allDay ? 
      { date: startDateOnly as string } :
      { dateTime: event.start, timeZone: event.timezone },
    end: event.allDay ?
      { date: endExclusive as string } :
      { dateTime: event.end!, timeZone: event.timezone },
    attendees: event.attendees?.map(a => ({
      email: a.email,
      displayName: a.name
    }))
  };

  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(calendarEvent)
    }
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(`Failed to create event: ${response.status} ${response.statusText} - ${errorData.error?.message || ''}`);
  }

  const data = await response.json();
  return {
    id: data.id,
    htmlLink: data.htmlLink
  };
}

export async function updateEvent(
  calendarId: string = 'primary',
  eventId: string,
  event: EventItem
): Promise<{ id: string; htmlLink: string }> {
  const token = await getAuthToken();
  
  const startDateOnly2 = event.allDay
    ? (event.start.includes('T') ? new Date(event.start).toISOString().split('T')[0] : event.start)
    : undefined;
  const endDateOnly2 = event.allDay
    ? (event.end && (event.end.includes('T') ? new Date(event.end).toISOString().split('T')[0] : event.end))
    : undefined;
  const endExclusive2 = event.allDay ? addDays(endDateOnly2 || startDateOnly2!, 1) : undefined;

  const calendarEvent: CalendarEvent = {
    summary: event.title,
    description: event.description,
    location: event.location,
    start: event.allDay ? 
      { date: startDateOnly2 as string } :
      { dateTime: event.start, timeZone: event.timezone },
    end: event.allDay ?
      { date: endExclusive2 as string } :
      { dateTime: event.end!, timeZone: event.timezone },
    attendees: event.attendees?.map(a => ({
      email: a.email,
      displayName: a.name
    }))
  };

  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${eventId}`,
    {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(calendarEvent)
    }
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(`Failed to update event: ${response.status} ${response.statusText} - ${errorData.error?.message || ''}`);
  }

  const data = await response.json();
  return {
    id: data.id,
    htmlLink: data.htmlLink
  };
}

export async function getCalendarList(): Promise<Array<{ id: string; summary: string }>> {
  const token = await getAuthToken();
  
  const response = await fetch(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList',
    {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to get calendar list: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  return data.items?.map((item: any) => ({
    id: item.id,
    summary: item.summary
  })) || [];
}
